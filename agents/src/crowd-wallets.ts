import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { newMembers } from "./crowd-members";

/** Creates the wallets that are missing. The keys go straight into a private file, and only the addresses are printed. */
const folder = join(homedir(), ".config", "youknow-testnet");
const file = join(folder, "crowd.env");
mkdirSync(folder, { recursive: true, mode: 0o700 });
const known = existsSync(file) ? readFileSync(file, "utf8") : "";
for (const name of newMembers) {
	if (new RegExp(`^${name}_PRIVATE_KEY=`, "m").test(known)) continue;
	const key = generatePrivateKey();
	appendFileSync(file, `${name}_PRIVATE_KEY=${key}\n`, { mode: 0o600 });
	process.stdout.write(`${name} ${privateKeyToAccount(key).address}\n`);
}
