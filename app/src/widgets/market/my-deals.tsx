"use client";

import { useState } from "react";
import {
	DealRow,
	type DealState,
	exactAmount,
	LoadMoreButton,
	RoundCountdown,
} from "#/features/market";
import { type Asset, AssetPair } from "#/features/product-display";
import { paperFor, Rim } from "#/widgets/banknotes";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { SectionHeader } from "@/components/ui/section-header";
import { sellerCells } from "./cells";
import { DealNote } from "./deal-note";
import { type AgentWallet, WalletCards, type Wallets } from "./deal-wallets";
import { totals } from "./totals";

export type Deal = {
	id: string;
	/** A bought forecast of somebody, or a forecast of this wallet. */
	kind: "bought" | "sold";
	seller: string;
	name?: string;
	held?: bigint;
	copiesSold?: string;
	/** Omit until the buyer has opened it. */
	confidence?: number;
	assets: readonly Asset[];
	time: string;
	state: DealState;
	href: string;
};

type FinishedDeal = Deal & { state: Extract<DealState, { kind: "finished" }> };

const ROWS = 6;
const line = "min-w-0 border-t-[1.5px] border-ink";

const shows = {
	all: { label: "All", fits: () => true },
	more: {
		label: "Got more",
		fits: ({ kind, state }: FinishedDeal) =>
			kind === "bought" && state.back > state.paid,
	},
	paid: {
		label: "Paid",
		fits: ({ kind, state }: FinishedDeal) =>
			kind === "bought" && state.back < state.paid,
	},
	sold: {
		label: "My forecasts",
		fits: ({ kind }: FinishedDeal) => kind === "sold",
	},
};
type Show = keyof typeof shows;

function isFinished(deal: Deal): deal is FinishedDeal {
	return deal.state.kind === "finished";
}

function row(deal: Deal, agent?: AgentWallet) {
	const { avatar, seller } = sellerCells(deal.seller);
	return (
		<DealRow
			key={deal.id}
			avatar={avatar}
			title={
				deal.kind === "sold"
					? agent
						? "Its forecast"
						: "Your forecast"
					: (deal.name ?? seller)
			}
			coins={<AssetPair assets={deal.assets} />}
			detail={deal.time}
			state={deal.state}
			isDeposit={deal.kind === "sold"}
			href={deal.href}
		/>
	);
}

const link =
	"cursor-pointer underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-blue";
function ActiveNote({ deal, agent }: { deal: Deal; agent?: AgentWallet }) {
	const { state, confidence, kind, held, seller } = deal;
	if (state.kind === "finished") return null;
	const sold = kind === "sold";
	const paper =
		confidence !== undefined ? paperFor(confidence) : sold ? 0 : "navy";
	return (
		<li>
			<a
				href={deal.href}
				className="group block rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-blue"
			>
				<DealNote
					address={seller}
					paper={paper}
					title={
						sold
							? agent
								? "Its forecast"
								: "Your forecast"
							: (deal.name ?? `${seller.slice(0, 6)}…${seller.slice(-4)}`)
					}
					detail={
						sold ? (
							(deal.copiesSold ?? deal.time)
						) : held === undefined ? (
							<AssetPair assets={deal.assets} />
						) : (
							`Bought for ${exactAmount(held)}`
						)
					}
					value={
						state.kind === "counting" ? (
							"Waiting"
						) : (
							<RoundCountdown
								until={state.kind === "waiting" ? state.opensAt : state.endsAt}
							/>
						)
					}
					caption={
						state.kind === "waiting"
							? `until ${deal.time.split(" to ")[0]}`
							: state.kind === "counting"
								? "for the price"
								: !agent && paper === "navy"
									? "left, tap to open it"
									: "until the end"
					}
				/>
			</a>
		</li>
	);
}

export function MyDeals({
	deals,
	wallets,
}: {
	deals: readonly Deal[];
	wallets?: Wallets;
}) {
	const [selected, setSelected] = useState<string>();
	const agent = wallets?.agents.find((item) => item.address === selected);
	return (
		<div className="grid min-w-0 gap-8">
			{wallets && (
				<WalletCards
					wallets={wallets}
					selected={agent?.address ?? wallets.owner.address}
					onSelect={setSelected}
				/>
			)}
			<WalletDeals
				key={agent?.address ?? "owner"}
				deals={agent?.deals ?? deals}
				agent={agent}
				onHide={() => {
					if (agent) wallets?.onHide(agent.address);
					setSelected(undefined);
				}}
			/>
		</div>
	);
}

