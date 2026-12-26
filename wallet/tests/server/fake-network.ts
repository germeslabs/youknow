import { createFakeMarket } from "./fake-market.ts";

/**
 * Loaded with `--import` before the built server. The server has no setting for another market on purpose, so a test
 * replaces the network of its process. `FAKE_MARKET=silent` never answers.
 */
// oxlint-disable-next-line node/no-process-env -- a switch of this test only
const isSilent = process.env.FAKE_MARKET === "silent";
const market = createFakeMarket();

globalThis.fetch = (input, init) => {
  if (!isSilent) return market.fetch(input instanceof Request ? input.url : input, init);
  process.stderr.write("asked\n");
  return new Promise((_, reject) => {
    // A real open request keeps the process alive.
    const open = setInterval(() => {}, 1000);
    init?.signal?.addEventListener("abort", () => {
      clearInterval(open);
      reject(new Error("aborted"));
    });
  });
};
