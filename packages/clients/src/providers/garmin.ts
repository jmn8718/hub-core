import { join } from "node:path";
import { dateWithTimezoneToUTC } from "@repo/dates";
import type {
	CacheDb,
	Db,
	IInsertActivityPayload,
	IInsertGearPayload,
} from "@repo/db";
import {
	type ActivityMetadata,
	ActivitySubType,
	ActivityType,
	type DbActivityPopulated,
	FileExtensions,
	GearType,
	type IDbActivity,
	type IDbGearWithDistance,
	type LoginCredentials,
	Providers,
} from "@repo/types";
import {
	ActivityType as GarminActivityType,
	GarminConnect,
	type Gear,
	GearStatus,
	type IActivity,
	type IActivityDetails,
} from "garmin-connect";
import pMap from "p-map";
import pQueue from "p-queue";
import { type Client, generateActivityFilePath } from "./Client.js";
import { Base } from "./base.js";

function mapActivityType(type: ActivityType) {
	if (type === ActivityType.RUN) return "running";
	if (type === ActivityType.SWIM) return "lap_swimming";
	if (type === ActivityType.BIKE) return "cycling";
	if (type === ActivityType.GYM) return "workout";
	throw new Error(`Activity type: ${type} not supported for manual upload`);
}

// Garmin activity type keys are more specific than our types; group them.
function mapProviderActivityType(type: string): ActivityType {
	switch (type) {
		case GarminActivityType.Running:
		case "indoor_running":
		case "treadmill_running":
		case "trail_running":
		case "track_running":
		case "street_running":
		case "virtual_run":
			return ActivityType.RUN;
		case GarminActivityType.Cycling:
		case "indoor_cycling":
		case "road_biking":
		case "mountain_biking":
		case "gravel_cycling":
		case "cyclocross":
		case "virtual_ride":
		case "e_bike_fitness":
		case "e_bike_mountain":
			return ActivityType.BIKE;
		case "lap_swimming":
		case "open_water_swimming":
			return ActivityType.SWIM;
		case "workout":
		case "strength_training":
			return ActivityType.GYM;
		case GarminActivityType.Hiking:
			return ActivityType.HIKE;
		default:
			return ActivityType.OTHER;
	}
}

function mapProviderActivitySubType(params: {
	activityTypeKey: string;
	eventTypeKey: string;
}): ActivitySubType | undefined {
	switch (params.activityTypeKey) {
		case "indoor_running":
		case "treadmill_running":
		case "virtual_run":
			return ActivitySubType.INDOOR;
		case "trail_running":
			return ActivitySubType.TRAIL;
	}
	switch (params.eventTypeKey) {
		case "race":
			return ActivitySubType.ROAD;
		default:
			return ActivitySubType.EASY_RUN;
	}
}

function toMetersPerSecond(value?: number | null): number | undefined {
	if (!value || value <= 0) return undefined;
	if (value <= 40) return value;
	if (value <= 4000) return value / 100;
	return undefined;
}

function buildMetadataForActivity(params: {
	type: ActivityType;
	averageSpeed?: number | null;
	averageHeartRate?: number | null;
	maximumHeartRate?: number | null;
}): ActivityMetadata | undefined {
	const metadata: Record<string, number> = {};
	const averageSpeed = toMetersPerSecond(params.averageSpeed);
	if (params.type === ActivityType.RUN && averageSpeed) {
		metadata.averagePace = 1000 / averageSpeed;
	}
	if (params.type === ActivityType.BIKE && averageSpeed) {
		metadata.averageSpeed = averageSpeed;
	}
	if (params.averageHeartRate && params.averageHeartRate > 0) {
		metadata.averageHeartRate = params.averageHeartRate;
	}
	if (params.maximumHeartRate && params.maximumHeartRate > 0) {
		metadata.maximumHeartRate = params.maximumHeartRate;
	}
	return Object.keys(metadata).length > 0
		? (metadata as ActivityMetadata)
		: undefined;
}

