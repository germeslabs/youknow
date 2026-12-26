import { describe, expect, it } from "vitest";
import { buyer, profileKey } from "../support/fakes";
import requests from "./cdp-requests.json";
import cdpTools from "./cdp-tools-2.0.182.json";
import { type Fault, type Scenario, signal, stubReader } from "./stub";

const list = "cdp_evm_accounts_list";
const toolText = (text: string) => ({ content: [{ type: "text", text }], isError: false });

describe("a CLI that answers wrongly", () => {
  it.each<[string, string, Fault, string]>([
    ["ends at the start", "initialize", { kind: "exit", code: 3 }, "exited"],
    ["ends during a call", list, { kind: "exit", code: 0 }, "exited"],
    ["prints text", list, { kind: "raw", text: "Update available!\n" }, "malformed"],
    ["answers another question", list, { kind: "wrong-id" }, "malformed"],
    ["answers with an unknown shape", list, { kind: "result", result: [] }, "unknown_shape"],
    ["answers with no JSON inside", list, { kind: "result", result: toolText("hi") }, "malformed"],
    ["leaves out a field", list, { kind: "result", result: toolText("{}") }, "malformed"],
    ["is limited by Coinbase", list, { kind: "error", text: "HTTP 429: slow" }, "rate_limited"],
    ["cannot reach Coinbase", list, { kind: "error", text: "fetch failed" }, "request_failed"],
  ])("%s", async (_, step, fault, outcome) => {
    const { reader, reports, host } = stubReader({ faults: { [step]: fault } });
    expect(await reader.listAccounts(profileKey, signal)).toEqual({
      ok: false,
      error: { code: outcome === "rate_limited" ? "rate_limited" : "provider_unavailable" },
    });
    expect(reports).toMatchObject([{ outcome }]);
    expect(host.running()).toBe(0);
  });

  it("does not take a late second answer for the next one", async () => {
    const answer = toolText('{"accounts":[],"nextPageToken":"page-1"}');
    const { reader, reports } = stubReader({
      faults: { [list]: { kind: "twice", result: answer } },
    });
    expect(await reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
    expect(reports).toMatchObject([{ outcome: "malformed" }]);
  });
});

it("stops the process when the owner cancels", async () => {
  const { reader, reports, host } = stubReader({ faults: { [list]: { kind: "hang" } } });
  const owner = new AbortController();
  const answer = reader.listAccounts(profileKey, owner.signal);
  setTimeout(() => owner.abort(), 300);
  expect(await answer).toEqual({ ok: false, error: { code: "cancelled" } });
  expect(reports).toMatchObject([{ outcome: "cancelled" }]);
  expect(host.running()).toBe(0);
  const sent = host.sent.length;
  expect(await reader.listAccounts(profileKey, owner.signal)).toEqual({
    ok: false,
    error: { code: "cancelled" },
  });
  expect(host.sent).toHaveLength(sent);
});

describe("an unknown CLI", () => {
  const [first, ...others] = cdpTools;
  it.each<[string, Scenario]>([
    ["another version", { version: "2.0.183" }],
    ["a missing tool", { tools: others }],
    ["a tool that is there twice", { tools: [...cdpTools, first] }],
    [
      "a new argument",
      {
        tools: cdpTools.map((tool) => ({
          ...tool,
          inputSchema: {
            ...tool.inputSchema,
            properties: { ...tool.inputSchema.properties, url: { type: "string" } },
          },
        })),
      },
    ],
  ])("is refused: %s", async (_, scenario) => {
    const { reader, reports } = stubReader(scenario);
    expect(await reader.listAccounts(profileKey, signal)).toMatchObject({ ok: false });
    expect(reports).toMatchObject([{ outcome: "unknown_shape" }]);
  });
});

/** The Rust host tests that it lets exactly these messages through, see `crates/coinbase/src/request.rs`. */
it("sends only messages that the host approves", async () => {
  const policyId = "223e4567-e89b-12d3-a456-426614174000";
  const { reader, host } = stubReader({
    accounts: [[], [{ address: buyer, policies: [policyId] }]],
    balances: [[], []],
    projectPolicies: [[], []],
    accountPolicies: { [policyId]: { id: policyId } },
  });
  for (const read of [
    reader.listAccounts(profileKey, signal),
    reader.getAccount(profileKey, buyer, signal),
    reader.usdcBalance(profileKey, buyer, signal),
    reader.readPolicies(profileKey, buyer, signal),
  ])
    expect(await read).toMatchObject({ ok: true });
  const unique = (messages: unknown[]) => [...new Set(messages.map((one) => JSON.stringify(one)))];
  const sent = host.sent.map((line) => JSON.parse(line) as unknown);
  expect(unique(sent).toSorted()).toEqual(unique(requests.approved).toSorted());
});
