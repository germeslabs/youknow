// @vitest-environment jsdom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import type * as React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Avatar } from "./avatar";
import { Chip, FilterChip } from "./chip";
import { Countdown, formatDuration } from "./countdown";
import { CounterBadge } from "./counter-badge";
import { DataTable } from "./data-table";
import { DataListRow, List, ListItem } from "./list";
import { ProgressBar } from "./progress-bar";
import { StackedBar } from "./stacked-bar";
import { Stat, StatGroup } from "./stat";

afterEach(cleanup);

it("shortens a large count and tells screen readers what is counted", () => {
	render(<CounterBadge count={140} label="140 results" />);
	expect(screen.getByText("99+").getAttribute("aria-hidden")).toBe("true");
	expect(screen.getByText("140 results")).toBeTruthy();
});

it("hides an avatar without a label", () => {
	render(
		<>
			<Avatar>M</Avatar>
			<Avatar label="Slowhand">S</Avatar>
		</>,
	);
	expect(screen.getAllByRole("img")).toHaveLength(1);
	expect(screen.getByRole("img", { name: "Slowhand" })).toBeTruthy();
});

it("says that a chip is on and what a filter chip removes", () => {
	const remove = vi.fn();
	render(
		<>
			<Chip pressed>Saved</Chip>
			<FilterChip onRemove={remove}>Up to 2 USDC</FilterChip>
		</>,
	);
	expect(screen.getByRole("button", { pressed: true }).textContent).toBe(
		"Saved",
	);
	fireEvent.click(
		screen.getByRole("button", { name: "Remove filter: Up to 2 USDC" }),
	);
	expect(remove).toHaveBeenCalledOnce();
});

it("makes a row a link only when it has an address", () => {
	render(
		<List>
			<ListItem href="/f/1" title="Meridian" value="5.00" />
			<ListItem title="Slowhand" />
		</List>,
	);
	expect(screen.getAllByRole("listitem")).toHaveLength(2);
	expect(screen.getByRole("link").getAttribute("href")).toBe("/f/1");
});

/** Tailwind does not run here, so the test adds the two rules that hide a part of the row. */
const hiddenAt = {
	phone: String.raw`.max-md\:hidden { display: none }`,
	desktop: String.raw`.md\:hidden { display: none }`,
};

it.each([
	[
		"phone",
		"Northern Lights Forecasting Collective 36% right, 1 buyer 0.05 USDC 3 of 4 left",
	],
	[
		"desktop",
		"Northern Lights Forecasting Collective For 14:00 36% right 8 of 22 calls 1 buyer 3 of 4 left 0.05 USDC a copy",
	],
] as const)("names a data row once, by what a %s shows", (screenSize, name) => {
	const click = vi.fn((event: React.MouseEvent) => event.preventDefault());
	render(
		<>
			<style>{hiddenAt[screenSize]}</style>
			<List>
				<DataListRow
					href="/deals/forecast-1"
					onClick={click}
					leading={<Avatar>N</Avatar>}
					title="Northern Lights Forecasting Collective"
					description="For 14:00"
					compactDescription="36% right, 1 buyer"
					cells={[
						{ value: "36% right", detail: "8 of 22 calls" },
						{ value: "1 buyer", detail: "3 of 4 left" },
					]}
					value="0.05 USDC"
					detail="a copy"
					compactDetail="3 of 4 left"
				/>
			</List>
		</>,
	);
	const row = within(screen.getByRole("listitem"));
	const link = row.getByRole("link", { name });
	expect(row.getAllByRole("link")).toEqual([link]);
	expect(link.getAttribute("href")).toBe("/deals/forecast-1");
	fireEvent.click(link);
	expect(click).toHaveBeenCalledOnce();
});

it("keeps the columns of a data list when a cell is missing", () => {
	const row = { href: "/a", leading: null, value: "1 copy" };
	render(
		<List>
			<DataListRow {...row} title="Full" cells={[{ value: "4 of 9" }]} />
			<DataListRow {...row} title="Pending" cells={[null]} />
			<DataListRow {...row} title="Without cells" />
		</List>,
	);
	const [full, pending, without] = screen.getAllByRole("link");
	expect(pending?.className).toBe(full?.className);
	expect(pending?.childElementCount).toBe(full?.childElementCount);
	expect(without?.className).not.toBe(full?.className);
	expect(without?.textContent).not.toContain("undefined");
});

