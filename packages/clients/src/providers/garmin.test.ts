import { createTestCacheDb, createTestDb } from "@repo/db/utils";
import { ActivitySubType, ActivityType } from "@repo/types";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { activities, activitiesData, gears } from "../mocks/garmin.js";
import { GarminClient } from "./garmin.js";

const loginMock = vi.fn();
const getActivitiesMock = vi.fn();
const getActivityMock = vi.fn();
const getActivityGearMock = vi.fn();
const exportTokenMock = vi.fn();
const loadTokenMock = vi.fn();
const getUserProfileMock = vi.fn();

vi.mock(import("garmin-connect"), async (importOriginal) => {
	const mod = await importOriginal();
	return {
		...mod,
		GarminConnect: vi.fn().mockImplementation(() => ({
			login: loginMock,
			exportToken: exportTokenMock,
			loadToken: loadTokenMock,
			getUserProfile: getUserProfileMock,
			getActivities: getActivitiesMock,
			getActivity: getActivityMock,
			getActivityGear: getActivityGearMock,
		})),
	};
});

const createContext = async () => {
	const cache = await createTestCacheDb({
		clearDb: true,
	});
	const db = await createTestDb({
		clearDb: true,
	});
	const client = new GarminClient(db, cache);
	return { client };
};

describe.sequential("garmin client", () => {
	beforeEach(() => {
		loginMock.mockReset();
		exportTokenMock.mockReset();
		loadTokenMock.mockReset();
		getUserProfileMock.mockReset();
		getActivitiesMock.mockReset();
		getActivityMock.mockReset();
		getActivityGearMock.mockReset();
		loginMock.mockResolvedValue(undefined);
		exportTokenMock.mockReturnValue({
			oauth1: {
				oauth_token: "oauth1-token",
				oauth_token_secret: "oauth1-secret",
			},
			oauth2: {
				access_token: "access-token",
				refresh_token: "refresh-token",
				token_type: "Bearer",
				expires_in: 3600,
				expires_at: Date.now() + 3600 * 1000,
			},
		});
		loadTokenMock.mockReturnValue(undefined);
		getUserProfileMock.mockResolvedValue({ id: 1 });
		getActivitiesMock.mockResolvedValue(activities);
		getActivityMock.mockImplementation(
			({ activityId }: { activityId: string }) =>
				Promise.resolve(
					// @ts-expect-error - typing mismatch in mock data
					activitiesData[activityId],
				),
		);
		getActivityGearMock.mockResolvedValue(gears);
	});

	test("fetches activities and attaches gear", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const data = await client.sync({});
		expect(data).toHaveLength(2);
		expect(data[0]?.gears).toBeDefined();
	});

	test("fails the whole sync when one activity cannot be fetched", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		getActivityMock.mockRejectedValueOnce(new Error("429 Too Many Requests"));
		await expect(client.sync({})).rejects.toThrow("429");
	});

	test("lists every activity type and maps cycling to bike", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const cyclingId = activities[1].activityId;
		getActivityMock.mockImplementation(
			({ activityId }: { activityId: string }) => {
				// @ts-expect-error - typing mismatch in mock data
				const details = activitiesData[activityId];
				return Promise.resolve(
					activityId.toString() === cyclingId.toString()
						? {
								...details,
								activityTypeDTO: {
									...details.activityTypeDTO,
									typeKey: "cycling",
								},
							}
						: details,
				);
			},
		);

		const data = await client.sync({});
		expect(getActivitiesMock).toHaveBeenCalledWith(0, 100);
		expect(data.map((item) => item.activity.data.type)).toEqual([
			ActivityType.RUN,
			ActivityType.BIKE,
		]);
	});

	test("maps specific garmin activity types to local types", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const base = activitiesData["17936939301"];
		const cases: Array<{
			typeKey: string;
			type: ActivityType;
			subtype?: ActivitySubType;
		}> = [
			{ typeKey: "mountain_biking", type: ActivityType.BIKE },
			{ typeKey: "road_biking", type: ActivityType.BIKE },
			{ typeKey: "hiking", type: ActivityType.HIKE },
			{
				typeKey: "trail_running",
				type: ActivityType.RUN,
				subtype: ActivitySubType.TRAIL,
			},
			{
				typeKey: "treadmill_running",
				type: ActivityType.RUN,
				subtype: ActivitySubType.INDOOR,
			},
			{ typeKey: "strength_training", type: ActivityType.GYM },
			{ typeKey: "casual_walking", type: ActivityType.OTHER },
		];

		for (const [index, expected] of cases.entries()) {
			const activityId = 800000 + index;
			getActivityMock.mockResolvedValueOnce({
				...base,
				activityId,
				activityTypeDTO: {
					...base.activityTypeDTO,
					typeKey: expected.typeKey,
				},
			});
			const result = await client.syncActivity(activityId.toString());
			expect(result.activity.data.type, expected.typeKey).toBe(expected.type);
			if (expected.subtype) {
				expect(result.activity.data.subtype, expected.typeKey).toBe(
					expected.subtype,
				);
			}
		}
	});

	test("stops an incremental sync at the last known timestamp when that activity is gone", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		// Newest first, like Garmin: one new activity, then older history.
		getActivitiesMock.mockResolvedValue([
			{ ...activities[0], startTimeGMT: "2026-10-05T23:00:00.0" },
			{ ...activities[1], startTimeGMT: "2026-09-01T06:00:00.0" },
		]);
		const data = await client.sync({
			id: "deleted-on-garmin",
			lastTimestamp: Date.parse("2026-10-01T00:00:00.000Z"),
		});
		expect(data).toHaveLength(1);
		expect(data[0]?.activity.providerActivity?.id).toBe(
			activities[0].activityId.toString(),
		);
		// One page was enough: no walk through the whole history 3 at a time.
		expect(getActivitiesMock).toHaveBeenCalledTimes(1);
		expect(getActivitiesMock).toHaveBeenCalledWith(0, 20);
	});

	test("returns empty list when last id already synced", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const latestId = activities[0].activityId.toString();
		const data = await client.sync({ id: latestId });
		expect(data).toHaveLength(0);
	});

	test("filters activities up to last known id", async () => {
		getActivitiesMock.mockResolvedValue(activities);
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		const results = await client.sync({
			id: activities[1].activityId.toString(),
		});
		expect(results).toHaveLength(1);
		expect(results[0]?.activity?.providerActivity?.id).toBe(
			activities[0].activityId.toString(),
		);
	});

	test("keeps manually created garmin activities as manual manufacturer", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});
		getActivityMock.mockResolvedValueOnce({
			...activitiesData["17936939301"],
			activityId: 999999,
			metadataDTO: {
				...activitiesData["17936939301"].metadataDTO,
				manualActivity: true,
				manufacturer: "",
				deviceMetaDataDTO: {
					...activitiesData["17936939301"].metadataDTO.deviceMetaDataDTO,
					deviceId: "123",
				},
			},
			activityTypeDTO: {
				...activitiesData["17936939301"].activityTypeDTO,
				typeKey: "workout",
			},
		});

		const result = await client.syncActivity("999999");
		expect(result.activity.data.manufacturer).toBe("manual");
		expect(result.activity.providerActivity?.original).toBe(false);
	});

	test("uses startTimeGMT and infers offset timezone for manual activities with placeholder GMT", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});

		getActivityMock.mockResolvedValueOnce({
			...activitiesData["17936939301"],
			activityId: 999998,
			metadataDTO: {
				...activitiesData["17936939301"].metadataDTO,
				manualActivity: true,
			},
			timeZoneUnitDTO: {
				...activitiesData["17936939301"].timeZoneUnitDTO,
				timeZone: "GMT",
				unitKey: "GMT",
			},
			summaryDTO: {
				...activitiesData["17936939301"].summaryDTO,
				startTimeLocal: "2025-01-07T18:00:00.0",
				startTimeGMT: "2025-01-07T09:00:00.0",
			},
			activityTypeDTO: {
				...activitiesData["17936939301"].activityTypeDTO,
				typeKey: "workout",
			},
		});

		const result = await client.syncActivity("999998");
		expect(result.activity.data.timestamp).toBe(
			new Date("2025-01-07T09:00:00.0Z").getTime(),
		);
		expect(result.activity.data.timezone).toBe("UTC+09:00");
	});

	test("maps running metadata from garmin activity details", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});

		const result = await client.syncActivity("17936939301");
		expect(result.activity.data.type).toBe(ActivityType.RUN);
		const averagePace = (
			result.activity.data.metadata as { averagePace?: number } | undefined
		)?.averagePace;
		expect(averagePace).toBeCloseTo(
			1000 / activitiesData["17936939301"].summaryDTO.averageMovingSpeed,
			5,
		);
		expect(result.activity.data.metadata?.averageHeartRate).toBe(
			activitiesData["17936939301"].summaryDTO.averageHR,
		);
		expect(result.activity.data.metadata?.maximumHeartRate).toBe(
			activitiesData["17936939301"].summaryDTO.maxHR,
		);
	});

	test("prefers averageMovingSpeed over averageSpeed for running pace", async () => {
		const { client } = await createContext();
		await client.connect({
			username: "user1",
			password: "password2",
		});

		getActivityMock.mockResolvedValueOnce({
			...activitiesData["17936939301"],
			summaryDTO: {
				...activitiesData["17936939301"].summaryDTO,
				averageSpeed: 3.3020000457763676,
				averageMovingSpeed: 3.313427565519479,
			},
		});

		const result = await client.syncActivity("17936939301");
		const averagePace = (
			result.activity.data.metadata as { averagePace?: number } | undefined
		)?.averagePace;
		expect(averagePace).toBeCloseTo(1000 / 3.313427565519479, 5);
	});
});
