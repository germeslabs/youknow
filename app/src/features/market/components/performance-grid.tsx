import type { CallResult, PastRound } from "../domain/records";

const names: Record<CallResult, string> = {
	right: "right",
	wrong: "wrong",
	"never-opened": "never opened",
	"no-side": "no result",
};
const results = Object.keys(names) as CallResult[];
const STEP = 13;

/** The shape tells the results apart, the colour only helps. */
function Mark({ result, x, y }: { result: CallResult; x: number; y: number }) {
	switch (result) {
		case "right":
			return <circle cx={x} cy={y} r="4.5" className="fill-ink" />;
		case "wrong":
			return <circle cx={x} cy={y} r="3.8" className="stroke-bad" />;
		case "never-opened":
			return (
				<path d={`m${x - 3.5} ${y - 3.5} 7 7m0-7-7 7`} className="stroke-bad" />
			);
		case "no-side":
			return <path d={`M${x - 3} ${y}h6`} className="stroke-ink-soft" />;
	}
}

/** The last rounds from left to right, one line for each coin. Rounds can have different coins. */
export function PerformanceGrid({ rounds }: { rounds: readonly PastRound[] }) {
	if (rounds.length === 0) return null;
	const symbols = [
		...new Set(rounds.flatMap(({ calls }) => calls.map((call) => call.symbol))),
	];
	const summary = symbols.map((symbol) => {
		const own = rounds.flatMap(({ calls }) =>
			calls.filter((call) => call.symbol === symbol),
		);
		const counts = results.flatMap((result) => {
			const count = own.filter((call) => call.result === result).length;
			return count > 0 ? [`${count} ${names[result]}`] : [];
		});
		return `${symbol}: ${counts.join(", ")}`;
	});
	const [width, height] = [rounds.length * STEP, symbols.length * STEP];
	return (
		<svg
			role="img"
			aria-label={`Last rounds. ${summary.join(". ")}`}
			viewBox={`0 0 ${width} ${height}`}
			width={width}
			height={height}
			fill="none"
			strokeWidth="1.5"
			className="max-w-full"
		>
			{rounds.flatMap(({ id, calls }, column) =>
				calls.map(({ symbol, result }) => (
					<Mark
						key={`${id} ${symbol}`}
						result={result}
						x={column * STEP + STEP / 2}
						y={symbols.indexOf(symbol) * STEP + STEP / 2}
					/>
				)),
			)}
		</svg>
	);
}

/** What the marks mean. Once for a list, not in every row. A phone shows no marks, so it needs no legend. */
export function PerformanceLegend() {
	return (
		<ul
			aria-label="Marks of the last rounds"
			className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft max-md:hidden"
		>
			{results.map((result) => (
				<li key={result} className="flex items-center gap-1.5">
					<svg
						aria-hidden="true"
						width={STEP}
						height={STEP}
						fill="none"
						strokeWidth="1.5"
					>
						<Mark result={result} x={STEP / 2} y={STEP / 2} />
					</svg>
					{names[result]}
				</li>
			))}
		</ul>
	);
}
