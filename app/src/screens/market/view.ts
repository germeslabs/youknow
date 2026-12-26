"use client";

import { usePathname } from "next/navigation";
import { type MouseEvent, useMemo } from "react";

export const tabs = ["deals", "buyers", "sellers"] as const;
export type Tab = (typeof tabs)[number];
export type CardKind = "forecast" | "buyer" | "seller";
export type View = {
	tab: Tab;
	/** The card over the page. */
	card: { kind: CardKind; key: string } | null;
	/** The window that connects an agent. */
	isConnecting: boolean;
};

/** /sellers/seller-0x12…/connect: the page, the card over it and the window over both. */
export function parseView(pathname: string): View {
	const [first, ...rest] = pathname.split("/").filter(Boolean);
	const card = rest[0]?.match(/^(forecast|buyer|seller)-([\w-]+)$/);
	return {
		tab: tabs.find((tab) => tab === first) ?? "deals",
		card: card?.[1] ? { kind: card[1] as CardKind, key: card[2] ?? "" } : null,
		isConnecting: rest.at(-1) === "connect",
	};
}

export function pathOf({ tab, card, isConnecting }: View): string {
	const parts = [tab, card && `${card.kind}-${card.key}`];
	return `/${[...parts, isConnecting && "connect"].filter(Boolean).join("/")}`;
}

/** How many windows were opened one from another, so that closing them all leads back to the page. */
const depth = (): number =>
	typeof window === "undefined" ? 0 : (window.history.state?.depth ?? 0);

/** The view is in the address: every card can be shared, and the browser's Back closes it. */
export function useView() {
	const pathname = usePathname();
	return useMemo(() => {
		const view = parseView(pathname);
		const push = (next: View, steps: number) =>
			window.history.pushState({ depth: steps }, "", pathOf(next));
		const replace = (next: View) =>
			window.history.replaceState({ depth: 0 }, "", pathOf(next));
		const page: View = { tab: view.tab, card: null, isConnecting: false };
		return {
			view,
			/** A link to a tab, a card or the window. A usual click opens it without loading the page again. */
			linkTo: (change: Partial<View>) => {
				const next = { ...page, ...change };
				return {
					href: pathOf(next),
					onClick: (event: MouseEvent) => {
						if (event.metaKey || event.ctrlKey || event.shiftKey) return;
						event.preventDefault();
						const isPage = !next.card && !next.isConnecting;
						push(next, isPage ? 0 : depth() + 1);
						if (isPage) window.scrollTo(0, 0);
					},
				};
			},
			/** Whether the open window was opened from another one. */
			isDeep: () => depth() > 1,
			/** From the window to its card, or from a card to the one before it. */
			back: () => {
				if (depth() > 1) window.history.back();
				else replace({ ...page, card: view.isConnecting ? view.card : null });
			},
			close: () => {
				if (depth() > 0) window.history.go(-depth());
				else replace(page);
			},
		};
	}, [pathname]);
}

export type Navigation = ReturnType<typeof useView>;
