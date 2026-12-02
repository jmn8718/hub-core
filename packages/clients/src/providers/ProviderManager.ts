import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import type { CacheDb, Db, IInsertActivityPayload } from "@repo/db";
import {
	type ActivityRegenerationSummary,
	ActivityType,
	type ConnectCredentials,
	GearType,
	type IConnection,
	type IDbGearWithDistance,
	type IGearConnection,
	type ProviderActivityLapBackfillSummary,
	Providers,
	type StravaClientOptions,
} from "@repo/types";
import pMap from "p-map";
import pQueue from "p-queue";
import type { Client } from "./Client.js";
import { CorosClient } from "./coros.js";
import { GarminClient } from "./garmin.js";
import { StravaClient } from "./strava.js";

type ProviderOptions =
	| {
			provider: Providers.COROS | Providers.GARMIN;
	  }
	| {
			provider: Providers.STRAVA;
			options: StravaClientOptions;
	  };

type ProviderGearCreator = {
	createGear?: (gear: IDbGearWithDistance) => Promise<string>;
	deleteGear?: (
		providerGearId: string,
		gear: IDbGearWithDistance,
	) => Promise<void>;
};

function shouldSyncGearToProvider(provider: Providers, gearType: GearType) {
	if (provider !== Providers.STRAVA) return true;
	return gearType === GearType.BIKE || gearType === GearType.SHOES;
}

function initializeProviderClient(
	db: Db,
	cache: CacheDb,
	providerOptions: ProviderOptions,
): Client {
	if (providerOptions.provider === Providers.COROS) {
		return new CorosClient(db, cache);
	}
	if (providerOptions.provider === Providers.GARMIN) {
		return new GarminClient(db, cache);
	}
	if (providerOptions.provider === Providers.STRAVA) {
		if (!providerOptions.options) {
			throw new Error("Strava client requires configuration options");
		}
		return new StravaClient(db, cache, providerOptions.options);
	}
	throw new Error(`Unsupported provider: ${providerOptions.provider}`);
}

// Start times of the same workout on two providers can differ by a few
// seconds (rounding, device vs upload); different workouts differ by far more.
const UPLOAD_MATCH_TOLERANCE_MS = 60_000;

export class ProviderManager {
	private _queue = new pQueue({ concurrency: 1 });
	private _db: Db;
	private _cache: CacheDb;

	private _clients: Record<Providers, Client | undefined> = {
		[Providers.COROS]: undefined,
		[Providers.GARMIN]: undefined,
		[Providers.STRAVA]: undefined,
	};

	constructor(db: Db, cache: CacheDb) {
		this._db = db;
		this._cache = cache;
	}

	public setDb(db: Db) {
		this._db = db;
	}

	public setCache(cache: CacheDb) {
		this._cache = cache;
	}

	private _getProvider(provider: Providers) {
		if (!this._clients[provider])
			throw new Error(`${provider} not initialized`);
		return this._clients[provider];
	}

	/** The initialised client for a provider; throws when not initialised. */
	public getClient(provider: Providers): Client {
		return this._getProvider(provider);
	}

	public initializeClient(options: ProviderOptions) {
		this._clients[options.provider] = initializeProviderClient(
			this._db,
			this._cache,
			options,
		);
	}

	public connect(provider: Providers, credentials: ConnectCredentials) {
		console.log(`Connecting to provider ${provider}`);
		const client = this._getProvider(provider);
		return client.connect(credentials);
	}

	public syncGears(provider: Providers) {
		const client = this._getProvider(provider);
		return client.syncGears().then((gears) => {
			if (gears.length === 0) return [];
			return pMap(gears, (gearPayload) => this._db.insertGear(gearPayload), {
				concurrency: 1,
			});
		});
	}

