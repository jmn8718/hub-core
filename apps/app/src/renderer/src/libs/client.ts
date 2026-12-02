import type { Client } from "@repo/clients";
import {
	type ActivitiesData,
	type ActivityRegenerationSummary,
	type ActivitySubType,
	type ActivityType,
	Channels,
	type ConnectCredentials,
	type DbActivityPopulated,
	type GearsData,
	type IActivityCreateInput,
	type IConfiguredProvidersData,
	type IDailyOverviewData,
	type IDbActivityLap,
	type IDbGearWithDistance,
	type IGearComponentInput,
	type IGearCreateInput,
	type IImportLogEntry,
	type IInbodyCreateInput,
	type IInbodyData,
	type IInbodyUpdateInput,
	type IOverviewData,
	type IWeeklyOverviewData,
	type InbodyType,
	type LapIdentifier,
	type ProviderActivityLapBackfillSummary,
	type ProviderSuccessResponse,
	type Providers,
	StorageKeys,
	type StravaClientOptions,
	type StravaPushSubscription,
	type Value,
} from "@repo/types";

// Earlier versions mirrored every store value, provider passwords included,
// into renderer localStorage. Nothing ever read those entries, so remove any
// that are still around from before the mirror was dropped.
function removeLegacyStoreMirror() {
	for (const key of Object.values(StorageKeys)) {
		try {
			localStorage.removeItem(key);
		} catch {
			// storage unavailable; nothing to clean
		}
	}
}

const STRAVA_SUBSCRIPTIONS_UNAVAILABLE =
	"Strava webhook subscriptions are managed from the webapp";

export class AppClient implements Client {
	readonly isBrowserClient = false;

	constructor() {
		removeLegacyStoreMirror();
	}