function normalizeGarminTimezone(params: {
	isManual: boolean;
	timezone?: string | null;
	startTimeLocal?: string | null;
	startTimeGMT?: string | null;
}) {
	const timezone = params.timezone?.trim() ?? "";
	if (!timezone) {
		return "";
	}
	if (
		params.isManual &&
		(timezone === "GMT" || timezone === "UTC" || timezone === "Etc/UTC")
	) {
		const inferredTimezone = inferUtcOffsetTimezone(
			params.startTimeLocal,
			params.startTimeGMT,
		);
		return inferredTimezone ?? "";
	}
	return timezone;
}

function inferUtcOffsetTimezone(
	startTimeLocal?: string | null,
	startTimeGMT?: string | null,
) {
	if (!startTimeLocal || !startTimeGMT) {
		return null;
	}

	const localTimestamp = Date.parse(`${startTimeLocal}Z`);
	const gmtTimestamp = Date.parse(`${startTimeGMT}Z`);
	if (Number.isNaN(localTimestamp) || Number.isNaN(gmtTimestamp)) {
		return null;
	}

	const offsetMinutes = Math.round((localTimestamp - gmtTimestamp) / 60000);
	const sign = offsetMinutes >= 0 ? "+" : "-";
	const absoluteMinutes = Math.abs(offsetMinutes);
	const hours = String(Math.floor(absoluteMinutes / 60)).padStart(2, "0");
	const minutes = String(absoluteMinutes % 60).padStart(2, "0");
	return `UTC${sign}${hours}:${minutes}`;
}

function resolveGarminTimestamp(activity: IActivityDetails) {
	const startTimeGMT = activity.summaryDTO.startTimeGMT;
	if (startTimeGMT) {
		const normalizedStartTimeGMT = /(?:Z|[+-]\d{2}:\d{2})$/.test(startTimeGMT)
			? startTimeGMT
			: `${startTimeGMT}Z`;
		const timestamp = new Date(normalizedStartTimeGMT).getTime();
		if (!Number.isNaN(timestamp)) {
			return timestamp;
		}
	}

	return dateWithTimezoneToUTC(
		activity.summaryDTO.startTimeLocal,
		activity.timeZoneUnitDTO.timeZone,
	).getTime();
}

function mapActivity({
	activity,
}: { activity: IActivityDetails }): IDbActivity {
	const manufacturer = activity.metadataDTO.manufacturer;
	const isManual = activity.metadataDTO.manualActivity;
	const deviceId = activity.metadataDTO.deviceMetaDataDTO.deviceId || "";
	const type = mapProviderActivityType(activity.activityTypeDTO.typeKey);
	const timezone = normalizeGarminTimezone({
		isManual,
		timezone: activity.timeZoneUnitDTO.timeZone,
		startTimeLocal: activity.summaryDTO.startTimeLocal,
		startTimeGMT: activity.summaryDTO.startTimeGMT,
	});
	const subtype =
		type === ActivityType.RUN
			? mapProviderActivitySubType({
					activityTypeKey: activity.activityTypeDTO.typeKey,
					eventTypeKey: activity.eventTypeDTO.typeKey,
				})
			: undefined;
	return {
		id: activity.activityId.toString(),
		timestamp: resolveGarminTimestamp(activity),
		timezone,
		name: activity.activityName || "",
		distance: Math.round(activity.summaryDTO.distance),
		duration: Math.round(activity.summaryDTO.duration),
		manufacturer: isManual
			? "manual"
			: manufacturer ||
				(deviceId.toString() !== "0" ? "garmin" : "coros") ||
				"",
		locationName: activity.locationName || "",
		locationCountry: "",
		startLatitude: activity.summaryDTO.startLatitude || 0,
		startLongitude: activity.summaryDTO.startLongitude || 0,
		isEvent: activity.eventTypeDTO.typeKey === "race" ? 1 : 0,
		metadata: buildMetadataForActivity({
			type,
			averageSpeed:
				activity.summaryDTO.averageMovingSpeed ??
				activity.summaryDTO.averageSpeed,
			averageHeartRate: activity.summaryDTO.averageHR,
			maximumHeartRate: activity.summaryDTO.maxHR,
		}),
		type,
		subtype,
	};
}

