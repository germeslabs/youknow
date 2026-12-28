import { appendFileSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buyers, sellers } from "./members";
import { file, folder, ourBuyers, ourSellers } from "./wallet";

/** Creates the wallets that are missing. The keys go straight into a private file, and only the addresses are printed. */
const { values } = parseArgs({
	options: { sellers: { type: "string", default: "3" }, buyers: { type: "string", default: "2" } },
});
const count = (text: string, most: number) => {
	const number = Number(text);
	if (!Number.isInteger(number) || number < 1 || number > most) throw new Error(`Use a whole number from 1 to ${most}`);
	return number;
};
const wanted = [
	...sellers.slice(0, count(values.sellers, sellers.length)).map(({ name }) => name),
	...buyers.slice(0, count(values.buyers, buyers.length)),
];
const known = new Map([...ourSellers(), ...ourBuyers()].map(({ name, account }) => [name as string, account.address]));
mkdirSync(folder, { recursive: true, mode: 0o700 });
for (const name of wanted) {
	if (known.has(name)) continue;
	const key = generatePrivateKey();
	appendFileSync(file, `${name}_PRIVATE_KEY=${key}\n`, { mode: 0o600 });
	known.set(name, privateKeyToAccount(key).address);
}
process.stdout.write("Test wallets (addresses are public, keys stay in the private file):\n");
for (const [name, address] of known) process.stdout.write(`${name} ${address}\n`);
