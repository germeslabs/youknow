// Checks a question file against docs/specs/court-market.md, section 3.
// Usage: node check-question.mjs <local file | /ipfs/CID>
import { readFile } from "node:fs/promises";

const source = process.argv[2] ?? "";
const problems = [];
let text;
if (source.startsWith("/ipfs/")) {
  const response = await fetch(`https://cdn.kleros.link${source}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`IPFS gateway answered ${response.status} for ${source}`);
  text = await response.text();
} else {
  text = await readFile(source, "utf8");
}
const file = JSON.parse(text);
const options = file.rulingOptions ?? {};

if (typeof file.title !== "string" || !file.title.trim()) problems.push("title is missing");
if (typeof file.question !== "string" || !file.question.trim()) problems.push("question is missing");
if (typeof file.description !== "string" || file.description.trim().length < 100) {
  problems.push("description is missing or too short to hold the rule, the moment, the sources and the burden of proof");
}
if (options.type !== "single-select") problems.push('rulingOptions.type must be "single-select"');
if (JSON.stringify(options.titles) !== JSON.stringify(["Yes", "No"])) {
  problems.push('rulingOptions.titles must be exactly ["Yes", "No"]');
}
if (problems.length > 0) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}
console.log(`Question: ${file.question}\n\n${file.description}\n\nThe file has the required fields. Read the rule above: the script cannot judge it.`);
