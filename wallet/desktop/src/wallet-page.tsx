import type { ReactNode } from "react";
import type { ErrorCode, PendingRequest, ProfileState, View } from "#/contracts/public";
import { Act, continueThere, useNativeAction } from "./act";
import { AskTwice, deleteChoice, importChoice } from "./ask-twice";
import { Banknote } from "./banknote";
import { Icon } from "./icon";
import type { Service } from "./service";
import { formatUsdc, nameOf, shortAddress } from "./view";

type WalletProps = { view: View; service: Service; onAgents: () => void };

export function WalletPage({ view, service, onAgents }: WalletProps) {
  if (view.request) return <ConsentPreview view={view} request={view.request} service={service} />;
  switch (view.state) {
    case "unconfigured":
      return <Connect view={view} service={service} onAgents={onAgents} />;
    case "importing":
    case "verifying_policy":
      return <SetupProgress state={view.state} />;
    case "choosing_address":
      return <ChooseAddress view={view} service={service} />;
    case "ready":
      return (
        <section>
          <h1>Your wallet is connected</h1>
          <p>
            Agents that you connected on the page Agents can ask to buy a forecast. You confirm each
            purchase.
          </p>
          <Balance view={view} />
        </section>
      );
    case "blocked":
      return view.areKeysDamaged ? (
        <section>
          <h1>The stored keys are damaged</h1>
          <p>
            The wallet is off, and nothing can be signed with these keys. Import them again, or
            delete them. The record of your purchases stays.
          </p>
          <AskTwice
            view={view}
            service={service}
            choices={[importChoice, deleteChoice]}
            keep="Go back"
          />
        </section>
      ) : (
        <section>
          <h1>Purchases are off</h1>
          <p>
            YouKnow could not prove that your keys and spending rules are safe here. Agents can
            still read the market.
          </p>
          <Problem view={view} />
          <Balance view={view} />
          <Act view={view} service={service} action="reconnect">
            Check again
          </Act>
        </section>
      );
    case "disabled":
      return (
        <section>
          <h1>The wallet is disconnected</h1>
          <p>Agents cannot buy or open forecasts with it. They can still read the market.</p>
          <Act view={view} service={service} action="reconnect">
            Connect again
          </Act>
        </section>
      );
    case "delete_pending":
      return (
        <section>
          <h1>Not everything is deleted yet</h1>
          <p>
            {view.remaining === "client_entry"
              ? "The keys are deleted. The entry of YouKnow Wallet in Codex or Claude Code was changed by hand, so it stays. Delete it in the settings of that program, then try again."
              : "The wallet is off. Some of its data can still be in the credential store of this computer, so the deletion has to be repeated."}
          </p>
          <Act view={view} service={service} action="delete">
            Try again
          </Act>
        </section>
      );
  }
}

function Connect({ view, service, onAgents }: WalletProps) {
  // The native host refuses imports before the file picker. Only fixtures exercise the import UI.
  const canShowImport = view.isSimulated;
  return (
    <section className="connect">
      {view.setupAskedBy && (
        <p className="asked">{nameOf(view.setupAskedBy)} asked to set up a wallet.</p>
      )}
      <div className="wallet-ticket">
        <Banknote />
        <div className="ticket-copy">
          <strong>Wallet</strong>
          <span>{canShowImport ? "Not connected" : "Read only"}</span>
        </div>
      </div>
      {canShowImport ? (
        <ImportFiles view={view} service={service} />
      ) : (
        <>
          <h1>Explore the market</h1>
          <p>
            Connect Codex or Claude Code to read market rules, rounds and results. No keys needed.
          </p>
          <Problem view={view} />
        </>
      )}
      <button type="button" className={canShowImport ? "read-link" : "primary"} onClick={onAgents}>
        <Icon name="agents" />
        <span>
          Connect an agent{canShowImport && <small>Read the market without a wallet</small>}
        </span>
        <Icon name="arrow" />
      </button>
      {!canShowImport && (
        <div className="read-only">
          <Icon name="wallet" />
          <div>
            <strong>Coinbase wallet</strong>
            <p>Key import, signing and purchases are disabled in this version.</p>
          </div>
        </div>
      )}
    </section>
  );
}

function ImportFiles({ view, service }: Pick<WalletProps, "view" | "service">) {
  const { notice, run } = useNativeAction({ started: view.problem ? "" : continueThere });
  return (
    <>
      <h1>Connect your Coinbase wallet</h1>
      <p>Choose your key files from Coinbase Developer Platform. Never paste keys into a chat.</p>
      <Problem view={view} />
      <button
        type="button"
        className="primary"
        onClick={() => run(service.act(view, { kind: "import" }))}
      >
        <Icon name="folder" />
        Choose files…
      </button>
      {notice}
      <p className="quiet">This version works with test USDC on Base Sepolia only.</p>
    </>
  );
}

const steps = [
  ["importing", "Check the key files"],
  ["choosing_address", "Choose the address that pays"],
  ["verifying_policy", "Verify the spending rules"],
] as const satisfies readonly (readonly [ProfileState, string])[];
type Step = (typeof steps)[number][0];

