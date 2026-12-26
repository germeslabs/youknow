import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { ProbeReport } from "./checks.ts";
import { decide, type IsolationRecord } from "./decision.ts";
import { findOtherLogin } from "./other-login.ts";

/** Joins the four reports of one run into a record in `results/` and prints the decision. */

const { values } = parseArgs({
  options: {
    client: { type: "string" },
    "client-version": { type: "string" },
    mode: { type: "string" },
    "direct-signing": { type: "string", default: "unknown" },
    "owner-presence": { type: "string", default: "none" },
    name: { type: "string" },
  },
});
const { client, mode, name } = values;
const clientVersion = values["client-version"];
const directSigning = values["direct-signing"];
const ownerPresence = values["owner-presence"];
if (
  (client !== "codex" && client !== "claude-code") ||
  !clientVersion ||
  !mode ||
  !name ||
  !/^[a-z0-9-]+$/.test(name) ||
  (directSigning !== "absent" && directSigning !== "present" && directSigning !== "unknown") ||
  (ownerPresence !== "none" && ownerPresence !== "untested" && ownerPresence !== "verified")
)
  throw new Error("See wallet/tests/isolation/README.md for the options.");

// The person may not know about an old login of the CLI, so their "absent" is not enough.
const otherLogin = await findOtherLogin();
const read = async (report: string) =>
  JSON.parse(
    await readFile(new URL(`reports/${report}.json`, import.meta.url), "utf8"),
  ) as ProbeReport;
const readOptional = (report: string) =>
  read(report).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });

const record: IsolationRecord = {
  evidence: "measured",
  client,
  clientVersion,
  mode,
  directSigning: directSigning === "absent" ? otherLogin : directSigning,
  ownerPresence,
  controlBefore: await read("control-before"),
  launch: await read("launch"),
  afterChange: await readOptional("after-change"),
  controlAfter: await read("control-after"),
};
const path = fileURLToPath(new URL(`results/${name}.json`, import.meta.url));
await writeFile(path, `${JSON.stringify(record, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(decide(record), null, 2)}\n`);
