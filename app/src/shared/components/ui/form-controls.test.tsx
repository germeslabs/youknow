// @vitest-environment jsdom

import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Checkbox } from "./checkbox";
import { ChoiceCard, ChoiceGroup } from "./choice-group";
import { FormField } from "./form-field";
import { Input } from "./input";
import { NumberStepper } from "./number-stepper";
import { SearchInput } from "./search-input";
import { SegmentedControl } from "./segmented-control";
import { Select } from "./select";
import { Slider } from "./slider";

afterEach(cleanup);

function Copies() {
	const [copies, setCopies] = useState(2);
	return (
		<NumberStepper
			aria-label="Copies"
			value={copies}
			onValueChange={setCopies}
			max={3}
		/>
	);
}

function Price() {
	const [price, setPrice] = useState(5);
	return (
		<NumberStepper
			aria-label="Price"
			inputLabel="Price, 1 to 100"
			value={price}
			onValueChange={setPrice}
			max={100}
		/>
	);
}

function SaleForm({ send }: { send: (sent: object) => void }) {
	const [price, setPrice] = useState("1");
	const [answer, setAnswer] = useState<"up" | "down">("up");
	const [order, setOrder] = useState("a");
	const [agreed, setAgreed] = useState(false);
	const [copies, setCopies] = useState(1);
	return (
		<form action={async (data) => send(Object.fromEntries(data))}>
			<ChoiceGroup
				name="price"
				aria-label="Price"
				value={price}
				onValueChange={setPrice}
			>
				<ChoiceCard value="1">1 USDC</ChoiceCard>
				<ChoiceCard value="5">5 USDC</ChoiceCard>
			</ChoiceGroup>
			<SegmentedControl
				name="answer"
				aria-label="Answer"
				value={answer}
				onValueChange={setAnswer}
				options={[
					{ value: "up", label: "Up" },
					{ value: "down", label: "Down" },
				]}
			/>
			<Select
				name="order"
				value={order}
				onChange={(event) => setOrder(event.target.value)}
			>
				<option value="a">A</option>
				<option value="b">B</option>
			</Select>
			<Checkbox
				name="agreed"
				checked={agreed}
				onChange={(event) => setAgreed(event.target.checked)}
			>
				Agreed
			</Checkbox>
			<NumberStepper
				name="copies"
				aria-label="Copies"
				value={copies}
				onValueChange={setCopies}
				max={5}
			/>
			<button type="submit">Send</button>
		</form>
	);
}

/** Text of the elements that describe a control. */
function describedBy(element: HTMLElement) {
	return (element.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => document.getElementById(id)?.textContent);
}

it("gives a field its name, hint and error", () => {
	render(
		<FormField label="Amount" hint="In USDC" error="Too little">
			<Input />
		</FormField>,
	);
	const field = screen.getByRole("textbox", { name: "Amount" });
	expect(describedBy(field)).toEqual(["In USDC", "Too little"]);
	expect(field.getAttribute("aria-invalid")).toBe("true");
	expect(screen.getByLabelText("Amount")).toBe(field);
});

it("passes the label and the disabled state through to wrapped controls and groups", () => {
	render(
		<>
			<FormField label="Seller" disabled>
				<SearchInput />
			</FormField>
			<FormField label="Order" disabled>
				<Select>
					<option>Cheapest</option>
				</Select>
			</FormField>
			<FormField label="Price" disabled>
				<ChoiceGroup onValueChange={() => {}}>
					<ChoiceCard value="1">1</ChoiceCard>
				</ChoiceGroup>
			</FormField>
		</>,
	);
	for (const control of [
		screen.getByRole("searchbox", { name: "Seller" }),
		screen.getByRole("combobox", { name: "Order" }),
		screen.getByRole("group", { name: "Price" }),
		screen.getByRole("radio", { name: "1" }),
	]) {
		expect(control.matches(":disabled")).toBe(true);
	}
});

it("keeps the hint of a checkbox out of its name", () => {
	const change = vi.fn();
	render(
		<Checkbox hint="Five rounds or more" onChange={change}>
			Good record
		</Checkbox>,
	);
	const box = screen.getByRole("checkbox", { name: "Good record" });
	expect(describedBy(box)).toEqual(["Five rounds or more"]);
	fireEvent.click(screen.getByText("Five rounds or more"));
	expect(change).toHaveBeenCalledOnce();
});

it("chooses one segment and skips a disabled one", () => {
	const choose = vi.fn();
	render(
		<SegmentedControl
			aria-label="Status"
			value="sale"
			onValueChange={choose}
			options={[
				{ value: "sale", label: "On sale" },
				{ value: "running", label: "Running" },
				{ value: "finished", label: "Finished", disabled: true },
			]}
		/>,
	);
	expect(screen.getByRole("group", { name: "Status" })).toBeTruthy();
	expect(
		screen.getByRole<HTMLInputElement>("radio", { checked: true }).value,
	).toBe("sale");
	fireEvent.click(screen.getByRole("radio", { name: "Running" }));
	expect(choose).toHaveBeenCalledExactlyOnceWith("running");
	expect(
		screen.getByRole("radio", { name: "Finished" }).hasAttribute("disabled"),
	).toBe(true);
});

