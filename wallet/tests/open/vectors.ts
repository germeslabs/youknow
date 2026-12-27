import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseReference, type ToolOutput } from "#/contracts/public";
import type { Challenge, UncheckedForecast } from "#/contracts/service";
import type { OpeningQuestion } from "#/security/opening";

type Case = { name: string; set: Record<string, unknown> };
type Refused = Case & { code: string; field: string };
type Open = Extract<ToolOutput<"open_forecast">, { state: "open" }>;

export const vectors = JSON.parse(
  readFileSync(join(import.meta.dirname, "../vectors/openings.json"), "utf8"),
) as {
  base: unknown;
  waiting: (Case & { opensAt: number; retryAfterSeconds: number })[];
  purchaseRefused: Refused[];
  messageAccepted: (Case & { message: string })[];
  messageRefused: Refused[];
  forecastAccepted: (Case & Pick<Open, "forecast">)[];
  forecastRefused: Refused[];
};

type Scene = { question: OpeningQuestion; challenge: Challenge; answer: UncheckedForecast };

/** Decimal strings of the file that are `bigint` in the code. In `answer` they stay text, as the market sends them. */
const numbers = new Set(
  "maxPrice maxValue blockNumber time roundId start end entryId price copiesLeft buyerBalance expiresAt".split(
    " ",
  ),
);

/** The base scene with the values of one case. Throws on a path that leads nowhere: such a case would prove nothing. */
export function sceneOf({ name, set }: Case = { name: "base", set: {} }): Scene {
  const scene = structuredClone(vectors.base) as Record<string, unknown>;
  for (const [path, value] of Object.entries(set)) {
    const keys = path.split(".");
    const last = keys.pop() ?? "";
    const parent = keys.reduce<unknown>(
      (node, key) => (node as Record<string, unknown> | undefined)?.[key],
      scene,
    );
    const isNew = path === "answer.note";
    if (typeof parent !== "object" || parent === null || !(last in parent || isNew))
      throw new Error(`${name}: no ${path}`);
    (parent as Record<string, unknown>)[last] = value;
  }
  const { answer, entry, ...rest } = scene;
  const { challenge, ...question } = JSON.parse(JSON.stringify(rest), (key, value: unknown) =>
    numbers.has(key) ? BigInt(String(value)) : value,
  ) as Omit<OpeningQuestion, "entry"> & { challenge: Challenge };
  return {
    question: { ...question, entry: parseReference(String(entry)) },
    challenge,
    answer: answer as UncheckedForecast,
  };
}
