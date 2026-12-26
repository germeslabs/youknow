"use client";

import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import { dialogClass, overlayClass, panelClass } from "@/components/ui/dialog";
import { Heading } from "@/components/ui/heading";
import { useReturnFocus } from "@/lib/use-return-focus";
import { cn } from "@/lib/utils";

/**
 * Asks before a step that cannot be undone. A press outside does nothing, so nobody answers by accident.
 * Escape cancels. The focus starts on the cancel button. Long details scroll above the buttons.
 */
function ConfirmationDialog({
	trigger,
	title,
	description,
	confirmLabel,
	cancelLabel = "Not now",
	onConfirm,
	onCancel,
	destructive = false,
	children,
	className,
	...props
}: Omit<React.ComponentProps<typeof AlertDialogPrimitive.Root>, "children"> & {
	/** The button that opens the question. Leave out when `open` controls it. */
	trigger?: React.ReactElement;
	title: React.ReactNode;
	/** What happens after a yes. */
	description: React.ReactNode;
	/** The action itself, such as "Pay 5.00 USDC", not "OK". */
	confirmLabel: React.ReactNode;
	cancelLabel?: React.ReactNode;
	onConfirm: () => void;
	/** Also called for Escape. */
	onCancel?: () => void;
	destructive?: boolean;
	/** Details between the description and the buttons. */
	children?: React.ReactNode;
	className?: string;
}) {
	const returnFocus = useReturnFocus({});
	return (
		<AlertDialogPrimitive.Root {...props}>
			{trigger ? (
				<AlertDialogPrimitive.Trigger asChild>
					{trigger}
				</AlertDialogPrimitive.Trigger>
			) : null}
			<AlertDialogPrimitive.Portal>
				<AlertDialogPrimitive.Overlay className={overlayClass} />
				<AlertDialogPrimitive.Content
					data-slot="confirmation-dialog"
					className={cn(
						panelClass,
						dialogClass,
						"flex flex-col overflow-hidden",
						className,
					)}
					onEscapeKeyDown={() => onCancel?.()}
					{...returnFocus}
				>
					<div className="-m-1 grid min-h-0 gap-4 overflow-y-auto overscroll-contain p-1 *:min-w-0">
						<AlertDialogPrimitive.Title asChild>
							<Heading className="text-2xl leading-[1.2]">{title}</Heading>
						</AlertDialogPrimitive.Title>
						<AlertDialogPrimitive.Description className="text-ink-soft">
							{description}
						</AlertDialogPrimitive.Description>
						{children}
					</div>
					<div className="grid shrink-0 gap-2.5">
						<AlertDialogPrimitive.Action asChild>
							<Button
								fullWidth
								variant={destructive ? "destructive" : "primary"}
								onClick={() => onConfirm()}
							>
								{confirmLabel}
							</Button>
						</AlertDialogPrimitive.Action>
						<AlertDialogPrimitive.Cancel asChild>
							<Button
								fullWidth
								variant="secondary"
								onClick={() => onCancel?.()}
							>
								{cancelLabel}
							</Button>
						</AlertDialogPrimitive.Cancel>
					</div>
				</AlertDialogPrimitive.Content>
			</AlertDialogPrimitive.Portal>
		</AlertDialogPrimitive.Root>
	);
}

export { ConfirmationDialog };
