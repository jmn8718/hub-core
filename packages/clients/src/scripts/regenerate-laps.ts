import { writeFile } from "node:fs/promises";
import { CacheDb, Db, activityLaps, createDbClient, isNull } from "@repo/db";
import {
	type DbActivityPopulated,
	type IConnection,
	Providers,
} from "@repo/types";
import { ProviderManager } from "../providers/ProviderManager.js";
import {
	CorosClient,
	mapDbActivityToCorosSportType,
} from "../providers/coros.js";
import {
	connectProvider,
	hasFlag,
	hasProviderCredentials,
	isRateLimitError,
	loadScriptEnv,
	parseProviders,
	readFlagValue,
	requireValue,
} from "./shared.js";

/**
 * Rebuilds the stored laps of every activity from its provider's data.
 *
 * COROS laps come from the workout lap list (warm-up, work, rest, cool-down
 * segments) or, when an activity has none, its automatic 1 km splits; the
 * details are read from the local cache, and the provider is only signed in
 * (from the environment) when an activity is not cached or --force-fetch is
 * given. Strava laps come from its API (opt-in via --providers, it needs
 * STRAVA_CLIENT_ID/STRAVA_CLIENT_SECRET). Garmin does not provide laps
 * through the current client and is skipped.
 *
 * Activities whose provider has no lap data keep their existing laps.
 */

loadScriptEnv();

// Providers in the order their laps are preferred.
const LAP_PROVIDER_PRIORITY = [Providers.COROS, Providers.STRAVA];

interface Options {
	dbUrl: string;
	providers: Providers[];
	onlyMissing: boolean;
	forceFetch: boolean;
	dryRun: boolean;
	limit?: number;
	reportPath?: string;
}

interface Failure {
	activityId: string;
	provider: Providers;
	providerActivityId: string;
	error: string;
}

function parseOptions(): Options {
	const args = process.argv.slice(2);
	const env = process.env;
	const limitRaw = readFlagValue(args, "--limit");
	const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;
	if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
		throw new Error("--limit must be a positive integer");
	}
	return {
		dbUrl: requireValue(
			readFlagValue(args, "--db") ||
				env.LOCAL_DB ||
				env.MAIN_VITE_LOCAL_DB_FILE,
			"Missing local database. Set LOCAL_DB or MAIN_VITE_LOCAL_DB_FILE, or pass --db <file-url>.",
		),
		providers: parseProviders(readFlagValue(args, "--providers"), [
			Providers.COROS,
		]).filter((provider) => {
			if (!LAP_PROVIDER_PRIORITY.includes(provider)) {
				console.warn(`${provider}: no lap source in this client, skipped`);
				return false;
			}
			return true;
		}),
		onlyMissing: hasFlag(args, "--only-missing"),
		forceFetch: hasFlag(args, "--force-fetch"),
		dryRun: hasFlag(args, "--dry-run"),
		limit,
		reportPath: readFlagValue(args, "--report"),
	};
}

function pickConnection(
	activity: DbActivityPopulated,
	connected: Set<Providers>,
): IConnection | undefined {
	const connections = (activity.connections ?? []) as IConnection[];
	for (const provider of LAP_PROVIDER_PRIORITY) {
		if (!connected.has(provider)) continue;
		const match = connections.find((item) => item.provider === provider);
		if (match) return match;
	}
	return undefined;
}

