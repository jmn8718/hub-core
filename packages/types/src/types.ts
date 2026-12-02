import type {
	ActivitySubType,
	ActivityType,
	GearType,
	InbodyType,
	LapIdentifier,
	Providers,
} from "./enums.js";

export type ProviderSuccessResponse<T = unknown> =
	| (T & { success: true })
	| { success: false; error: string };

export type ActivityRegenerationFailure = {
	activityId: string;
	provider?: Providers;
	providerActivityId?: string;
	error: string;
};

export type ActivityRegenerationSummary = {
	total: number;
	eligible: number;
	regenerated: number;
	skipped: number;
	failed: number;
	failures: ActivityRegenerationFailure[];
};

export type ProviderActivityLapBackfillFailure = {
	activityId: string;
	providerActivityId: string;
	error: string;
};

export type ProviderActivityLapBackfillSummary = {
	total: number;
	synced: number;
	failed: number;
	failures: ProviderActivityLapBackfillFailure[];
};

export interface IOverviewData {
	distance: number;
	count: number;
	month: string;
}

export interface IWeeklyOverviewData {
	distance: number;
	duration: number;
	activeDays: number;
	weekStart: string;
}

export interface IDailyOverviewData {
	date: string;
	distance: number;
	duration: number;
	count: number;
}

type ActivityHeartRateMetadata = {
	averageHeartRate?: number;
	maximumHeartRate?: number;
};

export type RunningActivityMetadata = ActivityHeartRateMetadata & {
	averagePace?: number;
};

export type CyclingActivityMetadata = ActivityHeartRateMetadata & {
	averageSpeed?: number;
};

export type SwimActivityMetadata = ActivityHeartRateMetadata & {
	laps?: number;
	length?: number;
};

export type NonActivityMetadata = Record<string, unknown>;

export type ActivityMetadata = NonActivityMetadata | SwimActivityMetadata;

export interface IDbActivityLap {
	id: string;
	lapNumber: number;
	identifier: LapIdentifier;
	distance: number;
	elapsedTime: number;
	movingTime: number;
	averageHeartRate?: number;
	maximumHeartRate?: number;
}

type DbActivityBase = {
	id: string;
	name: string;
	timestamp: number;
	timezone: string;
	distance: number;
	duration: number;
	manufacturer: string;
	device?: string;
	locationName: string;
	locationCountry: string;
	startLatitude: number;
	startLongitude: number;
	notes?: string;
	insight?: string;
	description?: string;
	metadata?: ActivityMetadata;
	type: ActivityType;
	subtype?: ActivitySubType;
	isEvent: 0 | 1;
};

export type SwimActivity = DbActivityBase & {
	type: ActivityType.SWIM;
	metadata?: SwimActivityMetadata;
};

export type NonSwimActivity = DbActivityBase & {
	type: Exclude<ActivityType, ActivityType.SWIM>;
	metadata?: NonActivityMetadata;
};

export type IDbActivity = SwimActivity | NonSwimActivity;

export interface IActivityCreateInput {
	name: string;
	type: ActivityType;
	timestamp: string;
	timezone?: string;
	durationSeconds?: number;
	distanceMeters?: number;
	notes?: string;
	insight?: string;
	description?: string;
	metadata?: ActivityMetadata | SwimActivityMetadata;
	locationName?: string;
	locationCountry?: string;
	subtype?: ActivitySubType;
	isEvent?: boolean;
}

export interface IGearCreateInput {
	name: string;
	code: string;
	type: GearType;
	brand?: string;
	dateBegin?: string;
	maximumDistance?: number;
}

export interface IGear {
	id: string;
	type: GearType;
}

export interface IGearConnection {
	provider: Providers;
	providerId: string;
}

export interface IConnection {
	provider: Providers;
	id: string;
	original: 0 | 1;
}

export type DbActivityPopulated = IDbActivity & {
	connections: IConnection[];
	gears: IGear[];
	laps: IDbActivityLap[];
};

export type ActivitiesData = {
	count: number;
	data: DbActivityPopulated[];
	cursor: string;
};

