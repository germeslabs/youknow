import { canMoveProfile, type View } from "#/contracts/public";
import { AskTwice, deleteChoice, disconnectChoice, removeChoice } from "./ask-twice";
import type { Service } from "./service";
import { formatUsdc, shortAddress } from "./view";
import { Fact, Facts } from "./wallet-page";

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

function Removal({ view, service }: { view: View; service: Service }) {
  const canDisconnect = view.address !== null && canMoveProfile(view.state, "disabled");
  const canDelete = canMoveProfile(view.state, "delete_pending");
  if (!canDisconnect && !canDelete) return null;
  const isWalletKnown = view.address !== null || view.generation > 0 || view.areKeysDamaged;
  const choices = [
    ...(canDisconnect ? [disconnectChoice] : []),
    ...(canDelete ? [isWalletKnown ? deleteChoice : removeChoice] : []),
  ];
  return (
    <>
      <h2>{isWalletKnown ? "Disconnect or delete" : "Remove"}</h2>
      <AskTwice
        view={view}
        service={service}
        choices={choices}
        keep={isWalletKnown ? "Keep the wallet" : "Go back"}
      />
    </>
  );
}