	async getDataOverview({ limit }: { limit?: number }): Promise<
		ProviderSuccessResponse<{
			data: IOverviewData[];
		}>
	> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_OVERVIEW,
				{
					limit,
				},
			);
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getDailyOverview({
		startDate,
		endDate,
		periodType,
		periodCount,
	}: {
		startDate?: string;
		endDate?: string;
		periodType?: "days" | "weeks" | "months";
		periodCount?: number;
	}): Promise<
		ProviderSuccessResponse<{
			data: IDailyOverviewData[];
		}>
	> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_DAILY_OVERVIEW,
				{
					startDate,
					endDate,
					periodType,
					periodCount,
				},
			);
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getWeeklyOverview({
		limit,
		targetWeekStart,
	}: {
		limit?: number;
		targetWeekStart?: string;
	}): Promise<
		ProviderSuccessResponse<{
			data: IWeeklyOverviewData[];
		}>
	> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_WEEKLY_OVERVIEW,
				{
					limit,
					targetWeekStart,
				},
			);
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getActivities(params: {
		cursor?: string;
		limit?: number;
		offset?: number;
		type?: ActivityType;
		subtype?: ActivitySubType | null;
		startDate?: string;
		endDate?: string;
		search?: string;
		isEvent?: 0 | 1;
		withoutGear?: 0 | 1;
	}): Promise<
		ProviderSuccessResponse<{
			data: ActivitiesData;
		}>
	> {
		try {
			const data = (await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITIES,
				params,
			)) as Awaited<Promise<ActivitiesData>>;
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getActivity(activityId: string): Promise<
		ProviderSuccessResponse<{
			data?: DbActivityPopulated;
		}>
	> {
		try {
			const data = (await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY,
				activityId,
			)) as Awaited<Promise<DbActivityPopulated | undefined>>;
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async regenerateActivityMetadata(
		activityId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY_METADATA_REGENERATE,
				{ activityId },
			);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async createActivity(
		data: IActivityCreateInput,
	): Promise<ProviderSuccessResponse<{ id: string }>> {
		try {
			const result = (await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY_CREATE,
				{
					data,
				},
			)) as Awaited<Promise<{ id: string }>>;
			return {
				success: true,
				id: result.id,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async editActivity(
		id: string,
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
		},
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.DB_ACTIVITY_EDIT, {
				activityId: id,
				data,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async editActivityLap(
		id: string,
		data: {
			identifier?: LapIdentifier;
			activityId?: string;
		},
	): Promise<ProviderSuccessResponse<{ data?: IDbActivityLap }>> {
		try {
			const updatedLap = (await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY_LAP_EDIT,
				{
					lapId: id,
					data: {
						identifier: data.identifier,
					},
				},
			)) as Awaited<Promise<IDbActivityLap>>;
			return {
				success: true,
				data: updatedLap,
			};
		} catch (err) {
			console.error("[desktop-client] editActivityLap failed", {
				id,
				data,
				error: (err as Error).message,
			});
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async deleteActivity(activityId: string): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.DB_ACTIVITY_DELETE, {
				activityId,
			});
			return { success: true };
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async linkActivityConnection(
		activityId: string,
		providerActivityId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY_CONNECTION_LINK,
				{ activityId, providerActivityId },
			);
			return { success: true };
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async unlinkActivityConnection(
		activityId: string,
		providerActivityId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITY_CONNECTION_UNLINK,
				{ activityId, providerActivityId },
			);
			return { success: true };
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getGears(params: {
		cursor?: string;
		limit?: number;
		offset?: number;
	}): Promise<
		ProviderSuccessResponse<{
			data: GearsData;
		}>
	> {
		try {
			const data = (await window.electron.ipcRenderer.invoke(
				Channels.DB_GEARS,
				params,
			)) as Awaited<Promise<GearsData>>;
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getGear(gearId: string): Promise<
		ProviderSuccessResponse<{
			data?: IDbGearWithDistance;
		}>
	> {
		try {
			const data = (await window.electron.ipcRenderer.invoke(
				Channels.DB_GEAR,
				gearId,
			)) as Awaited<Promise<IDbGearWithDistance | undefined>>;
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async createGear(
		data: IGearCreateInput,
	): Promise<ProviderSuccessResponse<{ id: string }>> {
		try {
			const result = (await window.electron.ipcRenderer.invoke(
				Channels.DB_GEAR_CREATE,
				data,
			)) as Awaited<Promise<{ id: string }>>;
			return {
				success: true,
				...result,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async saveComponent(
		data: IGearComponentInput,
	): Promise<ProviderSuccessResponse<{ id: string }>> {
		try {
			const result = await window.electron.ipcRenderer.invoke(
				Channels.DB_COMPONENT_SAVE,
				data,
			);
			return { success: true, id: result.id };
		} catch (err) {
			return { success: false, error: (err as Error).message };
		}
	}

	async editGear(
		id: string,
		data: {
			dateEnd?: string;
			code?: string;
			name?: string;
			maximumDistance?: string;
		},
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.DB_GEAR_EDIT, {
				gearId: id,
				data,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getStoreValue<T = Value>(key: StorageKeys): Promise<T | undefined> {
		return window.electron.ipcRenderer
			.invoke(Channels.STORE_GET, { key })
			.then((data: T | undefined) => data);
	}

	async setStoreValue(key: StorageKeys, value: Value): Promise<undefined> {
		await window.electron.ipcRenderer.invoke(Channels.STORE_SET, {
			key,
			value,
		});
	}

	async providerSyncGear(
		provider: Providers,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_SYNC_GEAR, {
				provider,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerGearLink(
		activityId: string,
		gearId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_GEAR_LINK, {
				activityId,
				gearId,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerGearCreate(
		provider: Providers,
		gearId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_GEAR_CREATE, {
				provider,
				gearId,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerGearDelete(
		provider: Providers,
		gearId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_GEAR_DELETE, {
				provider,
				gearId,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerGearUnlink(
		activityId: string,
		gearId: string,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_GEAR_UNLINK, {
				activityId,
				gearId,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerSync(
		provider: Providers,
		force = false,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_SYNC, {
				provider,
				force,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerBackfillActivityLaps(provider: Providers): Promise<
		ProviderSuccessResponse<{
			data: ProviderActivityLapBackfillSummary;
		}>
	> {
		try {
			const data = (await window.electron.ipcRenderer.invoke(
				Channels.PROVIDERS_ACTIVITY_LAPS_BACKFILL,
				{ provider },
			)) as ProviderActivityLapBackfillSummary;
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getConfiguredProviders(): Promise<
		ProviderSuccessResponse<{ data: IConfiguredProvidersData }>
	> {
		return {
			success: true,
			data: {
				providers: [],
			},
		};
	}

	async providerSyncActivity(
		provider: Providers,
		activityId: string,
	): Promise<ProviderSuccessResponse<{ id: string }>> {
		try {
			const id = (await window.electron.ipcRenderer.invoke(
				Channels.PROVIDERS_ACTIVITY_SYNC,
				{
					provider,
					activityId,
				},
			)) as string;
			return {
				success: true,
				id,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerPersistActivityCache(params: {
		provider: Providers;
		providerActivityId: string;
	}): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(
				Channels.PROVIDERS_ACTIVITY_CACHE_PERSIST,
				params,
			);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async providerConnect(
		provider: Providers,
		credentials: ConnectCredentials,
		options?: StravaClientOptions,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.PROVIDERS_CONNECT, {
				provider,
				credentials,
				options,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	// Strava webhook subscriptions are managed from the webapp only.
	async getStravaSubscriptions(): Promise<
		ProviderSuccessResponse<{ data: StravaPushSubscription[] }>
	> {
		return { success: false, error: STRAVA_SUBSCRIPTIONS_UNAVAILABLE };
	}

	async createStravaSubscription(): Promise<
		ProviderSuccessResponse<{ data: StravaPushSubscription }>
	> {
		return { success: false, error: STRAVA_SUBSCRIPTIONS_UNAVAILABLE };
	}

	async deleteStravaSubscription(): Promise<ProviderSuccessResponse> {
		return { success: false, error: STRAVA_SUBSCRIPTIONS_UNAVAILABLE };
	}

	async getFolder(
		defaultPath: string,
		title: string,
	): Promise<ProviderSuccessResponse<{ data: string }>> {
		try {
			const selectedPath = await window.electron.ipcRenderer.invoke(
				Channels.FOLDER_GET,
				{
					defaultPath,
					title,
				},
			);
			return {
				success: true,
				data: selectedPath,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	// Nothing to sign out of: the desktop app has no cloud session.
	async signout(): Promise<undefined> {
		return undefined;
	}

	getDebugInfo(): ProviderSuccessResponse<{ data: string[] }> {
		try {
			return {
				success: true,
				data: Object.entries(window.electron.process.versions)
					.filter(
						([key, value]) =>
							!!value && ["node", "electron", "chrome"].includes(key),
					)
					.map(([key, value]) => `${key}: ${value}`) as string[],
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async regenerateActivitiesData(): Promise<
		ProviderSuccessResponse<{ data: ActivityRegenerationSummary }>
	> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_ACTIVITIES_REGENERATE,
			);
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	openLink(url: string): Promise<undefined> {
		return window.electron.ipcRenderer.invoke(Channels.OPEN_LINK, { url });
	}

	async existsFile(params: {
		provider: Providers;
		activityId: string;
	}): Promise<ProviderSuccessResponse<{ data: { exists: boolean } }>> {
		try {
			const exists = await window.electron.ipcRenderer.invoke(
				Channels.FILE_EXISTS,
				params,
			);
			return {
				success: true,
				data: { exists },
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async uploadActivityFile(params: {
		provider?: Providers;
		providerActivityId?: string;
		target: Providers;
		downloadPath?: string;
		fileName?: string;
		fileBytes?: Uint8Array;
	}): Promise<ProviderSuccessResponse> {
		try {
			if (
				!params.provider ||
				!params.providerActivityId ||
				!params.downloadPath
			) {
				throw new Error(
					"Desktop upload requires provider, activity id, and download path",
				);
			}
			await window.electron.ipcRenderer.invoke(Channels.ACTIVITY_UPLOAD_FILE, {
				provider: params.provider,
				providerActivityId: params.providerActivityId,
				target: params.target,
				downloadPath: params.downloadPath,
			});
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async downloadActivityFile(params: {
		provider: Providers;
		providerActivityId: string;
		downloadPath?: string;
	}): Promise<ProviderSuccessResponse> {
		try {
			if (!params.downloadPath) {
				throw new Error("Desktop download requires a download path");
			}
			await window.electron.ipcRenderer.invoke(
				Channels.ACTIVITY_DOWNLOAD_FILE,
				{
					provider: params.provider,
					providerActivityId: params.providerActivityId,
					downloadPath: params.downloadPath,
				},
			);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async exportActivityObsidian(params: {
		folderPath: string;
		fileName: string;
		content: string;
		fileFormat: string;
	}): Promise<ProviderSuccessResponse> {
		try {
			const result = (await window.electron.ipcRenderer.invoke(
				Channels.ACTIVITY_EXPORT_OBSIDIAN,
				params,
			)) as Promise<ProviderSuccessResponse>;
			return result;
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async exportActivityManual(params: {
		target: Providers;
		activityId: string;
	}): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(
				Channels.ACTIVITY_EXPORT_MANUAL,
				params,
			);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async getImportLog(params: {
		provider?: Providers;
	}): Promise<ProviderSuccessResponse<{ data: IImportLogEntry[] }>> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_IMPORT_LOG,
				params,
			);
			return { success: true, data };
		} catch (err) {
			return { success: false, error: (err as Error).message };
		}
	}

	async getInbodyData(params: {
		type: InbodyType;
	}): Promise<ProviderSuccessResponse<{ data: IInbodyData[] }>> {
		try {
			const data = await window.electron.ipcRenderer.invoke(
				Channels.DB_INBODY_DATA,
				params,
			);
			return {
				success: true,
				data,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async createInbodyData(
		data: IInbodyCreateInput,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.DB_INBODY_CREATE, data);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}

	async updateInbodyData(
		data: IInbodyUpdateInput,
	): Promise<ProviderSuccessResponse> {
		try {
			await window.electron.ipcRenderer.invoke(Channels.DB_INBODY_UPDATE, data);
			return {
				success: true,
			};
		} catch (err) {
			return {
				success: false,
				error: (err as Error).message,
			};
		}
	}
}
