import type {
	IDbActivity,
	IDbActivityLap,
	IDbGear,
	Providers,
} from "@repo/types";

export interface IInsertActivityLapPayload extends Omit<IDbActivityLap, "id"> {}

export interface IInsertActivityPayload {
	activity: {
		data: Omit<IDbActivity, "id">;
		providerActivity?: {
			id: string;
			provider: Providers;
			original: boolean;
			timestamp: number;
			data: string;
		};
	};
	laps?: IInsertActivityLapPayload[];
	gears?: IInsertGearPayload[];
	// Laps are only written to an activity that has none, so a re-sync keeps
	// lap edits and the laps of the provider that came first. Set this to
	// overwrite them (lap regeneration).
	replaceLaps?: boolean;
}

export interface IInsertGearPayload {
	data: Omit<IDbGear, "id">;
	providerGear: {
		id: string;
		provider: Providers;
		data: string;
	};
}
