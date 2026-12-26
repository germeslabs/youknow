import { useEffect, useState } from "react";
import type { Service } from "./service";
import { SettingsPage } from "./settings-page";
import { newerView, type View } from "./view";
import { WalletPage } from "./wallet-page";

type Page = "wallet" | "settings";

export function App({ service }: { service: Service }) {
  const { view, hasFailed } = useView(service);
  const [page, setPage] = useState<Page>("wallet");
  const requestId = view?.request?.requestId;

  // A new request must not wait behind the settings.
  useEffect(() => {
    if (requestId !== undefined) setPage("wallet");
  }, [requestId]);

  return (
    <div className="window">
      <header>
        <Mark />
        <nav aria-label="Pages">
          {(["wallet", "settings"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-current={page === name ? "page" : undefined}
              onClick={() => setPage(name)}
            >
              {name === "wallet" ? "Wallet" : "Settings"}
            </button>
          ))}
        </nav>
      </header>
      {view?.isSimulated && <p className="simulated">Simulated data. No wallet is connected.</p>}
      <main>
        {hasFailed && !view ? (
          <section role="alert">
            <h1>The wallet service does not answer</h1>
            <p>Quit YouKnow Wallet and open it again. Nothing was signed or paid.</p>
          </section>
        ) : view === undefined ? null : page === "wallet" ? (
          // A new profile or request starts with a clean page: an old notice would be about something else.
          <WalletPage key={`${view.generation} ${requestId}`} view={view} service={service} />
        ) : (
          <SettingsPage view={view} service={service} />
        )}
      </main>
    </div>
  );
}

function useView(service: Service) {
  const [view, setView] = useState<View>();
  const [hasFailed, setHasFailed] = useState(false);
  useEffect(() => {
    let isGone = false;
    let stop: (() => void) | undefined;
    const show = (arrived: View) => {
      if (!isGone) setView((shown) => newerView(shown, arrived));
    };
    // First listen, then ask: a change in between would be lost otherwise.
    const start = async () => {
      const unlisten = await service.onView(show);
      if (isGone) return unlisten();
      stop = unlisten;
      show(await service.getView());
    };
    start().catch(() => {
      if (!isGone) setHasFailed(true);
    });
    return () => {
      isGone = true;
      stop?.();
    };
  }, [service]);
  return { view, hasFailed };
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
