import { type Deployments, deployments } from "@youknow/shared";
import { describe, expect, it } from "vitest";
import { errorTexts, toolContracts } from "#/contracts/public";
import {
  canSendOpening,
  checkOpening,
  checkPurchase,
  inspectForecast,
  inspectOpening,
  inspectPurchase,
  verifyForecast,
} from "#/security/opening";
import { entry } from "../support/fakes";
import { sceneOf, vectors } from "./vectors";

const output = toolContracts.open_forecast.output;

describe("before anything is signed", () => {
  it.each(vectors.waiting)("waits: $name", (vector) => {
    const { question, challenge } = sceneOf(vector);
    const { opensAt, retryAfterSeconds } = vector;
    const wait = { state: "wait", entry, opensAt, retryAfterSeconds };
    const result = checkPurchase(question);
    expect(result).toEqual({ ok: true, value: wait });
    // Also when the market already sends a message: there is nothing for the owner to approve.
    expect(checkOpening(question, challenge)).toEqual(result);
    expect(output.parse(wait)).toEqual(wait);
  });

  it.each(vectors.purchaseRefused)("refuses at every step: $name", (vector) => {
    const { question, challenge, answer } = sceneOf(vector);
    const refusal = { refusal: { code: vector.code, field: vector.field } };
    expect(inspectPurchase(question)).toEqual(refusal);
    expect(inspectOpening(question, challenge)).toEqual(refusal);
    expect(inspectForecast(question, answer)).toEqual(refusal);
    expect(checkPurchase(question)).toEqual({ ok: false, error: { code: vector.code } });
  });

  it.each(vectors.messageAccepted)("accepts $name", (vector) => {
    const { question, challenge } = sceneOf(vector);
    expect(checkPurchase(question)).toEqual({ ok: true, value: { state: "ready" } });
    expect(checkOpening(question, challenge)).toMatchObject({
      ok: true,
      value: { state: "sign", opening: { message: vector.message } },
    });
  });

  it.each(vectors.messageRefused)("refuses $name", (vector) => {
    const { question, challenge } = sceneOf(vector);
    expect(inspectOpening(question, challenge)).toEqual({
      refusal: { code: vector.code, field: vector.field },
    });
    expect(checkOpening(question, challenge)).toEqual({ ok: false, error: { code: vector.code } });
  });

  it("gives the signer frozen data of its own", () => {
    const { question, challenge } = sceneOf();
    const result = inspectOpening(question, challenge);
    if (!("value" in result) || result.value.state !== "sign") throw new Error("Refused");
    const { opening } = result.value;
    challenge.message = "changed";
    question.entry.id = 8n;
    expect(opening).toEqual({
      entry: { ...question.entry, id: 7n },
      buyer: question.profile.address,
      message: sceneOf().challenge.message,
      expiresAt: 1_800_000_240n,
    });
    expect(Object.isFrozen(opening) && Object.isFrozen(opening.entry)).toBe(true);
  });
});

it.each([
  [1_799_999_939n, false],
  [1_799_999_940n, true],
  [1_800_000_239n, true],
  [1_800_000_240n, false],
])("sends a signature only while the market takes it: %s", (now, expected) => {
  expect(canSendOpening(now, { expiresAt: 1_800_000_240n })).toBe(expected);
});

describe("the forecast", () => {
  it.each(vectors.forecastAccepted)("opens $name", (vector) => {
    const { question, answer } = sceneOf(vector);
    const result = verifyForecast(question, answer);
    expect(result).toEqual({
      ok: true,
      value: {
        state: "open",
        entry,
        round: entry.replace(/7$/, "1"),
        seller: question.chain.entry.seller,
        forecast: vector.forecast,
      },
    });
    if (result.ok) expect(output.parse(result.value)).toEqual(result.value);
    expect(JSON.stringify(result).toLowerCase()).not.toContain(answer.salt.slice(2).toLowerCase());
  });

  it.each(vectors.forecastRefused)("shows nothing of $name", (vector) => {
    const { question, answer } = sceneOf(vector);
    expect(inspectForecast(question, answer)).toEqual({
      refusal: { code: vector.code, field: vector.field },
    });
    expect(verifyForecast(question, answer)).toEqual({ ok: false, error: { code: vector.code } });
    expect(Object.keys(errorTexts)).toContain(vector.code);
  });

  it("refuses when a reorganization has moved the start", () => {
    const { question, answer } = sceneOf({ name: "", set: { "chain.round.start": "1800000001" } });
    expect(verifyForecast(question, answer)).toEqual({
      ok: false,
      error: { code: "chain_unavailable" },
    });
  });
});

it("opens nothing on another chain, also when we have a market there", () => {
  const [current] = deployments.all;
  if (!current) throw new Error("No deployment");
  const known: Deployments = { current, all: [{ ...current, chainId: 8453 }] };
  const { question } = sceneOf();
  const elsewhere = { ...question, entry: { ...question.entry, chainId: 8453 } };
  expect(inspectPurchase(elsewhere, known)).toEqual({
    refusal: { code: "not_found", field: "entry" },
  });
});

it("opens a purchase of an older market that takes no payments any more", () => {
  const old = `0x${"0d".repeat(20)}` as const;
  const [current] = deployments.all;
  if (!current) throw new Error("No deployment");
  const known: Deployments = { current, all: [{ ...current, market: old }, current] };
  const scene = sceneOf({
    name: "an older market",
    set: {
      entry: `84532/${old}/7`,
      "chain.market": old,
      "policy.openings.markets": [old],
      "challenge.message": sceneOf().challenge.message.replace(current.market, old),
    },
  });
  // The policy of the scene pays no market at all.
  expect(scene.question.policy.payments.markets).toEqual([]);
  expect(checkOpening(scene.question, scene.challenge, known)).toMatchObject({
    ok: true,
    value: { state: "sign" },
  });
  expect(verifyForecast(scene.question, scene.answer, known)).toMatchObject({
    ok: true,
    value: { state: "open", entry: `84532/${old}/7`, round: `84532/${old}/1` },
  });
  expect(checkPurchase(scene.question)).toMatchObject({ error: { code: "not_found" } });
});