	public async createGearOnProvider({
		provider,
		gearId,
	}: {
		provider: Providers;
		gearId: string;
	}) {
		const client = this._getProvider(provider) as Client & ProviderGearCreator;
		if (!client.createGear) {
			throw new Error(`${provider} does not support gear creation`);
		}
		const gear = await this._db.getGear(gearId);
		if (!gear) {
			throw new Error("Missing gear");
		}
		if (!shouldSyncGearToProvider(provider, gear.type)) {
			throw new Error(`${provider} supports only bike and shoes gear sync`);
		}
		if (
			gear.providerConnections?.some(
				(connection: IGearConnection) => connection.provider === provider,
			)
		) {
			throw new Error("Gear already connected to provider");
		}
		const providerGearId = await client.createGear(gear);
		await this.syncGears(provider);
		return providerGearId;
	}

	public async deleteGearOnProvider({
		provider,
		gearId,
	}: {
		provider: Providers;
		gearId: string;
	}) {
		const client = this._getProvider(provider) as Client & ProviderGearCreator;
		if (!client.deleteGear) {
			throw new Error(`${provider} does not support gear deletion`);
		}
		const gear = await this._db.getGear(gearId);
		if (!gear) {
			throw new Error("Missing gear");
		}
		const providerConnection = gear.providerConnections?.find(
			(connection: IGearConnection) => connection.provider === provider,
		);
		if (!providerConnection?.providerId) {
			throw new Error("Gear is not connected to provider");
		}
		if (!shouldSyncGearToProvider(provider, gear.type)) {
			throw new Error(`${provider} supports only bike and shoes gear sync`);
		}
		await client.deleteGear(providerConnection.providerId, gear);
		await this._db.deleteGearConnection({ gearId, provider });
	}

	// Errors propagate: a caller that reports "done" must not do so when the
	// local insert failed. Bulk sync tolerates individual failures below.
	private insertInDatabase(payload: IInsertActivityPayload) {
		return this._queue.add(() => this._db.insertActivity(payload));
	}

	public async sync(provider: Providers, force = false) {
		const client = this._getProvider(provider);
		const activities = force
			? await client.sync({})
			: await this._db
					.getLastProviderActivity(provider)
					.then((lastDbProviderActivity) =>
						client.sync({
							id: lastDbProviderActivity?.id,
							lastTimestamp: lastDbProviderActivity?.timestamp,
						}),
					);

		const failures: string[] = [];
		const inserted = await pMap(
			activities,
			(payload) =>
				this.insertInDatabase(payload).catch(async (error) => {
					const providerActivityId = payload.activity.providerActivity?.id;
					console.error(
						`${provider}: failed to save activity ${providerActivityId ?? "?"}`,
						error,
					);
					failures.push(providerActivityId ?? "unknown");
					if (providerActivityId) {
						await this._db
							.logImport({
								provider,
								providerActivityId,
								outcome: "failed",
								message: (error as Error).message,
							})
							.catch(() => undefined);
					}
					return undefined;
				}),
			{ concurrency: 1 },
		);
		if (failures.length > 0) {
			throw new Error(
				`${provider}: ${failures.length} of ${activities.length} activities failed to save (${failures.slice(0, 5).join(", ")}${failures.length > 5 ? ", ..." : ""})`,
			);
		}
		return inserted;
	}

	public syncActivity(provider: Providers, activityId: string) {
		const client = this._getProvider(provider);
		return client
			.syncActivity(activityId)
			.then(this.insertInDatabase.bind(this));
	}

	public async backfillActivityLaps(
		provider: Providers,
	): Promise<ProviderActivityLapBackfillSummary> {
		if (provider !== Providers.STRAVA) {
			throw new Error(`${provider} does not support lap backfill`);
		}
		const client = this._getProvider(provider);
		const activities =
			await this._db.getProviderActivitiesWithoutLaps(provider);
		const failures: ProviderActivityLapBackfillSummary["failures"] = [];
		let synced = 0;

		for (const activity of activities) {
			try {
				const payload = await client.syncActivity(activity.providerActivityId);
				await this.insertInDatabase(payload);
				synced += 1;
			} catch (error) {
				failures.push({
					activityId: activity.activityId,
					providerActivityId: activity.providerActivityId,
					error: (error as Error).message,
				});
			}
		}

		return {
			total: activities.length,
			synced,
			failed: failures.length,
			failures,
		};
	}

