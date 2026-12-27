import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Hex } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { buyers, sellers } from "./members";

/** Outside this folder, so that the keys never get into an archive or a repository with the code. */
export const folder = join(homedir(), ".config", "youknow-agents");
export const file = join(folder, "wallets.env");
if (existsSync(file)) process.loadEnvFile(file);

/** Undefined without a key. The value never gets into a message: it can be a key with a typing mistake. */
function findWallet(name: string): PrivateKeyAccount | undefined {
	const key = process.env[`${name}_PRIVATE_KEY`];
	if (!key) return undefined;
	if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${name}_PRIVATE_KEY is not a private key`);
	return privateKeyToAccount(key as Hex);
}

/** The members that have a wallet. */
export const ourSellers = () =>
	sellers.flatMap((style) => {
		const account = findWallet(style.name);
		return account ? [{ ...style, account }] : [];
	});
export const ourBuyers = () =>
	buyers.flatMap((name) => {
		const account = findWallet(name);
		return account ? [{ name, account }] : [];
	});
