import { createTestCacheDb, createTestDb } from "@repo/db/utils";
import { ActivityType, Providers } from "@repo/types";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { activities, activitiesData, gears } from "../mocks/garmin.js";
import { ProviderManager } from "./ProviderManager.js";

vi.mock(import("garmin-connect"), async (importOriginal) => {
	const mod = await importOriginal();
	return {
		...mod,
		GarminConnect: vi.fn().mockReturnValue({
			login: vi.fn().mockImplementation(() => Promise.resolve()),
			exportToken: vi.fn().mockReturnValue({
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
			}),
			loadToken: vi.fn(),
			getUserSettings: vi.fn().mockImplementation(() => {
				return Promise.resolve({ id: 1 });
			}),
			getUserProfile: vi.fn().mockResolvedValue({ id: 1 }),
			getGears: vi.fn().mockImplementation(() => Promise.resolve(gears)),
			getActivities: vi
				.fn()
				.mockImplementation(() => Promise.resolve(activities)),
			getActivity: vi
				.fn()
				.mockImplementation(({ activityId }: { activityId: string }) =>
					Promise.resolve(activitiesData[activityId]),
				),
			getActivityGear: vi.fn().mockImplementation(() => Promise.resolve(gears)),
		}),
	};
});

describe("provider manager", () => {
	let provider: ProviderManager;
	let db: Awaited<ReturnType<typeof createTestDb>>;

	beforeEach(async () => {
		db = await createTestDb({
			clearDb: true,
		});
		const cacheDB = await createTestCacheDb({
			clearDb: true,
		});
		provider = new ProviderManager(db, cacheDB);
		provider.initializeClient({
			provider: Providers.GARMIN,
		});
	});

	test("should sync gear", async () => {
		await provider.connect(Providers.GARMIN, {
			username: "user1",
			password: "password2",
		});
		const result = await provider.syncGears(Providers.GARMIN);
		expect(result.length).to.eq(gears.length);

		const dbGear = await db.getGears({});
		expect(dbGear.count).to.eq(2);
	});

	test("refuses an upload the target matched to a different activity", async () => {
		await provider.connect(Providers.GARMIN, {
			username: "user1",
			password: "password2",
		});
		// Years away from the mocked Garmin activity (November 2024).
		const sourceStart = Date.parse("2020-01-01T07:00:00.000Z");
		await db.insertActivity({
			activity: {
				data: {
					name: "Source run",
					timestamp: sourceStart,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "COROS",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0,
				},
				providerActivity: {
					id: "source-run",
					provider: Providers.GARMIN,
					original: true,
					timestamp: sourceStart,
					data: "{}",
				},
			},
		});
		// Garmin answers "duplicate" with an activity from another day.
		vi.spyOn(
			provider.getClient(Providers.GARMIN),
			"uploadActivity",
		).mockResolvedValue(activities[0].activityId.toString());

		await expect(
			provider.uploadActivityFile({
				provider: Providers.GARMIN,
				providerActivityId: "source-run",
				target: Providers.GARMIN,
				downloadPath: "/tmp",
			}),
		).rejects.toThrow("different activity");
		const [entry] = await db.getImportLog({ provider: Providers.GARMIN });
		expect(entry?.outcome).toBe("refused");
	});

	test("links an upload the target matched to the same workout", async () => {
		await provider.connect(Providers.GARMIN, {
			username: "user1",
			password: "password2",
		});
		const garminId = activities[0].activityId.toString();
		const garmin = provider.getClient(Providers.GARMIN);
		const { timestamp } = (await garmin.syncActivity(garminId)).activity.data;
		await db.insertActivity({
			activity: {
				data: {
					name: "Source run",
					timestamp,
					timezone: "Asia/Seoul",
					distance: 5000,
					duration: 1500,
					manufacturer: "COROS",
					locationName: "",
					locationCountry: "",
					startLatitude: 0,
					startLongitude: 0,
					type: ActivityType.RUN,
					isEvent: 0,
				},
				providerActivity: {
					id: "same-run",
					provider: Providers.GARMIN,
					original: true,
					timestamp,
					data: "{}",
				},
			},
		});
		vi.spyOn(garmin, "uploadActivity").mockResolvedValue(garminId);

		const activityId = await provider.uploadActivityFile({
			provider: Providers.GARMIN,
			providerActivityId: "same-run",
			target: Providers.GARMIN,
			downloadPath: "/tmp",
		});
		expect(activityId).toBeTruthy();
		expect((await db.getActivityByProviderActivityId(garminId))?.id).toBe(
			activityId,
		);
	});

	test("should sync activities and gear", async () => {
		await provider.connect(Providers.GARMIN, {
			username: "user1",
			password: "password2",
		});
		const result = await provider.sync(Providers.GARMIN);
		expect(result.length).to.eq(gears.length);

		const dbGear = await db.getGears({});
		expect(dbGear.count).to.eq(2);
	});
});