function WalletDeals({
	deals,
	agent,
	onHide,
}: {
	deals: readonly Deal[];
	agent?: AgentWallet;
	onHide: () => void;
}) {
	const [show, setShow] = useState<Show>("all");
	const [all, setAll] = useState(false);
	const active = deals.filter((deal) => !isFinished(deal));
	const history = deals.filter(isFinished);
	const shown = history.filter(shows[show].fits);
	const rows = all ? shown : shown.slice(0, ROWS);
	const { paid, back, result, sign, held } = totals(
		history.map((deal) => deal.state),
		active,
	);
	const stats = [
		[
			`${agent?.name ?? "You"} ${sign < 0 ? "spent" : "made"}`,
			result,
			sign > 0 ? "text-good" : "",
		],
		["Paid", paid],
		["Came back", back],
		["In active deals", held],
	] as const;
	return (
		<>
			<section
				aria-label="Summary"
				className="min-w-0 overflow-hidden rounded-lg border border-line bg-white px-[18px] pb-[18px] md:px-6"
			>
				<div aria-hidden="true" className="relative -mx-6 mb-4 h-5">
					<Rim left={80} right={80} />
				</div>
				<dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
					{stats.map(([label, value, color]) => (
						<div key={label}>
							<dt className="text-sm text-ink-soft">{label}</dt>
							<dd
								className={`font-heading text-[23px] leading-[1.3] font-medium tracking-tight wrap-anywhere md:text-[28px] ${color ?? ""}`}
							>
								{value}
							</dd>
						</div>
					))}
				</dl>
				<p className="mt-2 text-sm text-ink-soft">
					USDC, {history.length} finished{" "}
					{history.length === 1 ? "deal" : "deals"}.
					{agent && (
						<>
							{" "}
							{agent.name} trades by itself, you only watch.{" "}
							<a href={agent.taskHref} className={link}>
								What to ask it
							</a>{" "}
							or{" "}
							<button type="button" onClick={onHide} className={link}>
								stop showing it
							</button>
							.
						</>
					)}
				</p>
			</section>
			<section className="grid min-w-0 gap-4">
				<SectionHeader
					level={3}
					title={
						<>
							Active{" "}
							{active.length > 0 && (
								<span className="text-ink-soft">{active.length}</span>
							)}
						</>
					}
				/>
				{active.length > 0 ? (
					<ul
						aria-label="Active deals"
						className="grid min-w-0 gap-4 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]"
					>
						{active.map((deal) => (
							<ActiveNote key={deal.id} deal={deal} agent={agent} />
						))}
					</ul>
				) : (
					<div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-line p-6">
						<p>
							{agent
								? `${agent.name} has nothing running now.`
								: "Nothing is running now."}
						</p>
						{agent ? (
							<Button asChild>
								<a href={agent.taskHref}>Give it a task</a>
							</Button>
						) : (
							<div className="grid gap-2 sm:flex">
								<Button asChild>
									<a href="/prototype.html?s=g2">See what’s on sale</a>
								</Button>
								<Button asChild variant="outline">
									<a href="/prototype.html?s=s1">Sell a forecast</a>
								</Button>
							</div>
						)}
					</div>
				)}
			</section>
			<section className="grid min-h-[660px] min-w-0 content-start gap-4 md:min-h-[640px]">
				<SectionHeader
					level={3}
					title="History"
					className="[&>div]:items-center [&>div]:gap-y-3"
					action={
						history.length > 0 && (
							<fieldset
								aria-label="Show"
								className="flex min-w-0 flex-wrap gap-2 text-base"
							>
								{(Object.keys(shows) as Show[]).map((key) => {
									const count = history.filter(shows[key].fits).length;
									return key === "sold" && !count ? null : (
										<Chip
											key={key}
											pressed={key === show}
											onClick={() => {
												setShow(key);
												setAll(false);
											}}
										>
											{key === "sold" && agent
												? "Its forecasts"
												: shows[key].label}{" "}
											<span className="font-normal text-ink-soft">{count}</span>
										</Chip>
									);
								})}
							</fieldset>
						)
					}
				/>
				{rows.length ? (
					<ul aria-label="Finished deals" className={line}>
						{rows.map((deal) => row(deal, agent))}
					</ul>
				) : (
					<p className="text-ink-soft">
						{history.length
							? "No deals match this filter."
							: "Finished deals will be here, with what came back."}
					</p>
				)}
				{rows.length < shown.length && (
					<LoadMoreButton
						next={shown.length - rows.length}
						onLoadMore={() => setAll(true)}
					/>
				)}
			</section>
		</>
	);
}
