import { GearType, type IDbGearWithDistance, Providers } from "@repo/types";
import { cn } from "@repo/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Bounce, toast } from "react-toastify";
import { Box } from "../components/Box.js";
import { Text } from "../components/Text.js";
import { ComponentsSection, GearCard } from "../components/index.js";
import { useDataClient, useLoading, useTheme } from "../contexts/index.js";
import { useWebCachedReadRefresh } from "../hooks/useWebCachedReadRefresh.js";
import { generateExternalGearLink } from "../utils/providers.js";
import { actionButtonBaseClass } from "../utils/style.js";

const providersList = [Providers.GARMIN, Providers.COROS, Providers.STRAVA];

export function GearDetails() {
	const { client } = useDataClient();
	const { setLocalLoading } = useLoading();
	const { colors, isDarkMode } = useTheme();
	const { gearId } = useParams();
	const [gear, setGear] = useState<IDbGearWithDistance | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [pendingProvider, setPendingProvider] = useState<Providers | null>(
		null,
	);

	const loadGear = useCallback(
		async ({
			showLoading = true,
			showErrors = true,
		}: {
			showLoading?: boolean;
			showErrors?: boolean;
		} = {}) => {
			if (!gearId) {
				const message = "Missing gear ID.";
				if (showErrors) {
					toast.error(message, { transition: Bounce });
				}
				setLoadError(message);
				setIsLoading(false);
				return null;
			}
			if (showLoading) {
				setIsLoading(true);
			}
			setLoadError(null);
			const result = await client.getGear(gearId);
			if (!result.success || !result.data) {
				const message = result.success
					? "We couldn't find that gear."
					: result.error;
				if (showErrors) {
					toast.error(message, { transition: Bounce });
				}
				setGear(null);
				setLoadError(message);
				if (showLoading) {
					setIsLoading(false);
				}
				return null;
			}
			setGear(result.data);
			setLoadError(null);
			if (showLoading) {
				setIsLoading(false);
			}
			return result.data;
		},
		[client, gearId],
	);

	useEffect(() => {
		void loadGear();
	}, [loadGear]);

	useWebCachedReadRefresh(["getGear"], async () => {
		await loadGear({ showLoading: false, showErrors: false });
	});

	const connectionMap = useMemo(() => {
		if (!gear?.providerConnections) return new Map<Providers, string>();
		return new Map(
			gear.providerConnections.map((connection) => [
				connection.provider,
				connection.providerId,
			]),
		);
	}, [gear?.providerConnections]);

	const handleOpenProvider = async (
		provider: Providers,
		providerId: string,
	) => {
		try {
			await client.openLink(generateExternalGearLink(provider, providerId));
		} catch (error) {
			toast.error((error as Error).message, { transition: Bounce });
		}
	};

	const handleConnect = async (provider: Providers) => {
		if (!gear) return;
		setPendingProvider(provider);
		setLocalLoading(true);
		try {
			const result = await client.providerGearCreate(provider, gear.id);
			if (!result.success) {
				throw new Error(result.error);
			}
			await loadGear();
			toast.success(`${provider} gear linked.`, { transition: Bounce });
		} catch (error) {
			toast.error((error as Error).message, { transition: Bounce });
		} finally {
			setPendingProvider(null);
			setTimeout(() => setLocalLoading(false), 200);
		}
	};

	const handleDeleteProviderGear = async (provider: Providers) => {
		if (!gear) return;
		setPendingProvider(provider);
		setLocalLoading(true);
		try {
			const result = await client.providerGearDelete(provider, gear.id);
			if (!result.success) {
				throw new Error(result.error);
			}
			await loadGear();
			toast.success(`${provider} gear deleted.`, { transition: Bounce });
		} catch (error) {
			toast.error((error as Error).message, { transition: Bounce });
		} finally {
			setPendingProvider(null);
			setTimeout(() => setLocalLoading(false), 200);
		}
	};

	if (isLoading) {
		return (
			<div
				// biome-ignore lint/a11y/useSemanticElements: <explanation>
				role="status"
				aria-live="polite"
				className={cn(
					"flex items-center justify-center py-10",
					colors.description,
				)}
			>
				Loading gear…
			</div>
		);
	}

	if (!gear) {
		return (
			<div
				role="alert"
				className={cn(
					"flex flex-col items-center justify-center gap-3 py-10 text-center",
					colors.description,
				)}
			>
				<p>{loadError || "Gear not found."}</p>
				<button
					type="button"
					onClick={() => {
						void loadGear();
					}}
					className={cn(actionButtonBaseClass, colors.buttonSecondary)}
				>
					Try again
				</button>
			</div>
		);
	}

	return (
		<div className="space-y-4">
			<GearCard
				data={gear}
				isEditable
				maxDistanceEditable={gear.type === GearType.SHOES}
			/>
			{gear.type === GearType.BIKE ? (
				<ComponentsSection
					gear={gear}
					onChange={() => loadGear({ showLoading: false })}
				/>
			) : null}
			<Box
				title="Provider Connections"
				description="Check whether this gear is linked in each provider, or create the link."
			>
				<div className="space-y-3">
					{providersList.map((provider) => {
						const providerId = connectionMap.get(provider);
						const isConnecting = pendingProvider === provider;
						return (
							<div
								key={provider}
								className="flex min-w-0 flex-col gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700 md:flex-row md:items-center md:justify-between"
							>
								<div className="min-w-0 flex-1">
									<Text className="text-sm font-semibold" text={provider} />
									<Text
										className="break-all pt-1 text-xs"
										variant="description"
										text={
											providerId
												? `Linked as gear ${providerId}`
												: "Not linked yet"
										}
									/>
								</div>
								<div className="flex flex-wrap items-center gap-3">
									<span
										className={cn(
											"px-2 py-1 text-xs font-semibold rounded-full",
											colors.providers[provider],
										)}
									>
										{provider}
									</span>
									{providerId ? (
										<>
											<button
												type="button"
												onClick={() => handleOpenProvider(provider, providerId)}
												className={cn(
													"rounded px-3 py-1 text-xs font-medium border",
													isDarkMode
														? "border-gray-600 text-gray-200 hover:bg-gray-700"
														: "border-gray-300 text-gray-700 hover:bg-gray-100",
												)}
											>
												Open in provider
											</button>
											<button
												type="button"
												onClick={() => handleDeleteProviderGear(provider)}
												disabled={isConnecting}
												className={cn(
													"rounded px-3 py-1 text-xs font-medium border",
													isDarkMode
														? "border-red-500/40 text-red-300 hover:bg-red-500/10"
														: "border-red-300 text-red-700 hover:bg-red-50",
													isConnecting && "opacity-60 cursor-not-allowed",
												)}
											>
												{isConnecting ? "Deleting..." : "Delete from provider"}
											</button>
										</>
									) : (
										<button
											type="button"
											onClick={() => handleConnect(provider)}
											disabled={isConnecting}
											className={cn(
												"rounded px-3 py-1 text-xs font-medium border",
												isDarkMode
													? "border-gray-600 text-gray-200 hover:bg-gray-700"
													: "border-gray-300 text-gray-700 hover:bg-gray-100",
												isConnecting && "opacity-60 cursor-not-allowed",
											)}
										>
											{isConnecting ? "Linking..." : "Create and link"}
										</button>
									)}
								</div>
							</div>
						);
					})}
				</div>
			</Box>
		</div>
	);
}
