import { z } from "zod";
import { addressSchema, ok, refuse, type Result } from "#/contracts/public";
import type { Account, ProfileKey, SecretStore, WalletProvider } from "#/contracts/service";
import { CDP_NETWORK, USDC, USDC_DECIMALS } from "./network";
import { type CdpFailure, done, failed, type Outcome, refuseFor } from "./outcome";
import { type CdpLaunch, type CdpSession, openSession } from "./session";

/** Signatures come with ticket W12. Until then nothing here can sign. */
export type AccountReader = Omit<WalletProvider, "signPayment" | "signOpening">;

/**
 * What `readPolicies` returns: the objects of Coinbase's API as they are, nothing dropped and nothing added. Only
 * `PolicyVerifier` decides what they mean.
 */
export type PolicyEvidence = {
  account: unknown;
  /** Every policy with the scope of the project. */
  project: readonly unknown[];
  /** The policies that the account names, in its order. */
  attached: readonly unknown[];
};

/** Safe for a log: no address, no text of Coinbase, no key. */
export type ReadReport = {
  operation: keyof AccountReader;
  outcome: "ok" | CdpFailure;
  elapsedMs: number;
};

type Hex = `0x${string}`;

/** 1000 accounts or tokens at Coinbase's 20 on a page. More is refused, never cut off. */
const MAX_PAGES = 50;

/** Coinbase may add fields. They are dropped here, and a missing or a wrong one is an error. */
const nextPage = { nextPageToken: z.string().max(4096).optional() };
const accountSchema = z.object({
  address: addressSchema,
  name: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,34}[A-Za-z0-9]$/)
    .optional(),
});
const accountPageSchema = z.object({ accounts: z.array(accountSchema), ...nextPage });
const balancePageSchema = z.object({
  balances: z.array(
    z.object({
      amount: z.object({ amount: z.string().regex(/^\d{1,78}$/), decimals: z.int() }),
      token: z.object({ network: z.literal(CDP_NETWORK), contractAddress: addressSchema }),
    }),
  ),
  ...nextPage,
});

const policyIdSchema = z.guid();
const policySchema = z.looseObject({ id: policyIdSchema });
const accountPoliciesSchema = z.looseObject({
  address: addressSchema,
  policies: z.array(policyIdSchema).max(20).optional(),
});
const policyPageSchema = z.object({ policies: z.array(policySchema), ...nextPage });

/** Evidence that is refused, missing or unreadable proves nothing. */
const noEvidence: readonly CdpFailure[] = [
  "key_refused",
  "not_found",
  "malformed",
  "unknown_shape",
];

