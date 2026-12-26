import { CurrencyAmount, IntegrationLogo } from "#/features/product-display";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";
import {
	AppNavigation,
	type NavigationProps,
	openInPage,
} from "./app-navigation";

type BalanceProps = {
	/** In USDC, "15.00". Null while nobody knows it, so that the page never shows an invented zero. */
	balance: string | null;
	onOpen: () => void;
};
export function WalletBalance({ balance, onOpen }: BalanceProps) {
	return (
		<Button
			size="sm"
			variant="secondary"
			className="min-w-0 px-2 lg:px-3.5"
			onClick={onOpen}
		>
			<IntegrationLogo name="usdc" label="" className="size-[18px]" />
			<span className="min-w-0 leading-tight">
				{balance === null ? (
					<>
						<span aria-hidden="true">–</span>
						<span className="sr-only">Balance not known yet, </span>
					</>
				) : (
					<CurrencyAmount value={balance} currency="" />
				)}
				<span className="block text-xs text-ink-soft">test USDC</span>
			</span>
			<span className="sr-only">My deals</span>
		</Button>
	);
}

export function AppHeader({
	wallet,
	homeHref,
	onHome,
	className,
	...navigation
}: NavigationProps & {
	wallet: BalanceProps | { onConnect: () => void };
	homeHref: string;
	className?: string;
	onHome?: () => void;
}) {
	return (
		<header
			className={cn(
				"sticky top-0 z-5 border-b text-ink",
				navigation.current === "home"
					? "border-transparent bg-[#9cd9c3]"
					: "border-line bg-ground",
				className,
			)}
		>
			<div className="mx-auto flex min-h-[60px] max-w-[1128px] items-center gap-3 px-5 md:min-h-[68px] md:px-6 lg:gap-8">
				<a
					href={homeHref}
					onClick={onHome ? openInPage(onHome) : undefined}
					className="shrink-0 py-2 focus-visible:outline-brand-blue"
				>
					<Logo
						label="Know, home"
						className="h-[25px] w-[83px] lg:h-7 lg:w-[93px]"
					/>
				</a>
				<AppNavigation {...navigation} />
				<div className="ml-auto min-w-0">
					{"balance" in wallet ? (
						<WalletBalance {...wallet} />
					) : (
						<Button size="sm" onClick={wallet.onConnect}>
							Log in
						</Button>
					)}
				</div>
			</div>
		</header>
	);
}
