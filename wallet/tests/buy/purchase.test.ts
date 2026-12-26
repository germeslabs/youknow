import { describe, expect, it } from "vitest";
import { type ErrorCode, ok, refuse, toolContracts } from "#/contracts/public";
import * as fakes from "../support/fakes";
import {
  accept,
  acceptAndLose,
  caller,
  lose,
  never,
  report,
  setup,
  signature,
  start,
  txHash,
  unwrap,
} from "./setup";

const opensAt = Number(fakes.snapshot.round.start);
const refused = (code: ErrorCode) => ({ ok: false, error: { code } });

describe("a purchase that works", () => {
  it("answers at once, asks once, signs once, sends once and is proven by the chain", async () => {
    const { world, buy, status, purchases } = setup();
    const answer = unwrap(await buy());
    expect(answer).toEqual({ operationId: expect.any(String), state: "reserved" });
    await purchases().idle();

    expect(await status(answer.operationId)).toEqual({
      operationId: answer.operationId,
      state: "verified",
      entry: fakes.entry,
      txHash,
      opensAt,
    });
    expect(world.events).toEqual(["order", "ask", "sign"]);
    expect(world.submitted).toEqual([{ orderId: "order-1", signature, at: start }]);
  });

  it("goes on when the agent has disconnected after the answer", async () => {
    const { world, buy, status, purchases } = setup();
    const connection = new AbortController();
    const { operationId } = unwrap(await buy("50000", caller, connection.signal));
    connection.abort();
    await purchases().idle();
    expect((await status(operationId)).state).toBe("verified");
    expect(world.submitted).toHaveLength(1);
  });

  it("follows a slow market with the same order and signature", async () => {
    const { world, finish } = setup();
    world.reports = [report("queued"), report("sent", txHash), report("queued"), accept];
    expect(await finish()).toMatchObject({ state: "verified", txHash });
    expect(world.signed).toHaveLength(1);
    expect(new Set(world.submitted.map((sent) => sent.signature + sent.orderId)).size).toBe(1);
    expect(world.submitted).toHaveLength(4);
  });

  it("shows an agent nothing about the order", async () => {
    const { finish, buy } = setup();
    const seen = JSON.stringify([await finish(), await buy()]);
    for (const secret of [signature, "order-1", world(), "validBefore"])
      expect(seen).not.toContain(secret);
    expect(() => toolContracts.get_purchase_status.output.parse(JSON.parse(seen)[0])).not.toThrow();
    function world() {
      return String(fakes.snapshot.nonce);
    }
  });
});

describe("the limit of the buyer", () => {
  it("stops one unit below the price, before the owner is asked", async () => {
    const { world, finish } = setup();
    expect(await finish("49999")).toMatchObject({ state: "refused", reason: "price_too_high" });
    expect(world.events).toEqual(["order"]);
    expect(world.submitted).toEqual([]);
  });

  it("stops when the price has changed while the owner was thinking", async () => {
    const { world, finish } = setup();
    world.decide = async () => {
      const { snapshot } = world;
      world.snapshot = { ...snapshot, entry: { ...snapshot.entry, price: 50_001n } };
      return ok(undefined);
    };
    expect(await finish("60000")).toMatchObject({ state: "refused", reason: "order_mismatch" });
    expect(world.signed).toEqual([]);
    expect(world.submitted).toEqual([]);
  });
});

