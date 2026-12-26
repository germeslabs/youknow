export type StepContext = {
  /**
   * Whether this worker still holds the lease. A step may outlive it, so ask in the same database transaction that saves
   * anything a second worker must not repeat.
   */
  holdsLease: () => boolean;
};

export type LoopDefinition = {
  /** Also the name of the loop's row in `worker_status`. */
  name: string;
  intervalMs: number;
  /** Must finish within 25 seconds: that is all a stopping worker waits. */
  step: (context: StepContext) => Promise<void>;
};

const nothingToDoYet = async () => {};

/** The four loops of the worker. Each one runs on its own: a slow or failing one does not hold up the others. */
export const loops: LoopDefinition[] = [
  // Copies contract events into the database.
  { name: "events", intervalMs: 3_000, step: nothingToDoYet },
  // Gets the missing signed prices of open rounds.
  { name: "prices", intervalMs: 3_000, step: nothingToDoYet },
  // Sends from the organizer wallet: opens, settles, voids and marks.
  { name: "organizer", intervalMs: 3_000, step: nothingToDoYet },
  // Sends from the relayer wallet: payments, reveals, refunds and payouts.
  { name: "relayer", intervalMs: 1_000, step: nothingToDoYet },
];
