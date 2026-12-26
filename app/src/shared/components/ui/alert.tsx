import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { Icon, type IconName } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const alertVariants = cva(
	"flex min-w-0 items-start gap-3 rounded-lg border px-4 py-3.5 text-ink",
	{
		variants: {
			tone: {
				info: "border-line bg-ground",
				good: "border-[#b5dfd0] bg-mint [&>svg]:text-good",
				warning: "border-[#e8bf85] bg-sand",
				bad: "border-bad bg-white [&>svg]:text-bad",
			},
		},
		defaultVariants: { tone: "info" },
	},
);

const toneIcons: Record<string, IconName> = {
	info: "info",
	good: "check",
	warning: "alert",
	bad: "alert",
};

/**
 * A message inside the page. Set `live` when it appears after an action: a bad one then interrupts a screen
 * reader, the others wait for a pause.
 */
function Alert({
	tone,
	title,
	action,
	live = false,
	className,
	children,
	...props
}: Omit<React.ComponentProps<"div">, "title" | "role"> &
	VariantProps<typeof alertVariants> & {
		title: React.ReactNode;
		action?: React.ReactNode;
		live?: boolean;
	}) {
	const role = tone === "bad" ? "alert" : "status";
	return (
		<div
			data-slot="alert"
			role={live ? role : undefined}
			className={cn(alertVariants({ tone }), className)}
			{...props}
		>
			<Icon name={toneIcons[tone ?? "info"] ?? "info"} className="shrink-0" />
			<div className="grid min-w-0 flex-1 justify-items-start gap-1 wrap-break-word">
				<p className="font-semibold">{title}</p>
				{children ? <div className="text-ink-soft">{children}</div> : null}
				{action ? <div className="mt-2">{action}</div> : null}
			</div>
		</div>
	);
}

export { Alert, alertVariants };