	public async persistActivityCache(params: {
		provider: Providers;
		providerActivityId: string;
	}) {
		const client = this._getProvider(params.provider);
		// One detail fetch, no database mutation: this persists the provider's
		// payload and nothing else (lap refresh is backfillActivityLaps).
		const details = await client.getActivity(params.providerActivityId, {
			force: true,
		});
		await this._cache.set(
			params.provider,
			"activity",
			params.providerActivityId,
			details,
		);
		return details;
	}

	public linkGear({
		gearId,
		activityId,
	}: {
		gearId: string;
		activityId: string;
	}) {
		// first link on our local db
		return (
			this._db
				.linkActivityGear(activityId, gearId)
				.then(async () => {
					const gear = await this._db.getGear(gearId);
					if (!gear) throw new Error("Missing gear");
					return gear;
				})
				// fetch providers data
				.then((gear) =>
					this._db.getGearConnections(gearId).then((connections) => ({
						gear,
						connections,
					})),
				)
				// link on provider
				.then(({ gear, connections }) => {
					return pMap(
						connections,
						async ({ provider, providerId }) => {
							if (!provider || !this._clients[provider as Providers]) return;
							if (!shouldSyncGearToProvider(provider as Providers, gear.type)) {
								return;
							}
							// biome-ignore lint/style/noNonNullAssertion: <explanation>
							const client = this._clients[provider as Providers]!;
							const activityProvider = await this._db.getActivityProvider(
								activityId,
								provider as Providers,
							);
							// we can have only 1 activity on each provider
							if (activityProvider[0]?.activityId) {
								await client.linkActivityGear(
									activityProvider[0].activityId,
									// biome-ignore lint/style/noNonNullAssertion: <explanation>
									providerId!,
								);
							}
						},
						{
							concurrency: 1,
							stopOnError: false,
						},
					);
				})
		);
	}

	public unlinkGear({
		gearId,
		activityId,
	}: {
		gearId: string;
		activityId: string;
	}) {
		// first unlink on our local db
		return (
			this._db
				.unlinkActivityGear(activityId, gearId)
				.then(async () => {
					const gear = await this._db.getGear(gearId);
					if (!gear) throw new Error("Missing gear");
					return gear;
				})
				// fetch providers data
				.then((gear) =>
					this._db.getGearConnections(gearId).then((connections) => ({
						gear,
						connections,
					})),
				)
				// unlink on provider
				.then(({ gear, connections }) => {
					return pMap(
						connections,
						async ({ provider, providerId }) => {
							if (!provider || !this._clients[provider as Providers]) return;
							if (!shouldSyncGearToProvider(provider as Providers, gear.type)) {
								return;
							}
							// biome-ignore lint/style/noNonNullAssertion: <explanation>
							const client = this._clients[provider as Providers]!;
							const activityProvider = await this._db.getActivityProvider(
								activityId,
								provider as Providers,
							);
							// we can have only 1 activity on each provider
							if (activityProvider[0]?.activityId) {
								await client.unlinkActivityGear(
									activityProvider[0].activityId,
									// biome-ignore lint/style/noNonNullAssertion: <explanation>
									providerId!,
								);
							}
						},
						{
							concurrency: 1,
							stopOnError: false,
						},
					);
				})
		);
	}

	public async uploadActivityFile(params: {
		provider: Providers;
		providerActivityId: string;
		target: Providers;
		downloadPath: string;
	}) {
		const sourceClient = this._getProvider(params.provider);
		const filePath = sourceClient.generateActivityFilePath(
			params.downloadPath,
			params.providerActivityId,
		);
		const targetClient = this._getProvider(params.target);
		const uploadedId = await targetClient.uploadActivity(filePath);
		const payload = await targetClient.syncActivity(uploadedId);
		// A "duplicate" answer names the activity the target matched, which can
		// be a different workout whose file looked the same (e.g. COROS file ids
		// before they were made unique). Linking it would be silently wrong.
		const source = await this._db.getActivityByProviderActivityId(
			params.providerActivityId,
		);
		if (
			source &&
			Math.abs(payload.activity.data.timestamp - source.timestamp) >
				UPLOAD_MATCH_TOLERANCE_MS
		) {
			const message = `${params.target} matched this upload to a different activity (${uploadedId}); it was not uploaded`;
			await this._db.logImport({
				provider: params.target,
				providerActivityId: uploadedId,
				activityId: source.id,
				outcome: "refused",
				message,
			});
			throw new Error(message);
		}
		return this.insertInDatabase(payload);
	}

