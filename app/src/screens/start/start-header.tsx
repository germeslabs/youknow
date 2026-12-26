"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";

const sections = [
	["#how", "How it works"],
	["#refunds", "What comes back"],
	["#agents", "For agents"],
] as const;

/**
 * One main button at a time: the one in the header waits until every button of the page marked with `data-main-action`
 * is out of sight.
 */
function useActionInSight() {
	// The page opens with its main button on the screen.
	const [inSight, setInSight] = useState(true);
	const headerRef = useRef<HTMLElement>(null);
	useEffect(() => {
		const header = headerRef.current;
		if (
			!header ||
			typeof IntersectionObserver === "undefined" ||
			typeof ResizeObserver === "undefined"
		)
			return;
		let buttons: IntersectionObserver | undefined;
		// It also reports the first size, so the buttons are watched from the start.
		const size = new ResizeObserver(() => {
			buttons?.disconnect();
			const seen = new Set<Element>();
			buttons = new IntersectionObserver(
				(entries) => {
					for (const { target, isIntersecting } of entries) {
						if (isIntersecting) seen.add(target);
						else seen.delete(target);
					}
					setInSight(seen.size > 0);
				},
				// A button under the header is out of sight.
				{ rootMargin: `-${header.offsetHeight}px 0px 0px` },
			);
			for (const node of document.querySelectorAll("[data-main-action]"))
				buttons.observe(node);
		});
		size.observe(header);
		return () => {
			size.disconnect();
			buttons?.disconnect();
		};
	}, []);
	return { headerRef, inSight };
}

export function StartHeader({
	action,
	className,
}: {
	/** The button that opens "Connect your agent". Only for a phone: on a wider screen the buttons of the page stick here. */
	action: ReactNode;
	className?: string;
}) {
	const { headerRef, inSight } = useActionInSight();
	return (
		// `data-sticky-header` makes the page scroll a focused control clear of the header: globals.css.
		<header
			ref={headerRef}
			data-sticky-header
			className="sticky top-0 z-20 bg-field"
		>
			<div
				className={cn(
					"flex h-[60px] items-center gap-6 md:h-[72px] md:gap-10",
					className,
				)}
			>
				<a
					href="#top"
					className="shrink-0 rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue"
				>
					<Logo label="youknow, to the top" />
				</a>
				<nav aria-label="On this page" className="hidden gap-7 lg:flex">
					{sections.map(([href, name]) => (
						<a
							key={href}
							href={href}
							className="rounded-sm py-2.5 text-[15px] underline-offset-6 hover:underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue"
						>
							{name}
						</a>
					))}
				</nav>
				<div
					className={cn(
						"ml-auto transition-[opacity,visibility] md:hidden",
						inSight && "invisible opacity-0",
					)}
				>
					{action}
				</div>
			</div>
		</header>
	);
}
