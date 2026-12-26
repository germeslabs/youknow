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
import { ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import {
	AppHeader,
	AppNavigation,
	type NavigationProps,
} from "#/widgets/application-shell";
import { Button } from "@/components/ui/button";
import { connection } from "./agent-example";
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
	home: "When a forecast is wrong, the seller pays",
	market: "Market",
	sellers: "Sellers",
};
const hrefs = { market: "#market", sellers: "#sellers" };
export function ApplicationExamples() {
	const [current, setCurrent] = useState<NavigationProps["current"]>("home");
	const heading = useRef<HTMLHeadingElement>(null);
	function open(section: NavigationProps["current"]) {
		setCurrent(section);
		heading.current?.focus();
	}
	const navigation = { current, hrefs, onNavigate: open };
	return (
		<>
			<AppHeader
				className="-mx-5 md:-mx-10"
				{...navigation}
				homeHref="#home"
				onHome={() => open("home")}
				action={
					<ConnectAgent connection={connection}>
						<Button size="sm" className="max-md:px-2.5">
							Connect an agent
						</Button>
					</ConnectAgent>
				}
			/>
			<Example number="01" title="Application shell">
				<div className="grid min-w-0 gap-4">
					<h3
						ref={heading}
						tabIndex={-1}
						className="scroll-my-24 outline-none font-heading text-3xl"
					>
						{titles[current]}
					</h3>
					{current === "home" ? (
						<div className="flex flex-wrap gap-3">
							<ConnectAgent connection={connection}>
								<Button>Connect an agent</Button>
							</ConnectAgent>
							<Button variant="outline" onClick={() => open("market")}>
								Watch the market
							</Button>
						</div>
					) : (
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