const SetupProgress = ({ state }: { state: Step }) => (
  <section>
    <h1>Connecting your wallet</h1>
    <Steps state={state} />
  </section>
);

/** The full address, because names can be equal, and because the money goes from exactly this one. */
function ChooseAddress({ view, service }: { view: View; service: Service }) {
  const { notice, run } = useNativeAction();
  return (
    <section>
      <h1>Connecting your wallet</h1>
      <Steps state="choosing_address" />
      <Problem view={view} />
      <ul className="accounts">
        {view.accounts.map(({ address, name }) => (
          <li key={address}>
            <button
              type="button"
              onClick={() => run(service.act(view, { kind: "choose_address", address }))}
            >
              {name ?? "No name"}
              <code>{address}</code>
            </button>
          </li>
        ))}
      </ul>
      {view.problem && (
        <Act view={view} service={service} action="reconnect">
          Check again
        </Act>
      )}
      {notice}
    </section>
  );
}

const problems: Partial<Record<ErrorCode, string>> = {
  storage_unavailable: "The credential store of this computer cannot be used.",
  wallet_locked: "The credential store is locked. Unlock it and try again.",
  provider_unavailable: "Coinbase does not answer. Try again later.",
  policy_unverified: "The spending rules at Coinbase could not be verified.",
  policy_denied: "The spending rules at Coinbase allow too much or too little.",
  isolation_unverified: "It is not proven yet that agents cannot reach your keys.",
  invalid_request: "These are not the key files of Coinbase, or they are damaged.",
  not_found: "This Coinbase project has no account that could pay.",
};
const Problem = ({ view: { problem } }: { view: View }) =>
  problem && (
    <p className="problem" role="alert">
      {problems[problem] ?? "That did not work. Try again."}
    </p>
  );

function Steps({ state }: { state: Step }) {
  const current = steps.findIndex(([step]) => step === state);
  return (
    <ol className="steps">
      {steps.map(([step, text], index) => (
        <li
          key={step}
          className={index < current ? "done" : undefined}
          aria-current={index === current ? "step" : undefined}
        >
          {text}
          {index < current && <span className="hidden"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

function Balance({ view }: { view: View }) {
  return (
    <>
      <div className="note">
        <span className="label">Test USDC</span>
        <strong className="amount">
          {view.balance === null ? "Not available" : formatUsdc(view.balance)}
        </strong>
        {view.address && <code>{view.address}</code>}
      </div>
      <Facts>
        <Fact name="Most for one purchase">
          {view.maxPrice === null ? "Not set" : `${formatUsdc(view.maxPrice)} USDC`}
        </Fact>
        <Fact name="Address">{view.checks.address ? "Verified" : "Not verified"}</Fact>
        <Fact name="Spending rules">{view.checks.policy ? "Verified" : "Not verified"}</Fact>
        <Fact name="Test signature">{view.checks.signature ? "Verified" : "Not verified"}</Fact>
      </Facts>
    </>
  );
}

function ConsentPreview({
  view,
  request,
  service,
}: {
  view: View;
  request: PendingRequest;
  service: Service;
}) {
  const { notice, run } = useNativeAction({
    unavailable: "Confirming is not part of this version yet.",
    started: continueThere,
  });
  const isPayment = request.kind === "pay";
  return (
    <section>
      <h1>
        {nameOf(request.askedBy)} wants to {isPayment ? "buy a forecast" : "read a forecast"}
      </h1>
      <p>
        {isPayment
          ? "The payment leaves your wallet after you confirm it."
          : "This costs nothing. The forecast you bought becomes visible to the agent."}
      </p>
      {isPayment && (
        <div className="note">
          <span className="label">Price, test USDC</span>
          <strong className="amount">{formatUsdc(request.price)}</strong>
        </div>
      )}
      <Facts>
        <Fact name="Forecast">No. {request.entry.split("/")[2]}</Fact>
        <Fact name="Market">
          <code title={request.entry.split("/")[1]}>
            {shortAddress(request.entry.split("/")[1] ?? "")}
          </code>
        </Fact>
        {request.kind === "pay" && (
          <Fact name="Seller">
            <code title={request.seller}>{shortAddress(request.seller)}</code>
          </Fact>
        )}
        <Fact name="Confirm before">
          {new Date(request.deadline * 1000).toLocaleTimeString("en-GB")}
        </Fact>
      </Facts>
      <button
        type="button"
        className="primary"
        onClick={() => run(service.requestReview(view, request.requestId))}
      >
        Review and confirm…
      </button>
      {notice}
      <p className="quiet">
        Your computer will ask you to confirm. This window alone cannot approve anything. If you do
        nothing, the request expires.
      </p>
    </section>
  );
}

/** A button only asks. What happens then comes back as a new view. */
export const Facts = ({ children }: { children: ReactNode }) => (
  <dl className="facts">{children}</dl>
);
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
