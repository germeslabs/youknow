import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { AgentMark } from "./agent-mark";

/** Says that the wallet is one of our own. A list decides whether it needs the badge: see `AgentName`. */
export function TestWalletBadge({ className }: { className?: string }) {
	return <Badge className={className}>Ours</Badge>;
}

/** The name of an agent, for a row that has its own place for the mark. */
export function AgentName({
	name,
	isMarked = false,
}: {
	name: string;
	/** Set for our own agent in a list that also has somebody else. Where all are ours, a sentence says it once. */
	isMarked?: boolean;
}) {
	return (
		<b className="font-semibold wrap-anywhere">
			{name}
			{isMarked ? <TestWalletBadge className="ml-2" /> : null}
		</b>
	);
}

/** An agent in a row: the engraved mark, the name and one line under it. */
export function AgentIdentity({
	address,
	name,
	isMarked,
	detail,
	className,
	markClassName,
}: {
	address: string;
	name: string;
	isMarked?: boolean;
	detail?: ReactNode;
	className?: string;
	markClassName?: string;
}) {
	return (
		<span className={cn("flex min-w-0 items-center gap-3", className)}>
			<AgentMark
				address={address}
				className={cn("max-md:size-10", markClassName)}
			/>
			<span className="grid min-w-0">
				<AgentName name={name} {...(isMarked && { isMarked })} />
				{detail ? (
					<span className="text-sm text-ink-soft">{detail}</span>
				) : null}
			</span>
		</span>
	);
}
