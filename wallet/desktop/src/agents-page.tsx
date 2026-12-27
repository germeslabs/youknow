import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icon";
import type { FoundClient, Offer, Place, RegistrationProblem, Service, Written } from "./service";
import { clientNames } from "./view";

type Client = FoundClient["client"];

/** Connects Codex and Claude Code. The owner sees the exact change before it is written. */
export function AgentsPage({ service }: { service: Service }) {
  const { found, look } = useClients(service);
  const [chosen, setChosen] = useState<Client>();
  const [results, setResults] = useState<Partial<Record<Client, Written>>>({});
  const offered = found?.find((one) => one.client === chosen);

  if (offered && "offer" in offered)
    return (
      <Consent
        client={offered.client}
        offer={offered.offer}
        service={service}
        onEnd={(result) => {
          setChosen(undefined);
          if (result === undefined) return;
          setResults((others) => ({ ...others, [offered.client]: result }));
          void look();
        }}
      />
    );
  return (
    <section>
      <h1>Connect your agents</h1>
      <p>Choose a client to read the market. Review its settings entry before YouKnow writes it.</p>
      {found === undefined ? (
        <p role="status">Looking for Codex and Claude Code…</p>
      ) : found === null ? (
        <p className="problem" role="alert">
          YouKnow Wallet could not look for Codex and Claude Code. Nothing was changed.
        </p>
      ) : (
        (["codex", "claude-code"] as const).map((client) => (
          <ClientState
            key={client}
            client={client}
            found={found.find((one) => one.client === client)}
            result={results[client]}
            onConnect={() => setChosen(client)}
          />
        ))
      )}
      {found !== undefined && (
        <button
          type="button"
          className="rescan"
          onClick={() => {
            setResults({});
            void look();
          }}
        >
          <Icon name="refresh" />
          Look again
        </button>
      )}
    </section>
  );
}

/** Undefined while it looks, and null when it could not. */
function useClients(service: Service) {
  const [found, setFound] = useState<FoundClient[] | null>();
  const newest = useRef(0);
  const look = useCallback(async () => {
    newest.current += 1;
    const mine = newest.current;
    setFound(undefined);
    const answer = await service.findClients();
    // An older answer has offers that are void by now.
    if (newest.current === mine) setFound(answer);
  }, [service]);
  useEffect(() => {
    void look();
  }, [look]);
  return { found, look };
}

function ClientState({
  client,
  found,
  result,
  onConnect,
}: {
  client: Client;
  found: FoundClient | undefined;
  result: Written | undefined;
  onConnect: () => void;
}) {
  const name = clientNames[client];
  return (
    <section aria-label={name} data-client={client}>
      <div className="client-title">
        <span className="client-mark" aria-hidden="true" />
        <h2>{name}</h2>
      </div>
      {result !== undefined && <Result name={name} result={result} />}
      {found === undefined ? (
        <p>Not found on this computer.</p>
      ) : "problem" in found ? (
        // The same reason twice would look like two problems.
        typeof result !== "object" && <Problem name={name} problem={found.problem} />
      ) : (
        <>
          {found.offer.change === "nothing" ? (
            <p className="connected">
              <Icon name="check" />
              Connected.
            </p>
          ) : (
            <button type="button" className="client-action" onClick={onConnect}>
              {found.offer.change === "add" ? `Connect ${name}…` : `Update the entry in ${name}…`}
              <Icon name="arrow" />
            </button>
          )}
          {found.offer.change === "nothing" && (
            <DirectWallets name={name} places={found.offer.directWallets} />
          )}
        </>
      )}
    </section>
  );
}

function Result({ name, result }: { name: string; result: Written }) {
  if (typeof result === "object") return <Problem name={name} problem={result.problem} />;
  const texts = {
    done: `The entry is written. Start ${name} again so that it finds YouKnow.`,
    stale: "The settings were looked at again in the meantime. Nothing was written.",
    failed: "YouKnow Wallet did not answer. The entry may or may not be written.",
  };
  return <p role="status">{texts[result]}</p>;
}

const Problem = ({ name, problem }: { name: string; problem: RegistrationProblem }) => (
  <div className="problem" role="alert">
    <p>
      {name} could not be connected: {problem.reason}.
    </p>
    <Places places={problem.places} />
  </div>
);

function Consent({
  client,
  offer,
  service,
  onEnd,
}: {
  client: Client;
  offer: Offer;
  service: Service;
  /** Without a result when the owner goes back. */
  onEnd: (result?: Written) => void;
}) {
  const [isWriting, setIsWriting] = useState(false);
  const name = clientNames[client];
  return (
    <section>
      <h1>{offer.change === "add" ? `Connect ${name}` : `Update the entry in ${name}`}</h1>
      <p>
        {offer.change === "add"
          ? "This entry is added to the file "
          : "This entry replaces the older one of YouKnow in the file "}
        <code>{offer.settings}</code>
      </p>
      <pre>{offer.entry}</pre>
      <p>
        With it {name} starts the YouKnow program on this computer. It can read the market, see the
        state of your wallet and ask to buy or open a forecast. The entry contains no key, and
        nothing is paid through it without your consent.
      </p>
      <DirectWallets name={name} places={offer.directWallets} />
      <button
        type="button"
        className="primary"
        disabled={isWriting}
        onClick={() => {
          setIsWriting(true);
          void service.connectClient(offer).then(onEnd);
        }}
      >
        Write this entry
      </button>
      {!isWriting && (
        <button type="button" className="second" onClick={() => onEnd()}>
          Go back
        </button>
      )}
      <p className="notice" role="status">
        {isWriting && `Writing. This can take some seconds if ${name} is running.`}
      </p>
    </section>
  );
}

const DirectWallets = ({ name, places }: { name: string; places: Place[] }) =>
  places.length > 0 && (
    <div className="problem">
      <p>
        {name} already has direct access to a Coinbase wallet. YouKnow neither sees nor limits what
        is paid through it:
      </p>
      <Places places={places} />
      <p>
        These entries stay as they are. Remove them in the settings of {name} if every payment
        should need your consent here.
      </p>
    </div>
  );

const Places = ({ places }: { places: Place[] }) =>
  places.length > 0 && (
    <ul>
      {places.map(({ server, project }) => (
        <li key={`${server} ${project}`}>
          <code>{server}</code> {project === null ? "for all projects" : "in the project "}
          {project !== null && <code>{project}</code>}
        </li>
      ))}
    </ul>
  );
