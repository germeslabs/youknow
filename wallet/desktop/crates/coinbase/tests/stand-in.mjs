// Takes the place of the built helper. Some key IDs say how to misbehave.
/* oxlint-disable node/no-process-env -- the stand-in reports the environment it got */
import { createInterface } from "node:readline";

const lines = createInterface({ input: process.stdin });
lines.once("line", (line) => {
  const { keyId, keySecret } = JSON.parse(line);
  const answer = (value) =>
    process.stdout.write(`${JSON.stringify({ version: 1, ok: true, value })}\n`, () =>
      process.exit(0),
    );
  if (keyId === "exit") process.exit(3);
  if (keyId === "flood") process.stdout.write("x".repeat(5_000_000), () => process.exit(0));
  // "hang" says nothing, and "stubborn" also ignores that the service has gone.
  if (keyId === "stubborn") setInterval(() => {}, 1_000);
  if (["exit", "flood", "hang", "stubborn"].includes(keyId)) return;
  const isSeen = [...process.argv, ...Object.values(process.env)].some((text) =>
    text.includes(keySecret),
  );
  const names = Object.keys(process.env).filter(
    (name) => !["SystemRoot", "__CF_USER_TEXT_ENCODING"].includes(name),
  );
  answer([{ address: `0x${"0".repeat(40)}`, name: isSeen || names.length ? "leaked" : "clean" }]);
});
