import { AppType, type StravaPushSubscription } from "@repo/types";
import { cn } from "@repo/ui";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useDataClient, useTheme } from "../../contexts/index.js";
import { Box } from "../Box.js";
import { Button } from "../Button.js";
import { SectionContainer } from "../SectionContainer.js";
import { Text } from "../Text.js";

const stravaSkeletonIds = ["one", "two", "three"] as const;

// Subscriptions are managed through the API, which only the webapp talks to.
export function StravaWebhooksSection() {
	const { type } = useDataClient();
	return type === AppType.DESKTOP ? null : <StravaWebhooks />;
}

function StravaWebhooks() {
	const { client } = useDataClient();
	const { isDarkMode } = useTheme();
	const [subscriptions, setSubscriptions] = useState<StravaPushSubscription[]>(
		[],
	);
	const [callbackUrl, setCallbackUrl] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const hasActiveSubscription = subscriptions.length > 0;
	const skeletonClassName = cn(
		"animate-pulse rounded-lg",
		isDarkMode ? "bg-gray-700/70" : "bg-gray-200",
	);

	const loadSubscriptions = useCallback(async () => {
		setIsLoading(true);
		setIsRefreshing(true);
		setError(null);

		const result = await client.getStravaSubscriptions();
		if (result.success) {
			setSubscriptions(result.data);
		} else {
			setError(result.error);
		}

		setIsLoading(false);
		setIsRefreshing(false);
	}, [client]);

	useEffect(() => {
		void loadSubscriptions();
	}, [loadSubscriptions]);

	const handleCreateSubscription = async () => {
		const trimmedCallbackUrl = callbackUrl.trim();
		if (!trimmedCallbackUrl) {
			setError("Enter a callback URL before creating a subscription.");
			return;
		}

		setIsSubmitting(true);
		setError(null);
		const result = await client.createStravaSubscription(trimmedCallbackUrl);
		if (result.success) {
			setCallbackUrl("");
			await loadSubscriptions();
		} else {
			setError(result.error);
		}
		setIsSubmitting(false);
	};

	const handleDeleteSubscription = async (id: number) => {
		setIsSubmitting(true);
		setError(null);
		const result = await client.deleteStravaSubscription(id);
		if (result.success) {
			await loadSubscriptions();
		} else {
			setError(result.error);
		}
		setIsSubmitting(false);
	};

	return (
		<Box
			title="Webhooks"
			description="Manage the callback endpoints Strava uses to deliver webhook events to this app."
			classes="overflow-hidden"
		>
			<SectionContainer hasBorder>
				<div className="flex flex-col gap-3 lg:flex-row-reverse">
					<Button
						variant="ghost"
						onClick={() => loadSubscriptions()}
						disabled={isLoading || isSubmitting || isRefreshing}
						className="rounded-lg"
					>
						<span className="inline-flex items-center gap-2">
							<RefreshCw
								size={16}
								className={isRefreshing ? "animate-spin" : undefined}
							/>
							Refresh
						</span>
					</Button>
				</div>
			</SectionContainer>

			{error ? (
				<SectionContainer>
					<div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900/70 dark:bg-red-950/40">
						<Text text={error} />
					</div>
				</SectionContainer>
			) : null}

			{isLoading ? (
				<>
					<SectionContainer hasBorder>
						<div className="space-y-3">
							<div className={cn(skeletonClassName, "h-8 w-56")} />
							<div className={cn(skeletonClassName, "h-11 w-full")} />
							<div className={cn(skeletonClassName, "h-4 w-full max-w-2xl")} />
							<div className={cn(skeletonClassName, "h-11 w-56")} />
						</div>
					</SectionContainer>

					<SectionContainer>
						<div className="space-y-3">
							{stravaSkeletonIds.map((id) => (
								<div
									key={id}
									className="rounded-lg border border-slate-200 px-4 py-4 dark:border-slate-800"
								>
									<div className="space-y-3">
										<div className={cn(skeletonClassName, "h-5 w-full")} />
										<div className={cn(skeletonClassName, "h-4 w-32")} />
									</div>
								</div>
							))}
						</div>
					</SectionContainer>
				</>
			) : hasActiveSubscription ? (
				<SectionContainer title="Active Subscriptions">
					<div className="space-y-3">
						{subscriptions.map((subscription) => (
							<div
								key={subscription.id}
								className="flex flex-col gap-3 rounded-lg border border-slate-200 px-4 py-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between"
							>
								<div className="min-w-0 space-y-1">
									<Text text={subscription.callbackUrl} className="break-all" />
									<Text
										variant="description"
										text={`Subscription ID ${subscription.id}`}
									/>
								</div>
								<Button
									variant="danger"
									onClick={() => handleDeleteSubscription(subscription.id)}
									disabled={isSubmitting}
									className="rounded-lg"
								>
									<span className="inline-flex items-center gap-2">
										<Trash2 size={16} />
										Delete
									</span>
								</Button>
							</div>
						))}
					</div>
				</SectionContainer>
			) : (
				<SectionContainer title="Create Subscription">
					<div className="space-y-3">
						<label
							htmlFor="strava-callback-url"
							className="block text-sm font-medium text-current"
						>
							Callback URL
						</label>
						<input
							id="strava-callback-url"
							type="url"
							value={callbackUrl}
							onChange={(event) => setCallbackUrl(event.target.value)}
							placeholder="https://your-api.vercel.app/api/webhook/strava"
							className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition-colors placeholder:text-gray-400 focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-200 disabled:cursor-not-allowed disabled:opacity-60"
						/>
						<Text
							variant="description"
							text="Use the public API webhook endpoint that Strava should call for activity create and update events."
						/>
						<Button
							onClick={handleCreateSubscription}
							disabled={isSubmitting || !callbackUrl.trim()}
							className="rounded-lg"
						>
							<span className="inline-flex items-center gap-2">
								<Plus size={16} />
								Create Subscription
							</span>
						</Button>
					</div>
				</SectionContainer>
			)}
		</Box>
	);
}
