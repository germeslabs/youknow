"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";

/**
 * The frame of a card: from the right, on a phone from the bottom. It knows nothing about the market or the address
 * bar: the screen says what is inside and what Back and Close do.
 */
export function CardWindow({
	view,
	isOpen,
	title,
	identity,
	footer,
	onBack,
	onClose,
	children,
}: {
	/** Names what is inside. Another value starts at its top. */
	view: string;
	isOpen: boolean;
	title: string;
	/** Whom the card is about. The title is the name. */
	identity?: { address: string; note: string } | undefined;
	footer?: ReactNode;
	/** Without it there is nothing to go back to, and no button. */
	onBack?: (() => void) | undefined;
	onClose: () => void;
	children: ReactNode;
}) {
	const content = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another view starts at its top.
	useEffect(() => {
		if (content.current) content.current.scrollTop = 0;
	}, [view]);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => open || onClose()}>
			<DialogContent
				ref={content}
				title={title}
				description={
					identity ? (
						<>
							{identity.note}
							<span className="block text-[13px] leading-snug break-all">
								{identity.address}
							</span>
						</>
					) : undefined
				}
				mark={
					identity ? (
						<AgentMark address={identity.address} className="max-md:size-10" />
					) : undefined
				}
				placement="right"
				back={
					onBack ? (
						<Button
							variant="link"
							size="sm"
							className="-mt-2 justify-self-start"
							onClick={onBack}
						>
							<Icon name="arrow-left" />
							Back
						</Button>
					) : null
				}
			>
				{children}
				{footer}
			</DialogContent>
		</Dialog>
	);
}
