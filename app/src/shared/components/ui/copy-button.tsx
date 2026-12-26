"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";

const feedback = {
	idle: "",
	pending: "Copying…",
	success: "Copied",
	error: "Copy failed",
};

function CopyButton({
	text,
	writeText = (value) => navigator.clipboard.writeText(value),
	children = "Copy",
	onClick,
	variant = "secondary",
	size = "sm",
	...props
}: Omit<React.ComponentProps<typeof Button>, "asChild" | "type"> & {
	text: string;
	writeText?: (value: string) => Promise<void>;
}) {
	const [last, setLast] = React.useState<{
		text: string;
		state: keyof typeof feedback;
	}>({ text, state: "idle" });
	// The feedback belongs to the text that was copied. A new text starts without any.
	const state = last.text === text ? last.state : "idle";

	React.useEffect(() => {
		if (last.state !== "success" && last.state !== "error") return;
		const timer = window.setTimeout(
			() => setLast({ text: last.text, state: "idle" }),
			2500,
		);
		return () => window.clearTimeout(timer);
	}, [last]);

	async function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
		if (state === "pending") return;
		onClick?.(event);
		if (event.defaultPrevented) return;

		const attempt = { text, state: "pending" } as const;
		// A write that ends after a newer one has started says nothing.
		const finish = (result: "success" | "error") =>
			setLast((current) =>
				current === attempt ? { text, state: result } : current,
			);
		setLast(attempt);
		try {
			await writeText(text);
			finish("success");
		} catch {
			finish("error");
		}
	}

	return (
		<>
			<Button
				data-slot="copy-button"
				data-state={state}
				variant={variant}
				size={size}
				{...props}
				type="button"
				aria-busy={state === "pending"}
				onClick={handleClick}
			>
				{feedback[state] || children}
			</Button>
			<span role="status" className="sr-only">
				{feedback[state]}
			</span>
		</>
	);
}

export { CopyButton };