function mapGearType(gearTypeName: Gear["gearTypeName"]): GearType {
	switch (gearTypeName) {
		case "Shoes":
			return GearType.SHOES;
		case "Other":
			return GearType.INSOLE;
		case "Bike":
			return GearType.BIKE;
		default:
			return GearType.OTHER;
	}
}

function mapGear(gear: Gear): IInsertGearPayload {
	const codeName = gear.displayName || gear.customMakeModel || "n/a";
	const code = codeName.toLowerCase().replaceAll(" ", "-");
	return {
		providerGear: {
			id: gear.uuid.toString(),
			provider: GarminClient.PROVIDER,
			data: JSON.stringify(gear),
		},
		data: {
			name: gear.customMakeModel || gear.displayName || "",
			code,
			dateBegin: gear.dateBegin,
			dateEnd: gear.dateEnd || undefined,
			maximumDistance: gear.maximumMeters || 0,
			type: mapGearType(gear.gearTypeName),
			brand: gear.gearMakeName || "n/a",
		},
	};
}

function sanitizeGarminActivity(activity: IActivity): IActivity {
	return Object.fromEntries(
		Object.entries(activity).filter(
			([key]) =>
				key !== "isMultiSportParent" &&
				key !== "accessControlRuleDTO" &&
				key !== "userProfileId",
		),
	) as IActivity;
}

export class GarminClient extends Base implements Client {
	private readonly _provider = Providers.GARMIN;

	private _client: GarminConnect;

	public static PROVIDER = Providers.GARMIN;

	public static EXTENSION: "tcx" = FileExtensions.TCX;

	private _queue = new pQueue({ concurrency: 4 });

	constructor(db: Db, cache: CacheDb) {
		super(db, cache);
		this._client = new GarminConnect({
			username: "",
			password: "",
		});
		// this._client.setLogLevel('debug');
	}

	async connect({ username, password }: LoginCredentials) {
		try {
			// First, try to restore session from saved tokens if available
			const savedProfile = await this._db.getProfileToken(
				this._provider,
				username,
			);
			if (savedProfile?.tokenData) {
				try {
					const tokenData = JSON.parse(savedProfile.tokenData);
					if (tokenData.oauth1 && tokenData.oauth2) {
						console.log(
							`${GarminClient.PROVIDER}: attempting to restore session from saved tokens`,
						);
						this._client.loadToken(tokenData.oauth1, tokenData.oauth2);

						// Verify the token is valid by making a test request
						await this._client.getUserProfile();
						console.log(
							`${GarminClient.PROVIDER}: session restored successfully from saved tokens`,
						);
						return;
					}
				} catch (tokenError) {
					// Do not log the error object: it carries the request config
					// including the Authorization header.
					console.warn(
						`${GarminClient.PROVIDER}: failed to restore session from saved tokens, performing new login (${(tokenError as Error)?.message ?? "unknown error"})`,
					);
					// Fall through to login with credentials
				}
			}

			// If no saved tokens or restoration failed, perform fresh login
			console.log(`${GarminClient.PROVIDER}: performing fresh login`);
			await this._client.login(username, password);

			// Export and save the tokens to profile for future use
			try {
				const tokens = this._client.exportToken();
				const expiresAt =
					tokens.oauth2.expires_at ||
					Date.now() + tokens.oauth2.expires_in * 1000;

				await this._db.setProfileToken(
					this._provider,
					{
						accessToken: tokens.oauth2.access_token,
						refreshToken: tokens.oauth2.refresh_token,
						expiresAt: Math.floor(expiresAt), // in milliseconds
						tokenType: tokens.oauth2.token_type,
						tokenData: JSON.stringify(tokens),
					},
					username,
				);
				console.log(`${GarminClient.PROVIDER}: tokens saved to profile`);
			} catch (saveError) {
				console.error(
					`${GarminClient.PROVIDER}: failed to save tokens to profile`,
					saveError,
				);
				// Non-blocking - login was successful even if token save failed
			}

			console.log(`${GarminClient.PROVIDER}: client connected`);
		} catch (error) {
			console.error(
				`${GarminClient.PROVIDER}: connect failed: ${(error as Error)?.message ?? "unknown error"}`,
			);
			throw error;
		}
	}

