import { writeFile } from "node:fs/promises";
import { type ActivityData, CorosApi } from "@nyt87/crs-connect";
import { dayjs } from "@repo/dates";
import type {
	CacheDb,
	Db,
	IInsertActivityLapPayload,
	IInsertActivityPayload,
	IInsertGearPayload,
} from "@repo/db";
import {
	type ActivityMetadata,
	ActivitySubType,
	ActivityType,
	type DbActivityPopulated,
	FileExtensions,
	type IDbActivity,
	type IDbGearWithDistance,
	LapIdentifier,
	type LoginCredentials,
	Providers,
} from "@repo/types";
import pMap from "p-map";
import pQueue from "p-queue";
import { makeFitFileIdUnique } from "../utils/fitFileId.js";
import { type Client, generateActivityFilePath } from "./Client.js";
import { Base } from "./base.js";

type CorosActivityDetails = Omit<
	ActivityData,
	"frequencyList" | "graphList" | "gpsLightDuration" | "pauseList"
>;

function mapActivityType(sportType: number): ActivityType {
	switch (sportType) {
		case 100:
		case 101:
		case 102:
		case 103:
			return ActivityType.RUN;
		case 104:
		case 900:
			return ActivityType.HIKE;
		case 200:
		case 201:
		case 202:
		case 203:
		case 204:
		case 205:
		case 299:
			return ActivityType.BIKE;
		case 300:
		case 301:
			return ActivityType.SWIM;
		case 400:
		case 401:
			return ActivityType.CARDIO;
		case 402:
			return ActivityType.GYM;
		default:
			return ActivityType.OTHER;
	}
}

function mapActivitySubtype(
	activityType: ActivityType,
	sportType: number,
): ActivitySubType | undefined {
	if (activityType !== ActivityType.RUN) return undefined;
	return sportType === 101 ? ActivitySubType.INDOOR : ActivitySubType.EASY_RUN;
}

function mapDownloadSportType(sportType?: number): string | undefined {
	if (sportType === undefined) return undefined;
	switch (sportType) {
		case 100:
		case 101:
		case 102:
		case 103:
		case 104:
		case 200:
		case 201:
		case 202:
		case 203:
		case 204:
		case 205:
		case 299:
		case 300:
		case 301:
			return sportType.toString();
		default:
			return undefined;
	}
}

export function mapDbActivityToCorosSportType(
	activity?:
		| Pick<DbActivityPopulated, "type" | "subtype">
		| { type: string | null; subtype?: string | null }
		| null,
): string | undefined {
	if (!activity?.type) return undefined;
	switch (activity.type) {
		case ActivityType.RUN:
			return activity.subtype === ActivitySubType.INDOOR ? "101" : "100";
		case ActivityType.BIKE:
			return "200";
		case ActivityType.SWIM:
			return "300";
		case ActivityType.HIKE:
			return "104";
		case ActivityType.CARDIO:
			return "400";
		case ActivityType.GYM:
			return "402";
		default:
			return undefined;
	}
}

