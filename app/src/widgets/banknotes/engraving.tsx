"use client";

import { useEffect, useRef } from "react";
import { type Ctx, canvasFor } from "@/lib/canvas";

export type Draw = (c: Ctx, w: number, h: number) => void;

/**
 * A drawing that fills its parent. It prints again when its size, the fonts or `draw` change, so callers keep `draw`
 * outside the component or in `useCallback`. It is decoration: the text beside it says everything.
 */
export function Engraving({ draw }: { draw: Draw }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const node = ref.current;
		// Without a canvas the text of the page is still complete.
		if (
			!node ||
			typeof ResizeObserver === "undefined" ||
			!node.getContext("2d")
		)
			return;
		function paint() {
			if (!node?.isConnected) return;
			const { clientWidth: w, clientHeight: h } = node;
			if (!w || !h) return;
			draw(canvasFor(node, w, h), w, h);
			node.dataset.printed = "true";
		}
		const observer = new ResizeObserver(paint);
		observer.observe(node);
		document.fonts?.addEventListener("loadingdone", paint);
		return () => {
			observer.disconnect();
			document.fonts?.removeEventListener("loadingdone", paint);
		};
	}, [draw]);
	return <canvas className="absolute inset-0 size-full" ref={ref} />;
}
