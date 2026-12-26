import { z } from "zod";
import type { Hex } from "../domain/price-set";
import type { PriceAnswer, PriceServer } from "../ports/price-server";

const URL_BASE = "https://pyth.dourolabs.app/hermes";
const REQUEST_TIMEOUT_MS = 15_000;

const hex = z.string().regex(/^(0x)?([0-9a-f]{2})+$/i);
const toHex = (value: string): Hex => `0x${value.toLowerCase().replace(/^0x/, "")}`;

const answerSchema = z.object({
  binary: z.object({ encoding: z.literal("hex"), data: z.array(hex.transform(toHex)).min(1) }),
  parsed: z.array(
    z
      .object({
        id: hex.transform(toHex),
        price: z.object({
          price: z.string().regex(/^-?\d+$/),
          publish_time: z.int(),
        }),
        metadata: z.object({ prev_publish_time: z.int() }),
      })
      .transform(({ id, price, metadata }) => ({
        feed: id,
        price: BigInt(price.price),
        publishTime: price.publish_time,
        prevPublishTime: metadata.prev_publish_time,
      })),
  ),
});

const latestSchema = z.object({
  parsed: z.array(
    z.object({ id: hex.transform(toHex), price: z.object({ publish_time: z.int() }) }),
  ),
});

/** The price server of Pyth. It is the only one that gives out signed prices, and only with a key. */
export function createHermes(deps: {
  apiKey: string | undefined;
  fetch?: typeof fetch;
}): PriceServer {
  const { apiKey, fetch: request = fetch } = deps;

  async function get(when: string, feeds: readonly Hex[], key: string): Promise<Response> {
    const url = new URL(`${URL_BASE}/v2/updates/price/${when}`);
    for (const feed of feeds) url.searchParams.append("ids[]", feed);
    url.searchParams.set("encoding", "hex");
    url.searchParams.set("parsed", "true");

    const response = await request(url, {
      headers: { Authorization: `Bearer ${key}` },
      // The key must not reach another host.
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) await response.body?.cancel();
    return response;
  }

  async function ask(feeds: readonly Hex[], second: number, key: string): Promise<PriceAnswer> {
    const response = await get(String(second), feeds, key);
    const reason = `Hermes answered ${response.status}`;
    if (response.status === 404) return { kind: "not found" };
    if (response.status === 401 || response.status === 403) return { kind: "key rejected", reason };
    if (!response.ok) return { kind: "unavailable", reason };

    const answer = answerSchema.safeParse(await response.json());
    if (!answer.success) {
      return { kind: "unavailable", reason: "Hermes answered in an unknown format" };
    }
    return { kind: "prices", data: answer.data.binary.data, prices: answer.data.parsed };
  }

  return {
    latestTimes: async (feeds) => {
      if (!apiKey) return undefined;
      try {
        const response = await get("latest", feeds, apiKey);
        const answer = response.ok && latestSchema.parse(await response.json());
        if (!answer) return undefined;
        return new Map(answer.parsed.map(({ id, price }) => [id, price.publish_time]));
      } catch {
        // Whoever asks reports that the state of the prices is unclear.
        return undefined;
      }
    },
    pricesAt: async (feeds, second) => {
      if (!apiKey) return { kind: "key rejected", reason: "PYTH_API_KEY is not set" };
      try {
        return await ask(feeds, second, apiKey);
      } catch (error) {
        // Only the kind of the error: its text could hold a part of the request.
        const name = error instanceof Error ? error.name : "unknown error";
        return { kind: "unavailable", reason: `no answer from Hermes: ${name}` };
      }
    },
  };
}
