import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "@repo/db";
import { Providers } from "@repo/types";
import type { ProviderManager } from "../providers/ProviderManager.js";

export const ALL_PROVIDERS = [
	Providers.COROS,
	Providers.GARMIN,
	Providers.STRAVA,
];
// Strava is opt-in (--providers COROS,GARMIN,STRAVA): its API is paywalled.
export const DEFAULT_PROVIDERS = [Providers.COROS, Providers.GARMIN];

function loadEnvFile(path: string) {
	try {
		process.loadEnvFile(path);
	} catch {
		// ignore missing files
	}
}

/** Loads .env from the current directory first, then from the repo root. */
export function loadScriptEnv() {
	loadEnvFile(resolve(process.cwd(), ".env"));
	loadEnvFile(
		resolve(dirname(fileURLToPath(import.meta.url)), "../../../../.env"),
	);
}

export function readFlagValue(args: string[], flag: string) {
	const index = args.indexOf(flag);
	if (index === -1) return undefined;
	return args[index + 1];
}

export function hasFlag(args: string[], flag: string) {
	return args.includes(flag);
}

export function requireValue(value: string | undefined, message: string) {
	if (!value) {
		throw new Error(message);
	}
	return value;
}

export function parseProviders(
	raw: string | undefined,
	fallback: Providers[] = DEFAULT_PROVIDERS,
): Providers[] {
	if (!raw) return fallback;
	const providers = raw
		.split(",")
		.map((value) => value.trim().toUpperCase())
		.filter(Boolean);
	for (const provider of providers) {
		if (!ALL_PROVIDERS.includes(provider as Providers)) {
			throw new Error(`Unknown provider in --providers: ${provider}`);
		}
	}
	return providers as Providers[];
}

export function isRateLimitError(error: unknown) {
	const message = (error as Error)?.message ?? String(error);
	const status =
		(
			error as {
				status?: number;
				statusCode?: number;
				response?: { status?: number };
			}
		)?.status ??
		(error as { statusCode?: number })?.statusCode ??
		(error as { response?: { status?: number } })?.response?.status;
	return (
		status === 429 ||
		/\b429\b/.test(message) ||
		/rate ?limit|too many requests/i.test(message)
	);
}

/**
 * Initialises and connects one provider from the environment:
 * COROS_USERNAME/COROS_PASSWORD, GARMIN_USERNAME/GARMIN_PASSWORD,
 * STRAVA_CLIENT_ID/STRAVA_CLIENT_SECRET (refresh token from
 * STRAVA_REFRESH_TOKEN or the local db profile). Returns false when the
 * credentials are missing; throws when connecting fails.
 */
export async function connectProvider(params: {
	manager: ProviderManager;
	db: Db;
	provider: Providers;
}): Promise<boolean> {
	const { manager, db, provider } = params;
	const env = process.env;

	if (provider === Providers.COROS || provider === Providers.GARMIN) {
		const username = env[`${provider}_USERNAME`];
		const password = env[`${provider}_PASSWORD`];
		if (!username || !password) {
			console.warn(
				`${provider}: skipped, set ${provider}_USERNAME and ${provider}_PASSWORD`,
			);
			return false;
		}
		manager.initializeClient({ provider });
		await manager.connect(provider, { username, password });
		return true;
	}

	const clientId = env.STRAVA_CLIENT_ID;
	const clientSecret = env.STRAVA_CLIENT_SECRET;
	if (!clientId || !clientSecret) {
		console.warn(
			"STRAVA: skipped, set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET",
		);
		return false;
	}
	const externalId = env.STRAVA_EXTERNAL_ID;
	const refreshToken =
		env.STRAVA_REFRESH_TOKEN ||
		(await db.getProfileToken(Providers.STRAVA, externalId))?.refreshToken;
	if (!refreshToken) {
		console.warn(
			"STRAVA: skipped, no refresh token in STRAVA_REFRESH_TOKEN or the local db profile",
		);
		return false;
	}
	manager.initializeClient({
		provider: Providers.STRAVA,
		options: { clientId, clientSecret },
	});
	await manager.connect(Providers.STRAVA, { refreshToken, externalId });
	return true;
}

/** True when the environment holds credentials for the provider. */
export function hasProviderCredentials(provider: Providers) {
	const env = process.env;
	if (provider === Providers.STRAVA) {
		return !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET);
	}
	return !!(env[`${provider}_USERNAME`] && env[`${provider}_PASSWORD`]);
}

/**
 * Connects every requested provider that has credentials. With dryRun nothing
 * connects and providers with credentials count as connected.
 */
export async function connectProviders(params: {
	manager: ProviderManager;
	db: Db;
	providers: Providers[];
	dryRun: boolean;
}): Promise<Set<Providers>> {
	const { manager, db, providers, dryRun } = params;
	const connected = new Set<Providers>();
	for (const provider of providers) {
		if (dryRun) {
			if (hasProviderCredentials(provider)) connected.add(provider);
			else
				console.warn(`${provider}: skipped, no credentials in the environment`);
			continue;
		}
		if (await connectProvider({ manager, db, provider })) {
			connected.add(provider);
		}
	}
	return connected;
}
