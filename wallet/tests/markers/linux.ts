import { execFileSync } from "node:child_process";
import { createReadStream, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type Needle, search } from "./search";

/**
 * Only for Linux: everything that the app and its processes write, to a file, a socket, a pipe or a log, also what is
 * deleted a moment later. Needs the package strace.
 */
const calls = "write,writev,pwrite64,pwritev,pwritev2,sendto,sendmsg,sendmmsg,execve";
/** Before the program of the app. `-D` keeps the process id that the test starts. */
export const traced = (file: string): [string, string[]] => [
  "strace",
  [
    "-D",
    "-f",
    "-qq",
    "-xx",
    "-s",
    "4194304",
    "-e",
    "signal=none",
    "-e",
    `trace=${calls}`,
    "-o",
    file,
  ],
];

export type Traffic = {
  calls: number;
  bytes: number;
  /** For the check that the trace saw the messages at all. */
  sawImport: boolean;
  /** The stand-in for the CLI writes its key to stderr on purpose, which the app throws away. */
  byCoinbase: string[];
  byOthers: string[];
};

const bytesOf = (text: string) =>
  Buffer.concat(
    [...text.matchAll(/"((?:\\x[0-9a-f]{2})*)"/g)].map(([, hex = ""]) =>
      Buffer.from(hex.replaceAll("\\x", ""), "hex"),
    ),
  );

export async function searchTraffic(file: string, needles: Needle[]): Promise<Traffic> {
  const programs = new Map<string, string>();
  const streams = new Map<string, Buffer[]>();
  const result: Traffic = { calls: 0, bytes: 0, sawImport: false, byCoinbase: [], byOthers: [] };
  // Larger than a string of Node can be, so line by line.
  for await (const line of createInterface({ input: createReadStream(file, "latin1") })) {
    // The end of a call that was interrupted in the trace has no content: that stands in its first line.
    const [, id = "", call = "", target = ""] = /^(\d+) +(\w+)\((\d*)/.exec(line) ?? [];
    if (!call) continue;
    const content = bytesOf(line);
    result.calls += 1;
    result.bytes += content.length;
    if (call === "execve") programs.set(id, content.toString("latin1"));
    // Several writes can make one message.
    const stream = `${id} ${call === "execve" ? call : target}`;
    const chunks = streams.get(stream) ?? [];
    chunks.push(content);
    streams.set(stream, chunks);
  }
  for (const [stream, chunks] of streams) {
    const [id = "", target = ""] = stream.split(" ");
    const content = Buffer.concat(chunks);
    if (content.includes("import_credentials")) result.sawImport = true;
    const isCoinbase = programs.get(id)?.includes("cdp-cli/dist/index.js") ?? false;
    for (const what of search(content, needles))
      (isCoinbase ? result.byCoinbase : result.byOthers).push(
        `${what} written by ${isCoinbase ? "the CLI" : (programs.get(id)?.slice(0, 80) ?? `thread ${id}`)} to ${target}`,
      );
  }
  result.byCoinbase = [...new Set(result.byCoinbase)];
  return result;
}

/** All processes below this one, by the end of their program. */
export function processesOf(app: number): Map<string, number[]> {
  const all = [app];
  for (const pid of all)
    for (const task of readdirSync(`/proc/${pid}/task`))
      all.push(
        ...readFileSync(`/proc/${pid}/task/${task}/children`, "utf8")
          .split(" ")
          .filter(Boolean)
          .map(Number),
      );
  const named = new Map<string, number[]>();
  for (const pid of all) {
    const command = readFileSync(`/proc/${pid}/cmdline`, "latin1").split("\0").filter(Boolean);
    const name = command.findLast((part) => !part.startsWith("-") && part.includes("/")) ?? "";
    const short = name.split("/").at(-1) ?? "";
    named.set(short, [...(named.get(short) ?? []), pid]);
  }
  return named;
}

/** The writable memory of a process, read as its owner or, where Linux forbids that, with sudo. */
export function searchMemory(pid: number, needles: Needle[]): string[] {
  const input = JSON.stringify({ pid, needles: needles.map(({ bytes }) => bytes.toString("hex")) });
  const script = join(import.meta.dirname, "memory.py");
  const isRoot = process.getuid?.() === 0;
  const [program, ...args] = isRoot ? ["python3"] : ["sudo", "-n", "python3"];
  const output = execFileSync(program ?? "", [...args, "-I", script], { input, encoding: "utf8" });
  const { bytes, found } = JSON.parse(output) as { bytes: number; found: number[] };
  if (bytes === 0) throw new Error(`No memory of ${pid} could be read`);
  const names = found.map((index) => `${needles[index]?.of} (${needles[index]?.form})`);
  return [...new Set(names)];
}