describe("nothing is paid", () => {
  type World = ReturnType<typeof setup>["world"];
  const cases: [string, ErrorCode, (world: World) => void][] = [
    [
      "without the rules",
      "market_unavailable",
      (world) => (world.rules = async () => refuse("market_unavailable")),
    ],
    [
      "when the wallet has the forecast",
      "already_bought",
      (world) => (world.snapshot = { ...world.snapshot, hasBought: true }),
    ],
    [
      "when the market says that it is bought and the chain does not",
      "market_unavailable",
      (world) => (world.prepareBuy = async () => ok({ state: "done" })),
    ],
    [
      "when no copy is left",
      "not_for_sale",
      (world) => (world.prepareBuy = async () => refuse("not_for_sale")),
    ],
    [
      "when the market does not list the forecast",
      "not_found",
      (world) => (world.listing = async () => refuse("not_found")),
    ],
    [
      "when the market throws",
      "internal",
      (world) => (world.prepareBuy = () => Promise.reject(new Error(signature))),
    ],
    ["when the node does not answer", "chain_unavailable", (world) => (world.isChainDown = true)],
  ];
  it.each(cases)("%s", async (_, reason, change) => {
    const { world, finish } = setup();
    change(world);
    expect(await finish()).toMatchObject({ state: "refused", reason });
    expect(world.events).not.toContain("ask");
    expect(world.submitted).toEqual([]);
  });

  it.each(["consent_declined", "consent_expired"] as const)("after %s", async (code) => {
    const { world, finish } = setup();
    world.decide = async () => refuse(code);
    expect(await finish()).toMatchObject({ state: "cancelled", reason: code });
    expect(world.submitted).toEqual([]);
    // The entry is free again, and only a new decision of the owner can pay.
    world.decide = async () => ok(undefined);
    expect(await finish()).toMatchObject({ state: "verified" });
    expect(world.submitted).toHaveLength(1);
  });

  it.each([
    [1, "cancelled"],
    [4, "cancelled"],
    [5, "awaiting_consent"],
  ])("after a refusal that could not be saved %i times", async (times, state) => {
    const { world, finish } = setup();
    world.decide = async () => refuse("consent_declined");
    world.lostEnds = times;
    expect(await finish()).toMatchObject({ state });
    expect(world.submitted).toEqual([]);
  });

  it("when the owner agrees one second after the last moment to submit", async () => {
    const { world, finish } = setup();
    world.decide = async () => {
      world.clock.advance(71n);
      return ok(undefined);
    };
    expect(await finish()).toMatchObject({ state: "refused", reason: "order_expired" });
    expect(world.submitted).toEqual([]);
  });

  it("but at the last moment it is sent", async () => {
    const { world, finish } = setup();
    world.decide = async () => {
      world.clock.advance(70n);
      return ok(undefined);
    };
    expect(await finish()).toMatchObject({ state: "verified" });
    expect(world.submitted).toHaveLength(1);
  });

  it("when the wallet is locked while the owner is asked", async () => {
    const { world, finish, purchases } = setup();
    world.decide = async () => {
      purchases().stop({ profileId: "buyer" });
      return ok(undefined);
    };
    expect(await finish()).toMatchObject({ state: "cancelled", reason: "cancelled" });
    expect(world.submitted).toEqual([]);
  });

  it("when the wallet is locked right after the signature", async () => {
    const { world, finish, purchases } = setup();
    world.afterSignature = () => purchases().stop("all");
    expect(await finish()).toMatchObject({ state: "cancelled", reason: "cancelled" });
    expect(world.submitted).toEqual([]);
  });

  it("when the entry moves to another round during the checks", async () => {
    const { world, finish } = setup();
    world.prepareBuy = async () => {
      const { snapshot } = world;
      world.snapshot = { ...snapshot, round: { ...snapshot.round, roundId: 4n } };
      return ok({ state: "sign", quote: fakes.quote });
    };
    expect(await finish()).toMatchObject({ state: "refused", reason: "order_mismatch" });
    expect(world.events).toEqual(["order"]);
  });

  it("while another attempt for the same order may still run, and the entry stays reserved", async () => {
    const { world, buy, finish } = setup();
    world.decide = async () => refuse("operation_in_progress");
    const { operationId, state } = await finish();
    expect(state).toBe("awaiting_consent");
    expect(unwrap(await buy())).toEqual({ operationId, state });
    expect(world.events).toEqual(["order", "ask"]);
  });

  it("when another wallet is locked, it goes on", async () => {
    const { world, finish, purchases } = setup();
    world.decide = async () => {
      purchases().stop({ profileId: "other" });
      return ok(undefined);
    };
    expect(await finish()).toMatchObject({ state: "verified" });
  });

  it("for a cancelled call, an unknown client, an old connection or a wallet that is not ready", async () => {
    const { world, buy } = setup();
    expect(await buy("50000", caller, AbortSignal.abort())).toEqual(refused("cancelled"));
    expect(await buy("50000", { ...caller, client: null })).toEqual(refused("unbound"));
    const old = { ...caller, profile: { ...caller.profile, generation: 0 } };
    expect(await buy("50000", old)).toEqual(refused("unbound"));
    world.isIsolated = false;
    expect(await buy()).toEqual(refused("isolation_unverified"));
    for (const [state, code] of [
      ["blocked", "isolation_unverified"],
      ["disabled", "wallet_disabled"],
      ["delete_pending", "delete_pending"],
      ["importing", "wallet_not_configured"],
    ] as const) {
      world.profile = { ...world.profile, state };
      expect(await buy()).toEqual(refused(code));
    }
    expect(world.events).toEqual([]);
  });

  it("for an entry on another chain", async () => {
    const { world, purchases } = setup();
    const entry = `1/${fakes.market}/7`;
    expect(await purchases().buy_forecast(caller, { entry, maxPrice: "1" }, never)).toEqual(
      refused("not_found"),
    );
    expect(world.events).toEqual([]);
  });
});

