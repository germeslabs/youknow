"use client";

import { type MouseEvent, useState } from "react";
import { BackLink } from "@/components/ui/back-link";
import { BottomNavigation } from "@/components/ui/bottom-navigation";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Icon, type IconName } from "@/components/ui/icon";
import { NavItem } from "@/components/ui/nav-item";
import { StepIndicator } from "@/components/ui/step-indicator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Text } from "@/components/ui/text";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import { Example } from "./example";

const sections: { name: string; icon: IconName }[] = [
	{ name: "Deals", icon: "market" },
	{ name: "Sellers", icon: "sellers" },
	{ name: "Buyers", icon: "deals" },
];

const events = [
	{ title: "Sales are open", time: "13:00", text: "The forecast is sealed." },
	{ title: "The round runs", time: "14:00", text: "Buyers open the forecast." },
	{ title: "The price is taken", time: "14:55", text: "" },
	{ title: "The money comes back", time: "after 14:55", text: "" },
];

function Count() {
	return (
		<span className="block min-w-5 rounded-[10px] bg-ink px-1.5 text-center text-xs leading-5 font-semibold text-white">
			1<span className="sr-only"> active deal</span>
		</span>
	);
}

function NavigationExamples({ inline = false }: { inline?: boolean }) {
	const [section, setSection] = useState("Deals");
	const [step, setStep] = useState(1);

	// The links stay on this page: the example only moves the current item.
	const open = (name: string) => (event: MouseEvent) => {
		event.preventDefault();
		setSection(name);
	};

	const bottomMenu = (
		<BottomNavigation
			aria-label={inline ? "Mobile sections" : "Sections"}
			className={inline ? "static pb-0" : undefined}
		>
			{sections.map(({ name, icon }) => (
				<NavItem
					key={name}
					variant="stacked"
					href="#sections"
					icon={<Icon name={icon} />}
					current={section === name}
					badge={name === "Deals" ? <Count /> : undefined}
					onClick={open(name)}
				>
					{name}
				</NavItem>
			))}
		</BottomNavigation>
	);

	return (
		<>
			<Example number="01" title="NavItem and BottomNavigation">
				<nav
					aria-label="Sections"
					className="hidden flex-wrap gap-x-[26px] md:flex"
				>
					{sections.map(({ name }) => (
						<NavItem
							key={name}
							href="#sections"
							current={section === name}
							badge={name === "Deals" ? <Count /> : undefined}
							onClick={open(name)}
						>
							{name}
						</NavItem>
					))}
				</nav>
				{inline ? (
					<div className="-mx-5 max-w-[420px] sm:mx-0 [&>[data-slot=bottom-navigation]]:block [&>[data-slot=bottom-navigation]]:h-auto">
						{bottomMenu}
					</div>
				) : (
					<>
						<Text tone="muted" className="md:hidden">
							On a phone the menu is at the bottom of the screen.
						</Text>
						<Text tone="muted" className="max-md:hidden">
							Below 768 px the same sections move to the bottom of the screen.
						</Text>
					</>
				)}
				<div className="grid gap-2">
					<Text tone="muted">
						The compact bar of the live market: text alone, 56 px links.
					</Text>
					<div className="-mx-5 max-w-[420px] sm:mx-0 [&>[data-slot=bottom-navigation]]:block [&>[data-slot=bottom-navigation]]:h-auto">
						<BottomNavigation
							aria-label="Compact sections"
							size="compact"
							className="static pb-0"
						>
							{sections.map(({ name }) => (
								<NavItem
									key={name}
									variant="compact"
									href="#sections"
									current={section === name}
									onClick={open(name)}
								>
									{name}
								</NavItem>
							))}
						</BottomNavigation>
					</div>
				</div>
				<BackLink href="/prototype.html?s=g2" className="justify-self-start">
					Market
				</BackLink>
			</Example>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="02" title="Tabs">
					<Tabs defaultValue="sale">
						<TabsList aria-label="Market status">
							<TabsTrigger value="sale">On sale</TabsTrigger>
							<TabsTrigger value="running">Running</TabsTrigger>
							<TabsTrigger value="finished">Finished</TabsTrigger>
						</TabsList>
						<TabsContent value="sale">Forecasts available to buy.</TabsContent>
						<TabsContent value="running">Rounds in progress.</TabsContent>
						<TabsContent value="finished">Rounds with a result.</TabsContent>
					</Tabs>
				</Example>
				<Example number="03" title="StepIndicator">
					<StepIndicator current={step} total={3} aria-live="polite" />
					<ButtonGroup aria-label="Change the step">
						<Button
							size="sm"
							variant="secondary"
							disabled={step === 1}
							onClick={() => setStep(step - 1)}
						>
							Previous
						</Button>
						<Button
							size="sm"
							variant="secondary"
							disabled={step === 3}
							onClick={() => setStep(step + 1)}
						>
							Next
						</Button>
					</ButtonGroup>
				</Example>
			</div>
			<Example number="04" title="Timeline">
				<Timeline aria-label="What happens when">
					{events.map(({ title, time, text }, index) => (
						<TimelineItem
							key={title}
							title={title}
							time={time}
							state={(["completed", "current"] as const)[index] ?? "upcoming"}
						>
							{text}
						</TimelineItem>
					))}
				</Timeline>
			</Example>
			{!inline && bottomMenu}
		</>
	);
}

export { NavigationExamples };
