/** Draws the engraving of a banknote on a canvas. The geometry comes from docs/design/prototype.html, in CSS pixels. */
export type Ctx = CanvasRenderingContext2D;
type Radius = (angle: number) => number;
type Tier = keyof typeof PLATES;
/** The same id and tier always print the same rosette. */
type Mark = { id: string; tier: Tier };
export type Ink = { paperClass: string; plate: string; a: string; b: string };

export const paperFor = (confidence: number) =>
	confidence < 65 ? 60 : confidence < 75 ? 70 : 80;

export const NOTE = {
	60: {
		paperClass: "bg-paper-sand",
		plate: "#F8D9AE",
		a: "#00705F",
		b: "#C2401C",
	},
	70: {
		paperClass: "bg-paper-lilac",
		plate: "#D5CBF5",
		a: "#4A2BB3",
		b: "#C81F5F",
	},
	80: {
		paperClass: "bg-paper-mint",
		plate: "#BFE8D9",
		a: "#2B34B5",
		b: "#DB4527",
	},
} satisfies Record<number, Ink>;

const TAU = Math.PI * 2;

/* rings: radii of the edges, wide and narrow bands in turn. Higher tier: more petals, more bands, finer mesh. */
const PLATES = {
	80: {
		rings: [0.21, 0.41, 0.48, 0.7, 0.765, 0.97],
		petals: [8, 9, 10],
		cell: 8.5,
	},
	90: {
		rings: [0.2, 0.345, 0.395, 0.55, 0.6, 0.765, 0.815, 0.97],
		petals: [12, 14, 16],
		cell: 7,
	},
};

