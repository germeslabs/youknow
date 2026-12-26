"use client";

import { useSyncExternalStore } from "react";

const phoneQuery = "(max-width: 767.98px)";

function subscribe(onChange: () => void) {
	const query = window.matchMedia(phoneQuery);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

/** Whether the screen is narrower than `md`. The server draws the page for a computer. */
export function useIsPhone() {
	return useSyncExternalStore(
		subscribe,
		() => window.matchMedia(phoneQuery).matches,
		() => false,
	);
}
