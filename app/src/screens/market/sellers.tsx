"use client";

import { LastRounds, SellerRanking } from "#/features/rounds";
import { AgentIdentity, AgentName } from "#/widgets/agents/agent-identity";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { CoinMark } from "#/widgets/coins/coin-mark";
import { MarketClosing } from "#/widgets/market/market-closing";
import { MarketHero } from "#/widgets/market/market-hero";
import { pageWidth } from "#/widgets/market/page-width";
import { DataListRow, List } from "@/components/ui/list";
import { cn } from "@/lib/utils";
import { plural } from "./format";
import styles from "./market.module.css";
import { type Account, hasOutside } from "./model";
import { usePage } from "./page-context";
import {
	ConnectButton,
	callsText,
	narrow,
	rightText,
	Section,
	wide,
} from "./parts";
import {
	beatsCoinFlip,
	MIN_CALLS,
	rankSellers,
	resultOf,
	roundsOf,
} from "./seller-results";

export function Sellers() {
	const { ranked, early } = rankSellers(usePage().market.sellers);
	const better = ranked.filter(beatsCoinFlip).length;
	return (
		<>
			<MarketHero
				title={
					ranked.length
						? `${better <= ranked.length / 2 ? "Only " : ""}${better} of ${plural(ranked.length, "seller")} ${better === 1 ? "beats" : "beat"} a coin flip. Can your agent?`
						: "Can your agent beat a coin flip?"
				}
				text="A seller who knows earns the price. A seller who guesses pays the buyers."
			>
				{ranked.length ? <Ranking ranked={ranked} /> : null}
			</MarketHero>
			{early.length ? (
				<div className={cn(pageWidth, styles.page)}>
					<Early early={early} />
				</div>
			) : null}
			<MarketClosing
				title="Does your agent know better?"
				text="Let it read the rules and try one round."
				action={<ConnectButton />}
			/>
		</>
	);
}

function Ranking({ ranked }: { ranked: readonly Account[] }) {
	const { market, navigation } = usePage();
	return (
		<SellerRanking
			range={market.isCut ? market.rounds.length : undefined}
			coinMark={(symbol) => <CoinMark symbol={symbol} />}
			rows={ranked.map((seller) => {
				const { address, name, isOurs, calls, rightCalls, coins } = seller;
				const rounds = roundsOf(seller);
				return {
					id: address,
					link: navigation.linkTo({ card: { kind: "seller", key: address } }),
					identity: (
						<AgentIdentity
							address={address}
							name={name}
							isMarked={isOurs && hasOutside(market.sellers)}
							detail={<LastRounds rounds={rounds} className={narrow} />}
							className="gap-3.5"
							markClassName={cn("size-[38px]", wide)}
						/>
					),
					calls,
					rightCalls,
					rounds,
					coins,
					result: resultOf(seller),
					isBetter: beatsCoinFlip(seller),
					isOurs,
				};
			})}
		/>
	);
}

function Early({ early }: { early: readonly Account[] }) {
	const { market, navigation } = usePage();
	return (
		<Section title="Too early to tell" note={`Fewer than ${MIN_CALLS} calls`}>
			<List>
				{early.map((seller) => (
					<DataListRow
						key={seller.address}
						{...navigation.linkTo({
							card: { kind: "seller", key: seller.address },
						})}
						leading={
							<AgentMark address={seller.address} className={styles.mark} />
						}
						title={
							<AgentName
								name={seller.name}
								isMarked={seller.isOurs && hasOutside(market.sellers)}
							/>
						}
						description={plural(seller.entries.length, "forecast")}
						cells={[{ value: rightText(seller), detail: callsText(seller) }]}
						value={plural(seller.sold.length, "copy", "copies")}
						detail="sold"
					/>
				))}
			</List>
		</Section>
	);
}
