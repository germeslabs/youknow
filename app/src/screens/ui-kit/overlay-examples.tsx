"use client";

import { useState } from "react";
import {
	BottomSheet,
	BottomSheetClose,
	BottomSheetContent,
	BottomSheetTrigger,
} from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import { Text } from "@/components/ui/text";
import { Example } from "./example";

const prices = ["Any", "Up to 1", "Up to 2", "Up to 5"];

function OverlayExamples() {
	const [filtersOpen, setFiltersOpen] = useState(false);
	const [price, setPrice] = useState("Any");
	const [answer, setAnswer] = useState("Nothing is discarded yet.");

	return (
		<div className="grid gap-5 md:grid-cols-2">
			<Example number="01" title="Dialog">
				<Text tone="muted">
					A window in the middle. On a phone it is at the bottom.
				</Text>
				<Dialog>
					<DialogTrigger asChild>
						<Button variant="secondary">Choose an agent</Button>
					</DialogTrigger>
					<DialogContent
						title="Choose an agent"
						description="It buys and sells forecasts from its own wallet."
					>
						<Button variant="secondary" fullWidth>
							Claude Code
						</Button>
						<Button variant="secondary" fullWidth>
							Codex
						</Button>
						<DialogClose asChild>
							<Button variant="link" size="sm">
								Look around first
							</Button>
						</DialogClose>
					</DialogContent>
				</Dialog>
			</Example>
			<Example number="02" title="ConfirmationDialog">
				<Text tone="muted" aria-live="polite">
					{answer}
				</Text>
				<ConfirmationDialog
					trigger={<Button>Discard the message</Button>}
					title="Discard the message?"
					description="What you wrote will be lost. You can’t get it back."
					confirmLabel="Discard the message"
					onConfirm={() => setAnswer("You said yes. This is only an example.")}
					onCancel={() => setAnswer("You said no.")}
				/>
			</Example>
			<Example number="03" title="Popover">
				<Text tone="muted">
					Filters next to their button. On a phone they open from the bottom.
				</Text>
				<Popover
					title="Filters"
					align="start"
					open={filtersOpen}
					onOpenChange={setFiltersOpen}
					trigger={
						<Button variant="outline" className="justify-self-start">
							<Icon name="filters" />
							Filters
						</Button>
					}
				>
					<div className="grid gap-2">
						<Text strong>Price, USDC</Text>
						<ButtonGroup variant="segmented" aria-label="Price">
							{prices.map((item) => (
								<Button
									key={item}
									size="sm"
									variant="ghost"
									aria-pressed={price === item}
									onClick={() => setPrice(item)}
								>
									{item}
								</Button>
							))}
						</ButtonGroup>
					</div>
					<Button fullWidth onClick={() => setFiltersOpen(false)}>
						Show the forecasts
					</Button>
				</Popover>
			</Example>
			<Example number="04" title="BottomSheet">
				<Text tone="muted">A panel at the bottom at every width.</Text>
				<BottomSheet>
					<BottomSheetTrigger asChild>
						<Button variant="secondary">Show the rules</Button>
					</BottomSheetTrigger>
					<BottomSheetContent title="Rules">
						{Array.from({ length: 12 }, (_, index) => index + 1).map((rule) => (
							<Text key={rule}>
								Rule {rule}. Long content scrolls inside the sheet, the page
								behind it stays still.
							</Text>
						))}
						<BottomSheetClose asChild>
							<Button fullWidth>I read the rules</Button>
						</BottomSheetClose>
					</BottomSheetContent>
				</BottomSheet>
			</Example>
		</div>
	);
}

export { OverlayExamples };
