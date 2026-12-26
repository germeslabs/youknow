import { Icon } from "@/components/ui/icon";
import { Link } from "@/components/ui/link";
import { Logo } from "@/components/ui/logo";
import { NavItem } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";
import { PrototypeFrame } from "./prototype-frame";

// The market and profiles use the snapshot in the prototype. Named steps use sample data.
const market = {
	id: "market",
	label: "Market",
	pages: [
		{ id: "deals", label: "Deals", path: "#/app" },
		{ id: "sellers", label: "Sellers", path: "#/agents" },
		{ id: "buyers", label: "Buyers", path: "#/buyers" },
	],
};
const groups = [
	market,
	{
		id: "profiles",
		label: "Profiles",
		pages: [
			{
				id: "seller",
				label: "Seller",
				path: "#/a/0x7f373fca3b0f1dcce29d6081d541d0234f342f99",
			},
			{
				id: "buyer",
				label: "Buyer",
				path: "#/b/0x06814e35afadf5c078ae8c8590e849d9bccb9dda",
			},
		],
	},
	{
		id: "forecast",
		label: "Forecast",
		pages: [
			{ id: "sale", label: "On sale", path: "?s=b1" },
			{ id: "right", label: "Right", path: "?s=g8" },
			{ id: "wrong", label: "Wrong", path: "?s=r2" },
		],
	},
	{
		id: "agent",
		label: "Agent",
		pages: [{ id: "connect", label: "Connect an agent", path: "?s=a1" }],
	},
];

const views = [
	{ id: "compare", label: "Side by side" },
	{ id: "phone", label: "Phone" },
	{ id: "desktop", label: "Desktop" },
];

function href(group: string, view: string, page?: string) {
	const params = new URLSearchParams({ group, view });
	if (page) params.set("page", page);
	return `/ui-kit/compare?${params}`;
}

type Options = Partial<Record<"group" | "view" | "page", string | string[]>>;

export function ComparisonScreen(options: Options) {
	const group = groups.find((item) => item.id === options.group) ?? market;
	const view = views.find((item) => item.id === options.view)?.id ?? "compare";
	const selected =
		group.pages.find((item) => item.id === options.page) ?? group.pages[0];
	const compare = view === "compare";
	const visible = compare ? group.pages : selected ? [selected] : [];

	return (
		<div className="flex min-h-dvh flex-col bg-ground text-sm text-ink">
			<h1 className="sr-only">Compare prototypes</h1>
			<header className="flex flex-wrap items-center justify-between gap-x-5 border-b border-line bg-white px-3 py-2 sm:px-5">
				<a href="/ui-kit" className="focus-visible:outline-offset-4">
					<Logo label="youknow UI Kit" className="h-5 w-[91px]" />
				</a>
				<nav
					aria-label="Prototype groups"
					className="order-last flex w-full justify-between gap-2 sm:order-none sm:w-auto sm:gap-5"
				>
					{groups.map((item) => (
						<NavItem
							key={item.id}
							current={item === group}
							href={href(item.id, view)}
						>
							{item.label}
						</NavItem>
					))}
				</nav>
				<nav
					aria-label="View"
					className="order-last flex w-full justify-around rounded-lg bg-tint p-1 lg:order-none lg:w-auto"
				>
					{views.map((item) => (
						<NavItem
							key={item.id}
							className="min-h-9 px-2 aria-[current=page]:bg-white aria-[current=page]:no-underline"
							current={view === item.id}
							href={href(group.id, item.id, selected?.id)}
						>
							{item.label}
						</NavItem>
					))}
				</nav>
				<Link href="/journey.html">
					Journey map <Icon name="arrow-up-right" className="inline" />
				</Link>
			</header>
			{!compare && group.pages.length > 1 && (
				<nav aria-label="Screens" className="mt-1 flex justify-center gap-5">
					{group.pages.map((item) => (
						<NavItem
							key={item.id}
							current={item === selected}
							href={href(group.id, view, item.id)}
						>
							{item.label}
						</NavItem>
					))}
				</nav>
			)}
			<div className="flex min-h-[420px] flex-1 snap-x snap-mandatory justify-center-safe gap-4 overflow-x-auto px-2 pb-3 sm:px-4">
				{visible.map(({ id, label, path }) => (
					<section
						key={id}
						className={cn(
							"flex min-w-0 snap-center flex-col",
							compare
								? "w-[min(90vw,390px)] shrink-0 lg:flex-1 lg:max-w-[390px]"
								: view === "phone"
									? "w-full max-w-[390px]"
									: "w-full max-w-[1280px]",
						)}
					>
						<div className="flex items-center justify-between gap-2">
							<h2 className="font-semibold">
								{compare ? (
									<NavItem href={href(group.id, "phone", id)}>{label}</NavItem>
								) : (
									label
								)}
							</h2>
							<Link
								className="py-3"
								aria-label={`Open ${label} in a new tab`}
								href={`/prototype.html${path}`}
								target="_blank"
								rel="noopener"
							>
								Open <Icon name="arrow-up-right" className="inline" />
							</Link>
						</div>
						<PrototypeFrame
							title={label}
							src={`/prototype.html${path}`}
							desktop={view === "desktop"}
						/>
					</section>
				))}
			</div>
		</div>
	);
}
