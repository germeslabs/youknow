import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { DisplayText } from "@/components/ui/display-text";
import { Divider } from "@/components/ui/divider";
import { Link } from "@/components/ui/link";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeader } from "@/components/ui/section-header";
import { Stat, StatGroup } from "@/components/ui/stat";
import { Text } from "@/components/ui/text";
import { UiKitPage } from "./ui-kit-page";

function LayoutSurfacesScreen() {
	return (
		<UiKitPage
			title="Layout and surfaces"
			description="A sample page made of the layout components."
		>
			<LayoutSurfacesExamples />
		</UiKitPage>
	);
}

const rounds = [
	["Forecasts", "29"],
	["Sellers", "9"],
	["Buyers paid", "1.89 USDC"],
];
const purchases = [
	["Paid", "64.23 USDC"],
	["Came back", "73.33 USDC"],
	["Paid extra", "458 of 858"],
	["Average deal", "+0.011 USDC"],
];

function LayoutSurfacesExamples() {
	return (
		<div className="-mx-5 grid gap-12 py-6 md:-mx-10">
			<Container layout="aside">
				<div className="grid gap-6">
					<PageHeader
						level={2}
						back={<Link href="/prototype.html?s=g2">Market</Link>}
						title="Meridian’s forecast"
						description="Two calls, 14:00 to 14:55"
					/>
					<Card>
						<SectionHeader
							title="Main part"
							description="On a phone it comes first."
						/>
					</Card>
				</div>
				<Card asChild>
					<aside aria-label="Buy">
						<SectionHeader
							title="Side panel"
							description="300 px on a tablet and 380 px on a computer. On a phone it follows the main part."
						/>
						<Card tone="quiet" size="sm">
							<Text size="sm" tone="muted">
								You pay now
							</Text>
							<DisplayText size="sm">5.00</DisplayText>
						</Card>
						<Button asChild fullWidth>
							<a href="/prototype.html?s=b1">See the forecast</a>
						</Button>
					</aside>
				</Card>
				<section className="grid gap-4">
					<Divider strong />
					<SectionHeader
						title="Third part"
						action="what a buyer won or paid"
						description="It continues the main column on a computer and comes last on a phone."
					/>
					<Divider />
					<Text>
						A long value stays inside its column:
						0x0123456789abcdef0123456789abcdef0123456789abcdef
					</Text>
				</section>
			</Container>
			<Container width="narrow">
				<SectionHeader
					title="Narrow page"
					description="600 px, for a single task."
				/>
				<Card tone="highlight">
					<SectionHeader
						level={3}
						title="New here?"
						description="A highlighted card offers a next step."
					/>
					<Link href="/prototype.html?s=g8" className="justify-self-start">
						See how the last round ended
					</Link>
				</Card>
			</Container>
			<Container className="grid gap-5 md:grid-cols-2">
				<Card tone="paper" size="summary">
					<DisplayText size="summary">5:07</DisplayText>
					<Text className="mt-1">left in this round</Text>
					<StatGroup layout="row" className="mt-6">
						{rounds.map(([label, value]) => (
							<Stat key={label} size="compact" label={label} value={value} />
						))}
					</StatGroup>
				</Card>
				<Card tone="paper" size="summary">
					<DisplayText size="summary">+9.10</DisplayText>
					<Text className="mt-1">USDC more than buyers paid</Text>
					<StatGroup layout="pairs" className="mt-6">
						{purchases.map(([label, value]) => (
							<Stat key={label} size="compact" label={label} value={value} />
						))}
					</StatGroup>
				</Card>
			</Container>
			<Container>
				<PageHeader
					level={2}
					title="Will the price go up?"
					description="Sales close in 12:11."
					actions={
						<Button asChild variant="outline" className="max-md:w-full">
							<a href="/prototype.html?s=a6">Let my agent sell</a>
						</Button>
					}
				/>
			</Container>
		</div>
	);
}

export { LayoutSurfacesExamples, LayoutSurfacesScreen };
