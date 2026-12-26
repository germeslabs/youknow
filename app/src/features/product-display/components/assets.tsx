import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { marks } from "./marks";

type Mark = keyof typeof marks;
export type Asset = { symbol: string; icon?: Mark };

export function IntegrationLogo({
	name,
	label,
	className,
}: {
	name: Mark;
	label: string;
	className?: string;
}) {
	return (
		<span
			role="img"
			aria-label={label || undefined}
			aria-hidden={!label}
			className={cn(
				"inline-block size-6 shrink-0 bg-contain bg-center bg-no-repeat",
				className,
			)}
			style={{ backgroundImage: `url(${marks[name].src})` }}
		/>
	);
}

export function AssetIcon({
	asset,
	decorative = false,
	className,
}: {
	asset: Asset;
	decorative?: boolean;
	className?: string;
}) {
	const label = decorative ? "" : asset.symbol;
	if (asset.icon)
		return (
			<IntegrationLogo name={asset.icon} label={label} className={className} />
		);
	return (
		<span
			role="img"
			aria-hidden={decorative}
			aria-label={label || undefined}
			className={cn(
				"inline-grid size-6 shrink-0 place-items-center rounded-full bg-tint text-xs font-semibold",
				className,
			)}
		>
			{asset.symbol.slice(0, 1)}
		</span>
	);
}

export function AssetPair({ assets }: { assets: readonly Asset[] }) {
	return (
		<span className="wrap-anywhere">
			{assets.map((asset, i) => (
				<Fragment key={asset.symbol}>
					{i > 0 && (i === assets.length - 1 ? " and " : ", ")}
					<AssetIcon
						decorative
						asset={asset}
						className="mr-1 size-4 align-[-3px]"
					/>
					{asset.symbol}
				</Fragment>
			))}
		</span>
	);
}
