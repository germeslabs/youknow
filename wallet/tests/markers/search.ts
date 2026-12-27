import { type Dirent, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Keys, makeKeys } from "./keys";

/** A part of a secret in one of the forms in which a program could pass it on. */
export type Needle = { of: string; form: string; bytes: Buffer };

/** So short that a part of a key is found too, and so long that nothing else looks like it. */
const LENGTH = 16;
function parts(content: Buffer): Buffer[] {
  const all: Buffer[] = [];
  for (let at = 0; at + LENGTH <= content.length; at += LENGTH)
    all.push(content.subarray(at, at + LENGTH));
  return [...all, content.subarray(-LENGTH)];
}

function formsOf(value: string, isBase64: boolean): Record<string, Buffer> {
  const text = Buffer.from(value);
  const raw = isBase64 ? Buffer.from(value, "base64") : text;
  return {
    text,
    "text with escapes of a URL": Buffer.from(encodeURIComponent(value)),
    "text of Windows": Buffer.from(value, "utf16le"),
    "text in hex": Buffer.from(text.toString("hex")),
    // Where the text begins inside a longer one decides which of the three it is.
    ...Object.fromEntries(
      [0, 1, 2].map((start) => {
        const whole = text.subarray(start, start + Math.floor((text.length - start) / 3) * 3);
        return [`text in base64, ${start}`, Buffer.from(whole.toString("base64"))];
      }),
    ),
    ...(isBase64 && {
      bytes: raw,
      "bytes in hex": Buffer.from(raw.toString("hex")),
      "bytes in capital hex": Buffer.from(raw.toString("hex").toUpperCase()),
    }),
  };
}

export function needlesOf(keys: Keys): Needle[] {
  // What two keys have in common is the format and no secret.
  const other = makeKeys();
  return (["keyId", "keySecret", "walletSecret"] as const).flatMap((of) => {
    const isBase64 = of !== "keyId";
    const common = formsOf(other[of], isBase64);
    return Object.entries(formsOf(keys[of], isBase64)).flatMap(([form, content]) => {
      const known = common[form] ?? Buffer.alloc(0);
      return parts(content)
        .filter((bytes) => !known.includes(bytes))
        .map((bytes) => ({ of, form, bytes }));
    });
  });
}
/** A path tells nobody a key, but the page and the agents must not learn where the owner keeps it. */
export const needlesOfNames = (names: string[]): Needle[] =>
  names.flatMap((name) => [
    { of: "name of a key file", form: "text", bytes: Buffer.from(name) },
    { of: "name of a key file", form: "text of Windows", bytes: Buffer.from(name, "utf16le") },
  ]);

/** What was found, without the secret itself. */
export function search(content: Buffer | string, needles: Needle[]): string[] {
  const bytes = typeof content === "string" ? Buffer.from(content) : content;
  const found = needles.filter((needle) => bytes.includes(needle.bytes));
  return [...new Set(found.map(({ of, form }) => `${of} (${form})`))];
}

export type Files = { files: number; bytes: number; unreadable: string[]; found: string[] };
/** Every file in the folders, and the names of the files. `isIncluded` gets the path. */
export function searchFiles(
  folders: string[],
  needles: Needle[],
  isIncluded: (path: string) => boolean = () => true,
): Files {
  const result: Files = { files: 0, bytes: 0, unreadable: [], found: [] };
  const visit = (folder: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      result.unreadable.push(folder);
      return;
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (!isIncluded(path)) continue;
      for (const what of search(entry.name, needles))
        result.found.push(`${what} as name in ${folder}`);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile())
        try {
          const content = readFileSync(path);
          result.files += 1;
          result.bytes += content.length;
          for (const what of search(content, needles)) result.found.push(`${what} in ${path}`);
        } catch {
          result.unreadable.push(path);
        }
    }
  };
  folders.forEach(visit);
  return result;
}
export const isNewer = (since: number) => (path: string) => {
  try {
    const { mtimeMs, ctimeMs } = statSync(path);
    return Math.max(mtimeMs, ctimeMs) >= since;
  } catch {
    // Gone again.
    return false;
  }
};
