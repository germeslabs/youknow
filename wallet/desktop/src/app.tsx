import { useEffect, useState } from "react";
import type { View } from "#/contracts/public";
import { AgentsPage } from "./agents-page";
import { Icon } from "./icon";
import type { Service } from "./service";
import { SettingsPage } from "./settings-page";
import { WalletPage } from "./wallet-page";

const pages = { wallet: "Wallet", agents: "Agents", settings: "Settings" };
type Page = keyof typeof pages;

export function App({ service }: { service: Service }) {
  const view = useView(service);
  const [page, setPage] = useState<Page>("wallet");
  const requestId = view?.request?.requestId;

  // A new request must not wait behind another page.
  useEffect(() => {
    if (requestId !== undefined) setPage("wallet");
  }, [requestId]);

  return (
    <div className="window">
      <header>
        <div className="bar">
          <span className="wordmark" role="img" aria-label="YouKnow" />
          <span className="network">
            <Icon name="network" />
            Base Sepolia
          </span>
        </div>
      </header>
      <nav aria-label="Pages">
        {(["wallet", "agents", "settings"] as const).map((name) => (
          <button
            key={name}
            type="button"
            aria-current={page === name ? "page" : undefined}
            onClick={() => setPage(name)}
          >
            <Icon name={name} />
            {pages[name]}
          </button>
        ))}
      </nav>
      {view?.isSimulated && <p className="simulated">Simulated data. No wallet is connected.</p>}
      <main key={page}>
        {view === undefined ? null : view === null ? (
          <section role="alert">
            <h1>The wallet service does not answer</h1>
            <p>
              It is started again by itself. If this stays, quit YouKnow Wallet and open it again.
              Agents can only read the market until then.
            </p>
            <button type="button" onClick={() => void service.quit()}>
              Quit YouKnow Wallet
            </button>
          </section>
        ) : page === "wallet" ? (
          // A new profile or request starts with a clean page: an old notice would be about something else.
          <WalletPage
            key={`${view.generation} ${requestId}`}
            view={view}
            service={service}
            onAgents={() => setPage("agents")}
          />
        ) : page === "agents" ? (
          <AgentsPage service={service} />
        ) : (
          <SettingsPage view={view} service={service} />
        )}
      </main>
    </div>
  );
}

/** Undefined at the start, and null while the service is not running: nothing old is shown then as if it were true. */
function useView(service: Service) {
  const [view, setView] = useState<View | null>();
  useEffect(() => {
    let isGone = false;
    let hasNews = false;
    let stop: (() => void) | undefined;
    // First listen, then ask: a change in between would be lost otherwise.
    const start = async () => {
      const unlisten = await service.onView((arrived) => {
        hasNews = true;
        if (!isGone) setView(arrived);
      });
      if (isGone) return unlisten();
      stop = unlisten;
      const first = await service.getView();
      // The answer can arrive after a newer event.
      if (!isGone && !hasNews) setView(first);
    };
    start().catch(() => {
      if (!isGone) setView(null);
    });
    return () => {
      isGone = true;
      stop?.();
    };
  }, [service]);
  return view;
}
