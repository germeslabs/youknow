import { z } from "zod";
import { refuse } from "#/contracts/public";
import type { CheckedOrder, WalletProvider } from "#/contracts/service";
import { type CdpAccess, createAsk } from "./ask";
import { type CdpFailure, done, failed, type Outcome, refuseFor } from "./outcome";
import { signTools, type TypedData } from "./tools";

export type Signer = Pick<WalletProvider, "signPayment" | "signOpening">;

const signatureSchema = z.object({
  signature: z.templateLiteral(["0x", z.string().regex(/^[0-9a-fA-F]{130}$/)]),
});

/**
 * One process of the host for one signature, without a second try. The host compares the request with the approved one
 * and builds the call itself. It lets this call through only when both are equal, so a mistake here signs nothing.
 * Whether the signature is right is checked by the caller.
 */
export function createSigner({
  toTypedData,
  ...access
}: CdpAccess & {
  /** The function of `src/security`, so that the signed fields are written down once. */
  toTypedData: (order: CheckedOrder) => TypedData;
}): Signer {
  const ask = createAsk(access);

  return {
    signPayment: (request, signal) => {
      const { order } = request.action;
      const input = { address: order.authorization.from, ...toTypedData(order) };
      return ask(
        "signPayment",
        { kind: "sign", request },
        signTools,
        signal,
        async (session) =>
          readSignature(await session.call("cdp_evm_accounts_sign_typed_data", input)),
        refusalOf,
      );
    },

    signOpening: (request, signal) => {
      const { buyer, message } = request.action.opening;
      const input = { address: buyer, message };
      return ask(
        "signOpening",
        { kind: "sign", request },
        signTools,
        signal,
        async (session) =>
          readSignature(await session.call("cdp_evm_accounts_sign_message", input)),
        refusalOf,
      );
    },
  };
}

function readSignature(answer: Outcome<unknown>): Outcome<`0x${string}`> {
  if (!answer.ok) return answer;
  const parsed = signatureSchema.safeParse(answer.value);
  return parsed.success ? done(parsed.data.signature) : failed("malformed");
}

/** A key that may not sign says nothing about the rules of the wallet, so they count as unproven. */
const refusalOf = (failure: CdpFailure) =>
  failure === "key_refused" ? refuse("policy_unverified") : refuseFor(failure);
