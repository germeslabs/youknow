"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import * as React from "react";

import {
	BottomSheet,
	BottomSheetContent,
	BottomSheetTrigger,
} from "@/components/ui/bottom-sheet";
import { cn } from "@/lib/utils";

const phoneQuery = "(max-width: 767.98px)";

function subscribe(onChange: () => void) {
	const query = window.matchMedia(phoneQuery);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

/** The server draws the page for a computer. The trigger looks the same in both forms. */
function useIsPhone() {
	return React.useSyncExternalStore(
		subscribe,
		() => window.matchMedia(phoneQuery).matches,
		() => false,
	);
}

/**
 * A small panel next to the button that opens it, such as filters. On a phone it is a bottom sheet with a
 * visible title. Next to the button the title is only for screen readers.
 */
function Popover({
	trigger,
	title,
	open: controlledOpen,
	onOpenChange,
	align = "end",
	className,
	children,
}: {
	/** One button. It gets the open state and the press. */
	trigger: React.ReactElement;
	title: string;
	/** Pass both to control the panel, for example to close it with a button inside. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	align?: "start" | "center" | "end";
	className?: string;
	children: React.ReactNode;
}) {
	const isPhone = useIsPhone();
	const [ownOpen, setOwnOpen] = React.useState(false);
	const state = {
		open: controlledOpen ?? ownOpen,
		onOpenChange: (open: boolean) => {
			setOwnOpen(open);
			onOpenChange?.(open);
		},
	};

	if (isPhone) {
		return (
			<BottomSheet {...state}>
				<BottomSheetTrigger asChild>{trigger}</BottomSheetTrigger>
				<BottomSheetContent title={title} className={className}>
					{children}
				</BottomSheetContent>
			</BottomSheet>
		);
	}
	return (
		<PopoverPrimitive.Root {...state}>
			<PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
			<PopoverPrimitive.Portal>
				<PopoverPrimitive.Content
					data-slot="popover-content"
					aria-label={title}
					align={align}
					sideOffset={8}
					collisionPadding={16}
					className={cn(
						"z-30 grid max-h-(--radix-popover-content-available-height) w-[350px] max-w-[calc(100vw-32px)] gap-[18px] overflow-y-auto rounded-[10px] border border-line bg-white p-5 font-sans text-base text-ink antialiased shadow-[0_14px_40px_rgb(23_23_74/.18)] scheme-light *:min-w-0 focus-visible:outline-2 focus-visible:outline-brand-blue",
						className,
					)}
				>
					{children}
				</PopoverPrimitive.Content>
			</PopoverPrimitive.Portal>
		</PopoverPrimitive.Root>
	);
}

export { Popover };
