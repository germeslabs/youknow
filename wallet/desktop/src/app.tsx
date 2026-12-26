import { useEffect, useState } from "react";
import type { View } from "#/contracts/public";
import { AgentsPage } from "./agents-page";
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
        <Mark />
        <nav aria-label="Pages">
          {(["wallet", "agents", "settings"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-current={page === name ? "page" : undefined}
              onClick={() => setPage(name)}
            >
              {pages[name]}
            </button>
          ))}
        </nav>
      </header>
      {view?.isSimulated && <p className="simulated">Simulated data. No wallet is connected.</p>}
      <main>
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
          <WalletPage key={`${view.generation} ${requestId}`} view={view} service={service} />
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

/** The "o" of the logo, two halves of a lot. */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 128 128" aria-hidden="true">
      <path d="M0 62a57 62 0 0 1 114 0H81C81 25 74 7 57 7S33 25 33 62Z" />
      <path d="M14 66h33c0 37 7 55 24 55s24-18 24-55h33a57 62 0 0 1-114 0Z" />
    </svg>
  );
}
