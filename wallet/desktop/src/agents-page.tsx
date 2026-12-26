import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type {
  FoundClient,
  Offer,
  Place,
  RegistrationProblem,
  Removal,
  Service,
  Written,
} from "./service";
import { clientNames } from "./view";

type Client = FoundClient["client"];
type Step = "connect" | "disconnect";
type Ended = { step: Step; written: Written };

/** Connects and disconnects Codex and Claude Code. The owner sees the exact change before it is written. */
export function AgentsPage({ service }: { service: Service }) {
  const { found, look } = useClients(service);
  const [chosen, setChosen] = useState<{ client: Client; step: Step }>();
  const [results, setResults] = useState<Partial<Record<Client, Ended>>>({});
  const one = found?.find(({ client }) => client === chosen?.client);

  if (one && chosen) {
    const { client, step } = chosen;
    const onEnd = (written?: Written) => {
      setChosen(undefined);
      if (written === undefined) return;
      setResults((others) => ({ ...others, [client]: { step, written } }));
      void look();
    };
    if (step === "disconnect" && one.removal)
      return <Disconnect {...{ client, service, onEnd }} removal={one.removal} />;
    if (step === "connect" && "offer" in one)
      return <Connect {...{ client, service, onEnd }} offer={one.offer} />;
  }
  return (
    <section>
      <h1>Connect your agents</h1>
      <p>
        YouKnow Wallet adds one entry to the settings of Codex or Claude Code. You see it before it
        is written.
      </p>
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
            onChoose={(step) => setChosen({ client, step })}
          />
        ))
      )}
      {found !== undefined && (
        <button
          type="button"
          className="second"
          onClick={() => {
            setResults({});
            void look();
          }}
        >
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
    // An older answer has changes that are void by now.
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
  onChoose,
}: {
  client: Client;
  found: FoundClient | undefined;
  result: Ended | undefined;
  onChoose: (step: Step) => void;
}) {
  const name = clientNames[client];
  return (
    <section aria-label={name}>
      <h2>{name}</h2>
      {result !== undefined && <Result name={name} {...result} />}
      {found === undefined ? (
        <p>Not found on this computer.</p>
      ) : "problem" in found ? (
        // The same reason twice would look like two problems.
        typeof result?.written !== "object" && (
          <Problem name={name} step="connect" problem={found.problem} />
        )
      ) : (
        <>
          {found.offer.change === "nothing" ? (
            <p>Connected.</p>
          ) : (
            <button type="button" onClick={() => onChoose("connect")}>
              {found.offer.change === "add" ? `Connect ${name}…` : `Update the entry in ${name}…`}
            </button>
          )}
          {found.offer.change === "nothing" && (
            <DirectWallets name={name} places={found.offer.directWallets} />
          )}
        </>
      )}
      {found?.removal && (
        <button type="button" className="beside" onClick={() => onChoose("disconnect")}>
          Disconnect {name}…
        </button>
      )}
    </section>
  );
}

function Result({ name, step, written }: { name: string } & Ended) {
  if (typeof written === "object")
    return <Problem name={name} step={step} problem={written.problem} />;
  const isConnect = step === "connect";
  const texts = {
    done: isConnect
      ? `The entry is written. Start ${name} again so that it finds YouKnow.`
      : `The entry is removed. If ${name} is running, it keeps YouKnow until you close it.`,
    stale: "The settings were looked at again in the meantime. Nothing was changed.",
    failed: `YouKnow Wallet did not answer. The entry may or may not be ${isConnect ? "written" : "removed"}.`,
  };
  return <p role="status">{texts[written]}</p>;
}

const Problem = ({
  name,
  step,
  problem,
}: {
  name: string;
  step: Step;
  problem: RegistrationProblem;
}) => (
  <div className="problem" role="alert">
    <p>
      {name} could not be {step}ed: {problem.reason}.
    </p>
    <Places places={problem.places} />
  </div>
);

type Shown = {
  client: Client;
  service: Service;
  /** Without a result when the owner goes back. */
  onEnd: (written?: Written) => void;
};

function Connect({ client, offer, service, onEnd }: Shown & { offer: Offer }) {
  const name = clientNames[client];
  return (
    <Consent
      title={offer.change === "add" ? `Connect ${name}` : `Update the entry in ${name}`}
      button="Write this entry"
      busy={`Writing. This can take some seconds if ${name} is running.`}
      write={() => service.changeClient(offer)}
      onEnd={onEnd}
    >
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
    </Consent>
  );
}

function Disconnect({ client, removal, service, onEnd }: Shown & { removal: Removal }) {
  const name = clientNames[client];
  return (
    <Consent
      title={`Disconnect ${name}`}
      button="Remove this entry"
      busy={`Removing. This can take some seconds if ${name} is running.`}
      write={() => service.changeClient(removal)}
      onEnd={onEnd}
    >
      <p>
        This entry is removed from the file <code>{removal.settings}</code>
      </p>
      <pre>{removal.entry}</pre>
      <p>
        Time limits and tool settings that you added to this entry go with it. Everything else in
        the file stays. {name} can no longer use YouKnow after you start it again. Your wallet, its
        keys and other agents stay as they are, and you can connect {name} again here.
      </p>
    </Consent>
  );
}

/** Shows one exact change. Nothing is written before the click on `button`. */
function Consent({
  title,
  button,
  busy,
  write,
  onEnd,
  children,
}: {
  title: string;
  button: string;
  busy: string;
  write: () => Promise<Written>;
  onEnd: Shown["onEnd"];
  children: ReactNode;
}) {
  const [isWriting, setIsWriting] = useState(false);
  return (
    <section>
      <h1>{title}</h1>
      {children}
      <button
        type="button"
        className="primary"
        disabled={isWriting}
        onClick={() => {
          setIsWriting(true);
          void write().then(onEnd);
        }}
      >
        {button}
      </button>
      {!isWriting && (
        <button type="button" className="second" onClick={() => onEnd()}>
          Go back
        </button>
      )}
      <p className="notice" role="status">
        {isWriting && busy}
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
