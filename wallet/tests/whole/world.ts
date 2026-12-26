import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The market and the chain in files, so that they outlive a service that dies. The test writes `world.json`, and the
 * market in the process of the service writes the rest.
 */
export type World = {
  /** Unix seconds, for the clock and for every block. */
  now: number;
  start: number;
  price: string;
  /**
   * What the market does with a signed order. `pay`: sends the transaction and says so. `lose`: sends it, and nobody hears
   * of it. `never`: gets the order and does nothing.
   */
  onSubmit: "pay" | "lose" | "never";
  /** How far the safe block is behind. */
  safeLag: number;
};
export type Paid = { nonce: string; txHash: `0x${string}` };

export function openWorld(folder: string) {
  const file = (name: string) => join(folder, name);
  const read = <Value>(name: string) => JSON.parse(readFileSync(file(name), "utf8")) as Value;
  return {
    get: () => read<World>("world.json"),
    set: (change: Partial<World>) => {
      const before = existsSync(file("world.json")) ? read<World>("world.json") : {};
      writeFileSync(file("world.json"), JSON.stringify({ ...before, ...change }));
    },
    paid: () => (existsSync(file("paid.json")) ? read<Paid>("paid.json") : undefined),
    pay: (paid: Paid) => writeFileSync(file("paid.json"), JSON.stringify(paid)),
    /** One line for everything that reached the market. */
    log: (line: string) => appendFileSync(file("market.log"), `${line}\n`),
    lines: () =>
      existsSync(file("market.log"))
        ? readFileSync(file("market.log"), "utf8").split("\n").filter(Boolean)
        : [],
  };
}
