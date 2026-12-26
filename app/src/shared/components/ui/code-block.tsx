"use client";

import * as React from "react";

import { Code } from "@/components/ui/code";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

/** An address or a message to copy as a whole. Line breaks are kept. */
function CodeBlock({
	text,
	copyLabel = "Copy",
	hasManualCopy = false,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> & {
	text: string;
	copyLabel?: string;
	/** When the browser refuses to copy, selects the text and says how to copy it by hand. */
	hasManualCopy?: boolean;
}) {
	const code = React.useRef<HTMLElement>(null);
	const [refused, setRefused] = React.useState<string | null>(null);

	async function writeText(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			setRefused(null);
		} catch (error) {
			setRefused(value);
			if (code.current) window.getSelection()?.selectAllChildren(code.current);
			throw error;
		}
	}

	return (
		<div
			data-slot="code-block"
			className={cn(
				"flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-ground p-3 sm:flex-row sm:items-center sm:justify-between",
				hasManualCopy && "sm:flex-wrap",
				className,
			)}
			{...props}
		>
			<Code
				ref={code}
				className={cn(
					"whitespace-pre-wrap sm:pl-1",
					hasManualCopy && "sm:flex-1",
				)}
			>
				{text}
			</Code>
			<CopyButton
				text={text}
				className="shrink-0"
				{...(hasManualCopy && { writeText })}
			>
				{copyLabel}
			</CopyButton>
			{hasManualCopy && refused === text ? (
				<p role="alert" className="basis-full text-sm sm:pl-1">
					Your browser did not let us copy this. Select the text and copy it
					yourself.
				</p>
			) : null}
		</div>
	);
}

export { CodeBlock };
