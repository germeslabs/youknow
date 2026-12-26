"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PriceSeries } from "#/features/prices";
import type { MarketRound, MarketSnapshot } from "#/features/rounds";
import { type Round, toMarket } from "./model";
import { usePage } from "./page-context";

const POLL_MS = 5_000;
/** After so many failed updates in a row the page says that it is not live. */
const MAX_FAILURES = 6;

/** A round that nobody settled by then is asked for again only when the page loads. */
const GIVE_UP = 3 * 3600;

const isFinal = (
	{ isVoided, isSettled, entries, end }: MarketRound,
	now: number,
) =>
	isVoided ||
	end < now - GIVE_UP ||
	(isSettled && entries.every(({ score }) => score !== null));

const keyOf = ({ chainId, market, roundId }: MarketRound) =>
	`${chainId}/${market}/${roundId}`;

/** Calls `run` at once and then again after each pause, while the page is on the screen. */
function usePolling(
	run: (signal: AbortSignal) => Promise<void>,
	pause: number,
) {
	useEffect(() => {
		const stop = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		let isRunning = false;
		async function next() {
			clearTimeout(timer);
			if (isRunning || document.hidden) return;
			isRunning = true;
			await run(stop.signal);
			isRunning = false;
			if (!stop.signal.aborted) timer = setTimeout(next, pause);
		}
		next();
		document.addEventListener("visibilitychange", next);
		return () => {
			stop.abort();
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", next);
		};
	}, [run, pause]);
}

/** The market from the server, kept up to date. Only rounds that can still change are asked for again. */
export function useMarket(initial: MarketSnapshot) {
	const [snapshot, setSnapshot] = useState(initial);
	const [now, setNow] = useState(initial.now);
	const [failures, setFailures] = useState(0);
	const latest = useRef(initial);
	/** The clock of the visitor can be wrong, so the page counts from the one of the server. */
	const offset = useRef<number>(null);

	useEffect(() => {
		const tick = () => {
			offset.current ??= initial.now - Date.now() / 1000;
			setNow(Math.floor(Date.now() / 1000 + offset.current));
		};
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [initial]);

	const poll = useRef(async (signal: AbortSignal) => {
		const { rounds, now, asOf } = latest.current;
		const open = rounds.filter((round) => !isFinal(round, now));
		// The server can be behind the chain: rounds that ended after `asOf` may appear later.
		const endsAfter = Math.min(
			now,
			asOf ?? 0,
			...open.map(({ end }) => end - 1),
		);
		try {
			const response = await fetch(`/api/market?endsAfter=${endsAfter}`, {
				signal,
			});
			if (!response.ok) throw new Error(`Status ${response.status}`);
			const next: MarketSnapshot = await response.json();
			offset.current = next.now - Date.now() / 1000;
			const fresh = new Set(next.rounds.map(keyOf));
			const merged = {
				...next,
				testWallets: { ...latest.current.testWallets, ...next.testWallets },
				rounds: [
					...next.rounds,
					...rounds.filter(
						(round) => !fresh.has(keyOf(round)) && round.end <= endsAfter,
					),
				],
			};
			latest.current = merged;
			setSnapshot(merged);
			setFailures(0);
		} catch {
			if (!signal.aborted) setFailures((count) => count + 1);
		}
	}).current;
	usePolling(poll, POLL_MS);

	const market = useMemo(() => toMarket(snapshot), [snapshot]);
	return { market, now, isLive: failures < MAX_FAILURES };
}

/** The prices of one round. Undefined until the first answer and when there is no source of prices. */
export function usePrices<Series extends PriceSeries>(
	round: Pick<Round, "key"> | undefined,
	isRunning: boolean,
) {
	const { prices } = usePage();
	const key = prices ? undefined : round?.key;
	const [known, setKnown] = useState<{ key: string; series: Series }>();
	const load = useMemo(
		() => async (signal: AbortSignal) => {
			if (!key) return;
			try {
				const response = await fetch(`/api/rounds/${key}/prices`, { signal });
				if (response.ok) setKnown({ key, series: await response.json() });
			} catch {
				// The next answer brings the whole line again.
			}
		},
		[key],
	);
	usePolling(load, isRunning ? 2_000 : 30_000);
	if (prices) return prices as Series;
	return known?.key === key ? known?.series : undefined;
}
