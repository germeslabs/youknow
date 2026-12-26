import { Icon } from "@/components/ui/icon";
import { Link } from "@/components/ui/link";
import { NavItem } from "@/components/ui/nav-item";
import { ButtonExamples } from "./button-examples";
import { DataDisplayExamples } from "./data-display-examples";
import { FeedbackExamples } from "./feedback-examples";
import { FormControlExamples } from "./form-control-examples";
import { LayoutSurfacesExamples } from "./layout-surfaces-screen";
import { NavigationExamples } from "./navigation-examples";
import { OverlayExamples } from "./overlay-examples";
import { TypographyExamples } from "./typography-screen";
import { UiKitPage } from "./ui-kit-page";

const groups = [
	{
		id: "buttons",
		title: "Buttons",
		components: ["Button", "IconButton", "ButtonGroup", "CopyButton"],
		examples: <ButtonExamples />,
	},
	{
		id: "form-controls",
		title: "Form controls",
		components: [
			"FormField",
			"Input",
			"SearchInput",
			"NativeSelect",
			"Select",
			"Checkbox",
			"SegmentedControl",
			"Slider",
			"ChoiceGroup",
			"ChoiceCard",
			"NumberStepper",
		],
		examples: <FormControlExamples />,
	},
	{
		id: "typography",
		title: "Typography",
		components: [
			"Heading",
			"Text",
			"DisplayText",
			"MoneyAmount",
			"Label",
			"Link",
			"Code",
			"Icon",
		],
		examples: <TypographyExamples />,
	},
	{
		id: "layout-surfaces",
		title: "Layout and surfaces",
		components: ["Container", "PageHeader", "SectionHeader", "Card", "Divider"],
		examples: <LayoutSurfacesExamples />,
	},
	{
		id: "navigation",
		title: "Navigation",
		components: [
			"NavItem",
			"BottomNavigation",
			"BackLink",
			"Tabs",
			"TabsList",
			"TabsTrigger",
			"TabsContent",
			"StepIndicator",
			"Timeline",
			"TimelineItem",
		],
		examples: <NavigationExamples inline />,
	},
	{
		id: "data-display",
		title: "Data display",
		components: [
			"Logo",
			"Avatar",
			"Badge",
			"CounterBadge",
			"Chip",
			"FilterChip",
			"List",
			"ListItem",
			"DataListRow",
			"KeyValueList",
			"Stat",
			"StatGroup",
			"DataTable",
			"SortableHeader",
			"StackedBar",
			"ChartLegend",
			"ColumnChart",
			"LineChart",
			"RankingBar",
			"ComparisonBar",
			"Countdown",
			"ProgressBar",
			"CodeBlock",
			"Accordion",
			"AccordionItem",
		],
		examples: <DataDisplayExamples />,
	},
	{
		id: "feedback",
		title: "Feedback",
		components: [
			"Toast",
			"Spinner",
			"Alert",
			"EmptyState",
			"LoadingState",
			"ErrorState",
		],
		examples: <FeedbackExamples />,
	},
	{
		id: "overlays",
		title: "Overlays",
		components: [
			"Dialog",
			"DialogTrigger",
			"DialogContent",
			"DialogClose",
			"ConfirmationDialog",
			"Popover",
			"BottomSheet",
			"BottomSheetTrigger",
			"BottomSheetContent",
			"BottomSheetClose",
		],
		examples: <OverlayExamples />,
	},
];

function CatalogScreen() {
	return (
		<UiKitPage
			title="Components"
			description="Try the shared UI components in one place."
		>
			<div className="flex flex-wrap gap-x-6 gap-y-2 font-medium">
				<Link href="/ui-kit/landing">
					Landing examples <Icon name="arrow-up-right" className="inline" />
				</Link>
				<Link href="/ui-kit/market">
					Market examples <Icon name="arrow-up-right" className="inline" />
				</Link>
				<Link href="/ui-kit/compare">
					Compare prototypes <Icon name="arrow-up-right" className="inline" />
				</Link>
			</div>
			<nav
				id="groups"
				aria-label="Component groups"
				className="grid grid-cols-[auto_auto] justify-between gap-x-4 border-y border-line py-1 font-medium sm:grid-cols-[repeat(4,auto)] lg:flex lg:flex-wrap"
			>
				{groups.map(({ id, title }) => (
					<NavItem key={id} href={`#${id}`}>
						{title}
					</NavItem>
				))}
			</nav>
			{groups.map(({ id, title, components, examples }) => (
				<section
					key={id}
					id={id}
					aria-labelledby={`${id}-title`}
					className="grid min-w-0 scroll-mt-5 gap-5 pt-3 pb-6"
				>
					<div className="grid gap-2">
						<div className="flex flex-wrap items-center justify-between gap-x-4">
							<a
								id={`${id}-title`}
								href={`/ui-kit/${id}`}
								className="inline-flex items-center gap-2 font-heading text-[26px] font-medium tracking-tight hover:text-brand-blue focus-visible:outline-offset-4 sm:text-[32px]"
							>
								{title} <Icon name="arrow-up-right" />
							</a>
							<Link href="#groups" className="text-sm text-ink-soft">
								All groups
							</Link>
						</div>
						<ul
							aria-label="Components"
							className="flex flex-wrap gap-x-2 font-mono text-sm text-ink-soft"
						>
							{components.map((name) => (
								<li key={name} className="not-last:after:content-[',']">
									{name}
								</li>
							))}
						</ul>
					</div>
					{examples}
				</section>
			))}
		</UiKitPage>
	);
}

export { CatalogScreen };
