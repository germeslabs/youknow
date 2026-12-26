"use client";

import { useMemo } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Card } from "@/components/ui/card";
import { balance, count, plural } from "./format";
import { LinesChart } from "./lines-chart";
import type { Account, Deal } from "./model";
import { EDGE, edgesOf } from "./more";
import { useClock, usePage } from "./page-context";
import { Section } from "./section";

/** So many rounds show how the money goes lately. */
const ROUNDS = 24;

/** What the deals brought each account over the last rounds, added up round after round. */
function resultsOf(
	accounts: readonly Account[],
	closed: readonly Deal[],
	side: "seller" | "buyer",
) {
	const rounds = [...new Set(closed.map(({ entry }) => entry.round))]
		.sort((one, other) => one.end - other.end)
		.slice(-ROUNDS);
	const placeInTime = new Map(rounds.map((round, i) => [round, i + 1]));
	const isRecent = ({ entry }: Deal) => placeInTime.has(entry.round);
	const active = accounts.filter(({ sold, bought }) =>
		(side === "seller" ? sold : bought).some(isRecent),
	);
	const lines = edgesOf(
		active
			.map((account) => {
				const values = Array.from({ length: rounds.length + 1 }, () => 0);
				for (const { entry, gain } of side === "seller"
					? account.sold
					: account.bought) {
					const i = placeInTime.get(entry.round);
					// What the buyers gained the seller lost, and the other way round.
					if (i !== undefined)
						values[i] = (values[i] ?? 0) + (side === "seller" ? -gain : gain);
				}
				let value = 0;
				for (const [i, change] of values.entries()) {
					value += change;
					values[i] = value;
				}
				return { account, values, end: value };
			})
			.sort((one, other) => other.end - one.end),
	);
	return { rounds, lines, active: active.length };
}

/** Who made money lately and who lost it, one line for each account. */
export function ResultsChart({
	accounts,
	side,
	title,
}: {
	accounts: readonly Account[];
	side: "seller" | "buyer";
	title: string;
}) {
	const { market, navigation } = usePage();
	const clockOf = useClock();
	// The page renders every second, and there can be thousands of accounts.
	const { rounds, lines, active } = useMemo(
		() => resultsOf(accounts, market.closed, side),
		[accounts, market.closed, side],
	);
	const [first, last] = [rounds[0], rounds.at(-1)];
	if (!first || !last || rounds.length < 2) return null;
	const isCut = lines.length < active;
	return (
		<Section
			title={title}
			text={`USDC in the last ${plural(rounds.length, "round")}${isCut ? `. The ${EDGE} best and the ${EDGE} worst of ${count(active)}` : ""}`}
		>
			<Card tone="paper" size="summary">
				<LinesChart
					points={Array.from(
						{ length: rounds.length + 1 },
						(_, i) => i / rounds.length,
					)}
					from={clockOf(first.start)}
					to={clockOf(last.end)}
					lines={lines.map(({ account, values, end }) => ({
						id: account.address,
						name: account.name,
						mark: (
							<AgentMark
								address={account.address}
								className="size-6 max-md:size-5"
							/>
						),
						values,
						text: balance(end),
						link: navigation.linkTo({
							card: { kind: side, key: account.address },
						}),
					}))}
				/>
			</Card>
		</Section>
	);
}
