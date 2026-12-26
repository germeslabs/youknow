import { answerQuestion, MAX_QUESTION_BYTES } from "./helper";
import { cdpRelease } from "./release";

/** `node coinbase-helper.js <folder of the CLI> [%SystemRoot%]`. The question comes in one line of stdin. */
const [packageFolder = "", systemRoot] = process.argv.slice(2);
const service = new AbortController();
let question = Buffer.alloc(0);
let isAsked = false;

const leave = (code: number) => process.exit(code);
// The service closes the pipe to cancel, and the system closes it when the service dies.
const onEnd = () => (isAsked ? service.abort() : leave(2));
process.stdin.on("end", onEnd);
process.stdin.on("error", onEnd);
process.stdout.on("error", () => service.abort());

process.stdin.on("data", (chunk: Buffer) => {
  // One question for one process.
  if (isAsked) return leave(2);
  question = Buffer.concat([question, chunk]);
  const newline = question.indexOf(10);
  if (question.length > MAX_QUESTION_BYTES) return leave(2);
  if (newline === -1) return;
  if (newline !== question.length - 1) return leave(2);
  isAsked = true;
  const launch = {
    nodePath: process.execPath,
    packageFolder,
    release: cdpRelease,
    timeoutMs: 15_000,
    ...(systemRoot !== undefined && { systemRoot }),
  };
  void answerQuestion(question.toString("utf8", 0, newline), launch, service.signal).then(
    (answer) =>
      answer === undefined ? leave(2) : process.stdout.write(`${answer}\n`, () => leave(0)),
    // Not printed: an unexpected error could quote the key.
    () => leave(1),
  );
});