it("names the rows, marks the sorted column and asks for the other order", () => {
	const change = vi.fn();
	render(
		<DataTable
			caption="On sale"
			rows={[{ name: "Meridian", price: 5, left: 7 }]}
			rowKey={(row) => row.name}
			columns={[
				{ key: "name", header: "Seller", cell: (row) => row.name },
				{
					key: "price",
					header: "Price",
					cell: (row) => row.price,
					sortable: true,
				},
				{
					key: "left",
					header: "Left",
					cell: (row) => row.left,
					sortable: true,
				},
			]}
			sort={{ column: "price", direction: "ascending" }}
			onSortChange={change}
		/>,
	);
	const table = within(screen.getByRole("table", { name: "On sale" }));
	expect(table.getByRole("rowheader").textContent).toBe("Meridian");
	expect(
		table
			.getByRole("columnheader", { name: "Price" })
			.getAttribute("aria-sort"),
	).toBe("ascending");
	expect(
		table.getByRole("columnheader", { name: "Left" }).hasAttribute("aria-sort"),
	).toBe(false);
	fireEvent.click(table.getByRole("button", { name: "Price" }));
	fireEvent.click(table.getByRole("button", { name: "Left" }));
	expect(change.mock.calls).toEqual([
		[{ column: "price", direction: "descending" }],
		[{ column: "left", direction: "descending" }],
	]);
});

it.each([
	[731, "12:11"],
	[59.9, "00:59"],
	[3600, "1:00:00"],
	[90_061, "25:01:01"],
	[-5, "00:00"],
])("formats %s seconds as %s", (seconds, text) => {
	expect(formatDuration(seconds)).toBe(text);
});

it.each([
	[0, "0:00"],
	[9, "0:09"],
	[65, "1:05"],
	[3600, "60:00"],
	[-5, "0:00"],
])("formats %s seconds as %s in the compact format", (seconds, text) => {
	expect(formatDuration(seconds, "compact")).toBe(text);
	render(<Countdown format="compact" seconds={seconds} />);
	expect(screen.getByText(text).getAttribute("datetime")).toBe(
		`PT${Math.max(0, seconds)}S`,
	);
});

it("gives a countdown a machine-readable duration", () => {
	render(<Countdown seconds={731} />);
	expect(screen.getByText("12:11").getAttribute("datetime")).toBe("PT731S");
});

it("keeps progress between its limits", () => {
	render(<ProgressBar label="Time" value={90} max={60} />);
	expect(
		screen
			.getByRole("progressbar", { name: "Time" })
			.getAttribute("aria-valuenow"),
	).toBe("60");
});

it("reads out the parts of a bar and leaves out empty ones", () => {
	const { container } = render(
		<StackedBar
			label="Right about both"
			max={13}
			segments={[
				{
					label: "Your money",
					value: 0.72,
					valueText: "0.72 USDC",
					fill: "solid",
				},
				{ label: "Deposit", value: 0, valueText: "0.00 USDC", fill: "striped" },
			]}
		/>,
	);
	expect(
		screen.getByRole("img", { name: "Right about both: Your money 0.72 USDC" }),
	).toBeTruthy();
	expect(container.querySelectorAll("[style]")).toHaveLength(1);
});

it("ties a figure to its name", () => {
	render(
		<StatGroup>
			<Stat label="Calls right" value="15 of 22" />
		</StatGroup>,
	);
	expect(screen.getByRole("term").textContent).toBe("Calls right");
	expect(screen.getByRole("definition").textContent).toBe("15 of 22");
});

it("keeps the name, the value and the unit of a compact figure together", () => {
	render(
		<StatGroup layout="pairs">
			<Stat size="compact" label="Paid" value={0} unit="USDC" />
			<Stat size="compact" label="Average" value="−0.011" tone="bad" />
		</StatGroup>,
	);
	expect(screen.getAllByRole("term").map((node) => node.textContent)).toEqual([
		"Paid",
		"Average",
	]);
	expect(
		screen.getAllByRole("definition").map((node) => node.textContent),
	).toEqual(["0 USDC", "−0.011"]);
});

it("shows a zero in a list row", () => {
	render(
		<List>
			<ListItem title="Sold" description={0} value={0} detail={0} />
		</List>,
	);
	expect(screen.getAllByText("0")).toHaveLength(3);
});
