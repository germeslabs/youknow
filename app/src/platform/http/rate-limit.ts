import { isIPv6 } from "node:net";
import { tooMany } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";

export type RequestKind = "read" | "write";

/** Requests a minute from one address. High, because everybody at a venue shares one address. */
export const REQUESTS_PER_MINUTE: Record<RequestKind, number> = {
	read: 600,
	write: 300,
};

const WINDOW_MS = 60_000;

export type CheckRate = (headers: Headers, kind: RequestKind) => void;

/**
 * Counts requests in the memory of this process: there is only one, and a restart may forget the counts. Throws
 * `requests.too_many` above the limit.
 */
export function createRateLimit(
	clock: IClock,
	limits = REQUESTS_PER_MINUTE,
): CheckRate {
	let window = 0;
	const counts = new Map<string, number>();
	return (headers, kind) => {
		const current = Math.floor(clock.now().getTime() / WINDOW_MS);
		if (current !== window) {
			// Also keeps the memory small: only the addresses of the last minute are remembered.
			counts.clear();
			window = current;
		}
		const key = `${kind} ${clientNetwork(headers)}`;
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		if (count > limits[kind])
			throw tooMany(
				"Too many requests from your address. Wait a minute",
				"requests.too_many",
			);
	};
}

/**
 * nginx adds the address it sees to the end of `X-Forwarded-For`. Everything before it comes from the caller and can be
 * made up. One subscriber owns a whole IPv6 network, so its last 64 bits do not count.
 */
export function clientNetwork(headers: Headers): string {
	const address = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
	if (!address) return "direct";
	if (!isIPv6(address)) return address;
	const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
	if (mapped?.[1]) return mapped[1];
	const [left = "", right] = address.split("::");
	const head = left.split(":").filter(Boolean);
	const tail = right?.split(":").filter(Boolean) ?? [];
	const zeros = Array(Math.max(0, 8 - head.length - tail.length)).fill("0");
	return [...head, ...zeros, ...tail]
		.slice(0, 4)
		.map((group) => Number.parseInt(group, 16).toString(16))
		.join(":");
}
