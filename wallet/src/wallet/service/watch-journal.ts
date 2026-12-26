import { mayHaveCharged } from "#/contracts/public";
import type { Journal } from "#/wallet/storage";

/** The same journal, which tells when the list of payments that may be charged can have changed. */
export const watchJournal = (journal: Journal, onChange: () => void): Journal => ({
  ...journal,
  advance: async (...move) => {
    const moved = await journal.advance(...move);
    if (moved.ok && mayHaveCharged(moved.value.state)) onChange();
    return moved;
  },
  settle: async (...facts) => {
    const settled = await journal.settle(...facts);
    if (settled.ok) onChange();
    return settled;
  },
});
