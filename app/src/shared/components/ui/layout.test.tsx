// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Card } from "./card";
import { PageHeader } from "./page-header";
import { SectionHeader } from "./section-header";

afterEach(cleanup);

it("gives a page one main heading and its sections the next levels", () => {
	render(
		<>
			<PageHeader
				back={<a href="/market">Market</a>}
				title="Forecast"
				description="14:00 to 14:55"
				actions={<button type="button">Buy</button>}
			/>
			<SectionHeader title="Results" action="last 8 rounds" />
			<SectionHeader level={3} title="Round 12" />
		</>,
	);
	expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
		"Forecast",
	);
	expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Results");
	expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
		"Round 12",
	);
	expect(screen.getByText("last 8 rounds")).toBeTruthy();
});

it("leaves out the empty parts of a header", () => {
	const { container } = render(<PageHeader title="Market" />);
	expect(container.querySelector("header")?.textContent).toBe("Market");
	expect(container.querySelectorAll("header div")).toHaveLength(1);
});

it("shows a zero", () => {
	render(
		<>
			<PageHeader title="Market" description={0} actions={0} />
			<SectionHeader title="Results" description={0} action={0} />
		</>,
	);
	expect(screen.getAllByText("0")).toHaveLength(4);
});

it("turns a card into the element it wraps", () => {
	render(
		<Card asChild tone="highlight">
			<aside aria-label="Hint">New here?</aside>
		</Card>,
	);
	const card = screen.getByRole("complementary", { name: "Hint" });
	expect(card.dataset.slot).toBe("card");
	expect(card.classList.contains("bg-mint")).toBe(true);
});
