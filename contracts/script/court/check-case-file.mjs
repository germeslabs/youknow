// Checks a question or an evidence file before it is uploaded or used in a deal.
// Rules: docs/specs/court-market.md, section 3, and the Kleros case format:
// https://skills.kleros.io/kleros-v1-create-dispute/references/case-format.md
// Usage: node check-case-file.mjs <question|evidence|any> <local file | /ipfs/CID>
// Exit code 1: the file is wrong. Exit code 2: the file or its attachment could not be opened.
import { readFile } from "node:fs/promises";

const [kind, source = ""] = process.argv.slice(2);
if (!["question", "evidence", "any"].includes(kind)) throw new Error("Unknown kind of file");

const MAX_BYTES = 64 * 1024;
const LINK = /^\/ipfs\/[A-Za-z0-9]+(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const open = async (link) => {
  const response = await fetch(`https://cdn.kleros.link${link}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`the IPFS gateway answered ${response.status}`);
  return response;
};

let text;
try {
  if (source.startsWith("/ipfs/")) {
    text = await (await open(source)).text();
  } else {
    text = await readFile(source, "utf8");
  }
} catch (error) {
  console.error(`Cannot open ${source}: ${error.message}`);
  process.exit(2);
}

const problems = [];
let file;
try {
  file = JSON.parse(text);
} catch {}
if (file === null || typeof file !== "object" || Array.isArray(file)) {
  console.error(`${source} is not a JSON object`);
  process.exit(1);
}
if (Buffer.byteLength(text) > MAX_BYTES) problems.push("the file is larger than 64 KiB");
const isText = (value) => typeof value === "string" && value.trim() !== "";
const requireText = (name, limit) => {
  if (!isText(file[name])) problems.push(`${name} is missing`);
  else if (file[name].length > limit) problems.push(`${name} is longer than ${limit} characters`);
};
const allowOnly = (object, names, where) => {
  for (const key of Object.keys(object)) if (!names.includes(key)) problems.push(`${where} has an unknown field: ${key}`);
};
const isQuestion = kind === "question" || (kind === "any" && ("question" in file || "rulingOptions" in file));

if (isQuestion) {
  // Kleros refuses dynamicScriptURI and evidenceDisplayInterfaceURI too: jurors would see invalid case data.
  allowOnly(
    file,
    ["title", "description", "question", "rulingOptions", "category", "fileURI", "fileTypeExtension", "aliases"],
    "the file",
  );
  requireText("title", 240);
  requireText("question", 2_000);
  requireText("description", 20_000);
  if (isText(file.description) && file.description.trim().length < 100) {
    problems.push("description is too short to hold the rule, the moment, the sources and the burden of proof");
  }
  const options = file.rulingOptions !== null && typeof file.rulingOptions === "object" ? file.rulingOptions : {};
  allowOnly(options, ["type", "titles", "descriptions"], "rulingOptions");
  if (!Array.isArray(options.descriptions) || options.descriptions.length !== 2 || !options.descriptions.every(isText)) {
    problems.push("rulingOptions.descriptions must explain both answers");
  }
  if ("category" in file && !isText(file.category)) problems.push("category is empty");
  if ("aliases" in file) {
    const names = file.aliases !== null && typeof file.aliases === "object" ? Object.entries(file.aliases) : [["", ""]];
    if (!names.every(([address, name]) => /^0x[0-9a-f]{40}$/.test(address) && isText(name))) {
      problems.push("aliases must map lowercase addresses to names");
    }
  }
  if (options.type !== "single-select") problems.push('rulingOptions.type must be "single-select"');
  if (JSON.stringify(options.titles) !== JSON.stringify(["Yes", "No"])) {
    problems.push('rulingOptions.titles must be exactly ["Yes", "No"]');
  }
} else {
  allowOnly(file, ["name", "description", "fileURI", "fileTypeExtension", "evidenceSide"], "the file");
  requireText("name", 240);
  requireText("description", 20_000);
  if ("evidenceSide" in file && !(Number.isInteger(file.evidenceSide) && file.evidenceSide >= 0)) {
    problems.push("evidenceSide must be a whole number");
  }
}
for (const name of ["title", "question", "name", "description"]) {
  if (isText(file[name]) && /<[^<>\n]+>/.test(file[name])) problems.push(`${name} still has a <placeholder> to fill in`);
}
if ("fileTypeExtension" in file && !isText(file.fileTypeExtension)) problems.push("fileTypeExtension is empty");
if ("fileURI" in file && !(typeof file.fileURI === "string" && LINK.test(file.fileURI))) {
  problems.push("fileURI must be an /ipfs/ link, leave it out when there is no attachment");
}

if (problems.length > 0) {
  console.error(`${source} cannot be used:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  process.exit(1);
}
if ("fileURI" in file) {
  try {
    await (await open(file.fileURI)).body?.cancel();
  } catch (error) {
    console.error(`Cannot open the attachment ${file.fileURI}: ${error.message}`);
    process.exit(2);
  }
}
console.log(
  isQuestion
    ? `Question: ${file.question}\n\n${file.description}\n\nThe file has the required fields. Read the rule above: the script cannot judge it.`
    : `Evidence: ${file.name}\n\n${file.description}`,
);
