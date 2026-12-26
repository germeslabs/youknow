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
	const [state, setState] = React.useState<keyof typeof feedback>("idle");

	React.useEffect(() => {
		if (state !== "success" && state !== "error") return;
		const timer = window.setTimeout(() => setState("idle"), 2500);
		return () => window.clearTimeout(timer);
	}, [state]);

	async function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
		if (state === "pending") return;
		onClick?.(event);
		if (event.defaultPrevented) return;

		setState("pending");
		try {
			await writeText(text);
			setState("success");
		} catch {
			setState("error");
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
