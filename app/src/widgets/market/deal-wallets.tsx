import type { ComponentProps } from "react";
import { exactAmount } from "#/features/market";
import { AddressDisplay, IntegrationLogo } from "#/features/product-display";
import { WalletOption } from "#/widgets/wallet-transactions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeader } from "@/components/ui/section-header";
import { DealNote, type DealNoteProps } from "./deal-note";
import type { Deal } from "./my-deals";

export type DealWallet = {
	address: string;
	icon: ComponentProps<typeof IntegrationLogo>["name"];
	balance: bigint;
};
export type AgentWallet = DealWallet & {
	name: string;
	deals: readonly Deal[];
	taskHref: string;
};
export type Wallets = {
	owner: DealWallet;
	agents: readonly AgentWallet[];
	connectHref: string;
	onLogOut: () => void;
	onHide: (address: string) => void;
};

const card =
	"group grid w-full min-h-[66px] md:min-h-[76px] grid-cols-[auto_minmax(0,1fr)_auto] cursor-pointer items-center gap-3.5 rounded-lg border border-line px-4 py-2 text-left leading-snug wrap-anywhere hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue";
const circle = "grid size-[42px] place-content-center rounded-full";

export function WalletCards({
	wallets: { owner, agents, connectHref, onLogOut },
	selected,
	onSelect,
}: {
	wallets: Wallets;
	selected: string;
	onSelect: (id: string) => void;
}) {
	return (
		<>
			<PageHeader
				level={2}
				title="My deals"
				actions={
					<div className="flex items-center gap-2.5 text-sm text-ink-soft">
						<IntegrationLogo name="base" label="" className="size-4" />
						Base Sepolia, test money
						<Button
							variant="secondary"
							size="sm"
							className="ml-auto shrink-0 md:ml-2"
							onClick={onLogOut}
						>
							Log out
						</Button>
					</div>
				}
			/>
			<ul
				aria-label="Wallets"
				className="grid min-w-0 gap-2 md:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] md:gap-3"
			>
				{[{ ...owner, name: "You" }, ...agents].map(
					({ address, name, icon, balance }) => (
						<li key={address}>
							<button
								type="button"
								aria-pressed={selected === address}
								onClick={() => onSelect(address)}
								className={`${card} bg-white aria-pressed:border-ink aria-pressed:bg-mint`}
							>
								<span
									className={`${circle} bg-ground group-aria-pressed:bg-white`}
								>
									<IntegrationLogo name={icon} label="" />
								</span>
								<span className="grid">
									<strong className="font-semibold">{name}</strong>{" "}
									<span className="text-sm text-ink-soft">
										<AddressDisplay address={address} compact />
									</span>
								</span>{" "}
								<span className="grid text-right">
									<strong className="font-semibold">
										{exactAmount(balance)}
									</strong>{" "}
									<small className="text-sm text-ink-soft">USDC</small>
								</span>
							</button>
						</li>
					),
				)}
				<li>
					<a href={connectHref} className={`${card} border-dashed`}>
						<span aria-hidden="true" className={`${circle} bg-tint text-xl`}>
							+
						</span>
						<span className="col-span-2 grid">
							<strong className="font-semibold">
								{agents.length ? "Add another agent" : "Connect an agent"}
							</strong>
							<small className="text-sm text-ink-soft">
								Each has a wallet of its own
							</small>
						</span>
					</a>
				</li>
			</ul>
		</>
	);
}

const options = [
	["metamask", "MetaMask", "Installed"],
	["coinbase", "Coinbase Wallet", ""],
	["wc", "WalletConnect", "Other wallets"],
] as const;
export type WalletProvider = (typeof options)[number][0];

export function VisitorDeals({
	onLogin,
	helpHref,
	connectHref,
	notes,
}: {
	onLogin: (provider: WalletProvider) => void;
	helpHref: string;
	connectHref: string;
	notes: readonly DealNoteProps[];
}) {
	return (
		<div className="grid min-w-0 gap-8">
			<div className="grid min-w-0 items-center gap-7 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:gap-10 lg:gap-16">
				<div className="grid min-w-0 gap-6">
					<PageHeader
						level={2}
						title="My deals"
						description="Log in with your wallet to see what is running, what came back and what your agents do."
					/>
					<fieldset aria-label="Wallets" className="grid min-w-0 gap-2">
						{options.map(([key, name, hint]) => (
							<WalletOption
								key={key}
								name={name}
								hint={hint}
								icon={
									<IntegrationLogo name={key} label="" className="size-7" />
								}
								onSelect={() => onLogin(key)}
							/>
						))}
					</fieldset>
					<p className="text-sm text-ink-soft">
						One free signature, no money moves.{" "}
						<a
							className="underline underline-offset-4 focus-visible:outline-brand-blue"
							href={helpHref}
						>
							I don’t have a wallet
						</a>
					</p>
				</div>
				<div aria-hidden="true" className="grid min-w-0 py-1">
					{notes.map((note) => (
						<div
							key={note.title}
							className="relative mx-[4%] first:mr-[8%] first:ml-0 not-first:-mt-[60px] last:mr-0 last:ml-[8%] md:mx-[9%] md:first:mr-[18%] md:not-first:-mt-[46px] md:last:ml-[18%]"
						>
							<DealNote {...note} />
						</div>
					))}
				</div>
			</div>
			<Card className="flex flex-wrap items-center justify-between">
				<SectionHeader
					level={3}
					title="Do you have an agent?"
					description="Add its wallet address, and its deals show up here. You don’t need to log in for that."
				/>
				<Button asChild variant="outline">
					<a href={connectHref}>Connect an agent</a>
				</Button>
			</Card>
		</div>
	);
}
