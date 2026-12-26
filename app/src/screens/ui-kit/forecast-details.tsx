import {
	answerOf,
	buyerPayout,
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	isRight,
	probabilityOf,
	returnLimits,
	sellerGain,
} from "#/features/forecast";
import { paperFor } from "#/widgets/banknotes";
import { ForecastSteps } from "#/widgets/forecast";
import { Heading } from "@/components/ui/heading";
import { SectionHeader } from "@/components/ui/section-header";
import { cn } from "@/lib/utils";
import {
	endings,
	openedFacts,
	sealedForecast,
	seller,
	times,
} from "./forecast-example-data";

const { price, assets } = sealedForecast;
const papers = { 60: "bg-[#fbe7cb]", 70: "bg-[#e8e2fa]", 80: "bg-[#ddf3ea]" };
const levels = [60, 70, 80] as const;
const cases = [
	["Wrong about both", "The seller pays you"],
	["Right about one", "A little more comes back"],
	["Right about both", "You paid for a good forecast"],
] as const;

/** Example outcomes for two calls with the same confidence. No sealed answers enter this table. */
const rows = cases.map(([label, hint], right) => ({
	label,
	hint,
	amounts: levels.map((sure) => {
		const probability = probabilityOf({ rises: true, sure });
		const facts = openedFacts(
			assets.map((asset, i) => [asset, probability, i < right, ""]),
		);
		return { sure, back: buyerPayout(facts, price) };
	}),
}));

function Returns() {
	const title = `What comes back from your ${formatExactUsdc(price)} USDC`;
	return (
		<section className="@container grid min-w-0 gap-4">
			<SectionHeader
				level={3}
				title={title}
				description={`It depends on how sure ${seller.name} was and which answers were right.`}
			/>
			<table
				aria-label={title}
				className="w-full table-fixed border-separate border-spacing-x-[3px] text-[13px] @[480px]:border-spacing-x-1.5 @[480px]:text-base"
			>
				<thead>
					<tr>
						<th scope="col" className="w-[36%] @[480px]:w-2/5">
							<span className="sr-only">Result</span>
						</th>
						{levels.map((level) => (
							<th
								key={level}
								scope="col"
								className={cn("h-11 rounded-t-lg font-semibold", papers[level])}
							>
								{level}% sure
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map(({ label, hint, amounts }) => (
						<tr key={label}>
							<th
								scope="row"
								className="border-b border-line py-3 text-left font-semibold"
							>
								{label}
								<small className="block text-xs font-normal text-ink-soft @[480px]:text-sm">
									{hint}
								</small>
							</th>
							{amounts.map(({ sure, back }) => (
								<td
									key={sure}
									className={cn(
										"border-b border-line text-center font-heading text-[clamp(13px,4.6cqw,24px)] tracking-tight",
										back > price && "text-good",
									)}
								>
									{formatUsdc(back)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			<p className="text-sm text-ink-soft">
				If the seller never opens the forecast, you get{" "}
				{formatUsdc(returnLimits(price).neverOpened)} USDC back.
			</p>
		</section>
	);
}

export const pastRounds = [
	{ round: 13, facts: endings["Both right"].facts },
	{ round: 12, facts: endings["One of two, the seller loses"].facts },
	{ round: 11, facts: endings.Cancelled.facts },
	{ round: 10, facts: endings["Both wrong"].facts },
];
export type PastRound = (typeof pastRounds)[number];

function Previous({ onOpen }: { onOpen: (item: PastRound) => void }) {
	return (
		<section className="@container grid min-w-0 gap-4">
			<Heading level={3}>What {seller.name} said before</Heading>
			<ul className="divide-y divide-line border-t border-ink">
				{pastRounds.map((item) => {
					const { round, facts } = item;
					const back = buyerPayout(facts, price);
					const change = -sellerGain(facts, price, 1);
					return (
						<li key={round}>
							<button
								type="button"
								onClick={() => onOpen(item)}
								className="grid w-full cursor-pointer grid-cols-2 items-center gap-2 py-3 text-left text-sm hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 @[510px]:grid-cols-[68px_1fr_1fr_auto]"
							>
								<span>
									<strong>{round}:00</strong>
									<span className="block text-ink-soft">Round {round}</span>
								</span>
								{facts.calls ? (
									facts.calls.map((call) => {
										const answer = answerOf(call.probability);
										const right = isRight(call);
										return (
											<span
												key={call.asset.symbol}
												className={cn(
													"rounded-md px-2 py-1.5",
													answer && papers[paperFor(answer.sure)],
												)}
											>
												<strong>
													{call.asset.symbol}{" "}
													{answer
														? `${answer.rises ? "↑" : "↓"} ${answer.sure}%`
														: "skipped"}
												</strong>
												{answer && (
													<span
														className={cn(
															"block",
															right ? "text-[#00614e]" : "text-[#9f2e17]",
														)}
													>
														{right ? "✓ Right" : "✕ Wrong"}
													</span>
												)}
											</span>
										);
									})
								) : (
									<span className="col-span-2">Cancelled, no end price</span>
								)}
								<span className="col-start-2 row-start-1 text-right @[510px]:col-start-4">
									<strong className={change > 0n ? "text-good" : undefined}>
										{formatSignedUsdc(change)}
									</strong>
									<span className="block text-ink-soft">
										{formatUsdc(back)} back of {formatExactUsdc(price)}
									</span>
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

export function ForecastDetails({
	stage,
	onOpen,
}: {
	stage: "sale" | "running" | "bought" | "ready" | "open";
	onOpen: (item: PastRound) => void;
}) {
	const running = stage !== "sale" && stage !== "bought";
	const visitor = stage === "running";
	const who = visitor ? "Buyers" : "You";
	return (
		<>
			<ForecastSteps
				title="How it goes"
				current={stage === "sale" ? 0 : 1}
				steps={[
					[
						running ? `Before ${times.starts}` : "Now",
						`${who} ${stage === "sale" ? "pay" : "paid"} ${formatExactUsdc(price)}`,
						"The contract holds the money.",
					],
					[
						running ? "Now" : times.starts,
						`${who} read two answers`,
						`Will ETH and SOL be higher at ${times.ends}? See how sure ${seller.name} is.`,
					],
					[
						times.ends,
						"The prices decide",
						visitor
							? "A wrong forecast pays the buyers. A good one pays the seller."
							: "A wrong forecast pays you. A good one pays the seller.",
					],
				]}
			/>
			{!running && <Returns />}
			<Previous onOpen={onOpen} />
		</>
	);
}