	private async populateActivityGear(activityId: number, useCache = true) {
		if (useCache) {
			const cacheValue = await this._cache.get<
				Awaited<ReturnType<typeof this._client.getActivityGear>>
			>(this._provider, "gear", activityId.toString());
			if (cacheValue) return Promise.resolve(cacheValue);
		}
		console.debug(
			`${GarminClient.PROVIDER}: fetching activity gear ${activityId}`,
		);
		return this._client.getActivityGear(activityId.toString()).then((gears) => {
			this._cache.set<Gear[]>(
				this._provider,
				"gear",
				activityId.toString(),
				gears,
			);
			return gears;
		});
	}

	// No activity type filter: list every Garmin activity and let
	// mapProviderActivityType decide the local type (run, bike, swim, ...).
	private fetchActivities(activitiesToFetch = 2, start = 0) {
		console.debug(
			`${GarminClient.PROVIDER}: fetching activities ${activitiesToFetch} ${start}`,
		);

		return this._client
			.getActivities(start, activitiesToFetch)
			.then((activities) =>
				activities.map((activity) => sanitizeGarminActivity(activity)),
			);
	}

	private async getActivities({
		size = 2,
		lastId,
		lastTimestamp,
	}: {
		size?: number;
		lastId?: string;
		lastTimestamp?: number;
	}) {
		console.debug(
			`${GarminClient.PROVIDER}: fetching activities with size ${size}, and ${lastId}`,
		);
		// add 1 day because coros filter by day precision
		let page = 0;
		let keepFetching = true;
		const data: IActivity[] = [];
		do {
			const activities = await this.fetchActivities(size, page * size);
			const lastIdIndex = lastId
				? activities.findIndex(
						(activity) => activity.activityId.toString() === lastId,
					)
				: -1;
			let newActivities =
				lastIdIndex === -1 ? activities : activities.slice(0, lastIdIndex);
			// If the last known activity was deleted on Garmin its id never shows
			// up; stop once the page reaches activities older than it instead of
			// walking the whole history.
			let reachedKnownHistory = lastIdIndex !== -1;
			if (lastTimestamp !== undefined && lastIdIndex === -1) {
				const isNewer = (activity: IActivity) => {
					const startedAt = Date.parse(
						`${activity.startTimeGMT ?? ""}`.replace(/Z?$/, "Z"),
					);
					return Number.isNaN(startedAt) || startedAt > lastTimestamp;
				};
				const olderIndex = newActivities.findIndex(
					(activity) => !isNewer(activity),
				);
				if (olderIndex !== -1) {
					newActivities = newActivities.slice(0, olderIndex);
					reachedKnownHistory = true;
				}
			}
			console.debug(
				`${GarminClient.PROVIDER}: new activities ${newActivities.length} from ${lastIdIndex}`,
			);

			data.push(...newActivities);
			keepFetching = !reachedKnownHistory && newActivities.length === size;
			page += 1;
			console.debug(
				GarminClient.PROVIDER,
				keepFetching,
				lastIdIndex !== -1,
				newActivities.length !== size,
			);
		} while (keepFetching);
		return data;
	}

	async getActivity(id: string, options?: { force?: boolean }) {
		if (!options?.force) {
			const cacheValue = await this._cache.get<
				Awaited<ReturnType<typeof this._client.getActivity>>
			>(this._provider, "activity", id);
			if (cacheValue) return cacheValue;
		}
		const data = await this._client.getActivity({
			activityId: Number(id),
		});
		if (data) {
			this._cache.set<IActivityDetails>(this._provider, "activity", id, data);
		}
		return data;
	}