it("shows no chosen card until there is a value", () => {
	const choose = vi.fn();
	render(
		<ChoiceGroup aria-label="Price" onValueChange={choose}>
			<ChoiceCard value="1" hint="Easy to sell">
				1 USDC
			</ChoiceCard>
			<ChoiceCard value="2">2 USDC</ChoiceCard>
		</ChoiceGroup>,
	);
	expect(screen.queryByRole("radio", { checked: true })).toBeNull();
	const card = screen.getByRole("radio", { name: "1 USDC" });
	expect(describedBy(card)).toEqual(["Easy to sell"]);
	fireEvent.click(card);
	expect(choose).toHaveBeenCalledExactlyOnceWith("1");
});

it("stops at both ends and keeps the focus on the button", () => {
	render(<Copies />);
	const more = screen.getByRole("button", { name: "Increase" });
	const less = screen.getByRole("button", { name: "Decrease" });
	more.focus();
	fireEvent.click(more);
	fireEvent.click(more);
	expect(screen.getByRole("status").textContent).toBe("3");
	expect(more.getAttribute("aria-disabled")).toBe("true");
	expect(document.activeElement).toBe(more);
	for (let press = 0; press < 4; press++) fireEvent.click(less);
	expect(screen.getByRole("status").textContent).toBe("1");
	expect(less.getAttribute("aria-disabled")).toBe("true");
});

it("keeps a slider between its limits", () => {
	render(<Slider aria-label="How sure" min={50} max={80} defaultValue={64} />);
	const slider = screen.getByRole<HTMLInputElement>("slider");
	fireEvent.change(slider, { target: { value: "95" } });
	expect(slider.value).toBe("80");
	fireEvent.change(slider, { target: { value: "10" } });
	expect(slider.value).toBe("50");
});

it("sends the choices on the screen again after React has reset the form", async () => {
	const send = vi.fn();
	render(<SaleForm send={send} />);
	const submit = () =>
		act(async () => screen.getByRole("button", { name: "Send" }).click());
	fireEvent.click(screen.getByRole("radio", { name: "5 USDC" }));
	fireEvent.click(screen.getByRole("radio", { name: "Down" }));
	fireEvent.change(screen.getByRole("combobox"), { target: { value: "b" } });
	fireEvent.click(screen.getByRole("checkbox", { name: "Agreed" }));
	fireEvent.click(screen.getByRole("button", { name: "Increase" }));
	const chosen = {
		price: "5",
		answer: "down",
		order: "b",
		agreed: "on",
		copies: "2",
	};
	await submit();
	await submit();
	expect(send.mock.calls).toEqual([[chosen], [chosen]]);

	fireEvent.click(screen.getByRole("radio", { name: "1 USDC" }));
	fireEvent.change(screen.getByRole("combobox"), { target: { value: "a" } });
	fireEvent.click(screen.getByRole("checkbox", { name: "Agreed" }));
	await submit();
	await submit();
	const changed = { price: "1", answer: "down", order: "a", copies: "2" };
	expect(send.mock.calls.slice(2)).toEqual([[changed], [changed]]);
});

it("still gives the caller the elements of a checkbox and a select", () => {
	const box = createRef<HTMLInputElement>();
	const select = createRef<HTMLSelectElement>();
	render(
		<>
			<Checkbox ref={box}>Agreed</Checkbox>
			<Select ref={select} />
		</>,
	);
	expect(box.current).toBe(screen.getByRole("checkbox"));
	expect(select.current).toBe(screen.getByRole("combobox"));
});

it("does nothing at a limit that moved below the value", () => {
	const change = vi.fn();
	render(
		<NumberStepper
			aria-label="Copies"
			value={5}
			onValueChange={change}
			max={3}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Increase" }));
	expect(change).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Decrease" }));
	expect(change).toHaveBeenCalledExactlyOnceWith(3);
});

it("takes a typed number and brings it back inside the limits", () => {
	render(<Price />);
	const field = screen.getByRole("textbox", { name: "Price, 1 to 100" });
	const type = (value: string) =>
		fireEvent.change(field, { target: { value } });
	const result = () => screen.getByRole("status").textContent;

	type("42");
	expect(result()).toBe("42");
	type("");
	expect(field.getAttribute("aria-invalid")).toBe("true");
	expect(result()).toBe("42");
	fireEvent.blur(field);
	expect(field).toHaveProperty("value", "42");
	type("1.5");
	fireEvent.blur(field);
	expect(field).toHaveProperty("value", "42");
	type("500");
	expect(result()).toBe("42");
	fireEvent.blur(field);
	expect(result()).toBe("100");
	fireEvent.click(screen.getByRole("button", { name: "Decrease" }));
	expect(field).toHaveProperty("value", "99");
});
