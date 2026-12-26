import { AssetIcon } from "#/features/product-display";
import { Rim } from "#/widgets/banknotes";
import type { FinishedRound } from "./market-board";

const perforations =
	"radial-gradient(circle at 0 50%,transparent 3px,black 3.6px) left/51% 11.6px no-repeat round, radial-gradient(circle at 100% 50%,transparent 3px,black 3.6px) right/51% 11.6px no-repeat round";

// Scroll the strip alone, even if it is well below the top of the page.
function centerHour(cell: HTMLButtonElement | null) {
	const strip = cell?.parentElement;
	if (!cell || !strip) return;
	const center = () => {
		strip.scrollLeft =
			cell.offsetLeft + (cell.offsetWidth - strip.clientWidth) / 2;
	};
	center();
	if (typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(center);
	observer.observe(strip);
	return () => observer.disconnect();
}

export function FinishedHours({
	rounds,
	selected,
	onSelect,
}: {
	rounds: readonly FinishedRound[];
	selected: string;
	onSelect: (id: string) => void;
}) {
	const hours = [...rounds].reverse();

	return (
		<fieldset
			aria-label="Finished hours"
			className="relative flex min-w-0 overflow-x-auto rounded-[6px] drop-shadow-[0_6px_12px_rgb(10_14_50/.1)] [scrollbar-width:none]"
		>
			{hours.map(({ id, time, changes, assets }, index) => {
				const chosen = selected === id;
				return (
					<button
						key={id}
						ref={chosen ? centerHour : null}
						type="button"
						aria-pressed={chosen}
						tabIndex={chosen ? 0 : -1}
						onClick={() => onSelect(id)}
						onKeyDown={(event) => {
							const keys: Record<string, number> = {
								ArrowLeft: index - 1,
								ArrowRight: index + 1,
								Home: 0,
								End: hours.length - 1,
							};
							const next = keys[event.key];
							if (next === undefined) return;
							event.preventDefault();
							const hour = hours[next];
							if (!hour) return;
							event.currentTarget.parentElement
								?.querySelectorAll("button")
								[next]?.focus({ preventScroll: true });
							onSelect(hour.id);
						}}
						style={{ mask: perforations }}
						className="group relative flex min-h-32 flex-[1_0_88px] cursor-pointer flex-col items-center justify-between gap-1 bg-white px-1 pt-[22px] pb-5 leading-tight text-ink focus-visible:outline-2 focus-visible:-outline-offset-5 focus-visible:outline-current aria-pressed:bg-ink aria-pressed:text-white md:basis-[98px]"
					>
						{["top-0", "bottom-0"].map((edge) => (
							<span
								key={edge}
								aria-hidden="true"
								className={`absolute inset-x-0 h-5 ${edge}`}
							>
								<Rim left={chosen ? "navy" : 80} right={chosen ? "navy" : 80} />
							</span>
						))}
						<small className="text-xs">
							{index === hours.length - 1 ? "Latest" : `Round ${id}`}
						</small>{" "}
						<strong className="font-heading text-2xl font-medium underline-offset-4 group-hover:underline">
							{time.split(" to ")[0]}
						</strong>{" "}
						<span className="grid min-h-9 content-center justify-items-center gap-0.5 text-[13px]">
							{changes === null ? (
								<span>
									<span className="sr-only">
										Cancelled, no price for{" "}
										{new Intl.ListFormat("en-GB").format(
											assets.map((asset) => asset.symbol),
										)}
									</span>
									<span aria-hidden="true">No price</span>
								</span>
							) : (
								assets.map((asset, i) => {
									const value = Number(changes[i]);
									return (
										<span
											key={asset.symbol}
											className="flex items-center gap-1"
										>
											<AssetIcon asset={asset} className="size-3.5 text-ink" />{" "}
											{value > 0 ? "↑" : value < 0 ? "↓" : ""}
											{Math.abs(value).toFixed(1)}%
										</span>
									);
								})
							)}
						</span>
					</button>
				);
			})}
		</fieldset>
	);
}