	public async syncActivity(
		activityId: string,
	): Promise<IInsertActivityPayload> {
		console.log(`${GarminClient.PROVIDER}: syncing activity ${activityId}`);
		const activity = await this.getActivity(activityId);
		if (!activity) {
			throw new Error(`Missing activity ${activityId}`);
		}
		try {
			const dbActivity = mapActivity({ activity });
			const gears = await this.populateActivityGear(activity.activityId);
			return {
				activity: {
					data: dbActivity,
					providerActivity: {
						id: dbActivity.id,
						provider: GarminClient.PROVIDER,
						original: dbActivity.manufacturer.toLowerCase().includes("garmin"),
						timestamp: dbActivity.timestamp,
						// at the moment it does not store all the raw data as it includes a lot of data
						data: "{}", // JSON.stringify(activity),
					},
				},
				gears: gears.map((currentGear) => mapGear(currentGear)),
			};
		} catch (err) {
			console.error({
				activity,
			});
			throw err;
		}
	}

	async sync({
		id,
		lastTimestamp,
	}: {
		id?: string;
		lastTimestamp?: number;
	}): Promise<IInsertActivityPayload[]> {
		const newActivities = await this.getActivities({
			size: id ? 20 : 100,
			lastId: id,
			lastTimestamp,
		});
		console.log(
			`${GarminClient.PROVIDER}: ${newActivities.length} new activities from id: ${id}`,
		);
		if (newActivities.length === 0 || !newActivities[0]) {
			return [];
		}

		// One failed fetch fails the batch: the next sync starts after the newest
		// stored activity, so a skipped one would never be fetched again.
		const results = await pMap(newActivities, (activity) =>
			this._queue.add(() => this.syncActivity(activity.activityId.toString())),
		);
		return results.filter((value) => !!value) as IInsertActivityPayload[];
	}

	syncGears(): Promise<IInsertGearPayload[]> {
		return this._client
			.getUserSettings()
			.then((settings) => this._client.getGears(settings.id))
			.then((gears) => gears.map((currentGear) => mapGear(currentGear)));
	}

	deleteGear(
		_providerGearId: string,
		_gear: IDbGearWithDistance,
	): Promise<void> {
		throw new Error("Garmin does not support remote gear deletion");
	}

	async linkActivityGear(activityId: string, gearId: string) {
		await this._client.linkActivityGear(gearId, Number(activityId));
		// refresh the cache
		await this.populateActivityGear(Number(activityId), false);
	}

	async unlinkActivityGear(activityId: string, gearId: string) {
		await this._client.unlinkActivityGear(gearId, Number(activityId));
		// refresh the cache
		await this.populateActivityGear(Number(activityId), false);
	}

	createManualActivity(originalActivity: DbActivityPopulated): Promise<string> {
		const activityType = mapActivityType(originalActivity.type);
		return this._client
			.addActivity({
				activityName: originalActivity.name,
				description: originalActivity.notes ?? "",
				accessControlRuleDTO: {
					typeId: 2,
					typeKey: "private",
				},
				activityTypeDTO: {
					typeKey: activityType,
				},
				eventTypeDTO: {
					typeKey: "uncategorized",
				},
				metadataDTO: {
					associatedCourseId: null,
					autoCalcCalories: true,
					videoUrl: null,
				},
				summaryDTO: {
					averageHR: null,
					averagePower: null,
					averageRunCadence: null,
					averageTemperature: null,
					bmrCalories: 38,
					calories: 0,
					distance: originalActivity.distance,
					duration: originalActivity.duration,
					elapsedDuration: null,
					elevationGain: null,
					elevationLoss: null,
					endLatitude: null,
					endLongitude: null,
					maxElevation: null,
					minElevation: null,
					maxHR: null,
					maxRunCadence: null,
					maxTemperature: null,
					minTemperature: null,
					movingDuration: null,
					// @ts-expect-error
					startTimeLocal: null,
					startTimeGMT: new Date(originalActivity.timestamp).toISOString(),
					startLatitude: originalActivity.startLatitude,
					startLongitude: originalActivity.startLongitude,
					...(activityType === "lap_swimming"
						? {
								numberOfActiveLengths: 80,
								poolLength: 25,
								unitOfPoolLength: {
									unitKey: "meter",
								},
							}
						: {}),
				},
				timeZoneUnitDTO: {
					unitKey: originalActivity.timezone,
				},
			})
			.then((newActivity) => newActivity.activityId.toString());
	}

