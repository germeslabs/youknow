// Uploads one file to IPFS through the Kleros gateway and prints its /ipfs/ link. Run through deal.sh.
// The gateway charges 0.01 USDC on Base (x402, version 1). The payment is a transfer signed by `CourtDeal.signUpload`,
// which only Foundry runs, so this process never has the key. Usage: node upload.mjs <file> <payer address> <sign command...>
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";

const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const MAX_UNITS = 20_000n; // 0.02 USDC

const [path, payer, ...sign] = process.argv.slice(2);
// The upload is public for good, so only the case files are accepted: JSON objects without keys.
if (!/^[^.].*\.json$/.test(basename(path))) throw new Error("Only .json files are uploaded");
const bytes = await readFile(path);
const content = JSON.parse(bytes.toString("utf8"));
if (content === null || typeof content !== "object" || Array.isArray(content)) throw new Error("Not a JSON object");
if (/PRIVATE_KEY|\bsalt\b|mnemonic/i.test(bytes.toString("utf8"))) throw new Error("The file looks like it holds a secret");
const operation = "question" in content ? "meta-evidence" : "evidence";
const URL_ = `https://kleros-ipfs-gateway.fly.dev/upload-to-ipfs?operation=${operation}`;
const send = (headers = {}, timeout = 120_000) => {
  const form = new FormData();
  form.append("file", new Blob([bytes]), basename(path));
  return fetch(URL_, { method: "POST", body: form, headers, signal: AbortSignal.timeout(timeout) });
};

// Set by the agent step: evidence that arrives after the dispute window is useless.
const requireTime = () => {
  const limit = process.env.PAY_BEFORE;
  if (limit && Date.now() / 1000 >= Number(limit)) throw new Error("Too little time is left to dispute, so nothing was paid");
};
requireTime();
const challenge = await send();
if (challenge.status !== 402) throw new Error(`Expected a payment request, got ${challenge.status}`);
const terms = (await challenge.json()).accepts?.find(
  (t) => t.scheme === "exact" && t.network === "base" && t.asset?.toLowerCase() === BASE_USDC,
);
if (!terms) throw new Error("The gateway does not accept USDC on Base");
if (!/^\d+$/.test(terms.maxAmountRequired) || BigInt(terms.maxAmountRequired) > MAX_UNITS) {
  throw new Error(`The gateway asks for ${terms.maxAmountRequired} USDC units, the limit is ${MAX_UNITS}`);
}
if (!/^0x[0-9a-fA-F]{40}$/.test(terms.payTo)) throw new Error("Bad payee address");

if (process.env.DRY_RUN !== "1") {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  const reply = await prompt.question(
    `Real money on Base: pay ${Number(terms.maxAmountRequired) / 1e6} USDC to ${terms.payTo} for ${basename(path)}. Type yes: `,
  );
  prompt.close();
  if (reply !== "yes") process.exit(1);
}
requireTime();

const now = Math.floor(Date.now() / 1000);
const authorization = {
  from: payer,
  to: terms.payTo,
  value: terms.maxAmountRequired,
  validAfter: String(now - 600),
  validBefore: String(now + 300),
  nonce: `0x${randomBytes(32).toString("hex")}`,
};
const a = authorization;
const output = execFileSync(
  sign[0],
  [...sign.slice(1), a.to, a.value, a.validAfter, a.validBefore, a.nonce],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const signature = output.match(/SIGNATURE (0x[0-9a-f]{130})/)?.[1];
if (!signature) throw new Error("The payment was not signed");
const payment = { x402Version: 1, scheme: "exact", network: "base", payload: { signature, authorization } };
if (process.env.DRY_RUN === "1") {
  console.log(JSON.stringify(payment));
  process.exit(0);
}
// Again after signing, which takes time too.
requireTime();
const response = await send({ "X-PAYMENT": Buffer.from(JSON.stringify(payment)).toString("base64") }, process.env.PAY_BEFORE ? 60_000 : 120_000);
const text = await response.text();
if (!response.ok) throw new Error(`Upload failed: ${response.status} ${text.slice(0, 300)}`);
const answer = JSON.parse(text);
const cid = answer.cids?.[0];
if (answer.inconsistentCids?.length > 0) {
  console.error(`WARNING: the gateway reports different hashes for this file: ${answer.inconsistentCids.join(", ")}`);
}
if (!cid) throw new Error(`No link in the answer: ${text.slice(0, 300)}`);
console.log(cid.startsWith("/ipfs/") ? cid : `/ipfs/${cid}`);
