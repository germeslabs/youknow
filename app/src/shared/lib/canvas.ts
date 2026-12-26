export type Ctx = CanvasRenderingContext2D;

function context(node: HTMLCanvasElement): Ctx {
	const c = node.getContext("2d");
	if (!c) throw new Error("Canvas unavailable");
	return c;
}

/** Sizes the canvas for sharp lines and clears it. */
export function canvasFor(node: HTMLCanvasElement, w: number, h: number) {
	if (node.width !== Math.round(w * 2) || node.height !== Math.round(h * 2)) {
		node.width = Math.round(w * 2);
		node.height = Math.round(h * 2);
	}
	const c = context(node);
	c.setTransform(2, 0, 0, 2, 0, 0);
	c.clearRect(0, 0, w, h);
	c.lineJoin = "round";
	return c;
}
