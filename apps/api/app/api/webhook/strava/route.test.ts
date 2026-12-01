import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const existingRows: { id: number }[] = [];
const insertValues = vi.fn();
const enqueue = vi.fn();

vi.mock("@/lib/db", () => ({
	dbClient: {
		select: () => ({
			from: () => ({ where: () => ({ limit: async () => existingRows }) }),
		}),
		insert: () => ({ values: insertValues }),
	},
}));
vi.mock("@/lib/queue", () => ({ enqueueStravaActivitySync: enqueue }));

const { POST } = await import("./route");

const event = {
	aspect_type: "create",
	object_type: "activity",
	object_id: 1,
	owner_id: 2,
	subscription_id: 3,
	event_time: 1700000000,
};
const post = () =>
	POST(
		new NextRequest("http://localhost/api/webhook/strava", {
			method: "POST",
			body: JSON.stringify(event),
		}),
	);

describe("strava webhook POST", () => {
	beforeEach(() => {
		existingRows.length = 0;
		insertValues.mockReset();
		enqueue.mockReset();
		process.env.STRAVA_SUBSCRIPTION_ID = "3";
	});

	test("records and enqueues a new event", async () => {
		const response = await post();
		expect(response.status).toBe(200);
		expect(insertValues).toHaveBeenCalledOnce();
		expect(enqueue).toHaveBeenCalledOnce();
	});

	test("re-enqueues a retried event whose first enqueue failed", async () => {
		enqueue.mockRejectedValueOnce(new Error("queue down"));
		expect((await post()).status).toBe(500);

		existingRows.push({ id: 1 }); // the first attempt stored the row
		expect((await post()).status).toBe(200);
		expect(insertValues).toHaveBeenCalledOnce();
		expect(enqueue).toHaveBeenCalledTimes(2);
	});
});
