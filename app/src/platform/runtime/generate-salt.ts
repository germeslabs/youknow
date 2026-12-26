import { randomBytes } from "node:crypto";

/** 32 random bytes. A salt that can be guessed would let anybody find the forecast behind its public hash. */
export const generateSalt = (): `0x${string}` =>
	`0x${randomBytes(32).toString("hex")}`;
