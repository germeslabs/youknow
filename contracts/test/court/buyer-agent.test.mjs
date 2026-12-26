// Checks the rules around the model in script/court/buyer-agent.mjs: node --test test/court/buyer-agent.test.mjs
// The model itself is not called.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCEPT, ASK, DISPUTE, decide, evidenceFile, plain, sourceLinks } from "../../script/court/buyer-agent.mjs";

const sources = [
  { url: "https://prices.example.com/start", text: "[[1000,1,3,2.5]]" },
  { url: "https://prices.example.com/end", text: "[[2000,1,3,2.1]]" },
];
const verdict = {
  answer: "No",
  facts: [
    { source: 1, quote: "[1000,1,3,2.5]" },
    { source: 2, quote: "[2000,1,3,2.1]" },
  ],
  title: "Prices",
  explanation: "The price fell from 2.5 to 2.1.",
};

test("a dispute is opened only against the other answer", () => {
  assert.equal(decide(verdict, sources, true).code, DISPUTE);
  assert.equal(decide(verdict, sources, false).code, ACCEPT);
  assert.equal(decide({ ...verdict, answer: "Yes" }, sources, false).code, DISPUTE);
});

test("a person decides when the answer is unclear or not backed by the sources", () => {
  assert.equal(decide({ ...verdict, answer: "Unclear" }, sources, true).code, ASK);
  assert.equal(decide({ ...verdict, facts: [] }, sources, true).code, ASK);
  for (const fact of [
    { source: 1, quote: "[1000,1,3,9.9]" }, // Not in the source.
    { source: 1, quote: "[2000,1,3,2.1]" }, // In another source.
    { source: 1, quote: " " },
    { source: 1, quote: "1000" }, // Too short to show what it belongs to.
    { source: 0, quote: "[1000,1,3,2.5]" },
    { source: 9, quote: "[1000,1,3,2.5]" },
  ]) {
    assert.equal(decide({ ...verdict, facts: [...verdict.facts, fact] }, sources, true).code, ASK, JSON.stringify(fact));
  }
});

test("a source that was not read leaves the decision to a person", () => {
  const down = { url: "https://prices.example.com/down", error: "status 503" };
  for (const list of [[], [...sources, down], [sources[0], down], [...sources, { url: down.url, text: "" }]]) {
    assert.equal(decide({ ...verdict, facts: [verdict.facts[0]] }, list, true).code, ASK);
    assert.equal(decide({ ...verdict, facts: [verdict.facts[0]] }, list, false).code, ASK);
  }
});

test("text of the model cannot break the evidence file or the terminal", () => {
  const { description } = evidenceFile({ ...verdict, explanation: "2.1 < 2.5. Yes needs end > start\u001b[2J" }, sources, true);
  assert.ok(!/[<>\u001b]/.test(description));
  assert.equal(plain("a\u001b[2Jb\r\nc"), "a [2Jb \nc");
});

test("only public https links are read from a question", () => {
  const text = `Start: https://prices.example.com/a?x=1&t=12:00:00Z.
    Again (https://prices.example.com/a?x=1&t=12:00:00Z) and https://prices.example.com/b, http://prices.example.com/c
    https://localhost/a https://127.0.0.1/a https://[::1]/a https://10.0.0.1/a https://2130706433/a https://router.local/a
    https://db.internal/a https://user:pass@prices.example.com/a https://prices.example.com:8443/a`;
  assert.deepEqual(sourceLinks(text), ["https://prices.example.com/a?x=1&t=12:00:00Z", "https://prices.example.com/b"]);
});

test("the evidence names both answers and quotes every used source", () => {
  const { name, description } = evidenceFile(verdict, sources, true);
  assert.equal(name, "Prices");
  assert.match(description, /The correct answer is No\. The seller stated Yes\./);
  for (const { source, quote } of verdict.facts) {
    assert.ok(description.includes(`${sources[source - 1].url}\n  ${quote}`));
  }
});