function buildMetadataForActivity(params: {
	type: ActivityType;
	distance: number;
	duration: number;
	averageSpeed?: number | null;
	averageHeartRate?: number | null;
	maximumHeartRate?: number | null;
}): ActivityMetadata | undefined {
	const metadata: Record<string, number> = {};
	const distance = params.distance || 0;
	const duration = params.duration || 0;
	// COROS reports run speed in seconds per km and ride speed in hundredths
	// of km/h (verified against real payloads). Local metadata uses seconds
	// per km for runs and metres per second for rides, like Garmin and Strava.
	if (params.type === ActivityType.RUN) {
		const pace =
			params.averageSpeed && params.averageSpeed > 0
				? params.averageSpeed
				: distance > 0
					? duration / (distance / 1000)
					: 0;
		if (pace > 0) metadata.averagePace = pace;
	}
	if (params.type === ActivityType.BIKE) {
		const speed =
			params.averageSpeed && params.averageSpeed > 0
				? params.averageSpeed / 100 / 3.6
				: duration > 0
					? distance / duration
					: 0;
		if (speed > 0) metadata.averageSpeed = speed;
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

// COROS reports the activity timezone as a signed offset in quarter-hour
// units (for example 36 => UTC+09:00). Fall back to UTC when it is missing.
function mapCorosTimezone(timezone?: number | null): string {
	if (
		typeof timezone !== "number" ||
		!Number.isFinite(timezone) ||
		!Number.isInteger(timezone)
	) {
		return "Etc/UTC";
	}
	const offsetMinutes = timezone * 15;
	if (Math.abs(offsetMinutes) > 14 * 60) {
		return "Etc/UTC";
	}
	const sign = offsetMinutes >= 0 ? "+" : "-";
	const absoluteMinutes = Math.abs(offsetMinutes);
	const hours = String(Math.floor(absoluteMinutes / 60)).padStart(2, "0");
	const minutes = String(absoluteMinutes % 60).padStart(2, "0");
	return `UTC${sign}${hours}:${minutes}`;
}

// The crs-connect downloadFile helper resolves before the stream has been
// written to disk; callers here read or move the file right away, so the
// whole body is fetched and written before resolving.
async function downloadFileToPath(fileUrl: string, filePath: string) {
	const response = await fetch(fileUrl);
	if (!response.ok) {
		throw new Error(
			`Error downloading activity file (${response.status} ${response.statusText})`,
		);
	}
	const bytes = Buffer.from(await response.arrayBuffer());
	if (bytes.byteLength === 0) {
		throw new Error("Error downloading activity file (empty response)");
	}
	await writeFile(filePath, makeFitFileIdUnique(bytes));
}

// COROS returns several lap lists per activity. Type 10 holds the workout
// structure (warm-up, work, rest, cool-down segments and lap-button laps),
// type 2 the automatic 1 km splits, type -1 the activity total. Lap items
// carry centimetres and centiseconds.
const COROS_LAP_LIST_WORKOUT = 10;
const COROS_LAP_LIST_AUTO = 2;
const COROS_LAP_MODE_WORK = 2;
const COROS_LAP_MODE_REST = 3;
const COROS_LAP_MODE_WARM_UP = 4;

type CorosLapItem =
	CorosActivityDetails["lapList"][number]["lapItemList"][number] & {
		time?: number;
	};

function pickLapList(activity: CorosActivityDetails) {
	const lists = activity.lapList ?? [];
	return (
		lists.find(
			(list) =>
				list.type === COROS_LAP_LIST_WORKOUT && list.lapItemList.length > 0,
		) ??
		lists.find(
			(list) =>
				list.type === COROS_LAP_LIST_AUTO && list.lapItemList.length > 0,
		)
	);
}

function mapLapIdentifier(
	mode: number | undefined,
	isIntervalWorkout: boolean,
) {
	switch (mode) {
		case COROS_LAP_MODE_WARM_UP:
			return LapIdentifier.WARM_UP;
		case COROS_LAP_MODE_REST:
			return LapIdentifier.REST;
		case COROS_LAP_MODE_WORK:
			// Work segments only read as "speed" when the workout alternates
			// them with rests; a plain run's laps are just runs.
			return isIntervalWorkout ? LapIdentifier.SPEED : LapIdentifier.RUN;
		default:
			return LapIdentifier.RUN;
	}
}

export function mapLaps(
	activity: CorosActivityDetails,
): IInsertActivityLapPayload[] {
	const list = pickLapList(activity);
	if (!list) return [];
	const items = list.lapItemList as CorosLapItem[];
	const isIntervalWorkout = items.some(
		(item) => item.mode === COROS_LAP_MODE_REST,
	);
	return items.map((item, index) => {
		const elapsedCentiseconds = item.time ?? 0;
		const pauseCentiseconds = item.pauseTime ?? 0;
		return {
			lapNumber: item.lapIndex || index + 1,
			identifier: mapLapIdentifier(item.mode, isIntervalWorkout),
			distance: Math.round((item.distance ?? 0) / 100),
			elapsedTime: Math.round(elapsedCentiseconds / 100),
			movingTime: Math.round(
				Math.max(0, elapsedCentiseconds - pauseCentiseconds) / 100,
			),
			averageHeartRate: item.avgHr > 0 ? item.avgHr : undefined,
			maximumHeartRate: item.maxHr > 0 ? item.maxHr : undefined,
		};
	});
}

function mapActivity(activity: CorosActivityDetails, id: string): IDbActivity {
	const type = mapActivityType(activity.summary.sportType);
	const subtype = mapActivitySubtype(type, activity.summary.sportType);
	const distance = Math.round((activity.summary.distance ?? 0) / 100);
	const duration = Math.round((activity.summary.workoutTime ?? 0) / 100);
	return {
		id,
		timestamp: new Date(
			Math.floor(activity.summary.startTimestamp / 100) * 1000,
		).getTime(),
		timezone: mapCorosTimezone(activity.summary.timezone),
		name: activity.summary.name || "",
		distance,
		duration,
		manufacturer: activity.deviceList[0]?.name || "",
		locationName: "",
		locationCountry: "",
		startLatitude:
			(activity.lapList[0]?.lapItemList[0]?.startGpsLat || 0) / 10000000,
		startLongitude:
			(activity.lapList[0]?.lapItemList[0]?.startGpsLon || 0) / 10000000,
		isEvent: 0,
		metadata: buildMetadataForActivity({
			type,
			distance,
			duration,
			averageSpeed: activity.summary.avgMoveSpeed ?? activity.summary.avgSpeed,
			averageHeartRate: activity.summary.avgHr,
			maximumHeartRate: activity.summary.maxHr,
		}),
		type,
		subtype,
	};
}

export class CorosClient extends Base implements Client {
	private readonly _provider = Providers.COROS;

	private _client: CorosApi;

	private _signedIn = false;

	private _userId = "";

	private _credentials?: LoginCredentials;

	private _lastTokenRefreshed: Date | undefined;

	private _refreshSessionPromise?: Promise<void>;

	public static PROVIDER = Providers.COROS;

	public static EXTENSION = FileExtensions.FIT;

	private _queue = new pQueue({ concurrency: 3 });

	constructor(db: Db, cache: CacheDb) {
		super(db, cache);
		this._client = new CorosApi({
			email: "",
			password: "",
		});
		this._signedIn = false;
	}

	async connect({ username, password }: LoginCredentials) {
		this._credentials = { username, password };
		try {
			const result = await this._client.login(username, password);
			this._userId = result.userId;
			this._lastTokenRefreshed = new Date();
			this._signedIn = true;
			console.log(`${CorosClient.PROVIDER}: client connected`);
		} catch (error) {
			this._signedIn = false;
			console.error(error);
			throw error;
		}
	}

	private _isInvalidTokenError(error: unknown) {
		if (!error || typeof error !== "object") return false;
		const typedError = error as {
			status?: number;
			statusCode?: number;
			message?: string;
			response?: {
				status?: number;
				data?: unknown;
			};
			data?: unknown;
		};
		const status =
			typedError.response?.status ?? typedError.status ?? typedError.statusCode;
		if (status === 401) return true;
		const messageParts = [
			typedError.message,
			typeof typedError.response?.data === "string"
				? typedError.response.data
				: undefined,
			typeof typedError.data === "string" ? typedError.data : undefined,
		].filter((value): value is string => Boolean(value));
		if (messageParts.length === 0) return false;
		return messageParts.some((message) =>
			/access token is invalid|invalid token|unauthorized|token expired|code:\s*1019/i.test(
				message,
			),
		);
	}

	private async _refreshSession() {
		if (!this._credentials) {
			throw new Error(
				"COROS credentials are not available for session refresh",
			);
		}
		if (
			!this._refreshSessionPromise &&
			this._credentials?.username &&
			this._credentials?.password
		) {
			this._refreshSessionPromise = (async () => {
				this._signedIn = false;
				const result = await this._client.login(
					this._credentials?.username,
					this._credentials?.password,
				);
				this._userId = result.userId;
				this._lastTokenRefreshed = new Date();
				this._signedIn = true;
				console.warn(
					`${CorosClient.PROVIDER}: session refreshed after auth failure`,
				);
			})().finally(() => {
				this._refreshSessionPromise = undefined;
			});
		}
		return this._refreshSessionPromise;
	}

	private async _withSessionRetry<T>(
		operation: string,
		run: () => Promise<T>,
		hasRetried = false,
	): Promise<T> {
		try {
			return await run();
		} catch (error) {
			if (hasRetried || !this._isInvalidTokenError(error)) {
				throw error;
			}
			console.warn(
				`${CorosClient.PROVIDER}: auth failed during ${operation}, refreshing session`,
			);
			await this._refreshSession();
			return this._withSessionRetry(operation, run, true);
		}
	}

	private _fetchActivities({
		page,
		size,
		from,
		to,
	}: {
		page: number;
		size: number;
		from?: Date;
		to?: Date;
	}) {
		console.debug(
			`${CorosClient.PROVIDER}: fetching activities ${page} ${size} ${from} ${to}`,
		);

		return this._withSessionRetry("getActivitiesList", () =>
			this._client.getActivitiesList({
				page,
				size,
				from,
				to,
			}),
		);
	}

	private async fetchActivities({
		activitiesToFetch = 2,
		from,
		to,
	}: {
		activitiesToFetch?: number;
		from?: Date;
		to?: Date;
	}) {
		let keepFetching = true;
		// coros starts on page 1
		let page = 1;
		const data: Awaited<
			ReturnType<typeof this._client.getActivitiesList>
		>["dataList"] = [];

		do {
			const activities = await this._fetchActivities({
				page,
				size: activitiesToFetch,
				from,
				to,
			});
			if (activities?.dataList) {
				data.push(...activities.dataList);
				console.debug(CorosClient.PROVIDER, {
					count: activities.count,
					pageNumber: activities.pageNumber,
					totalPage: activities.totalPage,
				});
				keepFetching =
					activities.totalPage !== undefined &&
					activities.pageNumber !== undefined
						? activities.pageNumber < activities.totalPage
						: activities.dataList.length === activitiesToFetch;
				page += 1;
			} else {
				keepFetching = false;
			}
		} while (keepFetching);
		return data;
	}

	private getActivities(lastDate?: number) {
		// COROS filters by day precision, so re-fetch the whole day and let
		// provider-id dedupe handle already-known activities from earlier that day.
		const from = lastDate ? dayjs(lastDate).startOf("day").toDate() : undefined;
		return this.fetchActivities({
			// if we have a from point, check few by few,
			// and if there is no from then we want to fetch all
			activitiesToFetch: from ? 5 : 100,
			from,
		});
	}

	async getActivity(
		id: string,
		options?: { force?: boolean; sportType?: string | number },
	) {
		if (!options?.force) {
			const cacheValue = await this._cache.get<CorosActivityDetails>(
				this._provider,
				"activity",
				id,
			);
			if (cacheValue) return cacheValue;
		}
		const { frequencyList, graphList, gpsLightDuration, pauseList, ...data } =
			await this._withSessionRetry("getActivityDetails", () =>
				this._client.getActivityDetails(
					id,
					options?.sportType ? options.sportType.toString() : undefined,
				),
			);
		if (data) {
			this._cache.set<CorosActivityDetails>(
				this._provider,
				"activity",
				id,
				data,
			);
		}
		return data;
	}

	public syncActivity(
		activityId: string,
		sportType?: string | number,
		options?: { force?: boolean },
	): Promise<IInsertActivityPayload> {
		return this.getActivity(activityId, {
			sportType,
			force: options?.force,
		}).then((activity) => {
			const data = mapActivity(activity, activityId);
			const laps = mapLaps(activity);
			return {
				activity: {
					data,
					providerActivity: {
						id: activityId,
						provider: CorosClient.PROVIDER,
						original: data.manufacturer.toLowerCase().includes("coros"),
						timestamp: data.timestamp,
						// at the moment it does not store all the raw data as it includes a lot of data
						data: "{}", // JSON.stringify(activity),
					},
				},
				// Only replace stored laps when COROS actually has lap data.
				...(laps.length > 0 ? { laps } : {}),
			};
		});
	}

	async sync({
		lastTimestamp,
	}: {
		lastTimestamp?: number;
	}): Promise<IInsertActivityPayload[]> {
		const newActivities = await this.getActivities(lastTimestamp);
		console.log(
			`${CorosClient.PROVIDER}: ${newActivities.length} new activities from ${lastTimestamp || "now"}`,
		);
		if (newActivities.length === 0) {
			return [];
		}
		// One failed fetch fails the batch: the next sync starts after the newest
		// stored activity, so a skipped one would never be fetched again.
		const results = await pMap(newActivities, async (activity) =>
			this._queue.add(() =>
				this.syncActivity(activity.labelId, activity.sportType),
			),
		);
		return results.filter((value) => !!value) as IInsertActivityPayload[];
	}

	async syncGears(): Promise<IInsertGearPayload[]> {
		throw new Error("Not supported");
	}

	async deleteGear(
		_providerGearId: string,
		_gear: IDbGearWithDistance,
	): Promise<void> {
		throw new Error("Coros does not support remote gear deletion");
	}

	async linkActivityGear(activityId: string, gearId: string) {
		throw new Error("Not supported");
	}

	async unlinkActivityGear(activityId: string, gearId: string) {
		throw new Error("Not supported");
	}

	async createManualActivity(): Promise<string> {
		throw new Error("Not supported");
	}

	async downloadActivity(
		activityId: string,
		downloadPath: string,
	): Promise<void> {
		const dbActivity =
			await this._db.getActivityByProviderActivityId(activityId);
		const sportTypeFromDb = mapDbActivityToCorosSportType(dbActivity ?? null);
		const activity = await this.getActivity(activityId, {
			sportType: sportTypeFromDb,
		});
		const sportType =
			sportTypeFromDb ?? mapDownloadSportType(activity.summary.sportType);
		return this._withSessionRetry("getActivityDownloadFile", () =>
			this._client.getActivityDownloadFile({
				activityId,
				fileType: CorosClient.EXTENSION,
				sportType,
			}),
		).then((fileUrl) => {
			const filePath = this.generateActivityFilePath(downloadPath, activityId);
			return downloadFileToPath(fileUrl, filePath);
		});
	}

	async uploadActivity(filePath: string): Promise<string> {
		if (!this._userId) {
			const user = await this._withSessionRetry("getAccount", () =>
				this._client.getAccount(),
			);
			this._userId = user.userId;
		}
		return this._withSessionRetry("uploadActivityFile", () =>
			this._client.uploadActivityFile(filePath, this._userId),
		).then((response) => response.data.id);
	}

	generateActivityFilePath(downloadPath: string, activityId: string) {
		return generateActivityFilePath(
			downloadPath,
			CorosClient.PROVIDER,
			activityId,
			CorosClient.EXTENSION,
		);
	}

	async gearStatusUpdate(_params: {
		profileId: string;
		providerUuid: string;
		status: "active" | "retired";
		dateEnd?: Date;
	}) {
		throw new Error("Not supported");
	}

	async updateActivityNotes(_activityId: string, _notes?: string | null) {
		// TODO implement when @nyt87/crs-connect supports it
		return;
	}

	async updateActivityName(activityId: string, name?: string | null) {
		await this._withSessionRetry("updateActivityName", () =>
			this._client.updateActivityName({
				labelId: activityId,
				name: name ?? "",
			}),
		);
	}
}
