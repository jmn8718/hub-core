import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayjs } from "@repo/dates";
import { createTestCacheDb, createTestDb } from "@repo/db/utils";
import { ActivitySubType, ActivityType, LapIdentifier } from "@repo/types";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { activities, activitiesData } from "../mocks/coros.js";
import { CorosClient } from "./coros.js";

const corosMock = vi.hoisted(() => ({
	login: vi.fn().mockImplementation(() =>
		Promise.resolve({
			userId: "1",
		}),
	),
	getActivitiesList: vi.fn().mockImplementation(() =>
		Promise.resolve({
			count: activities.length,
			totalPage: 1,
			pageNumber: 1,
			dataList: activities,
		}),
	),
	getActivityDetails: vi.fn().mockImplementation((id: string) =>
		// @ts-expect-error
		Promise.resolve(activitiesData[id]),
	),
	getActivityDownloadFile: vi
		.fn()
		.mockResolvedValue("https://example.com/test.fit"),
}));

vi.mock(import("@nyt87/crs-connect"), () => {
	return {
		CorosApi: vi.fn().mockReturnValue(corosMock),
	};
});

const createContext = async () => {
	const cache = await createTestCacheDb({
		clearDb: true,
	});
	const db = await createTestDb({
		clearDb: true,
	});
	const client = new CorosClient(db, cache);
	return { client };
};

