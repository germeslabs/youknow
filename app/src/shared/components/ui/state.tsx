import type * as React from "react";

import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { Icon } from "@/components/ui/icon";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type StateProps = Omit<React.ComponentProps<"div">, "title" | "role"> & {
	title: React.ReactNode;
	/** Level of the title in the outline of the page. */
	level?: 2 | 3 | 4;
};

function State({
	title,
	level = 2,
	icon,
	action,
	className,
	children,
	...props
}: StateProps & {
	role?: "status" | "alert";
	icon?: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<div
			className={cn(
				"grid min-w-0 justify-items-start gap-4 rounded-lg border border-line bg-white p-[18px] md:p-[22px]",
				className,
			)}
			{...props}
		>
			<div className="flex min-w-0 items-start gap-3">
				{icon ? (
					<span className="flex h-[27px] shrink-0 items-center">{icon}</span>
				) : null}
				<div className="grid min-w-0 gap-1">
					<Heading level={level} size="md">
						{title}
					</Heading>
					{children ? <div className="text-ink-soft">{children}</div> : null}
				</div>
			</div>
			{action}
		</div>
	);
}

/** Nothing to show, and what to do about it: reset the filters, go to the market. */
function EmptyState({
	action,
	...props
}: StateProps & { action?: React.ReactNode }) {
	return <State data-slot="empty-state" action={action} {...props} />;
}

/** Something is on its way. Say what, and whether the page may be closed. */
function LoadingState(props: StateProps) {
	return (
		<State
			data-slot="loading-state"
			role="status"
			icon={<Spinner />}
			{...props}
		/>
	);
}

/** Something went wrong. Say what happened to the money, then offer the way out. */
function ErrorState({
	onRetry,
	retryLabel = "Try again",
	action,
	...props
}: StateProps & {
	onRetry?: () => void;
	retryLabel?: string;
	/** Another way out, next to the retry button or instead of it. */
	action?: React.ReactNode;
}) {
	return (
		<State
			data-slot="error-state"
			role="alert"
			icon={<Icon name="alert" className="text-bad" />}
			action={
				onRetry || action ? (
					<div className="flex flex-wrap gap-2.5">
						{onRetry ? (
							<Button size="sm" onClick={() => onRetry()}>
								{retryLabel}
							</Button>
						) : null}
						{action}
					</div>
				) : null
			}
			{...props}
		/>
	);
}

export { EmptyState, ErrorState, LoadingState };
