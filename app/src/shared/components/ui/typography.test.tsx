// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Heading } from "./heading";
import { Icon } from "./icon";
import { Label } from "./label";
import { Link } from "./link";
import { Text } from "./text";

afterEach(cleanup);

it("keeps the outline level apart from the size of a heading", () => {
	render(
		<Heading level={3} size="hero">
			Market
		</Heading>,
	);
	const heading = screen.getByRole("heading", { level: 3, name: "Market" });
	expect(heading.classList.contains("text-[36px]")).toBe(true);
});

it("renders text and links as the given element", () => {
	render(
		<Text asChild tone="muted">
			<span>
				<Link asChild>
					<a href="/market">Market</a>
				</Link>
			</span>
		</Text>,
	);
	const link = screen.getByRole("link", { name: "Market" });
	expect(link.dataset.slot).toBe("link");
	expect(link.parentElement?.tagName).toBe("SPAN");
	expect(link.parentElement?.classList.contains("text-ink-soft")).toBe(true);
});

it("names a field by its label", () => {
	render(
		<>
			<Label htmlFor="price">Price</Label>
			<input id="price" />
		</>,
	);
	expect(screen.getByRole("textbox", { name: "Price" })).toBeTruthy();
});

it("hides an icon from screen readers unless it has a label", () => {
	const { container } = render(
		<>
			<Icon name="check" />
			<Icon name="alert" label="Problem" />
		</>,
	);
	expect(screen.getAllByRole("img")).toHaveLength(1);
	expect(screen.getByRole("img", { name: "Problem" })).toBeTruthy();
	expect(container.querySelector('[aria-hidden="true"]')).toBeTruthy();
});
