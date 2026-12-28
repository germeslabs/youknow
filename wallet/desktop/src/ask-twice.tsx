import { type ReactNode, useState } from "react";
import type { Unresolved, View } from "#/contracts/public";
import { Act, type Acting } from "./act";
import type { Service } from "./service";
import { formatUsdc, shortAddress } from "./view";

export type Choice = { action: Acting; button: string; meaning: string; confirm: string };

/** Steps that agents or the owner cannot take back at once. The first click only says what the step does. */
export function AskTwice({
  view,
  service,
  choices,
  keep,
}: {
  view: View;
  service: Service;
  choices: readonly Choice[];
  /** The button that goes back. */
  keep: ReactNode;
}) {
  const [asked, setAsked] = useState<Choice>();
  if (asked)
    return (
      <>
        <p>{asked.meaning}</p>
        <UnresolvedPayments view={view} />
        <Act view={view} service={service} action={asked.action}>
          {asked.confirm}
        </Act>
        <button type="button" onClick={() => setAsked(undefined)}>
          {keep}
        </button>
      </>
    );
  return (
    <div className="choices">
      {choices.map((choice) => (
        <button key={choice.action} type="button" onClick={() => setAsked(choice)}>
          {choice.button}
        </button>
      ))}
    </div>
  );
}

const unresolvedTexts: Record<Unresolved["state"], string> = {
  submitted: "sent to the market, can still be charged",
  queued: "accepted by the market, can still be charged",
  sent: "on its way to the blockchain, can still be charged",
  pending_verification: "not known yet, can still be charged",
  conflict: "the payment and the purchase do not match, check it by hand",
};
function UnresolvedPayments({ view: { unresolved } }: { view: View }) {
  if (unresolved === null)
    return (
      <p className="problem">
        The record of your purchases cannot be read, so it is not known whether a payment is still
        open.
      </p>
    );
  if (unresolved.length === 0) return null;
  return (
    <>
      <p>Payments that are not settled yet:</p>
      <ul>
        {unresolved.map(({ entry, state, price }) => (
          <li key={entry}>
            {formatUsdc(price)} USDC for <code title={entry}>{shortEntry(entry)}</code>,{" "}
            {unresolvedTexts[state]}
          </li>
        ))}
      </ul>
    </>
  );
}
const shortEntry = (entry: string) => {
  const [, market = "", id = ""] = entry.split("/");
  return `${shortAddress(market)}/${id}`;
};

const SENT = "A payment that was already sent is not cancelled.";
export const disconnectChoice: Choice = {
  action: "disconnect",
  button: "Disconnect…",
  meaning: `Agents cannot use the wallet until you connect it again here. The keys stay in the credential store of this computer. ${SENT}`,
  confirm: "Disconnect the wallet",
};
export const deleteChoice: Choice = {
  action: "delete",
  button: "Delete…",
  meaning: `The keys are deleted from this computer. They stay valid at Coinbase until you revoke them there. ${SENT}`,
  confirm: "Delete the keys",
};
/** Nobody knows of a wallet here, and the store cannot say whether there is one. */
export const removeChoice: Choice = {
  action: "delete",
  button: "Remove from agents…",
  meaning:
    "No wallet is connected here. The entries of YouKnow Wallet in Codex and Claude Code are removed. The credential store cannot be read now, so it is not known whether keys of an unfinished import are in it. They are deleted once the store works and you try again.",
  confirm: "Remove the entries",
};
export const importChoice: Choice = {
  action: "import",
  button: "Import again…",
  meaning: `Choose the key files from Coinbase once more. They replace the damaged keys after you have chosen the address that pays. ${SENT}`,
  confirm: "Choose files…",
};
