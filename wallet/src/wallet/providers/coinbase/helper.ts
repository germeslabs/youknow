import { z } from "zod";
import { addressSchema, ok, type Result } from "#/contracts/public";
import type { ProfileKey } from "#/contracts/service";
import { createAccountReader, type ReadReport } from "./provider";
import type { CdpLaunch } from "./session";

/**
 * How the desktop service, which is a Rust program, uses this client: it starts a helper, writes one question with the
 * API key, reads one answer, and the helper ends. `wallet/desktop/crates/coinbase` is the other side, and both are
 * tested with `wallet/tests/provider/helper-vectors.json`. There is no field for the Wallet Secret.
 */
const VERSION = 1;
export const MAX_QUESTION_BYTES = 16_384;

const key = { version: z.literal(VERSION), keyId: z.string().min(1), keySecret: z.string().min(1) };
export const questionSchema = z.discriminatedUnion("operation", [
  z.strictObject({ ...key, operation: z.literal("list_accounts") }),
  z.strictObject({ ...key, operation: z.literal("get_account"), address: addressSchema }),
  z.strictObject({ ...key, operation: z.literal("usdc_balance"), address: addressSchema }),
  z.strictObject({ ...key, operation: z.literal("read_policies"), address: addressSchema }),
]);
type Question = z.infer<typeof questionSchema>;

/** The service has already bound the key to a profile. */
const noProfile: ProfileKey = { installationId: "helper", profileId: "helper", generation: 0 };

/** Undefined for a question that is not understood. Nothing is said about why, because the text holds the key. */
export async function answerQuestion(
  text: string,
  launch: CdpLaunch,
  signal: AbortSignal,
): Promise<string | undefined> {
  const question = parseQuestion(text);
  if (!question) return undefined;

  let outcome: ReadReport["outcome"] = "cancelled";
  const reader = createAccountReader({
    launch,
    secrets: {
      withSecrets: async (_, purpose, use) => {
        if (purpose !== "read_account") throw new Error("the helper only reads");
        const { keyId, keySecret } = question;
        return ok(await use({ keyId, keySecret } as Parameters<typeof use>[0]));
      },
    },
    report: (entry) => {
      outcome = entry.outcome;
    },
  });
  const result = await read(question);
  return JSON.stringify(
    result.ok
      ? { version: VERSION, ok: true, value: result.value }
      : { version: VERSION, ok: false, code: result.error.code, outcome },
  );

  async function read(asked: Question): Promise<Result<unknown>> {
    if (asked.operation === "list_accounts") return reader.listAccounts(noProfile, signal);
    const address = asked.address as `0x${string}`;
    if (asked.operation === "get_account") return reader.getAccount(noProfile, address, signal);
    if (asked.operation === "read_policies") return reader.readPolicies(noProfile, address, signal);
    const balance = await reader.usdcBalance(noProfile, address, signal);
    return balance.ok ? ok(String(balance.value)) : balance;
  }
}

function parseQuestion(text: string): Question | undefined {
  try {
    return questionSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}
