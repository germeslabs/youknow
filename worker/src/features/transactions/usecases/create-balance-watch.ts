/** Enough for many rounds, so a person has time to top the wallet up. */
const LOW_BALANCE = 2_000_000_000_000_000n;

/** Warns before a wallet runs out of ETH. `payments_paused` and `gas_empty` come later, when work already stops. */
export function createBalanceWatch(deps: {
  wallets: `0x${string}`[];
  readBalance: (wallet: `0x${string}`) => Promise<bigint>;
  reportProblem: (
    code: "gas_low",
    subject: string,
    isOpen: boolean,
    details?: Record<string, unknown>,
  ) => void;
}): () => Promise<void> {
  const { wallets, readBalance, reportProblem } = deps;
  return async () => {
    await Promise.all(
      wallets.map(async (wallet) => {
        const balance = await readBalance(wallet);
        reportProblem("gas_low", wallet, balance < LOW_BALANCE, { balance: String(balance) });
      }),
    );
  };
}
