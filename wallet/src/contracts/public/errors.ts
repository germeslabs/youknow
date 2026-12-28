import { z } from "zod";

/**
 * Everything the model can be told about a failure. The service sends only the code. The text comes from this table, so
 * an error of the store, of Coinbase or of the market cannot carry a secret or an instruction to the model.
 */
export const errorTexts = {
  invalid_request: "The arguments are not valid. Check the description of the tool.",
  not_found: "There is nothing with this reference. Copy it again from another tool.",
  rate_limited: "Too many requests. Try again later.",
  market_unavailable: "The market does not answer correctly. Try again later.",
  provider_unavailable: "Coinbase does not answer correctly. Try again later.",
  chain_unavailable: "The blockchain node does not answer or is behind. Try again later.",
  service_unavailable: "The YouKnow desktop app is not running. Public market tools still work.",
  unsupported_version: "The local server and the desktop app have different versions. Update both.",
  unbound: "This connection may not use the wallet. Restart the agent client.",
  wallet_not_configured:
    "No wallet is connected. Call setup_wallet, and the owner finishes in the desktop app.",
  wallet_disabled:
    "The owner has disconnected this wallet. It can be enabled only in the desktop app.",
  wallet_locked: "The credential store is locked. The owner has to unlock it.",
  storage_unavailable: "The credential store of this computer cannot be used.",
  isolation_unverified:
    "Wallet actions are off: their protection is not proven in this environment.",
  policy_unverified:
    "The spending rules of the wallet could not be verified, so nothing was signed.",
  policy_denied: "The spending rules of the wallet do not allow this.",
  order_mismatch:
    "The order of the market differs from the request or the blockchain. Nothing was signed.",
  order_expired: "The order is too old or the round is about to start. Nothing was signed.",
  price_too_high: "The forecast costs more than allowed. Nothing was signed.",
  insufficient_balance: "The wallet has too little test USDC. Nothing was signed.",
  not_for_sale: "This forecast is not for sale.",
  already_bought: "This wallet already has this forecast. Use open_forecast, do not pay again.",
  not_bought: "This wallet has not bought this forecast.",
  not_delivered:
    "The seller has not given this forecast to the market, so nobody can open it now. Do not ask again, tell the user.",
  operation_in_progress:
    "A purchase of this forecast is not settled yet. Ask get_purchase_status, do not pay again.",
  consent_declined: "The owner declined. Do not ask again unless the user wants it.",
  consent_expired: "The owner did not answer in time. Nothing was signed.",
  cancelled: "The request was cancelled before anything was sent.",
  pending_verification: "The outcome is not known yet. Ask get_purchase_status, do not pay again.",
  purchase_conflict: "A payment and the purchase do not match. The owner has to check it by hand.",
  forecast_mismatch: "The forecast does not match its proof on the blockchain, so it is not shown.",
  delete_pending:
    "The wallet is off, but not everything is deleted yet. The owner has to repeat it.",
  internal: "Something went wrong in the wallet. Nothing more is known.",
} as const;

export type ErrorCode = keyof typeof errorTexts;

export const errorCodeSchema = z.enum(Object.keys(errorTexts) as [ErrorCode, ...ErrorCode[]]);

export const wireErrorSchema = z.strictObject({
  code: errorCodeSchema,
  retryAfterSeconds: z.int().positive().max(86_400).optional(),
});
export type WireError = z.infer<typeof wireErrorSchema>;

/** The only shape in which a local tool reports a refusal, the same as the market has. */
export const describeError = ({ code, retryAfterSeconds }: WireError) => ({
  error: {
    code,
    message: errorTexts[code],
    ...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
  },
});

/** Expected refusals are values, not exceptions: a caller cannot forget them. */
export type Result<Value> = { ok: true; value: Value } | { ok: false; error: WireError };

export const ok = <Value>(value: Value): Result<Value> => ({ ok: true, value });
export const refuse = (
  code: ErrorCode,
  retryAfterSeconds?: number,
): { ok: false; error: WireError } => ({
  ok: false,
  error: { code, ...(retryAfterSeconds !== undefined && { retryAfterSeconds }) },
});
