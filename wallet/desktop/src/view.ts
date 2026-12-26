import type { Asker } from "#/contracts/public";

/** USDC has 6 decimals. At least two are shown, and nothing is rounded: this is money. */
export function formatUsdc(units: string): string {
  const digits = units.padStart(7, "0");
  const whole = digits.slice(0, -6).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${whole}.${digits.slice(-6).replace(/0{1,4}$/, "")}`;
}

/** Like 0x1234…abcd. The whole address is shown where the owner has to compare it. */
export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const clientNames = { codex: "Codex", "claude-code": "Claude Code" } as const;
/** Says plainly when the program is not known, because the owner decides whom to trust. */
export const nameOf = ({ client }: Asker) =>
  client === null ? "An unverified program" : clientNames[client];