describe("one payment only", () => {
  it("for calls at the same moment", async () => {
    const { world, buy, purchases } = setup();
    const answers = await Promise.all([buy(), buy(), buy()]);
    expect(new Set(answers.map((answer) => unwrap(answer).operationId)).size).toBe(1);
    await purchases().idle();
    expect(unwrap(await buy()).state).toBe("verified");
    expect(world.events).toEqual(["order", "ask", "sign"]);
    expect(world.submitted).toHaveLength(1);
  });

  it("when the answer is lost after the market has accepted", async () => {
    const { world, finish } = setup();
    world.reports = [acceptAndLose, accept];
    expect(await finish()).toMatchObject({ state: "verified", txHash });
    expect(world.signed).toHaveLength(1);
    expect(world.submitted.map((sent) => sent.signature)).toEqual([signature, signature]);
  });

  it("when every answer is lost, and nothing is sent after the last moment to submit", async () => {
    const { world, finish } = setup();
    world.reports = [acceptAndLose, lose];
    expect(await finish()).toMatchObject({ state: "verified" });
    expect(world.submitted.at(-1)?.at).toBeLessThanOrEqual(start + 70n);
    expect(world.signed).toHaveLength(1);
  });

  it("and a payment that never arrived is free again only after a safe block proves it", async () => {
    const { world, buy, status, purchases } = setup();
    world.reports = [lose];
    world.safeLag = 10_000n;
    const { operationId } = unwrap(await buy());
    await purchases().idle();
    expect((await status(operationId)).state).toBe("pending_verification");
    expect(unwrap(await buy())).toEqual({ operationId, state: "pending_verification" });
    expect(world.signed).toHaveLength(1);

    world.safeLag = 60n;
    expect((await status(operationId)).state).toBe("not_charged");
    expect(unwrap(await buy()).operationId).not.toBe(operationId);
  });

  it("does not believe a failure that the market reports", async () => {
    const { world, finish } = setup();
    world.reports = [report("failed")];
    world.safeLag = 10_000n;
    expect(await finish()).toMatchObject({ state: "pending_verification" });
    world.pay();
    expect(await finish()).toMatchObject({ state: "verified" });
    expect(world.signed).toHaveLength(1);
  });

  it("does not believe a purchase that the chain does not show", async () => {
    const { world, finish } = setup();
    world.reports = [report("done", txHash)];
    world.isChainDown = false;
    world.safeLag = 10_000n;
    expect(await finish()).toMatchObject({ state: "pending_verification" });
  });
});

describe("a crash", () => {
  /** The service dies while something never answers. */
  const crashDuring = async (step: "consent" | "submission") => {
    const test = setup();
    let isReached = () => {};
    const reached = new Promise<void>((resolve) => {
      isReached = resolve;
    });
    const hang = () => {
      isReached();
      return new Promise<never>(() => {});
    };
    if (step === "consent") test.world.decide = hang;
    else test.world.reports = [hang];
    const { operationId } = unwrap(await test.buy());
    await reached;
    return { ...test, operationId };
  };

  it("before the submission frees the entry", async () => {
    const { world, restart, status, operationId } = await crashDuring("consent");
    await restart();
    expect(await status(operationId)).toMatchObject({ state: "cancelled", reason: "cancelled" });
    expect(world.submitted).toEqual([]);
  });

  it("after the submission only looks at the chain", async () => {
    const { world, restart, status, operationId, buy, purchases } = await crashDuring("submission");
    world.pay();
    await restart();
    await purchases().idle();
    expect(await status(operationId)).toMatchObject({ state: "verified", txHash });
    expect(unwrap(await buy()).operationId).toBe(operationId);
    expect(world.signed).toHaveLength(1);
    expect(world.submitted).toHaveLength(1);
  });
});

/** The nonce of the buyer does not name the entry, so a market can use the payment for something else. */
describe("a payment that does not match", () => {
  it.each([
    ["it bought another entry", { purchase: { state: "not_bought" } }],
    ["the entry is another forecast", { recorded: undefined }],
    ["the market has not booked it", { isAccounted: false }],
  ] as const)("%s", async (_, facts) => {
    const { world, finish, buy } = setup();
    world.reports = [
      async () => {
        world.pay(facts);
        return ok({ state: "done", entry: fakes.entry, txHash });
      },
    ];
    const seen = await finish();
    expect(seen).toMatchObject({ state: "conflict", txHash });
    expect(unwrap(await buy())).toEqual({ operationId: seen.operationId, state: "conflict" });
    expect(world.signed).toHaveLength(1);
  });

  it("stops asking a market that answers about another entry", async () => {
    const { world, finish } = setup();
    world.reports = [
      async () => ok({ state: "queued", entry: `84532/${fakes.market}/8`, txHash: undefined }),
    ];
    await finish();
    expect(world.submitted).toHaveLength(1);
  });
});

it("does not show the operation of another profile", async () => {
  const { finish, purchases } = setup();
  const { operationId } = await finish();
  const other = { ...caller, profile: { ...caller.profile, profileId: "other" } };
  expect(await purchases().get_purchase_status(other, { operationId }, never)).toEqual(
    refused("not_found"),
  );
});
