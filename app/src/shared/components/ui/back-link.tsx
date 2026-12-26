import { Slot } from "radix-ui";
import type * as React from "react";

import { Icon } from "@/components/ui/icon";
import { Link } from "@/components/ui/link";
import { cn } from "@/lib/utils";

/** The way back to the list a page belongs to. Name the list, not "Back". */
function BackLink({
	asChild = false,
	className,
	children,
	...props
}: React.ComponentProps<typeof Link>) {
	const Comp = asChild ? Slot.Root : "a";
	return (
		<Link
			asChild
			data-slot="back-link"
			className={cn(
				"inline-flex min-h-6 items-center gap-1.5 text-sm text-ink-soft",
				className,
			)}
		>
			<Comp {...props}>
				<Icon name="arrow-left" className="size-4" />
				<Slot.Slottable>{children}</Slot.Slottable>
			</Comp>
		</Link>
	);
}

export { BackLink };