async function run() {
	const options = parseOptions();
	const client = createDbClient({
		dialect: "sqlite",
		url: options.dbUrl,
		logger: false,
	});
	const db = new Db(client);
	const cache = new CacheDb(client);
	const manager = new ProviderManager(db, cache);

	// Providers in play. COROS can serve laps from the local cache without a
	// session, so it is only initialised here; a session is established the
	// first time an activity has to be fetched. Strava always fetches.
	const active = new Set<Providers>();
	for (const provider of options.providers) {
		if (provider === Providers.COROS) {
			manager.initializeClient({ provider });
			active.add(provider);
		} else if (hasProviderCredentials(provider)) {
			active.add(provider);
		} else {
			console.warn(`${provider}: skipped, no credentials in the environment`);
		}
	}
	if (active.size === 0) {
		throw new Error(
			"No usable lap provider; check --providers and credentials",
		);
	}
	const connections = new Map<Providers, Promise<boolean>>();
	const ensureConnected = (provider: Providers) => {
		let pending = connections.get(provider);
		if (!pending) {
			pending = options.dryRun
				? Promise.resolve(hasProviderCredentials(provider))
				: connectProvider({ manager, db, provider });
			connections.set(provider, pending);
		}
		return pending;
	};

	// getActivities does not load laps; ask the laps table directly.
	const activitiesWithLaps = new Set(
		(
			await client
				.select({ activityId: activityLaps.activityId })
				.from(activityLaps)
				.where(isNull(activityLaps.deletedAt))
				.groupBy(activityLaps.activityId)
		).map((row) => row.activityId),
	);

	console.log(`db:        ${options.dbUrl}`);
	console.log(`providers: ${[...active].join(", ")}`);
	console.log(
		`mode:      ${options.onlyMissing ? "activities without laps" : "all activities"}${options.forceFetch ? ", refetching details" : ""}`,
	);
	if (options.dryRun) console.log("dry run: nothing is fetched or written");

	const counters = {
		seen: 0,
		candidates: 0,
		fromCache: 0,
		needsNetwork: 0,
		regenerated: 0,
		lapsWritten: 0,
		noLapData: 0,
		noSource: 0,
		skippedHasLaps: 0,
	};
	const failures: Failure[] = [];
	const halted = new Set<Providers>();

	let cursor: string | undefined;
	let processed = 0;
	do {
		const page = await db.getActivities({ limit: 200, cursor });
		for (const activity of page.data) {
			counters.seen += 1;
			if (options.onlyMissing && activitiesWithLaps.has(activity.id)) {
				counters.skippedHasLaps += 1;
				continue;
			}
			const connection = pickConnection(activity, active);
			if (!connection) {
				counters.noSource += 1;
				continue;
			}
			if (options.limit !== undefined && processed >= options.limit) {
				continue;
			}
			counters.candidates += 1;
			processed += 1;
			if (halted.has(connection.provider)) continue;

			const { provider, id: providerActivityId } = connection;
			const sportType =
				provider === Providers.COROS
					? mapDbActivityToCorosSportType(activity)
					: undefined;
			const cached =
				provider === Providers.COROS && !options.forceFetch
					? (await cache.get(provider, "activity", providerActivityId)) !==
						undefined
					: false;
			if (cached) counters.fromCache += 1;
			else counters.needsNetwork += 1;
			if (options.dryRun) continue;

			try {
				if (!cached && !(await ensureConnected(provider))) {
					throw new Error(`${provider}: no credentials to fetch details`);
				}
				const providerClient = manager.getClient(provider);
				const payload =
					providerClient instanceof CorosClient
						? await providerClient.syncActivity(providerActivityId, sportType, {
								force: options.forceFetch,
							})
						: await providerClient.syncActivity(providerActivityId);
				if (!payload.laps || payload.laps.length === 0) {
					counters.noLapData += 1;
					continue;
				}
				// insertActivity replaces the laps of an already linked activity.
				await db.insertActivity(payload);
				counters.regenerated += 1;
				counters.lapsWritten += payload.laps.length;
			} catch (error) {
				failures.push({
					activityId: activity.id,
					provider,
					providerActivityId,
					error: (error as Error).message,
				});
				if (
					isRateLimitError(error) ||
					/no credentials/.test((error as Error).message)
				) {
					halted.add(provider);
					console.warn(
						`${provider}: ${(error as Error).message}; skipping the rest`,
					);
				}
			}
			if (processed % 50 === 0) {
				console.log(
					`progress: ${processed} processed, ${counters.regenerated} regenerated`,
				);
			}
		}
		cursor = page.cursor || undefined;
	} while (cursor);

	console.log(`\n${options.dryRun ? "dry run summary" : "summary"}:`);
	console.log(`  activities seen          ${counters.seen}`);
	console.log(`  with a lap source        ${counters.candidates}`);
	console.log(`    served from cache      ${counters.fromCache}`);
	console.log(`    needing the provider   ${counters.needsNetwork}`);
	console.log(
		`  regenerated              ${counters.regenerated} (${counters.lapsWritten} laps)`,
	);
	console.log(`  provider had no lap data ${counters.noLapData}`);
	console.log(`  no connected lap source  ${counters.noSource}`);
	if (options.onlyMissing) {
		console.log(`  skipped, already had laps ${counters.skippedHasLaps}`);
	}
	console.log(`  failed                   ${failures.length}`);
	for (const failure of failures.slice(0, 25)) {
		console.log(
			`    ${failure.provider} ${failure.providerActivityId} (${failure.activityId}): ${failure.error}`,
		);
	}
	if (options.reportPath) {
		await writeFile(
			options.reportPath,
			JSON.stringify({ counters, failures }, null, 2),
			"utf-8",
		);
		console.log(`report written to ${options.reportPath}`);
	}
}

run()
	.then(() => process.exit(0))
	.catch((error) => {
		console.error(error);
		process.exit(1);
	});
