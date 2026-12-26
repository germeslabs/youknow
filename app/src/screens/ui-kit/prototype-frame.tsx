"use client";

import { useEffect, useRef } from "react";

/** Keep the prototype's own breakpoints even when the preview is narrower than the chosen device. */
export function PrototypeFrame({
	title,
	src,
	desktop,
}: {
	title: string;
	src: string;
	desktop: boolean;
}) {
	const frame = useRef<HTMLIFrameElement>(null);
	useEffect(() => {
		const node = frame.current;
		const slot = node?.parentElement;
		if (!node || !slot) return;
		const observer = new ResizeObserver(() => {
			if (!slot.clientWidth) return;
			const width = Math.max(slot.clientWidth, desktop ? 1280 : 320);
			const scale = slot.clientWidth / width;
			node.style.width = `${width}px`;
			node.style.height = `${Math.ceil(slot.clientHeight / scale)}px`;
			node.style.transform = `scale(${scale})`;
		});
		observer.observe(slot);
		return () => observer.disconnect();
	}, [desktop]);
	return (
		<div className="relative flex-1 overflow-hidden rounded-lg border border-line bg-white">
			<iframe
				ref={frame}
				title={title}
				src={src}
				className="absolute inset-0 size-full origin-top-left border-0"
			/>
		</div>
	);
}
