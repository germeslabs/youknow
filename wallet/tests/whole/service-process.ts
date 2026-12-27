import process from "node:process";
import { setTimeout as pause } from "node:timers/promises";
import { ok } from "#/contracts/public";
import { latestValidBefore, type PurchaseSnapshot, submitBefore } from "#/contracts/service";
import type { Connection } from "#/ipc";
import { createMarketClient } from "#/market/public/market-client";
import { createForecastCalls } from "#/market/service/forecast-client";
import { createPurchaseClient } from "#/market/service/purchase-client";
import type { WalletChainReader } from "#/wallet/blockchain/chain-reader";
import { toTypedData } from "#/security/typed-data";
import { createAccountReader, createSigner } from "#/wallet/providers/coinbase";
import { createOpenForecast } from "#/wallet/service/open-forecast";
import { createParts } from "#/wallet/service/parts";
import { startService } from "#/wallet/service/service";
import {
  type Answer,
  type Call,
  createFakeMarket,
  refusal,
  rules,
  success,
} from "../server/fake-market";
import { quote as baseQuote } from "../support/fakes";
import { sceneOf } from "../open/vectors";
import { openWorld } from "./world";

/**
 * The service of `src/wallet/service/main.ts` in a process of its own, with all of its real parts. Only what is outside
 * the computer is made up: the market behind `fetch`, and the chain.
 */
const [folder = "", proof = ""] = process.argv.slice(2);
const world = openWorld(folder);
const scene = sceneOf();
const { chain: known, entry } = scene.question;
const entryText = `${entry.chainId}/${entry.market}/${entry.id}`;
const roundText = `${entry.chainId}/${entry.market}/${known.round.roundId}`;

const headAt = (time: number) => ({ ...known.head, time: BigInt(time) });
const snapshot = (buyer: `0x${string}`): PurchaseSnapshot => {
  const { now, start, price } = world.get();
  return {
    ...known,
    buyer,
    head: headAt(now),
    round: { ...known.round, start: BigInt(start), end: BigInt(start + 3300) },
    entry: { ...known.entry, price: BigInt(price), copiesLeft: 3n },
    hasBought: world.paid() !== undefined,
    buyerBalance: 1_000_000n,
    buyerHasCode: false,
  };
};
const chain: WalletChainReader = {
  head: async () => ok(headAt(world.get().now)),
  hasCode: async () => ok(false),
  usdcBalance: async () => ok(1_000_000n),
  isNonceUsed: async () => ok(world.paid() !== undefined),
  purchaseSnapshot: async ({ buyer, nonce }) =>
    ok({
      ...snapshot(buyer),
      ...(nonce && { nonce, isNonceUsed: world.paid()?.nonce === nonce }),
    }),
  paymentEvidence: async (question, at) => {
    const { now, safeLag, price } = world.get();
    const paid = world.paid();
    const isPaid = paid !== undefined && paid.nonce === question.nonce;
    const { seller, commitHash } = known.entry;
    return ok({
      ...question,
      usdc: known.usdc,
      head: headAt(at === "safe" ? now - safeLag : now),
      isSafe: at === "safe",
      authorization: isPaid
        ? { state: "transferred", txHash: paid.txHash, to: entry.market, amount: BigInt(price) }
        : { state: "unused" },
      recorded: { seller, commitHash },
      isAccounted: isPaid,
      purchase: isPaid ? { state: "bought", txHash: paid.txHash } : { state: "not_bought" },
      returnedIn: undefined,
    });
  },
  reviewSpending: async () => ok("clear"),
};

const txHash = `0x${"aa".repeat(32)}` as const;
const summary = "UPSTREAM TEXT";
const nonces = new Map<string, string>();

function prepareBuy(args: Record<string, unknown>): Answer {
  const { now, start, price, onSubmit } = world.get();
  const report = (state: string) =>
    success({ summary, state, entry: entryText, txHash: state === "done" ? txHash : null });
  if (typeof args.orderId === "string") {
    world.log(`submit ${args.orderId} ${String(args.signature)}`);
    if (onSubmit === "never") return refusal({ code: "requests.internal", message: summary });
    world.pay({ nonce: nonces.get(args.orderId) ?? "", txHash });
    return onSubmit === "pay"
      ? report("done")
      : refusal({ code: "requests.internal", message: summary });
  }
  const orderId = `order-${process.pid}-${nonces.size + 1}`;
  const nonce = `0x${orderId.replaceAll(/\D/g, "").padStart(64, "0")}`;
  nonces.set(orderId, nonce);
  world.log(`order ${orderId}`);
  const validBefore = latestValidBefore(BigInt(now), BigInt(start));
  const { typedData } = baseQuote as { typedData: { message: object } };
  return success({
    summary,
    state: "sign",
    entry: entryText,
    orderId,
    price,
    expiresAt: Number(submitBefore(BigInt(start), validBefore)),
    typedData: {
      ...typedData,
      message: {
        ...typedData.message,
        from: args.buyer,
        value: price,
        validBefore: String(validBefore),
        nonce,
      },
    },
  });
}

function getForecast({ buyer, signature }: Record<string, unknown>): Answer {
  const expiresAt = world.get().now + 240;
  if (signature === undefined) {
    const message = `youknow open\nchainId: ${entry.chainId}\nmarket: ${entry.market}\nentryId: ${entry.id}\nbuyer: ${String(buyer)}\nexpiresAt: ${expiresAt}`;
    return success({ summary, state: "sign", entry: entryText, message, expiresAt });
  }
  world.log("open");
  return success({ summary, state: "open", entry: entryText, proof: scene.answer });
}

function answer({ name, args }: Call): Answer {
  const { now, start, price } = world.get();
  const { seller, commitHash } = known.entry;
  if (name === "get_rules") return success(rules);
  if (name === "prepare_buy") return prepareBuy(args);
  if (name === "get_forecast") return getForecast(args);
  return success({
    summary,
    now,
    asOf: now,
    nextCursor: null,
    round: roundText,
    kind: "hour",
    phase: "open",
    start,
    end: start + 3300,
    revealDeadline: null,
    benchmark: "USD",
    assets: [],
    entryCount: 1,
    purchaseCount: 0,
    entries: [
      {
        entry: entryText,
        seller,
        price,
        copiesLeft: 3,
        isForSale: true,
        envelopeReady: true,
        state: "sealed",
        commitHash,
        forecast: null,
        scorePercent: null,
        testWallet: null,
        sellerStats: null,
      },
    ],
  });
}

const { fetch } = createFakeMarket(answer);
const host: Connection = {
  send: (bytes) => void process.stdout.write(bytes),
  onData: (listener) => void process.stdin.on("data", listener),
  onClose: (listener) => {
    process.stdin.once("close", listener);
    process.stdout.once("error", listener);
  },
  close: () => void process.stdin.destroy(),
};
const market = { ...createPurchaseClient({ fetch }), ...createForecastCalls({ fetch }) };
const parts = createParts({
  folder,
  chain,
  rules: createMarketClient({ fetch }),
  market,
  provider: (host) => ({
    ...createAccountReader({ host }),
    ...createSigner({ host, toTypedData }),
  }),
  openForecast: (known) => createOpenForecast({ market, chain, ...known }),
  clock: { now: () => BigInt(world.get().now) },
  wait: (_, signal) =>
    pause(20, undefined, { signal }).then(
      () => {},
      () => {},
    ),
  hasTestSignature: proof === "proven",
});
startService(host, parts, () => process.exit());
