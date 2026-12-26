import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type RoundOption = {
	id: string;
	/** The time and the coins, "12:00 to 12:55, ETH and SOL": rounds of one hour can differ only in coins. */
	label: string;
};

/** The choice of one round. The arrows go through the same list as the menu. */
export function RoundSelector({
	rounds,
	value,
	onValueChange,
	children,
}: {
	/** The latest first. */
	rounds: readonly RoundOption[];
	value: string;
	onValueChange: (id: string) => void;
	/** What happened in the chosen round, such as the change of its prices. */
	children?: ReactNode;
}) {
	const index = rounds.findIndex((round) => round.id === value);
	const step = (
		name: string,
		icon: "arrow-left" | "arrow-right",
		to: number,
	) => {
		const target = index === -1 ? undefined : rounds[to];
		return (
			<IconButton
				size="sm"
				variant="secondary"
				aria-label={name}
				// A truly disabled button would lose the keyboard focus at the end of the list.
				aria-disabled={!target}
				className={cn(!target && "cursor-not-allowed opacity-45")}
				onClick={() => target && onValueChange(target.id)}
			>
				<Icon name={icon} />
			</IconButton>
		);
	};
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2">
			<Select
				aria-label="Round"
				value={value}
				onChange={(event) => onValueChange(event.target.value)}
				// A line of its own on a phone: cut off, "BTC and ETH" would read as "BTC".
				className="min-w-0 basis-full md:w-72 md:basis-auto"
			>
				{rounds.map((round) => (
					<option key={round.id} value={round.id}>
						{round.label}
					</option>
				))}
			</Select>
			{step("Earlier round", "arrow-left", index + 1)}
			{step("Later round", "arrow-right", index - 1)}
			{children ? (
				<div
					role="status"
					className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft"
				>
					{children}
				</div>
			) : null}
		</div>
	);
}
