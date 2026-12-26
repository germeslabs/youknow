// Geometry from docs/design/prototype.html. All coordinates are CSS pixels.
export type Ctx = CanvasRenderingContext2D;
type Radius = (angle: number) => number;
export type Tier = 60 | 70 | 80;
type Mark = { id: string; tier: Tier };
type Ink = typeof NOTE.navy;
function missingContext(): never {
	throw new Error("Canvas unavailable");
}
const TAU = Math.PI * 2;
/* The market gives addresses in lower case and wallets in mixed case: both must print the same drawing. */
export function hash(text: string) {
	let h = 2166136261;
	for (const ch of text.toLowerCase()) {
		h ^= ch.charCodeAt(0);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
function sequence(a: number) {
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
/* rings: radii of the edges, wide and narrow bands in turn. Higher tier: more petals, more bands, finer mesh. */
const PLATES = {
	60: { rings: [0.26, 0.97], petals: [5, 6, 7], cell: 11 },
	70: { rings: [0.22, 0.53, 0.62, 0.97], petals: [5, 6, 7], cell: 11 },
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
export function plateFor(o: Mark) {
	const next = sequence(hash([o.id, "", "", o.tier, 0].join("|"))),
		t = PLATES[o.tier];
	const n = t.petals[Math.floor(next() * 3)] ?? 6,
		round = next() * 0.5,
		last = t.rings.length - 1;
	let bend = 0;
	const edges = t.rings.map((r, i) => {
		if (i % 2)
			bend =
				(0.058 + next() * 0.016) * (8 / n) ** 0.45 * (i % 4 === 1 ? -1 : 1);
		return i === 0
			? { r, a: 0.012, s: 0 }
			: i === last
				? {
						r: r - 0.015,
						a: 0.042 * (last % 4 === 1 ? -1 : 1) * (8 / n) ** 0.3,
						s: 0.35,
					}
				: { r, a: bend, s: round };
	});
	const cuts = Array.from({ length: 12 }, next);
	return { n, cell: t.cell, edges, cuts, small: smallEdges(next) };
}
/* On a phone the fine bands would merge, so there is one. The address picks its hole, the depth and the shape of its
   petals in steps that are wide enough to see. */
function smallEdges(next: () => number) {
	const pick = (steps: readonly number[]) =>
		steps[Math.floor(next() * steps.length)] ?? 0;
	const hole = pick([0.18, 0.32, 0.46]),
		depth = pick([0.03, 0.06, 0.09]);
	return [
		{ r: hole, a: 0, s: 0 },
		{ r: 0.985 - depth, a: depth, s: pick([0, 0.8]) },
	];
}
/* A closed lattice between two edges: m sine curves, evenly spaced, that touch both edges. */
export function lattice(c: Ctx, lo: Radius, hi: Radius, w: number, m: number) {
	const steps = Math.max(240, w * 18);
	for (let j = 0; j < m; j++) {
		c.beginPath();
		for (let s = 0; s <= steps; s++) {
			const th = (s / steps) * TAU,
				a = lo(th),
				b = hi(th),
				r = (a + b) / 2 + ((b - a) / 2) * Math.sin(w * th + (TAU * j) / m);
			c.lineTo(r * Math.sin(th), -r * Math.cos(th));
		}
		c.stroke();
	}
}
function outline(c: Ctx, f: Radius, back = false) {
	for (let s = 0; s <= 480; s++) {
		const th = ((back ? 480 - s : s) / 480) * TAU,
			r = f(th);
		c.lineTo(r * Math.sin(th), -r * Math.cos(th));
	}
	c.closePath();
}
/* Returns { sheet, halo, box }: the printed rosette, and its silhouette used to clear the paper behind it. */
export function printRosette(
	o: Mark,
	R: number,
	inks: [string, string],
	paper: string,
	scale = 2,
) {
	const p = plateFor(o),
		small = R < 36,
		box = R + 12;
	const make = () => {
		const k = document.createElement("canvas");
		k.width = k.height = Math.ceil(box * 2 * scale);
		const c = k.getContext("2d") ?? missingContext();
		c.scale(scale, scale);
		c.translate(box, box);
		return [k, c] as const;
	};
	const [sheet, c] = make(),
		[halo, h] = make();
	const g = c.createLinearGradient(-R, 0, R, 0);
	g.addColorStop(0.12, inks[0]);
	g.addColorStop(0.88, inks[1]);
	c.strokeStyle = c.fillStyle = g;
	c.lineJoin = "round";
	const edges = small ? p.small : p.edges;
	const at =
		(i: number, d = 0) =>
		(th: number) => {
			const e = edges[i] ?? edges[0],
				x = p.n * th;
			if (!e) return 0;
			return (
				R *
					(e.r +
						e.a *
							(Math.cos(x) * (1 - e.s) +
								(2 * Math.abs(Math.cos(x / 2)) - 1) * e.s)) +
				d
			);
		};
	const last = edges.length - 1;
	h.fillStyle = paper;
	h.beginPath();
	outline(h, at(last, small ? 0 : R < 100 ? 4 : 7));
	h.fill();
	for (let i = 0; i < last; i++) {
		const wide = small || i % 2 === 0;
		c.globalAlpha = small ? 0.2 : wide ? 0.1 : 0.26;
		c.beginPath();
		outline(c, at(i + 1));
		outline(c, at(i), true);
		c.fill();
		c.globalAlpha = 1;
		const inner = edges[i],
			outer = edges[i + 1];
		if (!inner || !outer) continue;
		const r = ((inner.r + outer.r) / 2) * R,
			H = (outer.r - inner.r) * R;
		const cell = small
			? 4.6 - o.tier * 0.012
			: p.cell * Math.min(1.1, Math.max(0.6, R / 190));
		const w =
			Math.max(1, Math.round(((Math.PI * r) / H / p.n) * (wide ? 0.8 : 0.62))) *
			p.n;
		c.lineWidth = small ? 0.85 : Math.max(0.7, Math.min(0.95, R / 210));
		lattice(
			c,
			at(i, i ? 1 : 0),
			at(i + 1, -1),
			w,
			Math.max(small ? 2 : 3, Math.round((TAU * r) / (cell * w))),
		);
	}
	return { sheet, halo, box, R, cuts: p.cuts };
}
/* cut 0: whole. cut 1: level slices, each slid sideways. sweep 0..1: how much of the first drawing is done. */
export function layRosette(
	c: Ctx,
	art: ReturnType<typeof printRosette>,
	cx: number,
	cy: number,
	cut = 0,
	sweep = 1,
) {
	const { sheet, halo, box, R } = art,
		d = box * 2,
		k = sheet.width / d;
	c.save();
	if (sweep < 1) {
		c.beginPath();
		c.moveTo(cx, cy);
		c.arc(cx, cy, box * 1.5, -TAU / 4, -TAU / 4 + TAU * sweep);
		c.closePath();
		c.clip();
	}
	for (const layer of [halo, sheet]) {
		for (let y = 0, i = 0; y < d - 0.01; i++) {
			const tall = cut
				? Math.min(
						d - y,
						Math.round(d * (0.17 + (art.cuts[i % 12] ?? 0) * 0.1)),
					)
				: d;
			const slide =
				cut *
				(i % 2 ? 1 : -1) *
				R *
				(0.07 + (art.cuts[(i + 5) % 12] ?? 0) * 0.11);
			c.drawImage(
				layer,
				0,
				y * k,
				sheet.width,
				tall * k,
				cx - box + slide,
				cy - box + y,
				d,
				tall,
			);
			y += tall;
		}
	}
	c.restore();
}
/* A straight lathe band. Its half height swells and pinches with the given period. */
export function band(
	c: Ctx,
	from: number,
	to: number,
	mid: number,
	half: number,
	opt: {
		period: number;
		pinch?: number;
		wave: number;
		lines: number;
		phase?: number;
		upright?: boolean;
	},
) {
	const { period, pinch = 0.4, wave, lines, phase = 0, upright = false } = opt;
	for (let j = 0; j < lines; j++) {
		c.beginPath();
		for (let x = from; x <= to + 0.01; x += 1.5) {
			const env =
				half *
				(pinch +
					(1 - pinch) * (0.5 + 0.5 * Math.cos((TAU * (x - phase)) / period)));
			const y =
				mid + env * Math.sin((TAU * (x - phase)) / wave + (TAU * j) / lines);
			upright ? c.lineTo(y, x) : c.lineTo(x, y);
		}
		c.stroke();
	}
}
export function canvasFor(node: HTMLCanvasElement, w: number, h: number) {
	if (node.width !== Math.round(w * 2) || node.height !== Math.round(h * 2)) {
		node.width = Math.round(w * 2);
		node.height = Math.round(h * 2);
	}
	const c = node.getContext("2d") ?? missingContext();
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

export function waves(c: Ctx, w: number, h: number, k: Ink, x0 = 0) {
	c.save();
	c.beginPath();
	c.rect(x0, 0, w - x0, h);
	c.clip();
	c.fillStyle = k.plate;
	c.fillRect(x0, 0, w - x0, h);
	c.strokeStyle = blend(c, x0, w, k.a, k.b);
	c.globalAlpha = 0.5;
	c.lineWidth = 0.7;
	for (let y = -30; y < h + 30; y += 6) {
		c.beginPath();
		for (let x = x0; x <= w; x += 3)
			c.lineTo(
				x,
				y +
					10 * Math.sin((TAU * (x - x0)) / 420 + y / 60) +
					5 * Math.sin((TAU * (x - x0)) / 190 - y / 34),
			);
		c.stroke();
	}
	c.restore();
}
export function numeral(
	c: Ctx,
	text: string,
	x: number,
	base: number,
	size: number,
	k: Ink,
) {
	c.font = `600 ${size}px ${getComputedStyle(document.documentElement).getPropertyValue("--besley") || "Besley"}, Georgia, serif`;
	c.letterSpacing = `${-0.04 * size}px`;
	const w = c.measureText(text).width,
		t = document.createElement("canvas"),
		m = canvasFor(t, w + 12, size * 1.2);
	m.font = c.font;
	m.letterSpacing = c.letterSpacing;
	m.fillText(text, 3, size);
	m.globalCompositeOperation = "source-in";
	const l = document.createElement("canvas"),
		n = canvasFor(l, w + 12, size * 1.2),
		pitch = size > 110 ? 4 : 3;
	n.fillStyle = blend(n, 0, w * 1.2, k.a, k.a, k.b);
	for (let y = 0; y < size * 1.2; y += pitch) {
		n.beginPath();
		n.moveTo(0, y - 0.1);
		n.lineTo(w * 0.3, y - 0.1);
		n.lineTo(w + 12, y + pitch * 0.3);
		n.lineTo(w + 12, y + pitch * 0.76);
		n.lineTo(w * 0.3, y + pitch + 0.1);
		n.lineTo(0, y + pitch + 0.1);
		n.fill();
	}
	m.drawImage(l, 0, 0, w + 12, size * 1.2);
	m.globalCompositeOperation = "source-over";
	m.strokeStyle = blend(m, 0, w * 1.2, k.a, k.a, k.b);
	m.lineWidth = 1.3;
	m.strokeText(text, 3, size);
	c.drawImage(t, x, base - size, w + 12, size * 1.2);
	c.letterSpacing = "0px";
	return w;
}
export function paperFor(confidence: number): Tier {
	return confidence < 65 ? 60 : confidence < 75 ? 70 : 80;
}

export const NOTE = {
	60: { paper: "#FBE7CB", plate: "#F8D9AE", a: "#00705F", b: "#C2401C" },
	70: { paper: "#E8E2FA", plate: "#D5CBF5", a: "#4A2BB3", b: "#C81F5F" },
	80: { paper: "#DDF3EA", plate: "#BFE8D9", a: "#2B34B5", b: "#DB4527" },
	0: { paper: "#E6EAF3", plate: "#E6EAF3", a: "#17174A", b: "#5a5f8c" },
	navy: { paper: "#17174A", plate: "#17174A", a: "#A9B4FF", b: "#FF9B82" },
};
export const edge = (c: Ctx, w: number, h: number, a: string, b: string) => {
	c.strokeStyle = blend(c, 0, w, a, b);
	c.lineWidth = 0.75;
	for (const y of [12, h - 12])
		band(c, 0, w, y, 2.6, { period: 48, pinch: 1, wave: 24, lines: 3 });
};
export const sheet = (
	c: Ctx,
	w: number,
	h: number,
	k: Ink,
	id: string,
	tier: Tier,
	cx: number,
	cy: number,
	R: number,
	cut = 0,
	far = 2.5,
) => {
	c.fillStyle = k.paper;
	c.fillRect(0, 0, w, h);
	const l = document.createElement("canvas"),
		g = canvasFor(l, w, h);
	g.strokeStyle = blend(g, Math.max(0, cx - R * 2), w, k.a, k.b);
	g.lineWidth = 0.7;
	for (let y = -30; y < h + 30; y += h < 200 ? 5 : 6) {
		g.beginPath();
		for (let x = 0; x <= w; x += 3)
			g.lineTo(
				x,
				y +
					10 * Math.sin((TAU * x) / 420 + y / 60) +
					5 * Math.sin((TAU * x) / 190 - y / 34),
			);
		g.stroke();
	}
	g.globalCompositeOperation = "destination-in";
	const f = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * far);
	f.addColorStop(0, "rgba(0,0,0,.75)");
	f.addColorStop(1, "rgba(0,0,0,0)");
	g.fillStyle = f;
	g.fillRect(0, 0, w, h);
	c.drawImage(l, 0, 0, w, h);
	layRosette(
		c,
		printRosette({ id, tier }, R, [k.a, k.b], k.paper),
		cx,
		cy,
		cut,
	);
};
export const note = (
	c: Ctx,
	w: number,
	h: number,
	k: Ink,
	id: string,
	tier: Tier,
	cut: number,
) => {
	const s = w < 400;
	sheet(
		c,
		w,
		h,
		k,
		id,
		tier,
		s ? w - 40 : w * 0.74,
		h / 2,
		s ? 33 : h * 0.4,
		cut === 2 ? 0 : cut,
		s ? 1.9 : 2.5,
	);
	edge(c, w, h, k.a, k.b);
	if (cut === 2) {
		const x = s ? w - 40 : w * 0.74,
			y = h / 2,
			r = s ? 13 : 24;
		c.fillStyle = "#17174A";
		c.beginPath();
		c.arc(x, y, r, 0, TAU);
		c.fill();
		c.strokeStyle = "#fff";
		c.lineWidth = r * 0.17;
		c.lineCap = "round";
		c.beginPath();
		c.moveTo(x - r * 0.42, y + r * 0.02);
		c.lineTo(x - r * 0.1, y + r * 0.34);
		c.lineTo(x + r * 0.44, y - r * 0.3);
		c.stroke();
	}
}; /* cut 2: a seal, the forecast held */
