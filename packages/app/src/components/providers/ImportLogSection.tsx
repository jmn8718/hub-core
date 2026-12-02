import type { IImportLogEntry, ImportOutcome, Providers } from "@repo/types";
import { cn } from "@repo/ui";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Routes } from "../../constants.js";
import { useDataClient } from "../../contexts/index.js";
import { Box } from "../Box.js";
import { Button } from "../Button.js";

const OUTCOMES: Record<ImportOutcome, { label: string; className: string }> = {
	added: { label: "Added", className: "bg-green-100 text-green-800" },
	linked: { label: "Linked", className: "bg-blue-100 text-blue-800" },
	skipped: { label: "Skipped", className: "bg-gray-100 text-gray-700" },
	refused: { label: "Refused", className: "bg-yellow-100 text-yellow-800" },
	failed: { label: "Failed", className: "bg-red-100 text-red-800" },
};

export function ImportLogSection({ provider }: { provider: Providers }) {
	const { client } = useDataClient();
	const [entries, setEntries] = useState<IImportLogEntry[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(true);

	const load = useCallback(async () => {
		setIsLoading(true);
		const result = await client.getImportLog({ provider });
		if (result.success) {
			setEntries(result.data);
			setError(null);
		} else {
			setError(result.error);
		}
		setIsLoading(false);
	}, [client, provider]);

	useEffect(() => {
		void load();
	}, [load]);

	const counts = entries.reduce<Partial<Record<ImportOutcome, number>>>(
		(acc, entry) => {
			acc[entry.outcome] = (acc[entry.outcome] ?? 0) + 1;
			return acc;
		},
		{},
	);

	return (
		<Box
			title="Import log"
			description={`What recent syncs and uploads did with each ${provider} activity. Activities that were already linked are not listed.`}
		>
			<div className="space-y-3">
				<div className="flex flex-wrap items-center gap-2">
					{(Object.keys(OUTCOMES) as ImportOutcome[])
						.filter((outcome) => counts[outcome])
						.map((outcome) => (
							<span
								key={outcome}
								className={cn(
									"rounded-full px-2 py-1 text-xs font-medium",
									OUTCOMES[outcome].className,
								)}
							>
								{counts[outcome]} {OUTCOMES[outcome].label.toLowerCase()}
							</span>
						))}
					<Button
						variant="ghost"
						onClick={() => load()}
						disabled={isLoading}
						className="ml-auto rounded-lg"
					>
						<span className="inline-flex items-center gap-2">
							<RefreshCw
								size={16}
								className={isLoading ? "animate-spin" : undefined}
							/>
							Refresh
						</span>
					</Button>
				</div>
				{error ? <p className="text-sm text-red-700">{error}</p> : null}
				{!isLoading && !error && entries.length === 0 ? (
					<p className="text-sm text-gray-500">Nothing imported yet.</p>
				) : null}
				<ul className="divide-y divide-gray-200 text-sm">
					{entries.map((entry) => (
						<li
							key={entry.id}
							className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
						>
							<span
								className={cn(
									"rounded-full px-2 py-0.5 text-xs font-medium",
									OUTCOMES[entry.outcome]?.className,
								)}
							>
								{OUTCOMES[entry.outcome]?.label ?? entry.outcome}
							</span>
							<span className="text-gray-500">
								{new Date(entry.createdAt).toLocaleString()}
							</span>
							{entry.activityId ? (
								<Link
									to={`${Routes.DETAILS}/${entry.activityId}`}
									className="font-mono text-gray-900 underline"
								>
									{entry.providerActivityId}
								</Link>
							) : (
								<span className="font-mono">{entry.providerActivityId}</span>
							)}
							{entry.message ? (
								<span className="w-full text-gray-600">{entry.message}</span>
							) : null}
						</li>
					))}
				</ul>
			</div>
		</Box>
	);
}
