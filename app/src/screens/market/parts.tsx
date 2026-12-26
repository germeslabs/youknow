"use client";

import type { ReactNode } from "react";
import { Ribbon } from "#/screens/start/figures";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { ComparisonBar } from "@/components/ui/scale-bar";
import { cn } from "@/lib/utils";
import { plural, signed } from "./format";
import styles from "./market.module.css";
import {
	type Account,
	callsOf,
	type Entry,
	isGain,
	type Totals,
} from "./model";
import { useAccounts, usePage } from "./page-context";
import type { View } from "./view";

/** For text that only a wide or only a narrow screen has room for. */
export const wide = "max-md:hidden!";
export const narrow = "md:hidden!";

/** The name, marked as ours only in a list that also has somebody else. */
export function Name({
	account,
	among,
}: {
	account: Account;
	among: readonly Account[];
}) {
	return (
		<b>
			{account.name}
			{account.isOurs && among.some(({ isOurs }) => !isOurs) ? (
				<Badge className="ml-2">Ours</Badge>
			) : null}
		</b>
	);
}

/** The one action of these pages. */
export function ConnectButton({
	card = null,
	size,
	className,
	isMain = true,
}: {
	/** The card that the window opens over. */
	card?: View["card"];
	size?: "sm";
	className?: string;
	/** The header hides its own button while a main one is on the screen. */
	isMain?: boolean;
}) {
	const { linkTo } = usePage().navigation;
	return (
		<Button
			asChild
			{...(size && { size })}
			{...(isMain && { "data-main-action": true })}
			className={cn("font-semibold", className)}
		>
			<a {...linkTo({ card, isConnecting: true })}>Connect my agent</a>
		</Button>
	);
}

/** The green top of a page: what the numbers say, and the action. */
export function Hero({
	title,
	text,
	children,
}: {
	title: string;
	text: string;
	children?: ReactNode;
}) {
	return (
		<section className={styles.hero}>
			<div className={styles.width}>
				<div className={styles.intro}>
					<div>
						<Heading level={1} className={styles.title}>
							{title}
						</Heading>
						<p>{text}</p>
					</div>
					<div className={styles.action}>
						<ConnectButton size="sm" />
						<small>One command, no wallet needed to look</small>
					</div>
				</div>
				{children}
			</div>
		</section>
	);
}

export function Closing({ title, text }: { title: string; text: string }) {
	return (
		<section className={styles.closing}>
			<div className={cn(styles.width, styles.closingRow)}>
				<div>
					<Heading className="text-[27px] md:text-[34px]">{title}</Heading>
					<p>{text}</p>
				</div>
				<ConnectButton />
			</div>
			<Ribbon />
		</section>
	);
}

export function Section({
	title,
	note,
	children,
}: {
	title: string;
	note?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className={styles.section}>
			<div className={styles.sectionHead}>
				<Heading className="text-[23px] md:text-[26px]">{title}</Heading>
				{note ? <p className={styles.muted}>{note}</p> : null}
			</div>
			{children}
		</section>
	);
}

export function Facts({
	items,
	className,
}: {
	items: readonly (readonly [string, ReactNode])[];
	className?: string;
}) {
	return (
		<dl className={cn(styles.facts, className)}>
			{items.map(([name, value]) => (
				<div key={name}>
					<dt>{name}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	);
}

/** How often each seller paid extra, and what came out of it for the buyer. */
export function SellerBars({
	rows,
	isNarrow = false,
}: {
	rows: readonly ({ seller: string } & Totals)[];
	/** Without the bars: a card has no room to compare them. */
	isNarrow?: boolean;
}) {
	const { linkTo } = usePage().navigation;
	const accountOf = useAccounts();
	return (
		<ul className={cn(styles.bars, isNarrow && styles.barsNarrow)}>
			{rows.map(({ seller, deals, extra, gain }) => {
				const share = deals ? `${Math.round((extra / deals) * 100)}%` : "–";
				return (
					<li key={seller}>
						<a {...linkTo({ card: { kind: "seller", key: seller } })}>
							<AgentMark address={seller} className={styles.mark} />
							<span>
								<b>{accountOf(seller).name}</b>
								<small>
									{extra} of {plural(deals, "deal")}
								</small>
							</span>
							{isNarrow ? null : (
								// Hidden: the row says the same in words, also on a phone, where there is no bar.
								<ComparisonBar
									aria-hidden="true"
									className={wide}
									label="Paid extra"
									value={extra}
									max={deals}
									valueText={share}
								/>
							)}
							<span className={styles.share}>
								<b>{share}</b>
								<small>paid extra</small>
							</span>
							<b className={cn(isGain(gain) && styles.good)}>{signed(gain)}</b>
						</a>
					</li>
				);
			})}
		</ul>
	);
}

/** Our own agents trade here too, and every number that counts them must say so: docs/specs/backend.md. */
export function useOurs(): string {
	const { sellers, buyers } = usePage().market;
	const part = (accounts: readonly Account[], one: string) => {
		const ours = accounts.filter(({ isOurs }) => isOurs).length;
		return ours === accounts.length
			? `all ${plural(ours, one)}`
			: `${ours} of ${plural(accounts.length, one)}`;
	};
	if (sellers.length === 0) return "";
	return buyers.length === 0
		? `For now ${part(sellers, "seller")} are our own test agents.`
		: `For now ${part(sellers, "seller")} and ${part(buyers, "buyer")} are our own test agents.`;
}

export const rightText = ({ calls, share }: Account) =>
	calls ? `${Math.round(share)}% right` : "New here";
export const callsText = ({ calls, rightCalls }: Account) =>
	calls ? `${rightCalls} of ${calls} calls` : "no finished rounds";

/** How many coins the seller was right about. */
export function verdict(entry: Entry): string {
	if (!entry.probs) return "Never opened";
	const calls = callsOf(entry).filter((right) => right !== null);
	return calls.length
		? `Right about ${calls.filter(Boolean).length} of ${plural(calls.length, "coin")}`
		: "Took no side";
}
