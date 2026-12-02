import "dotenv/config";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	ActivitySubType,
	ActivityType,
	GearType,
	LapIdentifier,
	Providers,
} from "@repo/types";
import { sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
	vi,
} from "vitest";
import { createDbClient } from "./client";
import { Db } from "./db";
import { migrateDb } from "./migrations";
import { clearData, importData } from "./tests/utils";
import type { IInsertActivityPayload } from "./types";

describe("db", () => {
	let testDbDir: string | null = null;
	let client!: ReturnType<typeof createDbClient>;
	let db!: Db;

	let activityId = "";
	let gearId = "";

	beforeAll(async () => {
		let testDbUrl = process.env.LOCAL_TEST_DB;
		if (!testDbUrl) {
			testDbDir = await mkdtemp(join(tmpdir(), "hub-core-test-db-"));
			testDbUrl = `file:${join(testDbDir, "test.sqlite")}`;
		}
		client = createDbClient({
			url: testDbUrl,
			logger: false,
		});
		db = new Db(client);

		await migrateDb(client).catch(console.error);
		console.log("migrated db");
		await clearData(client);
		console.log("cleared db");
		await importData(client);
		console.log("imported data");

		const activities = await db.getActivities({ limit: 1 });
		expect(activities.data.length).eq(1);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		activityId = activities.data[0]!.id;
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		gearId = activities.data[0]!.gears[0]!.id;
	});

	afterAll(async () => {
		if (!process.env.LOCAL_TEST_DB && testDbDir) {
			await rm(testDbDir, { recursive: true, force: true });
		}
	});

	beforeEach(() => {
		// tell vitest we use mocked time
		vi.useFakeTimers();
	});

	afterEach(() => {
		// restoring date after each test run
		vi.useRealTimers();
	});

	test("should get all accumulated data", async () => {
		const date = new Date(2024, 11, 15, 0);
		vi.setSystemTime(date);

		const result = await db.getActivitiesOverview();
		expect(result.length).eq(12);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.distance).eq(22388);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.distance).eq(1514);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[5]!.distance).eq(8181);

		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.month).eq("2024 11");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.month).eq("2024 10");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[5]!.month).eq("2024 07");

		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.count).eq(2);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.count).eq(1);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[5]!.count).eq(1);
	});

	test("should get limited accumulated data", async () => {
		const date = new Date(2024, 11, 15);
		vi.setSystemTime(date);

		const result = await db.getActivitiesOverview(4);
		expect(result.length).eq(4);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.distance).eq(22388);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.distance).eq(1514);

		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.month).eq("2024 11");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.month).eq("2024 10");

		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.count).eq(2);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[2]!.count).eq(1);
	});

	test("should get weekly overview data", async () => {
		const date = new Date(2024, 11, 15);
		vi.setSystemTime(date);

		const result = await db.getWeeklyActivitiesOverview();
		expect(result.length).eq(4);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[0]!.weekStart).eq("2024-12-09");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result[1]!.weekStart).eq("2024-12-02");
		// ensure numeric values
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(typeof result[0]!.distance).eq("number");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(typeof result[0]!.duration).eq("number");
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(typeof result[0]!.activeDays).eq("number");
	});

	test("should bucket weekly overview by activity local timezone", async () => {
		const isolatedDbDir = await mkdtemp(join(tmpdir(), "hub-core-weekly-db-"));
		const isolatedDbUrl = `file:${join(isolatedDbDir, "test.sqlite")}`;
		const isolatedClient = createDbClient({
			url: isolatedDbUrl,
			logger: false,
		});
		const isolatedDb = new Db(isolatedClient);

		try {
			await migrateDb(isolatedClient);

			await isolatedDb.insertActivity({
				activity: {
					data: {
						name: "Monday Morning China Run",
						timestamp: new Date("2026-05-25T22:10:00.000Z").getTime(),
						timezone: "Asia/Shanghai",
						distance: 10010,
						duration: 3029,
						manufacturer: "manual",
						device: "manual",
						locationName: "Chaoyang",
						locationCountry: "China",
						type: ActivityType.RUN,
						subtype: ActivitySubType.EASY_RUN,
						notes: "",
						insight: "",
						description: "",
						metadata: "{}",
						isEvent: 0,
						startLatitude: 0,
						startLongitude: 0,
					},
				},
			});

			await isolatedDb.insertActivity({
				activity: {
					data: {
						name: "Sunday Morning China Run",
						timestamp: new Date("2026-05-23T22:09:00.000Z").getTime(),
						timezone: "Asia/Shanghai",
						distance: 10710,
						duration: 3235,
						manufacturer: "manual",
						device: "manual",
						locationName: "Chaoyang",
						locationCountry: "China",
						type: ActivityType.RUN,
						subtype: ActivitySubType.EASY_RUN,
						notes: "",
						insight: "",
						description: "",
						metadata: "{}",
						isEvent: 0,
						startLatitude: 0,
						startLongitude: 0,
					},
				},
			});

			vi.setSystemTime(new Date("2026-05-27T12:00:00.000Z"));

			const result = await isolatedDb.getWeeklyActivitiesOverview({
				limit: 2,
			});
			const currentWeek = result.find(
				(entry) => entry.weekStart === "2026-05-25",
			);
			const previousWeek = result.find(
				(entry) => entry.weekStart === "2026-05-18",
			);

			expect(currentWeek).toBeDefined();
			expect(currentWeek?.distance).eq(10010);
			expect(currentWeek?.duration).eq(3029);
			expect(currentWeek?.activeDays).eq(1);

			expect(previousWeek).toBeDefined();
			expect(previousWeek?.distance).eq(10710);
			expect(previousWeek?.duration).eq(3235);
			expect(previousWeek?.activeDays).eq(1);
		} finally {
			await rm(isolatedDbDir, { recursive: true, force: true });
		}
	});

	test("should anchor weekly overview to the selected target week", async () => {
		const date = new Date("2024-12-15T12:00:00.000Z");
		vi.setSystemTime(date);

		const result = await db.getWeeklyActivitiesOverview({
			limit: 2,
			targetWeekStart: "2024-12-02",
		});

		expect(result.length).eq(2);
		expect(result[0]?.weekStart).eq("2024-12-02");
		expect(result[1]?.weekStart).eq("2024-11-25");
	});

	test("should include sunday workouts in the anchored target week", async () => {
		const isolatedDbDir = await mkdtemp(
			join(tmpdir(), "hub-core-week-end-db-"),
		);
		const isolatedDbUrl = `file:${join(isolatedDbDir, "test.sqlite")}`;
		const isolatedClient = createDbClient({
			url: isolatedDbUrl,
			logger: false,
		});
		const isolatedDb = new Db(isolatedClient);

		try {
			await migrateDb(isolatedClient);

			await isolatedDb.insertActivity({
				activity: {
					data: {
						name: "Sunday Evening Seoul Run",
						timestamp: new Date("2026-06-07T09:00:00.000Z").getTime(),
						timezone: "Asia/Seoul",
						distance: 8170,
						duration: 2442,
						manufacturer: "manual",
						device: "manual",
						locationName: "Seoul",
						locationCountry: "South Korea",
						type: ActivityType.RUN,
						subtype: ActivitySubType.EASY_RUN,
						notes: "",
						insight: "",
						description: "",
						metadata: "{}",
						isEvent: 0,
						startLatitude: 0,
						startLongitude: 0,
					},
				},
			});

			const result = await isolatedDb.getWeeklyActivitiesOverview({
				limit: 1,
				targetWeekStart: "2026-06-01",
			});

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				weekStart: "2026-06-01",
				distance: 8170,
				duration: 2442,
				activeDays: 1,
			});
		} finally {
			await rm(isolatedDbDir, { recursive: true, force: true });
		}
	});

	test("should get daily overview data for range", async () => {
		const result = await db.getDailyActivitiesOverview({
			startDate: "2024-11-01",
			endDate: "2024-11-07",
		});

		expect(result.length).eq(7);
		const dayOne = result[0];
		const daySix = result[5];
		expect(dayOne?.date).eq("2024-11-01");
		expect(dayOne?.distance).eq(11694);
		expect(dayOne?.duration).eq(3062);
		expect(dayOne?.count).eq(1);
		expect(daySix?.date).eq("2024-11-06");
		expect(daySix?.distance).eq(10694);
		expect(daySix?.duration).eq(3061);
	});

	test("should bucket daily overview by activity local timezone", async () => {
		const isolatedDbDir = await mkdtemp(join(tmpdir(), "hub-core-daily-db-"));
		const isolatedDbUrl = `file:${join(isolatedDbDir, "test.sqlite")}`;
		const isolatedClient = createDbClient({
			url: isolatedDbUrl,
			logger: false,
		});
		const isolatedDb = new Db(isolatedClient);

		try {
			await migrateDb(isolatedClient);

			await isolatedDb.insertActivity({
				activity: {
					data: {
						name: "Beijing Midnight Run",
						timestamp: new Date("2026-05-25T16:10:00.000Z").getTime(),
						timezone: "Asia/Shanghai",
						distance: 10010,
						duration: 3029,
						manufacturer: "manual",
						device: "manual",
						locationName: "Chaoyang",
						locationCountry: "China",
						type: ActivityType.RUN,
						subtype: ActivitySubType.EASY_RUN,
						notes: "",
						insight: "",
						description: "",
						metadata: "{}",
						isEvent: 0,
						startLatitude: 0,
						startLongitude: 0,
					},
				},
			});

			const result = await isolatedDb.getDailyActivitiesOverview({
				startDate: "2026-05-23",
				endDate: "2026-05-26",
			});

			expect(result).toHaveLength(4);
			expect(result[0]).toMatchObject({
				date: "2026-05-23",
				distance: 0,
				duration: 0,
				count: 0,
			});
			expect(result[3]).toMatchObject({
				date: "2026-05-26",
				distance: 10010,
				duration: 3029,
				count: 1,
			});
		} finally {
			await rm(isolatedDbDir, { recursive: true, force: true });
		}
	});

	test("should get activities with limit", async () => {
		const limit = 2;
		const result = await db.getActivities({ limit });
		if (result.data.length >= limit) {
			expect(result.data.length).eq(limit);
			expect(result.cursor).not.eq("");
		} else {
			expect(result.data.length).eq(result.count);
		}
	});

	test("should get all activities", async () => {
		const result = await db.getActivities({});
		expect(result.data.length).eq(result.count);
		expect(result.cursor).eq("");
	});

	test("should get running activities without attached gear", async () => {
		const baseActivity = {
			name: "No Gear Activity",
			timezone: "Asia/Seoul",
			distance: 5000,
			duration: 1800,
			manufacturer: "manual",
			device: "manual",
			locationName: "",
			locationCountry: "",
			startLatitude: 0,
			startLongitude: 0,
			notes: "",
			metadata: {},
			isEvent: 0 as const,
		};

		await db.insertActivity({
			activity: {
				data: {
					...baseActivity,
					timestamp: Date.now(),
					type: ActivityType.RUN,
					subtype: ActivitySubType.EASY_RUN,
				},
			},
		});
		await db.insertActivity({
			activity: {
				data: {
					...baseActivity,
					name: "Bike No Gear Activity",
					timestamp: Date.now() + 1,
					type: ActivityType.BIKE,
				},
			},
		});

		const result = await db.getActivities({
			withoutGear: 1,
		});

		expect(result.data.length).toBeGreaterThan(0);
		expect(
			result.data.every((activity) => activity.type === ActivityType.RUN),
		).toBe(true);
		expect(result.data.every((activity) => activity.gears.length === 0)).toBe(
			true,
		);
		expect(
			result.data.some((activity) => activity.name === "No Gear Activity"),
		).toBe(true);
		expect(
			result.data.some((activity) => activity.name === "Bike No Gear Activity"),
		).toBe(false);
	});

	test("should get one activity", async () => {
		const result = await db.getActivity(activityId);
		expect(result?.id).eq(activityId);
		expect(result?.laps).toEqual([]);
	});

	test("should persist and read activity laps", async () => {
		const createdActivityId = await db.insertActivity({
			activity: {
				data: {
					name: "Lap Session",
					timestamp: Date.now() + 10,
					timezone: "Asia/Seoul",
					distance: 10000,
					duration: 2400,
					manufacturer: "COROS",
					device: "COROS PACE 2",
					locationName: "",
					locationCountry: "",
					type: ActivityType.RUN,
					subtype: ActivitySubType.EASY_RUN,
					notes: "",
					insight: "",
					description: "",
					metadata: {},
					isEvent: 0,
					startLatitude: 0,
					startLongitude: 0,
				},
				providerActivity: {
					id: "strava-lap-session",
					provider: Providers.STRAVA,
					original: false,
					timestamp: Date.now() + 10,
					data: "{}",
				},
			},
			laps: [
				{
					lapNumber: 1,
					identifier: LapIdentifier.WARM_UP,
					distance: 2000,
					elapsedTime: 620,
					movingTime: 610,
					averageHeartRate: 128.5,
					maximumHeartRate: 141,
				},
				{
					lapNumber: 2,
					identifier: LapIdentifier.RUN,
					distance: 8000,
					elapsedTime: 1780,
					movingTime: 1770,
					averageHeartRate: 146.2,
					maximumHeartRate: 163,
				},
			],
		});

		const result = await db.getActivity(createdActivityId as string);
		expect(result?.laps).toHaveLength(2);
		expect(result?.laps[0]).toMatchObject({
			lapNumber: 1,
			identifier: LapIdentifier.WARM_UP,
			distance: 2000,
			elapsedTime: 620,
			movingTime: 610,
			averageHeartRate: 128.5,
			maximumHeartRate: 141,
		});
		expect(result?.laps[1]?.identifier).toBe(LapIdentifier.RUN);
	});

	test("should list provider activities that are missing laps", async () => {
		const missingLapsActivityId = await db.insertActivity({
			activity: {
				data: {
					name: "Missing Laps Session",
					timestamp: Date.now() + 20,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "STRAVA",
					device: "manual",
					locationName: "",
					locationCountry: "",
					type: ActivityType.RUN,
					subtype: ActivitySubType.EASY_RUN,
					notes: "",
					insight: "",
					description: "",
					metadata: {},
					isEvent: 0,
					startLatitude: 0,
					startLongitude: 0,
				},
				providerActivity: {
					id: "strava-missing-laps",
					provider: Providers.STRAVA,
					original: false,
					timestamp: Date.now() + 20,
					data: "{}",
				},
			},
		});

		await db.insertActivity({
			activity: {
				data: {
					name: "Has Laps Session",
					timestamp: Date.now() + 21,
					timezone: "Asia/Seoul",
					distance: 6000,
					duration: 1800,
					manufacturer: "STRAVA",
					device: "manual",
					locationName: "",
					locationCountry: "",
					type: ActivityType.RUN,
					subtype: ActivitySubType.EASY_RUN,
					notes: "",
					insight: "",
					description: "",
					metadata: {},
					isEvent: 0,
					startLatitude: 0,
					startLongitude: 0,
				},
				providerActivity: {
					id: "strava-has-laps",
					provider: Providers.STRAVA,
					original: false,
					timestamp: Date.now() + 21,
					data: "{}",
				},
			},
			laps: [
				{
					lapNumber: 1,
					identifier: LapIdentifier.RUN,
					distance: 6000,
					elapsedTime: 1800,
					movingTime: 1790,
					averageHeartRate: 144,
					maximumHeartRate: 160,
				},
			],
		});

		const result = await db.getProviderActivitiesWithoutLaps(Providers.STRAVA);
		expect(result).toEqual([
			{
				activityId: missingLapsActivityId,
				providerActivityId: "strava-missing-laps",
			},
		]);
	});

	test("should edit a stored lap identifier", async () => {
		const createdActivityId = await db.insertActivity({
			activity: {
				data: {
					name: "Editable Lap Session",
					timestamp: Date.now() + 11,
					timezone: "Asia/Seoul",
					distance: 4000,
					duration: 1200,
					manufacturer: "COROS",
					device: "COROS PACE 2",
					locationName: "",
					locationCountry: "",
					type: ActivityType.RUN,
					subtype: ActivitySubType.EASY_RUN,
					notes: "",
					insight: "",
					description: "",
					metadata: {},
					isEvent: 0,
					startLatitude: 0,
					startLongitude: 0,
				},
			},
			laps: [
				{
					lapNumber: 1,
					identifier: LapIdentifier.WARM_UP,
					distance: 4000,
					elapsedTime: 1200,
					movingTime: 1190,
				},
			],
		});

		const before = await db.getActivity(createdActivityId as string);
		const lapId = before?.laps[0]?.id;
		expect(lapId).toBeTruthy();
		if (!lapId) {
			throw new Error("Expected lap id");
		}

		const updatedLap = await db.editActivityLap(lapId, {
			identifier: LapIdentifier.SPEED,
		});
		expect(updatedLap.identifier).toBe(LapIdentifier.SPEED);
		expect(updatedLap.id).toBe(lapId);

		const after = await db.getActivity(createdActivityId as string);
		expect(after?.laps[0]?.identifier).toBe(LapIdentifier.SPEED);
	});

	test("keeps existing laps on re-sync and replaces them only when asked", async () => {
		const providerActivityId = "strava-lap-refresh";
		const timestamp = Date.now() + 20;
		const activity: IInsertActivityPayload["activity"] = {
			data: {
				name: "Lap Refresh",
				timestamp,
				timezone: "Asia/Seoul",
				distance: 5000,
				duration: 1500,
				manufacturer: "COROS",
				device: "COROS PACE 2",
				locationName: "",
				locationCountry: "",
				type: ActivityType.RUN,
				subtype: ActivitySubType.EASY_RUN,
				notes: "",
				insight: "",
				description: "",
				metadata: {},
				isEvent: 0,
				startLatitude: 0,
				startLongitude: 0,
			},
			providerActivity: {
				id: providerActivityId,
				provider: Providers.STRAVA,
				original: false,
				timestamp,
				data: "{}",
			},
		};
		const refreshedLaps = [
			{
				lapNumber: 1,
				identifier: LapIdentifier.SPEED,
				distance: 2000,
				elapsedTime: 540,
				movingTime: 535,
			},
			{
				lapNumber: 2,
				identifier: LapIdentifier.REST,
				distance: 3000,
				elapsedTime: 960,
				movingTime: 950,
			},
		];
		const firstActivityId = await db.insertActivity({
			activity,
			laps: [
				{
					lapNumber: 1,
					identifier: LapIdentifier.WARM_UP,
					distance: 1000,
					elapsedTime: 300,
					movingTime: 295,
				},
			],
		});

		// A plain re-sync keeps the stored laps (and any edits to them).
		const secondActivityId = await db.insertActivity({
			activity,
			laps: refreshedLaps,
		});
		expect(secondActivityId).toBe(firstActivityId);
		const kept = await db.getActivity(firstActivityId as string);
		expect(kept?.laps.map((lap) => lap.identifier)).toEqual([
			LapIdentifier.WARM_UP,
		]);

		await db.insertActivity({
			activity,
			laps: refreshedLaps,
			replaceLaps: true,
		});
		const result = await db.getActivity(firstActivityId as string);
		expect(result?.laps.map((lap) => lap.identifier)).toEqual([
			LapIdentifier.SPEED,
			LapIdentifier.REST,
		]);
	});

	test("should get gears with distance", async () => {
		const result = await db.getGears({});
		expect(result.count).to.eq(3);
		expect(result.data.length).to.eq(3);

		// validate distance
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result.data[0]!.distance).to.eq(13208);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result.data[1]!.distance).to.eq(23902);
		// biome-ignore lint/style/noNonNullAssertion: <explanation>
		expect(result.data[2]!.distance).to.eq(8181);
	});

	test("should get all gear connections", async () => {
		const connections = await db.getGearConnections(gearId);
		expect(connections.length).eq(1);
	});

	test("should get all gear linked to an activity", async () => {
		const result = await db.getActivityProvider(activityId, Providers.GARMIN);
		expect(result.length).eq(1);
	});

	test("should allow relinking a provider activity after the previous activity is soft-deleted", async () => {
		const provider = await db.getActivityProvider(activityId, Providers.GARMIN);
		const providerActivityId = provider[0]?.activityId;
		expect(providerActivityId).toBeTruthy();
		if (!providerActivityId) {
			throw new Error("Expected seeded provider activity");
		}

		await db.deleteActivity(activityId);

		const created = await db.createActivity({
			name: "Relink target",
			type: ActivityType.GYM,
			timestamp: new Date("2026-05-15T09:00:00.000Z").toISOString(),
			timezone: "Asia/Seoul",
			durationSeconds: 1800,
		});

		await expect(
			db.linkActivityConnection(created.id, providerActivityId),
		).resolves.toBeUndefined();

		const linkedActivity =
			await db.getActivityByProviderActivityId(providerActivityId);
		expect(linkedActivity?.id).toBe(created.id);
	});

	test("should page through activities that share a timestamp without skipping", async () => {
		const timestamp = new Date("2026-03-03T03:00:00.000Z").getTime();
		const created: string[] = [];
		for (let index = 0; index < 5; index += 1) {
			const id = uuidv7();
			created.push(id);
			await client.run(
				sql`INSERT INTO activities (id, name, timestamp, timezone, type, updated_at) VALUES (${id}, ${`Cursor test ${index}`}, ${timestamp}, 'Asia/Seoul', 'other', ${new Date().toISOString()})`,
			);
		}

		const seen = new Set<string>();
		let cursor: string | undefined;
		let pages = 0;
		do {
			const page = await db.getActivities({
				limit: 2,
				cursor,
				search: "Cursor test",
			});
			for (const activity of page.data) seen.add(activity.id);
			cursor = page.cursor || undefined;
			pages += 1;
		} while (cursor && pages < 10);

		expect(seen.size).eq(5);
		expect(created.every((id) => seen.has(id))).toBe(true);
		expect(pages).eq(3);
	});

	test("should bucket the monthly overview by activity timezone", async () => {
		const month = (rows: { month: string; count: number }[], key: string) =>
			rows.find((row) => row.month === key)?.count ?? 0;
		const before = await db.getActivitiesOverview(12);
		// 22:00 UTC on April 30 is already May 1 in Seoul.
		await db.createActivity({
			name: "Month boundary run",
			type: ActivityType.OTHER,
			timestamp: "2026-04-30T22:00:00.000Z",
			timezone: "Asia/Seoul",
			durationSeconds: 1800,
			distanceMeters: 5000,
		});
		const after = await db.getActivitiesOverview(12);
		expect(month(after, "2026 05")).eq(month(before, "2026 05") + 1);
		expect(month(after, "2026 04")).eq(month(before, "2026 04"));
	});

	test("should retire laps with the activity and hide it from provider lookups", async () => {
		const providerActivityId = `laps-delete-${uuidv7()}`;
		const insertedId = await db.insertActivity({
			activity: {
				data: {
					name: "Lap delete",
					timestamp: Date.now(),
					timezone: "Asia/Seoul",
					distance: 2000,
					duration: 600,
					manufacturer: "test",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0,
				},
				providerActivity: {
					id: providerActivityId,
					provider: Providers.COROS,
					original: true,
					timestamp: Date.now(),
					data: "{}",
				},
			},
			laps: [
				{
					lapNumber: 1,
					identifier: LapIdentifier.RUN,
					distance: 1000,
					elapsedTime: 300,
					movingTime: 300,
				},
			],
		});
		expect(insertedId).toBeTruthy();
		if (!insertedId) throw new Error("expected inserted activity id");

		expect((await db.getActivity(insertedId))?.laps).toHaveLength(1);
		await db.deleteActivity(insertedId);

		const activeLaps = await client.all<{ count: number }>(
			sql`SELECT COUNT(*) AS count FROM activity_laps WHERE activity_id = ${insertedId} AND deleted_at IS NULL`,
		);
		expect(Number(activeLaps[0]?.count ?? 0)).eq(0);
		expect(
			await db.getActivityByProviderActivityId(providerActivityId),
		).toBeUndefined();
	});

	test("should not revive a deleted activity when another provider imports it", async () => {
		const timestamp = Date.now() + 40;
		const payload = (providerId: string, provider: Providers) => ({
			activity: {
				data: {
					name: "Deleted run",
					timestamp,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "test",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0 as const,
					metadata: { averagePace: 300 },
				},
				providerActivity: {
					id: providerId,
					provider,
					original: false,
					timestamp,
					data: "{}",
				},
			},
		});
		const deletedId = await db.insertActivity(
			payload(`strava-${uuidv7()}`, Providers.STRAVA),
		);
		if (!deletedId) throw new Error("expected inserted activity id");
		await db.deleteActivity(deletedId);

		const result = await db.insertActivity(
			payload(`coros-${uuidv7()}`, Providers.COROS),
		);
		expect(result).toBeUndefined();
		const rows = await client.all<{ deleted_at: string | null }>(
			sql`SELECT deleted_at FROM activities WHERE id = ${deletedId}`,
		);
		expect(rows[0]?.deleted_at).toBeTruthy();
	});

	test("should link an import to the kept copy when a same-time duplicate was deleted", async () => {
		const timestamp = Date.now() + 60;
		const payload = (providerId: string, provider: Providers, at: number) => ({
			activity: {
				data: {
					name: "Duplicate run",
					timestamp: at,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "test",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0 as const,
				},
				providerActivity: {
					id: providerId,
					provider,
					original: false,
					timestamp: at,
					data: "{}",
				},
			},
		});
		// Two copies of one workout at the same time; the older one is deleted.
		const deletedId = await db.insertActivity(
			payload(`strava-${uuidv7()}`, Providers.STRAVA, timestamp),
		);
		const keptId = await db.insertActivity(
			payload(`garmin-${uuidv7()}`, Providers.GARMIN, timestamp + 1),
		);
		if (!deletedId || !keptId) throw new Error("expected inserted ids");
		await client.run(
			sql`UPDATE activities SET timestamp = ${timestamp} WHERE id = ${keptId}`,
		);
		await db.deleteActivity(deletedId);

		const result = await db.insertActivity(
			payload(`coros-${uuidv7()}`, Providers.COROS, timestamp),
		);
		expect(result).toBe(keptId);
	});

	test("should log what each import did, once per decision", async () => {
		const timestamp = Date.now() + 80;
		const payload = (providerId: string, provider: Providers) => ({
			activity: {
				data: {
					name: "Logged run",
					timestamp,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "test",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0 as const,
				},
				providerActivity: {
					id: providerId,
					provider,
					original: false,
					timestamp,
					data: "{}",
				},
			},
		});
		const stravaId = `strava-${uuidv7()}`;
		const corosId = `coros-${uuidv7()}`;
		const garminId = `garmin-${uuidv7()}`;
		const activityId = await db.insertActivity(
			payload(stravaId, Providers.STRAVA),
		);
		await db.insertActivity(payload(corosId, Providers.COROS));
		// A re-sync of an already linked activity is not logged again.
		await db.insertActivity(payload(stravaId, Providers.STRAVA));
		if (!activityId) throw new Error("expected inserted activity id");
		await db.deleteActivity(activityId);
		await db.insertActivity(payload(garminId, Providers.GARMIN));

		const log = (await db.getImportLog({ limit: 1000 })).filter((entry) =>
			[stravaId, corosId, garminId].includes(entry.providerActivityId),
		);
		expect(
			log.map((entry) => [entry.providerActivityId, entry.outcome]).reverse(),
		).toEqual([
			[stravaId, "added"],
			[corosId, "linked"],
			[garminId, "skipped"],
		]);
		expect(log.every((entry) => entry.activityId === activityId)).toBe(true);
		const corosOnly = await db.getImportLog({ provider: Providers.COROS });
		expect(corosOnly.every((entry) => entry.provider === Providers.COROS)).toBe(
			true,
		);
	});

	test("should count a component's usage only while it was installed", async () => {
		const { id: bikeId } = await db.createGear({
			name: "Component bike",
			code: `component-${uuidv7()}`,
			type: GearType.BIKE,
		});
		const base = Date.now() + 200;
		const ride = async (at: number) => {
			const id = await db.insertActivity({
				activity: {
					data: {
						name: "Ride",
						timestamp: at,
						timezone: "Asia/Seoul",
						distance: 10000,
						duration: 1800,
						manufacturer: "test",
						locationName: "",
						locationCountry: "",
						startLatitude: 0,
						startLongitude: 0,
						type: ActivityType.BIKE,
						isEvent: 0 as const,
					},
				},
			});
			if (!id) throw new Error("expected inserted activity id");
			await db.linkActivityGear(id, bikeId);
			return id;
		};
		await ride(base); // before the chain went on
		await ride(base + 10);
		const deletedRide = await ride(base + 11);
		await db.deleteActivity(deletedRide);
		await ride(base + 30); // after it came off

		const { id } = await db.saveComponent({
			gearId: bikeId,
			name: "Chain",
			maximumDistance: 3000000,
			installedAt: base + 5,
			removedAt: null,
		});
		await db.saveComponent({
			id,
			gearId: bikeId,
			name: "Chain",
			maximumDistance: 3000000,
			installedAt: base + 5,
			removedAt: base + 20,
		});
		const [chain] = (await db.getGear(bikeId))?.components ?? [];
		expect(chain).toMatchObject({
			id,
			name: "Chain",
			activities: 1,
			distance: 10000,
			duration: 1800,
		});
	});

	test("should assign gear to new activities by rule, device rules first", async () => {
		const bikeType = `bike-rule-${uuidv7()}` as ActivityType;
		const { id: anyBike } = await db.createGear({
			name: "Any bike",
			code: `any-${uuidv7()}`,
			type: GearType.BIKE,
		});
		const { id: corosBike } = await db.createGear({
			name: "COROS bike",
			code: `coros-${uuidv7()}`,
			type: GearType.BIKE,
		});
		const { id: retiredBike } = await db.createGear({
			name: "Retired bike",
			code: `retired-${uuidv7()}`,
			type: GearType.BIKE,
		});
		await db.editGear(anyBike, { autoAssignType: bikeType });
		await db.editGear(corosBike, {
			autoAssignType: bikeType,
			autoAssignDevice: "coros",
		});
		await db.editGear(retiredBike, {
			autoAssignType: bikeType,
			autoAssignDevice: "wahoo",
			dateEnd: "2020-01-01",
		});
		const insertRide = (manufacturer: string, offset: number) => {
			const timestamp = Date.now() + 100 + offset;
			return db.insertActivity({
				activity: {
					data: {
						name: "Ride",
						timestamp,
						timezone: "Asia/Seoul",
						distance: 20000,
						duration: 3600,
						manufacturer,
						locationName: "",
						locationCountry: "",
						startLatitude: 0,
						startLongitude: 0,
						type: bikeType,
						isEvent: 0 as const,
					},
					providerActivity: {
						id: `ride-${uuidv7()}`,
						provider: Providers.COROS,
						original: true,
						timestamp,
						data: "{}",
					},
				},
			});
		};
		const gearOf = async (id: string | undefined) =>
			(await db.getActivity(id ?? ""))?.gears.map((gear) => gear.id);

		expect(await gearOf(await insertRide("COROS PACE 2 89DF3A", 0))).toEqual([
			corosBike,
		]);
		// No device rule matches (the Wahoo one is retired): the type-only rule.
		expect(await gearOf(await insertRide("Wahoo ELEMNT BOLT", 1))).toEqual([
			anyBike,
		]);
	});

	test("should not reconnect a provider gear the user disconnected", async () => {
		const providerGearId = `tombstone-${uuidv7()}`;
		const payload = {
			data: {
				name: "Disconnected shoes",
				code: `disconnected-${providerGearId}`,
				brand: "",
				type: GearType.SHOES,
				maximumDistance: 800,
			},
			providerGear: {
				id: providerGearId,
				provider: Providers.GARMIN,
				data: "{}",
			},
		};
		const gearIdLinked = await db.insertGear(payload);
		expect(gearIdLinked).toBeTruthy();
		if (!gearIdLinked) throw new Error("expected gear id");

		await db.deleteGearConnection({
			gearId: gearIdLinked,
			provider: Providers.GARMIN,
		});
		// The next provider sync still lists the gear; it must stay disconnected.
		expect(await db.insertGear(payload)).toBeUndefined();
		const connections = await db.getGearConnections(gearIdLinked);
		expect(
			connections.filter((item) => item.provider === Providers.GARMIN),
		).toHaveLength(0);
		const providerRows = await client.all<{ count: number }>(
			sql`SELECT COUNT(*) AS count FROM provider_gears WHERE provider_id = ${providerGearId} AND deleted_at IS NULL`,
		);
		expect(Number(providerRows[0]?.count ?? 0)).eq(0);
	});

	test("should resolve the same internal app user for the same auth identity", async () => {
		const first = await db.getOrCreateAppUser({
			provider: "supabase",
			providerUserId: "supabase-user-1",
			email: "runner@example.com",
			displayName: "Runner One",
		});
		const second = await db.getOrCreateAppUser({
			provider: "supabase",
			providerUserId: "supabase-user-1",
			email: "runner@example.com",
			displayName: "Runner One",
		});

		expect(first.userId).eq(second.userId);
		expect(first.created).toBe(true);
		expect(second.created).toBe(false);
	});
});