describe.sequential("coros client", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	test("passes sport type to coros file download", async () => {
		const { client, db } = await (async () => {
			const cache = await createTestCacheDb({
				clearDb: true,
			});
			const db = await createTestDb({
				clearDb: true,
			});
			const client = new CorosClient(db, cache);
			return { client, db };
		})();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const downloadRoot = await mkdtemp(join(tmpdir(), "coros-download-"));
		const swimActivityId = "swim-activity";
		activitiesData[swimActivityId] = {
			...activitiesData["464238568991129601"],
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 300,
				name: "Pool Swim",
			},
		};
		await db.insertActivity({
			activity: {
				data: {
					id: "db-swim",
					name: "Pool Swim",
					timestamp: Date.now(),
					timezone: "Etc/UTC",
					distance: 1000,
					duration: 600,
					manufacturer: "coros",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.SWIM,
					subtype: undefined,
					isEvent: 0,
				},
				providerActivity: {
					id: swimActivityId,
					provider: "COROS",
					original: true,
					timestamp: Date.now(),
					data: "{}",
				},
			},
		});
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response(Buffer.from("fit-file-bytes")));
		try {
			await client.downloadActivity(swimActivityId, downloadRoot);
			expect(corosMock.getActivityDownloadFile).toHaveBeenCalledWith({
				activityId: swimActivityId,
				fileType: "fit",
				sportType: "300",
			});
			expect(fetchMock).toHaveBeenCalledWith("https://example.com/test.fit");
			// The file is fully written before downloadActivity resolves.
			const written = await readFile(
				join(downloadRoot, "COROS", `${swimActivityId}.fit`),
				"utf-8",
			);
			expect(written).toBe("fit-file-bytes");
		} finally {
			fetchMock.mockRestore();
			await rm(downloadRoot, { recursive: true, force: true });
		}
	});

	test("should sync with coros and fetch all the activities", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const data = await client.sync({});
		expect(data.length).toEqual(activities.length);
		data.forEach((row, index) => {
			expect(row).toHaveProperty("activity");
			expect(row.activity.providerActivity?.id).to.equal(
				activities[index].labelId.toString(),
			);
			expect(row).not.toHaveProperty("gears");
		});
	});

	test("refreshes the session and retries when coros rejects the activities list", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		corosMock.getActivitiesList.mockRejectedValueOnce({
			message: "invalid token",
			response: {
				status: 401,
			},
		});

		const data = await client.sync({});

		expect(data.length).toEqual(activities.length);
		expect(corosMock.login).toHaveBeenCalledTimes(2);
		expect(corosMock.getActivitiesList).toHaveBeenCalledTimes(2);
	});

	test("refreshes the session for coros sdk access-token-invalid errors", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		corosMock.getActivitiesList.mockRejectedValueOnce(
			new Error("Coros API error: Access token is invalid (code: 1019)"),
		);

		const data = await client.sync({});

		expect(data.length).toEqual(activities.length);
		expect(corosMock.login).toHaveBeenCalledTimes(2);
		expect(corosMock.getActivitiesList).toHaveBeenCalledTimes(2);
	});

	test("refreshes the session and retries when coros rejects activity details", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		corosMock.getActivityDetails.mockRejectedValueOnce({
			message: "invalid token",
			response: {
				status: 401,
			},
		});

		const result = await client.syncActivity("464238568991129601");

		expect(result.activity.providerActivity?.id).toBe("464238568991129601");
		expect(corosMock.login).toHaveBeenCalledTimes(2);
		expect(corosMock.getActivityDetails).toHaveBeenCalledTimes(2);
	});

	test("re-fetches the full day for same-day incremental coros sync", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const lastTimestamp = Date.UTC(2026, 4, 19, 8, 30, 0);

		await client.sync({ lastTimestamp });

		expect(corosMock.getActivitiesList).toHaveBeenCalled();
		expect(corosMock.getActivitiesList).toHaveBeenLastCalledWith(
			expect.objectContaining({
				from: dayjs(lastTimestamp).startOf("day").toDate(),
			}),
		);
	});

	test("maps indoor running activities to indoor subtype", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const indoorActivityId = "indoor-run";
		activitiesData[indoorActivityId] = {
			...activitiesData["464238568991129601"],
			sportType: 101,
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 101,
				name: "Indoor Run",
			},
		};
		const result = await client.syncActivity(indoorActivityId);
		expect(result.activity.data.subtype).toBe(ActivitySubType.INDOOR);
	});

	test("maps unknown coros sport types to other", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const unknownActivityId = "other-activity";
		activitiesData[unknownActivityId] = {
			...activitiesData["464238568991129601"],
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 999,
				name: "Other Activity",
			},
		};
		const result = await client.syncActivity(unknownActivityId, 999);
		expect(result.activity.data.type).toBe(ActivityType.OTHER);
		expect(result.activity.data.subtype).toBeUndefined();
	});

	test("maps cycling activities to bike type", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const bikeActivityId = "bike-activity";
		activitiesData[bikeActivityId] = {
			...activitiesData["464238568991129601"],
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 200,
				name: "Bike Activity",
			},
		};
		const result = await client.syncActivity(bikeActivityId, 200);
		expect(result.activity.data.type).toBe(ActivityType.BIKE);
		expect(result.activity.data.subtype).toBeUndefined();
	});

	test("maps laps from the workout lap list, falling back to auto splits", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const base = activitiesData["464238568991129601"];
		const item = (
			overrides: Partial<{
				lapIndex: number;
				distance: number;
				time: number;
				pauseTime: number;
				mode: number;
				avgHr: number;
				maxHr: number;
			}>,
		) =>
			({
				...base.lapList[0]?.lapItemList[0],
				lapIndex: 1,
				distance: 100000,
				time: 30000,
				pauseTime: 0,
				mode: 0,
				avgHr: 0,
				maxHr: 0,
				...overrides,
			}) as never;

		const workoutId = "laps-workout";
		activitiesData[workoutId] = {
			...base,
			lapList: [
				{
					type: 2,
					lapDistance: 100000,
					fastLapIndexList: [],
					lapItemList: [item({ lapIndex: 1 }), item({ lapIndex: 2 })],
				},
				{
					type: 10,
					lapDistance: 100000,
					fastLapIndexList: [],
					lapItemList: [
						item({
							lapIndex: 1,
							mode: 4,
							distance: 150000,
							time: 60000,
							avgHr: 120,
							maxHr: 130,
						}),
						item({
							lapIndex: 2,
							mode: 2,
							distance: 100000,
							time: 24000,
							pauseTime: 100,
							avgHr: 160,
							maxHr: 170,
						}),
						item({ lapIndex: 3, mode: 3, distance: 10000, time: 6000 }),
						item({ lapIndex: 4, mode: 2, distance: 100000, time: 23500 }),
						item({ lapIndex: 5, mode: 5, distance: 80000, time: 36000 }),
					],
				},
			],
		} as never;
		const workout = await client.syncActivity(workoutId);
		expect(workout.laps?.map((lap) => lap.identifier)).toEqual([
			LapIdentifier.WARM_UP,
			LapIdentifier.SPEED,
			LapIdentifier.REST,
			LapIdentifier.SPEED,
			LapIdentifier.RUN,
		]);
		expect(workout.laps?.[0]).toMatchObject({
			lapNumber: 1,
			distance: 1500,
			elapsedTime: 600,
			movingTime: 600,
			averageHeartRate: 120,
			maximumHeartRate: 130,
		});
		expect(workout.laps?.[1]).toMatchObject({
			elapsedTime: 240,
			movingTime: 239,
		});
		expect(workout.laps?.[2]?.averageHeartRate).toBeUndefined();

		const plainId = "laps-plain";
		activitiesData[plainId] = {
			...base,
			lapList: [
				{
					type: 2,
					lapDistance: 100000,
					fastLapIndexList: [],
					lapItemList: [
						item({ lapIndex: 1, mode: 0 }),
						item({ lapIndex: 2, mode: 2, distance: 64131, time: 19000 }),
					],
				},
			],
		} as never;
		const plain = await client.syncActivity(plainId);
		expect(plain.laps?.map((lap) => lap.identifier)).toEqual([
			LapIdentifier.RUN,
			LapIdentifier.RUN,
		]);
		expect(plain.laps?.[1]?.distance).toBe(641);

		const noLaps = await client.syncActivity("464238568991129601");
		expect(noLaps.laps).toBeUndefined();
	});

	test("maps running metadata from coros activity details", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});

		const result = await client.syncActivity("464238568991129601");
		expect(result.activity.data.type).toBe(ActivityType.RUN);
		expect(result.activity.data.metadata?.averagePace).toBe(
			activitiesData["464238568991129601"].summary.avgMoveSpeed,
		);
		expect(result.activity.data.metadata?.averageHeartRate).toBe(
			activitiesData["464238568991129601"].summary.avgHr,
		);
		expect(result.activity.data.metadata?.maximumHeartRate).toBe(
			activitiesData["464238568991129601"].summary.maxHr,
		);
	});

	test("maps coros quarter-hour timezone offset to a utc offset timezone", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});

		const result = await client.syncActivity("464238568991129601");
		expect(activitiesData["464238568991129601"].summary.timezone).toBe(36);
		expect(result.activity.data.timezone).toBe("UTC+09:00");
	});

	test("maps cycling metadata from coros activity details", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const bikeActivityId = "bike-metadata";
		activitiesData[bikeActivityId] = {
			...activitiesData["464238568991129601"],
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 200,
				name: "Bike Activity",
				distance: 420000,
				workoutTime: 72000,
				avgMoveSpeed: 650,
				avgHr: 142,
				maxHr: 176,
			},
		};
		const result = await client.syncActivity(bikeActivityId, 200);
		expect(result.activity.data.type).toBe(ActivityType.BIKE);
		// 650 = 6.50 km/h in hundredths of km/h, stored as metres per second.
		expect(result.activity.data.metadata?.averageSpeed).toBeCloseTo(
			650 / 100 / 3.6,
			5,
		);
		expect(result.activity.data.metadata?.averageHeartRate).toBe(142);
		expect(result.activity.data.metadata?.maximumHeartRate).toBe(176);
	});

	test("maps strength activities to gym type", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const gymActivityId = "gym-activity";
		activitiesData[gymActivityId] = {
			...activitiesData["464238568991129601"],
			summary: {
				...activitiesData["464238568991129601"].summary,
				sportType: 402,
				name: "Strength Activity",
			},
		};
		const result = await client.syncActivity(gymActivityId, 402);
		expect(result.activity.data.type).toBe(ActivityType.GYM);
		expect(result.activity.data.subtype).toBeUndefined();
	});
});
