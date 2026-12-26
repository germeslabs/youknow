import { ok, type Result, type WireError } from "#/contracts/public";
import type { NativeHost, OpenCdp, WalletProvider } from "#/contracts/service";
import { type CdpFailure, failed, type Outcome, refuseFor } from "./outcome";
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

/**
 * Each call has its own process at the host. The CLI forgets the secret of the API key after its first call, so a second
 * one in the same process fails.
 */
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
    let refusal: WireError | undefined;

    const outcome = await work({
      call: async (tool, input) => {
        if (signal.aborted) return failed("cancelled");
        const connection = await host.openCdp(purpose);
        if (!connection.ok) {
          refusal = connection.error;
          return failed("disconnected");
        }
        try {
          const session = await openSession(connection.value, tools, signal);
          return session.ok ? await session.value.call(tool, input) : session;
        } finally {
          connection.value.close();
        }
      },
    });
    // The host has its own reasons, such as a locked store.
    if (refusal) return { ok: false, error: refusal };
    report({
      operation,
      outcome: outcome.ok ? "ok" : outcome.failure,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
    return outcome.ok ? ok(outcome.value) : refusalOf(outcome.failure);
  };
}
