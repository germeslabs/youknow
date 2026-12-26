import type { IClock } from "#/core/ports/clock";

export const systemClock: IClock = { now: () => new Date() };
