import {
	type ActivitySubType,
	type ActivityType,
	Channels,
	type IActivityCreateInput,
	type IDbActivityLap,
	type IGearComponentInput,
	type IGearCreateInput,
	type IInbodyCreateInput,
	type IInbodyUpdateInput,
	type InbodyType,
	type LapIdentifier,
	type Providers,
} from "@repo/types";
import { ipcMain } from "electron";
import { manager } from "../client.js";
import { getDb } from "../db.js";

ipcMain.handle(
	Channels.DB_OVERVIEW,
	async (
		_event,
		{
			limit,
		}: {
			limit?: number;
		},
	) => {
		return getDb().getActivitiesOverview(limit);
	},
);

ipcMain.handle(
	Channels.DB_WEEKLY_OVERVIEW,
	async (
		_event,
		{
			limit,
			targetWeekStart,
		}: {
			limit?: number;
			targetWeekStart?: string;
		},
	) => {
		return getDb().getWeeklyActivitiesOverview({ limit, targetWeekStart });
	},
);

ipcMain.handle(
	Channels.DB_DAILY_OVERVIEW,
	async (
		_event,
		{
			startDate,
			endDate,
			periodType,
			periodCount,
		}: {
			startDate?: string;
			endDate?: string;
			periodType?: "days" | "weeks" | "months";
			periodCount?: number;
		},
	) => {
		return getDb().getDailyActivitiesOverview({
			startDate,
			endDate,
			periodType,
			periodCount,
		});
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITIES,
	async (
		_event,
		params: {
			limit?: number;
			cursor?: string;
			offset?: number;
			type?: ActivityType;
			subtype?: ActivitySubType;
			startDate?: string;
			endDate?: string;
			search?: string;
			isEvent?: 0 | 1;
			withoutGear?: 0 | 1;
		},
	) => {
		return getDb().getActivities(params);
	},
);

ipcMain.handle(Channels.DB_ACTIVITY, async (_event, activityId: string) => {
	return getDb().getActivity(activityId);
});

ipcMain.handle(Channels.DB_ACTIVITIES_REGENERATE, async () => {
	return manager.regenerateActivitiesData();
});

ipcMain.handle(
	Channels.DB_ACTIVITY_METADATA_REGENERATE,
	async (_event, params: { activityId: string }) => {
		return manager.regenerateActivityMetadata(params.activityId);
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_CREATE,
	async (_event, params: { data: unknown }) => {
		return getDb().createActivity(params.data as IActivityCreateInput);
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_DELETE,
	async (_event, params: { activityId: string }) => {
		return getDb().deleteActivity(params.activityId);
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_EDIT,
	async (
		_event,
		params: {
			activityId: string;
			data: {
				timestamp?: number;
				locationName?: string;
				locationCountry?: string;
				name?: string;
				notes?: string;
				insight?: string;
				description?: string;
				type?: ActivityType;
				subtype?: ActivitySubType | null;
				isEvent?: 0 | 1;
			};
		},
	) => {
		return getDb()
			.editActivity(params.activityId, params.data)
			.then(() => {
				const updates: Promise<void>[] = [];
				if (typeof params.data.notes !== "undefined") {
					updates.push(
						manager.updateActivityNotes({
							activityId: params.activityId,
							notes: params.data.notes ?? null,
						}),
					);
				}
				if (typeof params.data.name !== "undefined") {
					updates.push(
						manager.updateActivityName({
							activityId: params.activityId,
							name: params.data.name ?? null,
						}),
					);
				}
				if (updates.length === 0) return undefined;
				return Promise.all(updates).then(() => undefined);
			});
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_LAP_EDIT,
	async (
		_event,
		params: {
			lapId: string;
			data: {
				identifier?: LapIdentifier;
			};
		},
	): Promise<IDbActivityLap> => {
		console.log("[desktop-ipc] editActivityLap request", params);
		const updatedLap = await getDb().editActivityLap(params.lapId, params.data);
		console.log("[desktop-ipc] editActivityLap response", updatedLap);
		return updatedLap;
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_CONNECTION_LINK,
	async (
		_event,
		params: { activityId: string; providerActivityId: string },
	) => {
		return getDb().linkActivityConnection(
			params.activityId,
			params.providerActivityId,
		);
	},
);

ipcMain.handle(
	Channels.DB_ACTIVITY_CONNECTION_UNLINK,
	async (
		_event,
		params: { activityId: string; providerActivityId: string },
	) => {
		return getDb().unlinkActivityConnection(
			params.activityId,
			params.providerActivityId,
		);
	},
);

ipcMain.handle(
	Channels.DB_GEARS,
	async (
		_event,
		params: {
			cursor?: string;
			limit?: number;
			offset?: number;
		},
	) => {
		return getDb().getGears(params);
	},
);

ipcMain.handle(Channels.DB_GEAR, async (_event, gearId: string) => {
	return getDb().getGear(gearId);
});

ipcMain.handle(
	Channels.DB_GEAR_CREATE,
	async (_event, params: IGearCreateInput) => {
		return getDb().createGear(params);
	},
);

ipcMain.handle(
	Channels.DB_GEAR_EDIT,
	async (
		_event,
		params: {
			gearId: string;
			data: {
				dateEnd?: string;
				code?: string;
				name?: string;
				maximumDistance?: string;
			};
		},
	) => {
		return getDb().editGear(params.gearId, params.data);
	},
);

ipcMain.handle(
	Channels.DB_INBODY_DATA,
	async (
		_event,
		params: {
			type: InbodyType;
		},
	) => {
		return getDb().getInbodyData(params);
	},
);

ipcMain.handle(
	Channels.DB_COMPONENT_SAVE,
	async (_event, data: IGearComponentInput) => {
		return getDb().saveComponent(data);
	},
);

ipcMain.handle(
	Channels.DB_IMPORT_LOG,
	async (_event, params: { provider?: Providers }) => {
		return getDb().getImportLog(params);
	},
);

ipcMain.handle(
	Channels.DB_INBODY_CREATE,
	async (_event, params: IInbodyCreateInput) => {
		return getDb().createInbodyData(params);
	},
);

ipcMain.handle(
	Channels.DB_INBODY_UPDATE,
	async (_event, params: IInbodyUpdateInput) => {
		return getDb().updateInbodyData(params);
	},
);
