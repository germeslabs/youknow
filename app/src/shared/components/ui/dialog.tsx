"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import type * as React from "react";

import { Heading } from "@/components/ui/heading";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { useReturnFocus } from "@/lib/use-return-focus";
import { cn } from "@/lib/utils";

/*
 * One rule for closing: Escape, the close button and a press outside all close a dialog, a sheet and a
 * popover. A confirmation is the exception, see `ConfirmationDialog`. The focus stays inside a modal window
 * and returns to the button that opened it.
 */

const overlayClass =
	"fixed inset-0 z-30 bg-ink/50 motion-safe:data-[state=open]:animate-in data-[state=open]:fade-in-0";

const panelClass =
	"fixed z-30 grid min-w-0 content-start gap-4 overflow-y-auto overscroll-contain bg-white font-sans text-base text-ink antialiased scheme-light *:min-w-0 motion-safe:data-[state=open]:animate-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue";

/** At the bottom of the screen, over its whole width. */
const sheetClass =
	"inset-x-0 bottom-0 max-h-[90dvh] rounded-t-[14px] px-5 pt-6 pb-[calc(28px+env(safe-area-inset-bottom))] data-[state=open]:slide-in-from-bottom-4";

/** A sheet on a phone, a window in the middle from 768 px. */
const dialogClass = cn(
	sheetClass,
	"md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[420px] md:max-w-[calc(100vw-32px)] md:-translate-1/2 md:rounded-[10px] md:p-[26px] md:data-[state=open]:slide-in-from-bottom-0 md:data-[state=open]:fade-in-0",
);

/** A sheet on a phone, a panel along the right edge from 768 px. The header brings its own space at the top. */
const sideClass = cn(
	sheetClass,
	"scroll-pt-36 gap-5 pt-0 md:top-0 md:left-auto md:max-h-none md:w-[480px] md:rounded-none md:px-7 md:data-[state=open]:slide-in-from-bottom-0 md:data-[state=open]:slide-in-from-right-8 md:data-[state=open]:fade-in-0",
);

/** Stays in place while the content scrolls under it, so the way out is always in reach. */
const sideHeaderClass =
	"sticky top-0 z-10 -mx-5 -mb-3 grid gap-2 bg-white px-5 pt-6 pb-3 *:min-w-0 md:-mx-7 md:px-7";

const placementClasses = {
	center: dialogClass,
	bottom: sheetClass,
	right: sideClass,
};

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
/** Closes the window. Use it with `asChild` around a button. */
const DialogClose = DialogPrimitive.Close;

function DialogContent({
	title,
	description,
	mark,
	back,
	hideTitle = false,
	closeLabel = "Close",
	placement = "center",
	size = "default",
	onOpenAutoFocus,
	onCloseAutoFocus,
	className,
	children,
	...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Content>, "title"> & {
	/** Every window has a name, also when the design does not show it. */
	title: React.ReactNode;
	description?: React.ReactNode;
	/** A picture of whom the window is about, before the title. */
	mark?: React.ReactNode;
	/** A button above the title that leads to the view before this one. */
	back?: React.ReactNode;
	hideTitle?: boolean;
	closeLabel?: string;
	size?: "default" | "wide";
	/** On a phone every placement is a sheet at the bottom. */
	placement?: keyof typeof placementClasses;
}) {
	const returnFocus = useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus });
	const header = (
		<>
			{back}
			<div className="flex items-start justify-between gap-3">
				{mark ? <div className="shrink-0 self-center">{mark}</div> : null}
				<div className={cn("grid min-w-0 gap-1", hideTitle && "sr-only")}>
					<DialogPrimitive.Title asChild>
						<Heading className="text-2xl leading-[1.2]">{title}</Heading>
					</DialogPrimitive.Title>
					{description ? (
						<DialogPrimitive.Description className="text-ink-soft">
							{description}
						</DialogPrimitive.Description>
					) : null}
				</div>
				<DialogPrimitive.Close asChild>
					<IconButton
						size="sm"
						aria-label={closeLabel}
						className="-mt-1.5 -mr-2 ml-auto"
					>
						<Icon name="close" />
					</IconButton>
				</DialogPrimitive.Close>
			</div>
		</>
	);
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Overlay
				data-slot="dialog-overlay"
				className={overlayClass}
			/>
			<DialogPrimitive.Content
				data-slot="dialog-content"
				className={cn(
					panelClass,
					placementClasses[placement],
					placement === "center" &&
						size === "wide" &&
						"gap-5 md:w-[540px] md:max-h-[calc(100dvh-32px)]",
					className,
				)}
				{...(description ? {} : { "aria-describedby": undefined })}
				{...props}
				{...returnFocus}
			>
				{placement === "right" ? (
					<div className={sideHeaderClass}>{header}</div>
				) : (
					header
				)}
				{children}
			</DialogPrimitive.Content>
		</DialogPrimitive.Portal>
	);
}

export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
	dialogClass,
	overlayClass,
	panelClass,
};