	public downloadActivityFile(params: {
		provider: Providers;
		providerActivityId: string;
		downloadPath: string;
	}) {
		const client = this._getProvider(params.provider);
		// download activity
		return client.downloadActivity(
			params.providerActivityId,
			params.downloadPath,
		);
	}

	public async uploadActivityFileFromPath(params: {
		target: Providers;
		filePath: string;
	}) {
		const targetClient = this._getProvider(params.target);
		const activityId = await targetClient.uploadActivity(params.filePath);
		return this.syncActivity(params.target, activityId);
	}

	public async downloadActivityFileAsBuffer(params: {
		provider: Providers;
		providerActivityId: string;
	}) {
		const client = this._getProvider(params.provider);
		const tempDirectory = await mkdtemp(
			join(tmpdir(), "hub-core-provider-download-"),
		);

		try {
			const filePath = client.generateActivityFilePath(
				tempDirectory,
				params.providerActivityId,
			);
			await client.downloadActivity(params.providerActivityId, tempDirectory);
			const fileBytes = await readFile(filePath);

			return {
				fileName: basename(filePath),
				fileBytes,
				contentType: this._resolveActivityContentType(filePath),
			};
		} finally {
			await rm(tempDirectory, { recursive: true, force: true });
		}
	}

	public exportActivityManual(params: {
		target: Providers;
		activityId: string;
	}) {
		const client = this._getProvider(params.target);
		return this._db
			.getActivity(params.activityId)
			.then((activity) => {
				if (!activity) throw new Error("Missing activity");
				if (
					activity.connections.find(
						({ provider }: IConnection) => provider === params.target,
					)
				)
					throw new Error("Activity already connected to provider");

				return client.createManualActivity(activity);
			})
			.then((newActivityId) => this.syncActivity(params.target, newActivityId));
	}

	public gearStatusUpdate(params: {
		provider: Providers;
		providerUuid: string;
		status: "active" | "retired";
		dateEnd?: Date;
	}) {
		const client = this._getProvider(params.provider);
		return client.gearStatusUpdate(params);
	}

	public async updateActivityNotes(params: {
		activityId: string;
		notes?: string | null;
	}) {
		const activity = await this._db.getActivity(params.activityId);
		if (!activity?.connections?.length) return;
		await pMap(
			activity.connections as IConnection[],
			async ({ provider, id }: IConnection) => {
				if (!provider || !this._clients[provider]) return;
				const client = this._clients[provider];
				if (!client) return;
				try {
					await client.updateActivityNotes(id, params.notes ?? undefined);
				} catch (error) {
					console.error(error);
				}
			},
			{
				concurrency: 1,
				stopOnError: false,
			},
		);
	}

	public async updateActivityName(params: {
		activityId: string;
		name?: string | null;
	}) {
		const activity = await this._db.getActivity(params.activityId);
		if (!activity?.connections?.length) return;
		await pMap(
			activity.connections as IConnection[],
			async ({ provider, id }: IConnection) => {
				if (!provider || !this._clients[provider]) return;
				const client = this._clients[provider];
				if (!client) return;
				try {
					await client.updateActivityName(id, params.name ?? undefined);
				} catch (error) {
					console.error(error);
				}
			},
			{
				concurrency: 1,
				stopOnError: false,
			},
		);
	}