	downloadActivity(activityId: string, downloadPath: string): Promise<void> {
		return this._client.downloadOriginalActivityData(
			{
				activityId: Number(activityId),
			},
			join(downloadPath, GarminClient.PROVIDER),
			GarminClient.EXTENSION,
		);
	}

	async uploadActivity(filePath: string): Promise<string> {
		const uploadResult = await this._client.uploadActivity(filePath);
		const { creationDate, uploadUuid } = uploadResult.detailedImportResult;
		const delays = [1000, 2000, 3000, 5000, 8000];

		for (const delay of delays) {
			await new Promise((resolve) => setTimeout(resolve, delay));
			const { detailedImportResult } =
				await this._client.getUploadActivityDetails(
					creationDate,
					uploadUuid.uuid,
				);
			const success = detailedImportResult.successes[0];
			if (success) {
				return success.internalId.toString();
			}
			const failure = detailedImportResult.failures[0] as
				| {
						internalId?: number | string | null;
						messages?: { content?: string; code?: number }[];
				  }
				| undefined;
			if (failure) {
				const message =
					failure.messages?.[0]?.content ?? "Garmin rejected the upload";
				// A duplicate still tells us which activity it matched.
				if (failure.internalId && /duplicate/i.test(message)) {
					console.warn(
						`${GarminClient.PROVIDER}: upload matched existing activity ${failure.internalId} (${message})`,
					);
					return failure.internalId.toString();
				}
				throw new Error(`${GarminClient.PROVIDER}: upload failed: ${message}`);
			}
			// Still processing: wait and ask again.
		}
		throw new Error(
			`${GarminClient.PROVIDER}: upload is still processing after ${delays.length} checks`,
		);
	}

	generateActivityFilePath(downloadPath: string, activityId: string) {
		return generateActivityFilePath(
			downloadPath,
			GarminClient.PROVIDER,
			activityId,
			GarminClient.EXTENSION as FileExtensions,
		);
	}

	async createGear(gear: IDbGearWithDistance): Promise<string> {
		const now = new Date();
		const startDate = gear.dateBegin ? new Date(gear.dateBegin) : now;
		const payload = {
			createDate: now,
			customMakeModel: gear.code || gear.name,
			dateBegin: Number.isNaN(startDate.getTime()) ? now : startDate,
			displayName: gear.name,
			gearMakeName: gear.brand || gear.name.split(" ")[0] || gear.name,
			gearModelName: gear.name,
			maximumMeters: gear.maximumDistance ?? 0,
		};
		const created = await this._client.createGear(payload);
		const id = created.uuid?.toString() ?? created.gearPk?.toString();
		if (!id) {
			throw new Error("Garmin gear creation returned no id");
		}
		return id;
	}

	async gearStatusUpdate(params: {
		providerUuid: string;
		status: "active" | "retired";
		dateEnd?: Date;
	}) {
		// need get user id and gear uuid to list the gears
		const user = await this._client.getUserProfile();
		await this._client.changeGearStatus(
			user.profileId,
			params.providerUuid,
			params.status === "retired" && params.dateEnd
				? {
						status: GearStatus.RETIRED,
						dateEnd: params.dateEnd,
					}
				: {
						status: GearStatus.ACTIVE,
					},
		);
	}

	async updateActivityNotes(_activityId: string, _notes?: string | null) {
		const activityId = Number(_activityId);
		if (!activityId) {
			throw new Error("Missing activityId");
		}
		const activity = await this.getActivity(_activityId, {
			force: true,
		});
		await this._client.updateActivityDescription(activityId, _notes ?? "");
		await this._cache.set<IActivityDetails>(
			this._provider,
			"activity",
			_activityId,
			{
				...activity,
				description: _notes ?? "",
			},
		);
	}

	async updateActivityName(activityId: string, name?: string | null) {
		await this._client.renameActivity(Number(activityId), name ?? "");
	}
}
