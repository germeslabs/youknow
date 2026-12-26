import { type ReactNode, useState } from "react";
import type { View } from "#/contracts/public";
import type { Outcome, Service } from "./service";

export type Acting = "import" | "reconnect" | "disconnect" | "delete";
export function Act({
  view,
  service,
  action,
  children,
}: {
  view: View;
  service: Service;
  action: Acting;
  children: ReactNode;
}) {
  const { notice, run } = useNativeAction(
    action === "import" ? { started: continueThere(view) } : {},
  );
  return (
    <>
      <button type="button" onClick={() => run(service.act(view, { kind: action }))}>
        {children}
      </button>
      {notice}
    </>
  );
}

export function useNativeAction({ unavailable = "", started = "" } = {}) {
  const [outcome, setOutcome] = useState<Outcome>();
  const texts: Record<Outcome, string> = {
    started,
    unavailable: unavailable || "This cannot be done now. Try again in a moment.",
    stale: "This has changed in the meantime. Look at the page again.",
    failed: "The wallet service does not answer. Nothing was signed or paid.",
  };
  return {
    run: (action: Promise<Outcome>) => void action.then(setOutcome),
    notice: (
      <p className="notice" role="status">
        {outcome && texts[outcome]}
      </p>
    ),
  };
}
/** The answer "started" can come after the refusal that the page already shows. Then no window opened. */
export const continueThere = ({ problem }: View) =>
  problem ? "" : "Continue in the window of your system.";
