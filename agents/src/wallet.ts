import type { Hex } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";

/** The value never gets into the message: it can be a key with a typing mistake. */
export function readWallet(name: string): PrivateKeyAccount {
	const key = process.env[name];
	if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${name} is not set or is not a private key`);
	return privateKeyToAccount(key as Hex);
}
