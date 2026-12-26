import type * as React from "react";

import { Code } from "@/components/ui/code";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

/** An address or a message to copy as a whole. Line breaks are kept. */
function CodeBlock({
	text,
	copyLabel = "Copy",
	className,
	...props
}: Omit<React.ComponentProps<"div">, "children"> & {
	text: string;
	copyLabel?: string;
}) {
	return (
		<div
			data-slot="code-block"
			className={cn(
				"flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-ground p-3 sm:flex-row sm:items-center sm:justify-between",
				className,
			)}
			{...props}
		>
			<Code className="whitespace-pre-wrap sm:pl-1">{text}</Code>
			<CopyButton text={text} className="shrink-0">
				{copyLabel}
			</CopyButton>
		</div>
	);
}

export { CodeBlock };
