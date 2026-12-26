import { Code } from "@/components/ui/code";
import { DisplayText } from "@/components/ui/display-text";
import { Heading } from "@/components/ui/heading";
import { Icon } from "@/components/ui/icon";
import { Label } from "@/components/ui/label";
import { Link } from "@/components/ui/link";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Text } from "@/components/ui/text";
import { Example } from "./example";
import { UiKitPage } from "./ui-kit-page";

const results = [
	["Round 12", "−2.80", "bad"],
	["Round 11", "+0.34", "good"],
	["Round 10", "+11.47", "good"],
] as const;

function TypographyScreen() {
	return (
		<UiKitPage
			title="Typography"
			description="Headlines, body copy, amounts and text to copy."
		>
			<TypographyExamples />
		</UiKitPage>
	);
}

function TypographyExamples() {
	return (
		<>
			<Example number="01" title="Heading">
				<Heading level={3} size="headline">
					When a forecast is wrong, the seller pays
				</Heading>
				<Heading level={3} size="section">
					How it works
				</Heading>
				<Heading level={3} size="hero">
					Buy a forecast. If it is wrong, get paid.
				</Heading>
				<Heading level={3} size="lg">
					Will the price go up?
				</Heading>
				<Heading level={3}>What you get back</Heading>
			</Example>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="02" title="Text">
					<div className="grid gap-3">
						<Text size="lead">
							A short introduction grows on a wider screen.
						</Text>
						<Text size="detail">Details use 15 px.</Text>
						<Text size="lg">Large text introduces a page.</Text>
						<Text>
							Body text explains one thing.{" "}
							<Text asChild strong>
								<strong>You can’t cancel it.</strong>
							</Text>
						</Text>
						<Text tone="muted">Muted text adds a second line.</Text>
						<Text size="sm" tone="muted">
							Small text is for notes and times.
						</Text>
						<Text tone="good">Good news: the money came back.</Text>
						<Text tone="bad">Bad news: the payment did not go through.</Text>
					</div>
				</Example>
				<Example number="03" title="DisplayText and MoneyAmount">
					<div className="flex flex-wrap items-baseline gap-4">
						<DisplayText size="percent">80%</DisplayText>
						<MoneyAmount value="7.52" unit="USDC" />
						<MoneyAmount value="5.00" unit="USDC" size="coupon" />
					</div>
					<div className="grid gap-1">
						<Text size="sm" tone="muted">
							Your deposit
						</Text>
						<DisplayText size="lg">16.00</DisplayText>
					</div>
					<div className="grid gap-1">
						<Text size="sm" tone="muted">
							The main number of a summary
						</Text>
						<DisplayText size="summary">−12.40</DisplayText>
					</div>
					<ul className="grid gap-2">
						{results.map(([round, amount, tone]) => (
							<li
								key={round}
								className="flex items-baseline justify-between gap-4"
							>
								<Text asChild tone="muted">
									<span>{round}</span>
								</Text>
								<DisplayText size="sm" tone={tone}>
									{amount}
								</DisplayText>
							</li>
						))}
					</ul>
				</Example>
				<Example number="04" title="Label and Link">
					<div className="grid gap-3">
						<Label htmlFor="typography-label">Name a round</Label>
						<input
							id="typography-label"
							className="h-[42px] w-full rounded-lg border-[1.5px] border-line px-3"
						/>
						<Text>
							See <Link href="/prototype.html?s=g8">how a round ends</Link> or
							open the <Link href="/journey.html">journey map</Link>.
						</Text>
					</div>
				</Example>
				<Example number="05" title="Code">
					<div className="grid gap-3">
						<Text>
							A long address wraps inside its column:{" "}
							<Code>0x0123456789abcdef0123456789abcdef01234567</Code>
						</Text>
						<Code>https://app.youknow.markets/api/mcp</Code>
					</div>
				</Example>
			</div>
			<Example number="06" title="Icon">
				<div className="flex flex-wrap gap-5">
					{(
						[
							"market",
							"sellers",
							"forecast",
							"agent",
							"deals",
							"search",
							"filters",
							"check",
							"close",
							"plus",
							"minus",
							"reset",
							"copy",
							"bookmark",
							"info",
							"alert",
							"arrow-left",
							"arrow-right",
							"arrow-up-right",
							"chevron-down",
						] as const
					).map((name) => (
						<Icon key={name} name={name} label={name} />
					))}
				</div>
			</Example>
		</>
	);
}

export { TypographyExamples, TypographyScreen };
