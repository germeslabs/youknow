import { useState } from "react";
import { canMoveProfile, type View } from "#/contracts/public";
import type { Service } from "./service";
import { formatUsdc, shortAddress } from "./view";
import { Act, Fact, Facts } from "./wallet-page";

export function SettingsPage({ view, service }: { view: View; service: Service }) {
  return (
    <section>
      <h1>Settings</h1>
      <Facts>
        <Fact name="Network">Base Sepolia, test money</Fact>
        <Fact name="Paying address">
          {view.address ? (
            <code title={view.address}>{shortAddress(view.address)}</code>
          ) : (
            "Not chosen"
          )}
        </Fact>
        <Fact name="Most for one purchase">
          {view.maxPrice === null ? "Not set" : `${formatUsdc(view.maxPrice)} USDC`}
        </Fact>
        <Fact name="Markets that may be paid">
          {view.markets.length === 0
            ? "None"
            : view.markets.map((market) => (
                <code key={market} title={market}>
                  {shortAddress(market)}
                </code>
              ))}
        </Fact>
      </Facts>
      <Removal key={`${view.generation} ${view.state}`} view={view} service={service} />
      <h2>Running in the background</h2>
      <p>
        YouKnow Wallet stays available to your agents after you close this window. When you quit,
        they can only read the market.
      </p>
      <button type="button" onClick={() => void service.quit()}>
        Quit YouKnow Wallet
      </button>
    </section>
  );
}

/** Both ask once more, because agents lose the wallet at once. */
function Removal({ view, service }: { view: View; service: Service }) {
  const [asked, setAsked] = useState<"disconnect" | "delete">();
  const canDisconnect = view.address !== null && canMoveProfile(view.state, "disabled");
  const canDelete = canMoveProfile(view.state, "delete_pending");
  if (!canDisconnect && !canDelete) return null;
  return (
    <>
      <h2>Disconnect or delete</h2>
      {asked ? (
        <>
          <p>
            {asked === "disconnect"
              ? "Agents cannot use the wallet until you connect it again here. The keys stay in the credential store of this computer."
              : "The keys are deleted from this computer. They stay valid at Coinbase until you revoke them there."}{" "}
            A payment that was already sent is not cancelled.
          </p>
          <Act view={view} service={service} action={asked}>
            {asked === "disconnect" ? "Disconnect the wallet" : "Delete the keys"}
          </Act>
          <button type="button" onClick={() => setAsked(undefined)}>
            Keep the wallet
          </button>
        </>
      ) : (
        <div className="choices">
          {canDisconnect && (
            <button type="button" onClick={() => setAsked("disconnect")}>
              Disconnect…
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={() => setAsked("delete")}>
              Delete…
            </button>
          )}
        </div>
      )}
    </>
  );
}