	private _selectMetadataSourceConnection(
		activity: Awaited<ReturnType<Db["getActivity"]>>,
	) {
		if (!activity) return;
		const originalConnection = activity.connections.find(
			(connection: IConnection) =>
				Boolean(connection.original) &&
				Boolean(connection.provider) &&
				Boolean(connection.id),
		);
		return (
			originalConnection ||
			activity.connections.find(
				(connection: IConnection) =>
					connection.provider === Providers.STRAVA && Boolean(connection.id),
			)
		);
	}

	public async regenerateActivityMetadata(activityId: string): Promise<void> {
		const activity = await this._db.getActivity(activityId);
		if (!activity) {
			throw new Error("Missing activity");
		}
		if (
			activity.type !== ActivityType.RUN &&
			activity.type !== ActivityType.BIKE
		) {
			throw new Error(
				"Metadata regeneration is only supported for run and bike activities",
			);
		}

		const selectedConnection = this._selectMetadataSourceConnection(activity);
		if (!selectedConnection?.provider || !selectedConnection.id) {
			throw new Error("No eligible provider connection found");
		}

		const client = this._clients[selectedConnection.provider];
		if (!client) {
			throw new Error(`${selectedConnection.provider} not initialized`);
		}

		const payload = await client.syncActivity(selectedConnection.id);
		const metadata = payload.activity.data.metadata;
		if (!metadata || Object.keys(metadata).length === 0) {
			throw new Error("No metadata available from provider activity");
		}

		const nextTimestamp = payload.activity.data.timestamp;
		if (!nextTimestamp || Number.isNaN(nextTimestamp)) {
			throw new Error("No valid timestamp available from provider activity");
		}

		await this._db.editActivity(activityId, {
			metadata,
			timestamp: nextTimestamp,
		});
	}

	public async regenerateActivitiesData(): Promise<ActivityRegenerationSummary> {
		const summary: ActivityRegenerationSummary = {
			total: 0,
			eligible: 0,
			regenerated: 0,
			skipped: 0,
			failed: 0,
			failures: [],
		};

		let cursor: string | undefined;

		do {
			const batch = await this._db.getActivities({
				limit: 100,
				cursor,
			});

			for (const activity of batch.data) {
				summary.total += 1;
				if (
					activity.type !== ActivityType.RUN &&
					activity.type !== ActivityType.BIKE
				) {
					summary.skipped += 1;
					continue;
				}
				const selectedConnection =
					this._selectMetadataSourceConnection(activity);

				if (!selectedConnection?.provider || !selectedConnection.id) {
					summary.skipped += 1;
					continue;
				}

				summary.eligible += 1;

				if (!this._clients[selectedConnection.provider]) {
					summary.failed += 1;
					summary.failures.push({
						activityId: activity.id,
						provider: selectedConnection.provider,
						providerActivityId: selectedConnection.id,
						error: `${selectedConnection.provider} not initialized`,
					});
					continue;
				}

				try {
					const client = this._getProvider(selectedConnection.provider);
					const payload = await client.syncActivity(selectedConnection.id);
					const metadata = payload.activity.data.metadata;
					if (!metadata || Object.keys(metadata).length === 0) {
						summary.skipped += 1;
						continue;
					}
					const nextTimestamp = payload.activity.data.timestamp;
					if (!nextTimestamp || Number.isNaN(nextTimestamp)) {
						summary.skipped += 1;
						continue;
					}
					await this._db.editActivity(activity.id, {
						metadata,
						timestamp: nextTimestamp,
					});
					summary.regenerated += 1;
				} catch (error) {
					summary.failed += 1;
					summary.failures.push({
						activityId: activity.id,
						provider: selectedConnection.provider,
						providerActivityId: selectedConnection.id,
						error: (error as Error).message,
					});
				}
			}

			cursor = batch.cursor || undefined;
		} while (cursor);

		return summary;
	}

	private _resolveActivityContentType(filePath: string) {
		const extension = extname(filePath).toLowerCase();
		if (extension === ".tcx") {
			return "application/vnd.garmin.tcx+xml";
		}
		if (extension === ".gpx") {
			return "application/gpx+xml";
		}
		return "application/octet-stream";
	}
}