export interface IDbGear {
	id: string;
	name: string;
	code: string;
	dateBegin?: string;
	dateEnd?: string;
	maximumDistance: number;
	type: GearType;
	brand: string;
	providerConnections?: IGearConnection[];
	// New activities of this type (from a device whose name contains
	// autoAssignDevice, when set) are linked to this gear on import.
	autoAssignType?: ActivityType | null;
	autoAssignDevice?: string | null;
}

export interface IDbGearWithDistance extends IDbGear {
	distance: number;
	activities: number;
	duration: number;
	// Only filled by getGear (the gear details page).
	components?: IGearComponent[];
}

// A part installed on a gear; usage counts the gear's activities between
// installedAt and removedAt (epoch ms).
export interface IGearComponent {
	id: string;
	gearId: string;
	name: string;
	maximumDistance: number;
	installedAt: number;
	removedAt: number | null;
	distance: number;
	duration: number;
	activities: number;
}

export type IGearComponentInput = Pick<
	IGearComponent,
	"gearId" | "name" | "maximumDistance" | "installedAt" | "removedAt"
> & { id?: string };

export type GearsData = {
	data: IDbGearWithDistance[];
	count: number;
	cursor: string;
};

export type BasicValue = string | boolean | number;
export type Value = BasicValue | Record<string, BasicValue>;

export interface LoginCredentials {
	username: string;
	password: string;
}

// TODO this should be removed and it should use the auth flow of the user and store tokens accordingly
export interface ApiCredentials {
	refreshToken: string;
	accessToken?: string;
	externalId?: string;
}

export interface StravaClientOptions {
	accessToken?: string;
	clientId: string;
	clientSecret: string;
	redirectUri?: string;
}

export interface StravaPushSubscription {
	id: number;
	callbackUrl: string;
	createdAt?: string;
	updatedAt?: string;
}

export type StravaCredentials = ApiCredentials & StravaClientOptions;

export type ConnectCredentials = LoginCredentials | ApiCredentials;

export interface IInbodyData {
	id: string;
	timestamp: string;
	weight: number;
	bodyFat: number;
	muscleMass: number;
	bmi: number;
	percentageBodyFat: number;
	leanCore?: number | null;
	leanLeftArm?: number | null;
	leanRightArm?: number | null;
	leanLeftLeg?: number | null;
	leanRightLeg?: number | null;
	fatCore?: number | null;
	fatLeftArm?: number | null;
	fatRightArm?: number | null;
	fatLeftLeg?: number | null;
	fatRightLeg?: number | null;
	compositionBodyWater?: number | null;
	compositionProtein?: number | null;
	compositionMinerals?: number | null;
	compositionBodyFat?: number | null;
	type: InbodyType;
}

export interface IInbodyCreateInput {
	type: InbodyType;
	timestamp: string;
	weight: number;
	bodyFat: number;
	muscleMass: number;
	bmi: number;
	percentageBodyFat: number;
	leanCore?: number | null;
	leanLeftArm?: number | null;
	leanRightArm?: number | null;
	leanLeftLeg?: number | null;
	leanRightLeg?: number | null;
	fatCore?: number | null;
	fatLeftArm?: number | null;
	fatRightArm?: number | null;
	fatLeftLeg?: number | null;
	fatRightLeg?: number | null;
	compositionBodyWater?: number | null;
	compositionProtein?: number | null;
	compositionMinerals?: number | null;
	compositionBodyFat?: number | null;
}

export interface IInbodyUpdateInput extends IInbodyCreateInput {
	id: string;
}

export interface IConfiguredProvidersData {
	providers: Providers[];
}

// What a sync or upload did with one provider activity. Activities that were
// already linked are not logged, so re-syncs do not flood the log.
export type ImportOutcome =
	| "added"
	| "linked"
	| "skipped"
	| "refused"
	| "failed";

export interface IImportLogEntry {
	id: string;
	createdAt: string;
	provider: Providers;
	providerActivityId: string;
	activityId: string | null;
	outcome: ImportOutcome;
	message: string;
}
