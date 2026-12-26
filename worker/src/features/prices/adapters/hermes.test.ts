import { expect, it, vi } from "vitest";
import { createHermes } from "./hermes";

const eth = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
/** The format of a real answer, as recorded in the notes on Pyth. The signed bytes are shortened. */
const body = {
  binary: { encoding: "hex", data: ["504e41550100"] },
  parsed: [
    {
      id: eth,
      price: { price: "297512345678", conf: "1", expo: -8, publish_time: 1_798_185_534 },
      metadata: { prev_publish_time: 1_798_185_533 },
    },
  ],
};
const ask = async (response: () => Response | Promise<Response>, apiKey?: string) => {
  const request = vi.fn<typeof fetch>(async () => response());
  const answer = await createHermes({ apiKey, fetch: request }).pricesAt(
    [`0x${eth}`],
    1_798_185_534,
  );
  return { answer, request };
};

it("asks for one second with the key in the header, and never follows a redirect", async () => {
  const { answer, request } = await ask(() => Response.json(body), "secret");

  expect(answer).toEqual({
    kind: "prices",
    data: ["0x504e41550100"],
    prices: [
      {
        feed: `0x${eth}`,
        price: 297_512_345_678n,
        publishTime: 1_798_185_534,
        prevPublishTime: 1_798_185_533,
      },
    ],
  });
  const [url, options] = request.mock.calls[0] ?? [];
  expect(url instanceof URL && decodeURIComponent(url.href)).toBe(
    `https://pyth.dourolabs.app/hermes/v2/updates/price/1798185534?ids[]=0x${eth}&encoding=hex&parsed=true`,
  );
  expect(options).toMatchObject({
    headers: { Authorization: "Bearer secret" },
    redirect: "error",
  });
});

it("tells apart a missing price, a rejected key and an outage", async () => {
  const kindOf = async (status: number) =>
    (await ask(() => new Response("text", { status }), "secret")).answer.kind;

  expect(await kindOf(404)).toBe("not found");
  expect(await kindOf(401)).toBe("key rejected");
  expect(await kindOf(403)).toBe("key rejected");
  expect(await kindOf(429)).toBe("unavailable");
  expect(await kindOf(503)).toBe("unavailable");
  expect(await kindOf(200)).toBe("unavailable");
});

it("takes an answer without the time of the previous price for an outage", async () => {
  const parsed = body.parsed.map(({ id, price }) => ({ id, price }));
  const { answer } = await ask(() => Response.json({ ...body, parsed }), "secret");
  expect(answer.kind).toBe("unavailable");
});

it("sends nothing without a key, and never shows the key", async () => {
  const none = await ask(() => Response.json(body));
  expect(none.answer.kind).toBe("key rejected");
  expect(none.request).not.toHaveBeenCalled();

  const { answer } = await ask(() => Promise.reject(new Error("Bearer secret")), "secret");
  expect(answer).toEqual({ kind: "unavailable", reason: "no answer from Hermes: Error" });
});

it("reads when the newest prices were published, and says nothing when it is not sure", async () => {
  const latest = (response: Response) =>
    createHermes({ apiKey: "secret", fetch: async () => response }).latestTimes([`0x${eth}`]);

  expect(await latest(Response.json(body))).toEqual(new Map([[`0x${eth}`, 1_798_185_534]]));
  expect(await latest(new Response("", { status: 404 }))).toBeUndefined();
  expect(await latest(Response.json({}))).toBeUndefined();
});
