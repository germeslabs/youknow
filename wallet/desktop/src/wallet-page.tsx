import { type ReactNode, useState } from "react";
import type { ProfileState } from "#/contracts/public";
import type { Outcome, Service } from "./service";
import { formatUsdc, nameOf, type PendingRequest, shortAddress, type View } from "./view";

export function WalletPage({ view, service }: { view: View; service: Service }) {
  if (view.request) return <ConsentPreview view={view} request={view.request} service={service} />;
  switch (view.state) {
    case "unconfigured":
      return <Connect view={view} service={service} />;
    case "importing":
    case "choosing_address":
    case "verifying_policy":
      return <SetupProgress state={view.state} />;
    case "ready":
      return (
        <section>
          <h1>Your wallet is connected</h1>
          <p>Agents on this computer can ask to buy a forecast. You confirm each purchase.</p>
          <Balance view={view} />
        </section>
      );
    case "blocked":
      return (
        <section>
          <h1>Purchases are off</h1>
          <p>
            YouKnow could not prove that your keys and spending rules are safe here. Agents can
            still read the market.
          </p>
          <Balance view={view} />
        </section>
      );
    case "disabled":
      return (
        <section>
          <h1>The wallet is disconnected</h1>
          <p>Agents cannot buy or open forecasts with it. They can still read the market.</p>
        </section>
      );
    case "delete_pending":
      return (
        <section>
          <h1>Not everything is deleted yet</h1>
          <p>
            The wallet is off. Some of its data is still in the credential store of this computer,
            so the removal has to be repeated.
          </p>
        </section>
      );
  }
}

function Connect({ view, service }: { view: View; service: Service }) {
  const { notice, run } = useNativeAction("Choosing key files is not part of this version yet.");
  return (
    <section>
      {view.setupAskedBy && (
        <p className="asked">{nameOf(view.setupAskedBy)} asked to set up a wallet.</p>
      )}
      <h1>Connect your Coinbase wallet</h1>
      <p>
        Choose the key files that you downloaded from Coinbase Developer Platform. They go to the
        credential store of this computer, and your agent never sees them.
      </p>
      <button type="button" className="primary" onClick={() => run(service.requestImport(view))}>
        Choose files…
      </button>
      {notice}
      <p className="quiet">This version works with test USDC on Base Sepolia only.</p>
    </section>
  );
}

const steps = [
  ["importing", "Check the key files"],
  ["choosing_address", "Choose the address that pays"],
  ["verifying_policy", "Verify the spending rules"],
] as const satisfies readonly (readonly [ProfileState, string])[];

function SetupProgress({ state }: { state: (typeof steps)[number][0] }) {
  const current = steps.findIndex(([step]) => step === state);
  return (
    <section>
      <h1>Connecting your wallet</h1>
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
    </section>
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
  const { notice, run } = useNativeAction("Confirming is not part of this version yet.");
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

/** A button only asks for a window of the system. What happens there comes back as a new view. */
function useNativeAction(unavailable: string) {
  const [outcome, setOutcome] = useState<Outcome>();
  const texts: Record<Outcome, string> = {
    started: "Continue in the window of your system.",
    unavailable,
    stale: "This has changed in the meantime. Look at the page again.",
    failed: "The wallet service does not answer. Nothing was signed or paid.",
  };
  return {
    run: (action: Promise<Outcome>) => void action.then(setOutcome),
    notice: (
      <p className="notice" role="status">
        {outcome && texts[outcome]}
      </p>
    ),
  };
}

export const Facts = ({ children }: { children: ReactNode }) => (
  <dl className="facts">{children}</dl>
);
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
