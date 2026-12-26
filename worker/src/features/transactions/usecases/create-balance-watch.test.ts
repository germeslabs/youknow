import { expect, it, vi } from "vitest";
import { createBalanceWatch } from "./create-balance-watch";

it("reports each wallet below 0.002 ETH", async () => {
  const reportProblem = vi.fn();
  const balances = { "0xa": 1_999_999_999_999_999n, "0xb": 2_000_000_000_000_000n };
  await createBalanceWatch({
    wallets: ["0xa", "0xb"],
    readBalance: async (wallet) => balances[wallet as keyof typeof balances],
    reportProblem,
  })();

  expect(reportProblem.mock.calls.map(([, wallet, isOpen]) => [wallet, isOpen])).toEqual([
    ["0xa", true],
    ["0xb", false],
  ]);
});
