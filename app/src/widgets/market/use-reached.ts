"use client";

import { useCallback, useSyncExternalStore } from "react";

const LONGEST_TIMEOUT = 2 ** 31 - 1;

/** Whether a moment has come, in Unix seconds. Renders once when it comes, not every second. */
export function useReached(moment: number): boolean {
	const subscribe = useCallback(
		(onReached: () => void) => {
			let timer: number;
			const wait = () => {
				const left = moment * 1000 - Date.now();
				if (left <= 0) return onReached();
				timer = window.setTimeout(wait, Math.min(left, LONGEST_TIMEOUT));
			};
			wait();
			return () => window.clearTimeout(timer);
		},
		[moment],
	);
	return useSyncExternalStore(
		subscribe,
		() => Date.now() >= moment * 1000,
		() => false,
	);
}
