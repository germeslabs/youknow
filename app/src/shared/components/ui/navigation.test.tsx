// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { BackLink } from "./back-link";
import { BottomNavigation } from "./bottom-navigation";
import { NavItem } from "./nav-item";
import { StepIndicator } from "./step-indicator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Timeline, TimelineItem } from "./timeline";

afterEach(cleanup);

it("marks the current section and puts the icon and count inside the wrapped link", () => {
	render(
		<>
			<NavItem href="/market" current>
				Market
			</NavItem>
			<NavItem asChild icon={<svg aria-hidden="true" />} badge="2 active">
				<a href="/me">My deals</a>
			</NavItem>
		</>,
	);
	expect(screen.getByRole("link", { current: "page" }).textContent).toBe(
		"Market",
	);
	const deals = screen.getByRole("link", { name: "My deals 2 active" });
	expect(deals.getAttribute("href")).toBe("/me");
	expect(deals.querySelector("svg")).toBeTruthy();
});

it("reserves the height of the bar it shows, and is a bar of icons by default", () => {
	const bar = (size?: "compact") => {
		const { container } = render(
			<BottomNavigation aria-label="Sections" size={size}>
				<NavItem href="/deals" variant={size ?? "stacked"} current>
					Deals
				</NavItem>
			</BottomNavigation>,
		);
		return container.querySelector<HTMLElement>(
			"[data-slot=bottom-navigation]",
		);
	};
	expect(bar()?.dataset.size).toBe("default");
	cleanup();
	expect(bar("compact")?.dataset.size).toBe("compact");
	expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
	expect(screen.getAllByRole("link", { current: "page" })).toHaveLength(1);
});

it("keeps the address of a back link in both forms", () => {
	render(
		<>
			<BackLink href="/market">Market</BackLink>
			<BackLink asChild>
				<a href="/sellers">All sellers</a>
			</BackLink>
		</>,
	);
	for (const [name, href] of [
		["Market", "/market"],
		["All sellers", "/sellers"],
	]) {
		const link = screen.getByRole("link", { name });
		expect(link.getAttribute("href")).toBe(href);
		expect(link.dataset.slot).toBe("back-link");
	}
});

it("moves between tabs with the arrow keys", async () => {
	render(
		<Tabs defaultValue="sale">
			<TabsList aria-label="Status">
				<TabsTrigger value="sale">On sale</TabsTrigger>
				<TabsTrigger value="running">Running</TabsTrigger>
			</TabsList>
			<TabsContent value="sale">To buy</TabsContent>
			<TabsContent value="running">In progress</TabsContent>
		</Tabs>,
	);
	const first = screen.getByRole("tab", { name: "On sale" });
	first.focus();
	fireEvent.keyDown(first, { key: "ArrowRight" });
	await waitFor(() =>
		expect(screen.getByRole("tab", { selected: true }).textContent).toBe(
			"Running",
		),
	);
	expect(screen.getByRole("tabpanel").textContent).toBe("In progress");
});

it("says which step it is when the label is hidden", () => {
	const { container } = render(
		<StepIndicator current={2} total={3} hideLabel />,
	);
	expect(screen.getByText("Step 2 of 3").classList.contains("sr-only")).toBe(
		true,
	);
	expect(container.querySelectorAll('[data-done="true"]')).toHaveLength(2);
});

it("tells completed, current and upcoming events apart without colour", () => {
	render(
		<Timeline aria-label="Round">
			<TimelineItem title="Sale" state="completed" />
			<TimelineItem title="Round" state="current" time="14:00" />
			<TimelineItem title="Result" />
		</Timeline>,
	);
	const [sale, round, result] = screen.getAllByRole("listitem");
	expect(sale?.textContent).toBe("Sale, done");
	expect(round?.getAttribute("aria-current")).toBe("step");
	expect(result?.hasAttribute("aria-current")).toBe(false);
});
