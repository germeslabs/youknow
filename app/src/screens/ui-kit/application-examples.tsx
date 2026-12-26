"use client";
import { useRef, useState } from "react";
import {
	AddressDisplay,
	type Asset,
	AssetPair,
	CurrencyAmount,
	IntegrationLogo,
	PriceChange,
} from "#/features/product-display";
import {
	AppHeader,
	AppNavigation,
	type NavigationProps,
} from "#/widgets/application-shell";
import { Button } from "@/components/ui/button";
import { Example } from "./example";

const address = "0x4f1b81ce91e90c7c67f7987254b634e1fe03a2c8";
const rounds = [
	{
		assets: [
			{ symbol: "ETH", icon: "eth" },
			{ symbol: "SOL", icon: "sol" },
		],
		change: "1.24",
	},
	{
		assets: [{ symbol: "BTC" }, { symbol: "ETH", icon: "eth" }],
		change: "-0.08",
	},
	{ assets: [{ symbol: "SOL", icon: "sol" }], change: "0.00" },
] as const satisfies readonly { assets: readonly Asset[]; change: string }[];
const titles = {
	home: "When a forecast is wrong, you get paid",
	market: "Market",
	sellers: "Sellers",
	forecast: "Make a forecast",
	agent: "Connect your agent",
	deals: "My deals",
};
const hrefs = {
	market: "#market",
	sellers: "#sellers",
	forecast: "#forecast",
	agent: "#agent",
	deals: "#deals",
};
export function ApplicationExamples() {
	const [current, setCurrent] = useState<NavigationProps["current"]>("market");
	const [connected, setConnected] = useState(false);
	const heading = useRef<HTMLHeadingElement>(null);
	function open(section: NavigationProps["current"]) {
		setCurrent(section);
		heading.current?.focus();
	}
	function connect(value: boolean) {
		setConnected(value);
		heading.current?.focus();
	}
	const navigation = {
		current,
		hrefs,
		onNavigate: open,
		activeDeals: connected ? 1 : 0,
	};
	return (
		<>
			<AppHeader
				className="-mx-4 sm:-mx-6"
				{...navigation}
				homeHref="#home"
				onHome={() => open("home")}
				wallet={
					connected
						? { balance: "15.00", onOpen: () => open("deals") }
						: { onConnect: () => connect(true) }
				}
			/>
			<Example
				number="01"
				title="Application shell"
				controls={
					connected ? (
						<Button
							size="sm"
							variant="secondary"
							onClick={() => connect(false)}
						>
							Log out
						</Button>
					) : undefined
				}
			>
				<div aria-live="polite" className="grid min-w-0 gap-3">
					<h3
						ref={heading}
						tabIndex={-1}
						className="scroll-my-24 focus-visible:outline-brand-blue font-heading text-3xl"
					>
						{titles[current]}
					</h3>
					{current === "home" && (
						<Button
							className="justify-self-start"
							onClick={() => open("market")}
						>
							Open market
						</Button>
					)}
					{current === "deals" && !connected ? (
						<p>Log in to see what you bought and what came back.</p>
					) : connected ? (
						<p>
							Connected as <AddressDisplay address={address} compact />
						</p>
					) : (
						<p>Browsing as a guest</p>
					)}
					{(current === "market" ||
						current === "forecast" ||
						(current === "deals" && connected)) && (
						<p>
							<AssetPair assets={rounds[0].assets} /> ·{" "}
							<CurrencyAmount value="5.00" />
						</p>
					)}
				</div>
			</Example>
			<Example number="02" title="Round assets and changes">
				{rounds.map((round) => (
					<div
						key={round.change}
						className="flex flex-wrap justify-between gap-2"
					>
						<AssetPair assets={round.assets} />
						<PriceChange percent={round.change} />
					</div>
				))}
			</Example>
			<Example number="03" title="Amounts and addresses">
				<div className="grid min-w-0 gap-3">
					<CurrencyAmount value="9007199254740993.000001" />
					<CurrencyAmount signed value="0.00" />
					<CurrencyAmount signed value="0.21" />
					<CurrencyAmount signed value="-3.26" />
					<AddressDisplay address={address} />
					<AddressDisplay address={address} compact />
				</div>
			</Example>
			<Example number="04" title="Works with">
				<div className="flex flex-wrap gap-6">
					{(
						[
							["claude", "Claude"],
							["openai", "ChatGPT"],
							["cursor", "Cursor"],
							["pyth", "Pyth"],
							["base", "Base"],
						] as const
					).map(([name, label]) => (
						<span key={name} className="inline-flex items-center gap-2">
							<IntegrationLogo name={name} label="" />
							{label}
						</span>
					))}
				</div>
			</Example>
			<AppNavigation {...navigation} mobile />
		</>
	);
}