/** Each read starts its own child with the API key alone and waits until the child is gone. */
export function createAccountReader({
  launch,
  secrets,
  report = () => {},
}: {
  launch: CdpLaunch;
  secrets: Pick<SecretStore, "withSecrets">;
  report?: (entry: ReadReport) => void;
}): AccountReader {
  async function read<Value>(
    operation: ReadReport["operation"],
    profile: ProfileKey,
    signal: AbortSignal,
    ask: (session: CdpSession) => Promise<Outcome<Value>>,
  ): Promise<Result<Value>> {
    if (signal.aborted) return refuseFor("cancelled");
    const lent = await secrets.withSecrets(
      profile,
      "read_account",
      async ({ keyId, keySecret }): Promise<Outcome<Value>> => {
        const startedAt = performance.now();
        const outcome = await inSession(launch, { keyId, keySecret }, signal, ask);
        report({
          operation,
          outcome: outcome.ok ? "ok" : outcome.failure,
          elapsedMs: Math.round(performance.now() - startedAt),
        });
        return outcome;
      },
    );
    if (!lent.ok) return lent;
    if (lent.value.ok) return ok(lent.value.value);
    const { failure } = lent.value;
    return operation === "readPolicies" && noEvidence.includes(failure)
      ? refuse("policy_unverified")
      : refuseFor(failure);
  }

  return {
    listAccounts: (profile, signal) =>
      read("listAccounts", profile, signal, async (session) => {
        const found = await readPages(
          (page) => session.call("cdp_evm_accounts_list", page),
          accountPageSchema,
          ({ accounts }) => accounts,
        );
        if (!found.ok) return found;
        // An account created in between can move another one to the next page, where it is seen again.
        const accounts = new Map(found.value.map((account) => [lower(account.address), account]));
        return done([...accounts.values()].map(toAccount));
      }),

    getAccount: (profile, address, signal) =>
      read("getAccount", profile, signal, async (session) => {
        const answer = await session.call("cdp_evm_accounts_get", { address });
        if (!answer.ok) return answer;
        const account = accountSchema.safeParse(answer.value);
        // Another account than the one asked for is never passed on.
        return account.success && lower(account.data.address) === lower(address)
          ? done(toAccount(account.data))
          : failed("malformed");
      }),

    usdcBalance: (profile, address, signal) =>
      read("usdcBalance", profile, signal, async (session) => {
        const found = await readPages(
          (page) =>
            session.call("cdp_data_evm_token_balances", {
              network: CDP_NETWORK,
              address,
              ...page,
            }),
          balancePageSchema,
          ({ balances }) => balances,
        );
        if (!found.ok) return found;
        const usdc = found.value.filter(({ token }) => lower(token.contractAddress) === USDC);
        const [balance, ...others] = usdc;
        // Coinbase lists only the tokens that an address has. The list is complete here, so no USDC means zero.
        if (!balance) return done(0n);
        return others.length === 0 && balance.amount.decimals === USDC_DECIMALS
          ? done(BigInt(balance.amount.amount))
          : failed("malformed");
      }),

    /** Never cached: read again before every signature. */
    readPolicies: (profile, address, signal) =>
      read("readPolicies", profile, signal, async (session): Promise<Outcome<PolicyEvidence>> => {
        const answer = await session.call("cdp_evm_accounts_get", { address });
        if (!answer.ok) return answer;
        const account = accountPoliciesSchema.safeParse(answer.value);
        if (!account.success || lower(account.data.address) !== lower(address))
          return failed("malformed");

        const project = await readPages(
          (page) => session.call("cdp_policy_engine_policies_list", { scope: "project", ...page }),
          policyPageSchema,
          ({ policies }) => policies,
        );
        if (!project.ok) return project;

        const attached: unknown[] = [];
        for (const policyId of account.data.policies ?? []) {
          const found = await session.call("cdp_policy_engine_policies_get", { policyId });
          if (!found.ok) return found;
          const policy = policySchema.safeParse(found.value);
          if (!policy.success || policy.data.id.toLowerCase() !== policyId.toLowerCase())
            return failed("malformed");
          attached.push(policy.data);
        }
        return done({ account: account.data, project: project.value, attached });
      }),
  };
}

async function inSession<Value>(
  launch: CdpLaunch,
  apiKey: { keyId: string; keySecret: string },
  signal: AbortSignal,
  ask: (session: CdpSession) => Promise<Outcome<Value>>,
): Promise<Outcome<Value>> {
  const session = await openSession(launch, apiKey, signal);
  if (!session.ok) return session;
  try {
    return await ask(session.value);
  } finally {
    await session.value.close();
  }
}

/** A list is either complete or a failure: an owner must not choose from a part of it. */
async function readPages<Page extends { nextPageToken?: string | undefined }, Item>(
  call: (page: { pageToken?: string }) => Promise<Outcome<unknown>>,
  schema: z.ZodType<Page>,
  items: (page: Page) => readonly Item[],
): Promise<Outcome<Item[]>> {
  const found: Item[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  for (let count = 0; count < MAX_PAGES; count += 1) {
    const answer = await call(pageToken === undefined ? {} : { pageToken });
    if (!answer.ok) return answer;
    const page = schema.safeParse(answer.value);
    if (!page.success) return failed("malformed");
    found.push(...items(page.data));
    pageToken = page.data.nextPageToken || undefined;
    if (pageToken === undefined) return done(found);
    if (seen.has(pageToken)) return failed("malformed");
    seen.add(pageToken);
  }
  return failed("malformed");
}

const lower = (address: string) => address.toLowerCase() as Hex;
const toAccount = ({ address, name }: z.infer<typeof accountSchema>): Account => ({
  address: lower(address),
  name,
});
