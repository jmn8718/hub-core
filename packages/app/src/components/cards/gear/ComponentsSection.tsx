import { formatDate } from "@repo/dates";
import type { IDbGearWithDistance, IGearComponent } from "@repo/types";
import { type FormEvent, useState } from "react";
import { Bounce, toast } from "react-toastify";
import { useDataClient } from "../../../contexts/index.js";
import { formatDistance, formatDuration } from "../../../utils/formatters.js";
import { Box } from "../../Box.js";
import { getPercentageColor } from "./index.js";

const inputClass =
	"rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";
const buttonClass =
	"rounded border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-60";

const todayKey = () => new Date().toLocaleDateString("en-CA");

// Today means "now", so a swap between two rides on the same day lands
// between them; an earlier date means the start of that day.
const toInstantFromDateKey = (dateKey: string) =>
	dateKey === todayKey() ? Date.now() : new Date(`${dateKey}T00:00`).getTime();

export function ComponentsSection({
	gear,
	onChange,
}: {
	gear: IDbGearWithDistance;
	onChange: () => Promise<unknown>;
}) {
	const { client } = useDataClient();
	const [name, setName] = useState("");
	const [maxKm, setMaxKm] = useState("");
	const [dateKey, setDateKey] = useState(todayKey());
	const [replacing, setReplacing] = useState<IGearComponent | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const components = gear.components ?? [];
	const installed = components.filter((c) => c.removedAt === null);
	const removed = components.filter((c) => c.removedAt !== null);

	const save = async (
		data: Parameters<typeof client.saveComponent>[0],
	): Promise<boolean> => {
		const result = await client.saveComponent(data);
		if (!result.success) {
			toast.error(result.error, { transition: Bounce });
		}
		return result.success;
	};

	const remove = async (component: IGearComponent, at = Date.now()) =>
		save({
			id: component.id,
			gearId: component.gearId,
			name: component.name,
			maximumDistance: component.maximumDistance,
			installedAt: component.installedAt,
			removedAt: at,
		});

	const handleRemove = async (component: IGearComponent) => {
		setIsSaving(true);
		await remove(component);
		await onChange();
		setIsSaving(false);
	};

	const startReplace = (component: IGearComponent) => {
		setReplacing(component);
		setName(component.name);
		setMaxKm(
			component.maximumDistance ? String(component.maximumDistance / 1000) : "",
		);
		setDateKey(todayKey());
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmedName = name.trim();
		if (!trimmedName) return;
		const installedAt = toInstantFromDateKey(dateKey);
		setIsSaving(true);
		const ok =
			(!replacing || (await remove(replacing, installedAt))) &&
			(await save({
				gearId: gear.id,
				name: trimmedName,
				maximumDistance: Math.round((Number(maxKm) || 0) * 1000),
				installedAt,
				removedAt: null,
			}));
		if (ok) {
			setName("");
			setMaxKm("");
			setReplacing(null);
		}
		await onChange();
		setIsSaving(false);
	};

	const renderUsage = (component: IGearComponent) => {
		const percentage = component.maximumDistance
			? (component.distance / component.maximumDistance) * 100
			: 0;
		return (
			<div className="space-y-1 text-xs text-gray-500">
				{component.maximumDistance > 0 ? (
					<div className="h-2 w-full rounded-full bg-gray-200">
						<div
							className={`h-2 rounded-full ${getPercentageColor(percentage)}`}
							style={{ width: `${Math.min(percentage, 100)}%` }}
						/>
					</div>
				) : null}
				<div>
					{formatDistance(component.distance)}
					{component.maximumDistance > 0
						? ` of ${formatDistance(component.maximumDistance)}`
						: ""}
					{` · ${formatDuration(component.duration)} · ${component.activities} activities`}
				</div>
			</div>
		);
	};

	return (
		<Box
			title="Components"
			description="Parts on this bike. Each one counts the bike's activities from the day it was installed until it was removed."
		>
			<div className="space-y-4">
				{installed.length === 0 ? (
					<p className="text-sm text-gray-500">No components yet.</p>
				) : null}
				<ul className="space-y-3">
					{installed.map((component) => (
						<li
							key={component.id}
							className="space-y-2 rounded-lg border border-gray-200 p-3"
						>
							<div className="flex flex-wrap items-center gap-2">
								<span className="font-semibold text-sm">{component.name}</span>
								<span className="text-xs text-gray-500">
									since {formatDate(component.installedAt)}
								</span>
								<span className="ml-auto flex gap-2">
									<button
										type="button"
										className={buttonClass}
										disabled={isSaving}
										onClick={() => startReplace(component)}
									>
										Replace
									</button>
									<button
										type="button"
										className={buttonClass}
										disabled={isSaving}
										onClick={() => handleRemove(component)}
									>
										Remove
									</button>
								</span>
							</div>
							{renderUsage(component)}
						</li>
					))}
				</ul>

				<form
					onSubmit={handleSubmit}
					className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-4"
				>
					<label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
						{replacing ? `Replace ${replacing.name} with` : "Add component"}
						<input
							className={inputClass}
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder="e.g. Shimano 105 chain"
							required
						/>
					</label>
					<label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
						Wear limit (km)
						<input
							className={`${inputClass} w-28`}
							type="number"
							min="0"
							value={maxKm}
							onChange={(event) => setMaxKm(event.target.value)}
							placeholder="optional"
						/>
					</label>
					<label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
						Installed
						<input
							className={inputClass}
							type="date"
							value={dateKey}
							max={todayKey()}
							onChange={(event) => setDateKey(event.target.value)}
							required
						/>
					</label>
					<button
						type="submit"
						disabled={isSaving}
						className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60"
					>
						{replacing ? "Replace" : "Add"}
					</button>
					{replacing ? (
						<button
							type="button"
							className={buttonClass}
							onClick={() => {
								setReplacing(null);
								setName("");
								setMaxKm("");
							}}
						>
							Cancel
						</button>
					) : null}
				</form>

				{removed.length > 0 ? (
					<details className="text-sm">
						<summary className="cursor-pointer text-gray-600">
							Removed ({removed.length})
						</summary>
						<ul className="mt-2 space-y-2">
							{removed.map((component) => (
								<li key={component.id} className="space-y-1">
									<div className="text-sm">
										{component.name}{" "}
										<span className="text-xs text-gray-500">
											{formatDate(component.installedAt)} –{" "}
											{formatDate(component.removedAt ?? 0)}
										</span>
									</div>
									{renderUsage(component)}
								</li>
							))}
						</ul>
					</details>
				) : null}
			</div>
		</Box>
	);
}
