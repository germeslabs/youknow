"use client";
import type { Asset } from "#/features/product-display";
import { AssetIcon } from "#/features/product-display";
import {
	CouponBand,
	Denomination,
	Plate,
	papers,
	Rim,
	type Stock,
} from "./large-artwork";
import styles from "./large-banknote.module.css";
import { paperFor, type Tier } from "./press";

export type NoteFace = {
	asset: Asset;
	/** Null for an unanswered coin or a skipped call. */
	answer: { rises: boolean; sure: number } | null;
	outcome?: "Right" | "Wrong";
	/** Signed price change, including the percent sign, or a short note for the seller. */
	detail?: string;
};

export type NoteCoupon = { label: string; value: string; unit?: string };
export type LargeBanknoteProps = {
	/** The full address seeds the engraved plate. */
	address: string;
	coupons?: readonly NoteCoupon[];
	/** Separate the final payment from the rest of the note. */
	torn?: boolean;
} & (
	| {
			state: "sealed" | "never" | "cancelled";
			assets: readonly Asset[];
			faces?: never;
	  }
	| { state: "draft" | "opened"; faces: readonly NoteFace[]; assets?: never }
);

const names = {
	sealed: "Sealed forecast",
	never: "Never opened forecast",
	cancelled: "Cancelled forecast",
	draft: "Your forecast",
	opened: "Opened forecast",
};
const coins: Record<string, string> = {
	ETH: "Ethereum",
	SOL: "Solana",
	BTC: "Bitcoin",
};

function stock(state: LargeBanknoteProps["state"], face: NoteFace): Stock {
	if (state === "sealed" || state === "never") return "navy";
	if (state === "cancelled") return 0;
	return face.answer ? paperFor(face.answer.sure) : "blank";
}

function Face({
	face,
	state,
	right,
}: {
	face: NoteFace;
	state: LargeBanknoteProps["state"];
	right: boolean;
}) {
	const { asset, answer, outcome, detail } = face;
	const paper = stock(state, face);
	const blank = {
		sealed: "Up or not? Sealed",
		never: "Never opened",
		cancelled: "No end price",
		draft: "No answer yet",
		opened: "Skipped",
	};
	return (
		<div className={styles.face} data-paper={paper} data-right={right}>
			<p className="flex items-center gap-2">
				<AssetIcon asset={asset} decorative className="size-4 text-ink" />
				{coins[asset.symbol] ?? asset.symbol}
			</p>
			<div className={styles.denom}>
				<Denomination
					paper={paper}
					right={right}
					text={answer ? `${answer.sure}%` : asset.symbol}
				/>
				{answer && <span className="sr-only"> sure</span>}
			</div>
			<p>
				{answer ? (
					<>
						<strong>{answer.rises ? "Will rise" : "Won’t rise"}</strong>
						{(outcome || detail) && <br />}
						{outcome && (
							<strong
								className={
									outcome === "Right" ? "text-[#00614e]" : "text-[#9f2e17]"
								}
							>
								<span aria-hidden="true">
									{outcome === "Right" ? "✓ " : "✕ "}
								</span>
								{outcome}
							</strong>
						)}
						{outcome && detail ? ", " : null}
						{detail}
					</>
				) : (
					blank[state]
				)}
			</p>
		</div>
	);
}

export function LargeBanknote(props: LargeBanknoteProps) {
	const { state, address, coupons = [], torn } = props;
	const faces: readonly NoteFace[] = props.assets
		? props.assets.map((asset) => ({ asset, answer: null }))
		: props.faces;
	const stocks = faces.map((face) => stock(state, face));
	const left = stocks[0] ?? (state === "cancelled" ? 0 : "navy"),
		right = stocks.at(-1) ?? left;
	const tier = stocks.reduce<Tier>(
		(level, p) => (typeof p === "number" && p !== 0 && p > level ? p : level),
		left === "navy" || stocks.every((p) => p === "blank") ? 80 : 60,
	);
	const background =
		stocks.length === 3
			? `linear-gradient(90deg, ${papers[left].paper} 30%, ${papers[stocks[1] ?? left].paper} 50% 74%, ${papers[right].paper} 78%)`
			: `linear-gradient(90deg, ${papers[left].paper} 30%, ${papers[right].paper} 70%)`;
	const rim = <Rim left={left} right={right} />;
	return (
		<div className={styles.frame}>
			<figure
				aria-label={names[state]}
				className={styles.note}
				data-dark={left === "navy"}
				data-torn={torn}
				data-coins={faces.length}
				data-coupons={coupons.length}
			>
				<div className={styles.body} style={{ background }}>
					<div className={styles.top}>{rim}</div>
					{faces.map((face, i) => (
						<Face
							key={face.asset.symbol}
							face={face}
							state={state}
							right={i === faces.length - 1 && i > 0}
						/>
					))}
					<div
						className={styles.plate}
						style={{
							background: `linear-gradient(90deg,${papers[left].plate},${papers[right].plate})`,
						}}
					>
						<Plate left={left} right={right} address={address} tier={tier} />
					</div>
					<div className={styles.bottom}>{rim}</div>
					{state === "cancelled" && (
						<span className={styles.stamp}>Cancelled</span>
					)}
				</div>
				{coupons.map(({ label, value, unit }) => (
					<div
						key={label}
						className={styles.coupon}
						style={{ background: papers[right].paper }}
					>
						<div className={styles.top}>{rim}</div>
						<span>{label}</span>
						<div className={styles.band}>
							<CouponBand paper={right} />
						</div>
						<b>
							{value}
							{unit && <small>{unit}</small>}
						</b>
						<div className={styles.bottom}>{rim}</div>
					</div>
				))}
			</figure>
		</div>
	);
}
