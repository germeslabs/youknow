"use client";

import type * as React from "react";

import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";

/** A modal panel at the bottom at every width. A `Dialog` already becomes one on a phone. */
const BottomSheet = Dialog;
const BottomSheetTrigger = DialogTrigger;
const BottomSheetClose = DialogClose;

function BottomSheetContent(
	props: Omit<React.ComponentProps<typeof DialogContent>, "placement">,
) {
	return <DialogContent {...props} placement="bottom" />;
}

export {
	BottomSheet,
	BottomSheetClose,
	BottomSheetContent,
	BottomSheetTrigger,
};