function hash(text: string) {
	let h = 2166136261;
	for (const ch of text) {
		h ^= ch.charCodeAt(0);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/** Numbers from 0 to 1 that depend only on the seed. */
function sequence(a: number) {
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function plateFor({ id, tier }: Mark) {
	const next = sequence(hash([id, "", "", tier, 0].join("|")));
	const { rings, petals, cell } = PLATES[tier];
	const n = petals[Math.floor(next() * 3)] ?? 9;
	const round = next() * 0.5;
	const last = rings.length - 1;
	let bend = 0;
	const edges = rings.map((r, i) => {
		if (i % 2)
			bend =
				(0.058 + next() * 0.016) * (8 / n) ** 0.45 * (i % 4 === 1 ? -1 : 1);
		if (i === 0) return { r, a: 0.012, s: 0 };
		if (i === last)
			return {
				r: r - 0.015,
				a: 0.042 * (last % 4 === 1 ? -1 : 1) * (8 / n) ** 0.3,
				s: 0.35,
			};
		return { r, a: bend, s: round };
	});
	return { n, cell, edges };
}

/** A closed lattice between two edges: m sine curves, evenly spaced, that touch both edges. */
export function lattice(c: Ctx, lo: Radius, hi: Radius, w: number, m: number) {
	const steps = Math.max(240, w * 18);
	for (let j = 0; j < m; j++) {
		c.beginPath();
		for (let s = 0; s <= steps; s++) {
			const th = (s / steps) * TAU;
			const a = lo(th);
			const b = hi(th);
			const r = (a + b) / 2 + ((b - a) / 2) * Math.sin(w * th + (TAU * j) / m);
			c.lineTo(r * Math.sin(th), -r * Math.cos(th));
		}
		c.stroke();
	}
}

function outline(c: Ctx, f: Radius, back = false) {
	for (let s = 0; s <= 480; s++) {
		const th = ((back ? 480 - s : s) / 480) * TAU;
		const r = f(th);
		c.lineTo(r * Math.sin(th), -r * Math.cos(th));
	}
	c.closePath();
}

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

export function blend(c: Ctx, x0: number, x1: number, ...inks: string[]) {
	const g = c.createLinearGradient(x0, 0, x1, 0);
	inks.forEach((ink, i) => {
		g.addColorStop(
			inks.length === 2 ? 0.12 + i * 0.76 : i / (inks.length - 1),
			ink,
		);
	});
	return g;
}

/** Prints a rosette with its centre at `cx`, `cy` and clears the paper behind it. */
export function rosette(
	c: Ctx,
	mark: Mark,
	{
		cx,
		cy,
		radius,
		inks,
		paper,
	}: {
		cx: number;
		cy: number;
		radius: number;
		inks: [string, string];
		paper: string;
	},
) {
	const { n, cell, edges } = plateFor(mark);
	const at =
		(i: number, d = 0): Radius =>
		(th) => {
			const { r, a, s } = edges[i] ?? { r: 0, a: 0, s: 0 };
			const x = n * th;
			const petal =
				Math.cos(x) * (1 - s) + (2 * Math.abs(Math.cos(x / 2)) - 1) * s;
			return radius * (r + a * petal) + d;
		};
	const last = edges.length - 1;
	c.save();
	c.translate(cx, cy);
	c.lineJoin = "round";
	c.fillStyle = paper;
	c.beginPath();
	outline(c, at(last, radius < 100 ? 4 : 7));
	c.fill();
	const ink = blend(c, -radius, radius, ...inks);
	c.strokeStyle = ink;
	c.fillStyle = ink;
	c.lineWidth = Math.max(0.7, Math.min(0.95, radius / 210));
	for (let i = 0; i < last; i++) {
		const inner = edges[i];
		const outer = edges[i + 1];
		if (!inner || !outer) continue;
		const wide = i % 2 === 0;
		c.globalAlpha = wide ? 0.1 : 0.26;
		c.beginPath();
		outline(c, at(i + 1));
		outline(c, at(i), true);
		c.fill();
		c.globalAlpha = 1;
		const middle = ((inner.r + outer.r) / 2) * radius;
		const height = (outer.r - inner.r) * radius;
		const step = cell * Math.min(1.1, Math.max(0.6, radius / 190));
		const waves =
			Math.max(
				1,
				Math.round(((Math.PI * middle) / height / n) * (wide ? 0.8 : 0.62)),
			) * n;
		lattice(
			c,
			at(i, i ? 1 : 0),
			at(i + 1, -1),
			waves,
			Math.max(3, Math.round((TAU * middle) / (step * waves))),
		);
	}
	c.restore();
}

/** A straight lathe band. Its half height swells and pinches with the given period. */
export function band(
	c: Ctx,
	from: number,
	to: number,
	mid: number,
	half: number,
	{
		period,
		pinch,
		wave,
		lines,
		phase = 0,
	}: {
		period: number;
		pinch: number;
		wave: number;
		lines: number;
		phase?: number;
	},
) {
	for (let j = 0; j < lines; j++) {
		c.beginPath();
		for (let x = from; x <= to + 0.01; x += 1.5) {
			const swell = 0.5 + 0.5 * Math.cos((TAU * (x - phase)) / period);
			const height = half * (pinch + (1 - pinch) * swell);
			c.lineTo(
				x,
				mid + height * Math.sin((TAU * (x - phase)) / wave + (TAU * j) / lines),
			);
		}
		c.stroke();
	}
}

/** The engraved edge of a note: a thin band between two lines. */
export function rim(c: Ctx, w: number, y: number, thin: number) {
	c.lineWidth = 0.75;
	band(c, 0, w, y, thin, { period: 48, pinch: 1, wave: 24, lines: 4 });
	c.lineWidth = 0.6;
	for (const line of [y - thin - 3, y + thin + 3]) {
		c.beginPath();
		c.moveTo(0, line);
		c.lineTo(w, line);
		c.stroke();
	}
}

/** Wavy lines that fill the paper behind a rosette. */
export function waves(c: Ctx, w: number, h: number, inks: [string, string]) {
	c.save();
	c.strokeStyle = blend(c, 0, w, ...inks);
	c.globalAlpha = 0.5;
	c.lineWidth = 0.7;
	for (let y = -30; y < h + 30; y += 6) {
		c.beginPath();
		for (let x = 0; x <= w; x += 3)
			c.lineTo(
				x,
				y +
					10 * Math.sin((TAU * x) / 420 + y / 60) +
					5 * Math.sin((TAU * x) / 190 - y / 34),
			);
		c.stroke();
	}
	c.restore();
}

function setType(c: Ctx, size: number) {
	const family = getComputedStyle(document.documentElement).getPropertyValue(
		"--besley",
	);
	c.font = `600 ${size}px ${family || "Besley"}, Georgia, serif`;
	c.letterSpacing = `${-0.04 * size}px`;
}

/** The largest type size at which the text fits the box. */
export function fitType(c: Ctx, text: string, w: number, h: number) {
	setType(c, 100);
	const width = c.measureText(text).width;
	return Math.max(1, Math.min((w * 100) / width, h));
}

/** A number engraved with level lines. `base` is the line that it stands on. */
export function numeral(
	c: Ctx,
	text: string,
	x: number,
	base: number,
	size: number,
	{ a, b }: Ink,
) {
	c.save();
	setType(c, size);
	const w = c.measureText(text).width;
	const type = document.createElement("canvas");
	const t = canvasFor(type, w + 12, size * 1.2);
	t.font = c.font;
	t.letterSpacing = c.letterSpacing;
	t.fillText(text, 3, size);
	t.globalCompositeOperation = "source-in";
	const lines = document.createElement("canvas");
	const l = canvasFor(lines, w + 12, size * 1.2);
	const pitch = size > 110 ? 4 : 3;
	l.fillStyle = blend(l, 0, w * 1.2, a, a, b);
	for (let y = 0; y < size * 1.2; y += pitch) {
		l.beginPath();
		l.moveTo(0, y - 0.1);
		l.lineTo(w * 0.3, y - 0.1);
		l.lineTo(w + 12, y + pitch * 0.3);
		l.lineTo(w + 12, y + pitch * 0.76);
		l.lineTo(w * 0.3, y + pitch + 0.1);
		l.lineTo(0, y + pitch + 0.1);
		l.fill();
	}
	t.drawImage(lines, 0, 0, w + 12, size * 1.2);
	t.globalCompositeOperation = "source-over";
	t.strokeStyle = blend(t, 0, w * 1.2, a, a, b);
	t.lineWidth = 1.3;
	t.strokeText(text, 3, size);
	c.drawImage(type, x, base - size, w + 12, size * 1.2);
	c.restore();
}
