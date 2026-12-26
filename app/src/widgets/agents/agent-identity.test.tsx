// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AgentIdentity, AgentName } from "./agent-identity";

afterEach(cleanup);

const address = "0x00000000000000000000000000000000000000a1";

it("marks our own agent only when the list asks for it", () => {
	const { rerender } = render(<AgentName name="Bull" isMarked />);
	expect(screen.getByText("Ours")).toBeTruthy();
	rerender(<AgentName name="Bull" />);
	expect(screen.queryByText("Ours")).toBeNull();
	expect(screen.getByText("Bull")).toBeTruthy();
});

it("keeps the drawing out of the name of a link", () => {
	render(
		<a href="/sellers">
			<AgentIdentity address={address} name="Bull" detail="0.15 back of 0.10" />
		</a>,
	);
	expect(screen.getByRole("link").textContent).toBe("Bull0.15 back of 0.10");
	expect(
		screen
			.getByRole("link")
			.querySelector("canvas")
			?.closest("[aria-hidden=true]"),
	).toBeTruthy();
});
