import { type ReactNode, useState } from "react";
import type { View } from "#/contracts/public";
import { Act, type Acting } from "./act";
import type { Service } from "./service";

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
export const importChoice: Choice = {
  action: "import",
  button: "Import again…",
  meaning: `Choose the key files from Coinbase once more. They replace the damaged keys after you have chosen the address that pays. ${SENT}`,
  confirm: "Choose files…",
};
