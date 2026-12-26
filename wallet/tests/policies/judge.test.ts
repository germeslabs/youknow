import { openForecastMessage } from "@youknow/shared";
import { expect, test } from "vitest";
import { judgePolicies, openingPattern, type UnverifiedReason } from "#/wallet/policies";
import { buyer, market } from "../support/fakes";
import { policyCases } from "./cases";
import { openingRule, pinned, stranger } from "./examples";

test.each(policyCases)("$name", ({ evidence, expected }) => {
  expect(judgePolicies(evidence, buyer, pinned)).toMatchObject(expected);
});

test("the table has a name for every case and every reason", () => {
  expect(new Set(policyCases.map(({ name }) => name)).size).toBe(policyCases.length);
  const reasons: Record<UnverifiedReason, true> = {
    unknown_format: true,
    wrong_address: true,
    attachment_unknown: true,
    attachment_mismatch: true,
    not_active: true,
    no_rules_for_operation: true,
    forbidden_operation_accepted: true,
    payments_too_broad: true,
    openings_too_broad: true,
  };
  const found = policyCases.flatMap(({ expected }) => expected.reason ?? []);
  expect(new Set(found)).toEqual(new Set(Object.keys(reasons)));
});

test("the pattern fits the text that the market expects, and nothing next to it", () => {
  const text = openForecastMessage({
    chainId: 84_532,
    market,
    entryId: 7n,
    buyer,
    expiresAt: 1_800_000_300,
  });
  const patterns = [
    openingPattern({ chainId: 84_532, market }),
    openingPattern({ chainId: 84_532, market, buyer }),
  ];
  for (const pattern of patterns) {
    const matches = (changed: string) => new RegExp(pattern).test(changed);
    expect(matches(text)).toBe(true);
    for (const changed of [
      `${text}\nand more`,
      ` ${text}`,
      text.replace("youknow open", "youknow pay"),
      text.replace("84532", "8453"),
      text.replace(market, stranger),
      text.replace("entryId: 7", "entryId: 07"),
      text.replace("entryId: 7", "entryId: 7\nentryId: 8"),
      text.split("\n").slice(0, 5).join("\n"),
    ])
      expect(matches(changed)).toBe(false);
  }
  expect(patterns[0]).toBe((openingRule.criteria as [{ match: string }])[0].match);
});
