import { ok, type Result } from "#/contracts/public";
import type { NativeHost, OpenCdp, WalletProvider } from "#/contracts/service";
import { type CdpFailure, type Outcome, refuseFor } from "./outcome";
import { type CdpSession, openSession } from "./session";
import type { Tool, ToolShapes } from "./tools";

/** Safe for a log: no address, no text of Coinbase, no key and no signature. */
export type CdpReport = {
  operation: keyof WalletProvider;
  outcome: "ok" | CdpFailure;
  elapsedMs: number;
};
export type CdpAccess = {
  host: Pick<NativeHost, "openCdp">;
  report?: (entry: CdpReport) => void;
};

/** Each operation has its own process at the host, which ends with it. */
export function createAsk({ host, report = () => {} }: CdpAccess) {
  return async function ask<Name extends Tool, Value>(
    operation: CdpReport["operation"],
    purpose: Parameters<OpenCdp>[0],
    tools: ToolShapes<Name>,
    signal: AbortSignal,
    work: (session: CdpSession<Name>) => Promise<Outcome<Value>>,
    refusalOf: (failure: CdpFailure) => ReturnType<typeof refuseFor> = refuseFor,
  ): Promise<Result<Value>> {
    if (signal.aborted) return refuseFor("cancelled");
    const startedAt = performance.now();
    const connection = await host.openCdp(purpose);
    if (!connection.ok) return connection;

    let outcome: Outcome<Value>;
    try {
      const session = await openSession(connection.value, tools, signal);
      outcome = session.ok ? await work(session.value) : session;
    } finally {
      connection.value.close();
    }
    report({
      operation,
      outcome: outcome.ok ? "ok" : outcome.failure,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
    return outcome.ok ? ok(outcome.value) : refusalOf(outcome.failure);
  };
}
