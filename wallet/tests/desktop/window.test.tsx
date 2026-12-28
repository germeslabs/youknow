// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../desktop/src/app";
import type { Service } from "../../desktop/src/service";
import { formatUsdc } from "../../desktop/src/view";
import { type View, viewSchema } from "../../src/contracts/public";
import views from "../../desktop/fixtures/views.json" with { type: "json" };

afterEach(cleanup);

type Name = keyof typeof views;
const read = (name: Name): View => viewSchema.parse(views[name]);

function fakeService(first: View | null, overrides: Partial<Service> = {}) {
  let listener: ((view: View | null) => void) | undefined;
  const service = {
    getView: vi.fn(async () => first),
    onView: vi.fn(async (next: (view: View | null) => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    }),
    act: vi.fn<Service["act"]>(async () => "started"),
    requestReview: vi.fn<Service["requestReview"]>(async () => "started"),
    findClients: vi.fn(async () => []),
    connectClient: vi.fn<Service["connectClient"]>(async () => "done"),
    quit: vi.fn(async () => {}),
    ...overrides,
  };
  return { service, send: (view: View | null) => act(() => listener?.(view)) };
}
async function show(name: Name | null, overrides?: Partial<Service>) {
  const fake = fakeService(name && read(name), overrides);
  await act(async () => void render(<App service={fake.service} />));
  return fake;
}
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("each state", () => {
  it.each([
    ["unconfigured", "Connect your Coinbase wallet"],
    ["importing", "Connecting your wallet"],
    ["choosing-address", "Connecting your wallet"],
    ["verifying-policy", "Connecting your wallet"],
    ["ready", "Your wallet is connected"],
    ["consent-pay", "Codex wants to buy a forecast"],
    ["consent-open", "Claude Code wants to read a forecast"],
    ["blocked", "Purchases are off"],
    ["blocked-damaged", "The stored keys are damaged"],
    ["disabled", "The wallet is disconnected"],
    ["delete-pending", "Not everything is deleted yet"],
    ["delete-pending-entry", "Not everything is deleted yet"],
    ["delete-pending-both", "Not everything is deleted yet"],
    ["blocked-no-wallet", "Purchases are off"],
  ] as const)("%s has its page", async (name, title) => {
    await show(name);
    expect(heading()).toBe(title);
    expect(screen.getByText("Simulated data. No wallet is connected.")).toBeTruthy();
  });

  it("says when it does not know which program asks", async () => {
    await show("unconfigured-asked-unknown");
    expect(screen.getByText("An unverified program asked to set up a wallet.")).toBeTruthy();
  });

  it("does not show an unknown balance as zero", async () => {
    await show("ready-no-balance");
    expect(screen.getByText("Not available")).toBeTruthy();
  });
});

describe("the page can only ask", () => {
  it("asks for the file picker of the system and sends no file", async () => {
    const { service } = await show("unconfigured");
    expect(document.querySelector("input")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Choose files…" })));
    expect(service.act).toHaveBeenCalledWith(read("unconfigured"), { kind: "import" });
    expect(screen.getByRole("status").textContent).toBe("Continue in the window of your system.");
  });

  it("lets the owner choose by the whole address", async () => {
    const { service } = await show("choosing-address");
    const [first, second] = read("choosing-address").accounts;
    expect(screen.getByText(first?.address ?? "")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("No name")));
    expect(service.act).toHaveBeenCalledWith(read("choosing-address"), {
      kind: "choose_address",
      address: second?.address,
    });
  });

  it("says why the last step did not work", async () => {
    await show("unconfigured-problem");
    expect(screen.getByRole("alert").textContent).toContain("credential store");
  });

  it("has no button that approves", async () => {
    const { service } = await show("consent-pay");
    expect(screen.getByText("0.05")).toBeTruthy();
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual(["Wallet", "Agents", "Settings", "Review and confirm…"]);
    await act(async () => fireEvent.click(screen.getByText("Review and confirm…")));
    expect(service.requestReview).toHaveBeenCalledWith(read("consent-pay"), "0a".repeat(16));
    expect(screen.getByRole("status").textContent).toBe("Continue in the window of your system.");
  });

  it.each([
    ["Disconnect…", "Disconnect the wallet", "disconnect"],
    ["Delete…", "Delete the keys", "delete"],
  ] as const)("asks once more after %s", async (button, confirm, kind) => {
    const { service } = await show("ready");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(service.act).not.toHaveBeenCalled();
    expect(screen.getByText(/already sent is not cancelled/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: confirm })));
    expect(service.act).toHaveBeenCalledWith(read("ready"), { kind });
  });

  it.each([
    ["Import again…", "Choose files…", "import"],
    ["Delete…", "Delete the keys", "delete"],
  ] as const)("offers a way out of damaged keys with %s", async (button, confirm, kind) => {
    const { service } = await show("blocked-damaged");
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(service.act).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: confirm })));
    expect(service.act).toHaveBeenCalledWith(read("blocked-damaged"), { kind });
  });

  it.each([
    ["ready-unresolved", /check it by hand/],
    ["ready-unknown-payments", /cannot be read/],
  ] as const)("shows open payments before a deletion: %s", async (name, text) => {
    await show(name);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete…" }));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("has nothing to disconnect or delete before there is a wallet", async () => {
    await show("unconfigured");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.queryByText("Disconnect or delete")).toBeNull();
  });

  it.each([
    ["disabled", "Connect again", "reconnect"],
    ["delete-pending", "Try again", "delete"],
  ] as const)("goes on from %s", async (name, button, kind) => {
    const { service } = await show(name);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: button })));
    expect(service.act).toHaveBeenCalledWith(read(name), { kind });
  });

  it.each([
    ["delete-pending", { keysLeft: true, entryLeft: false }],
    ["delete-pending-entry", { keysLeft: false, entryLeft: true }],
    ["delete-pending-both", { keysLeft: true, entryLeft: true }],
  ] as const)("says what a deletion has left: %s", async (name, { keysLeft, entryLeft }) => {
    const { send } = await show(name);
    const isShown = (text: RegExp) => screen.queryByText(text) !== null;
    expect(isShown(/keys can still be on this computer/)).toBe(keysLeft);
    expect(isShown(/The keys are deleted/)).toBe(!keysLeft);
    expect(isShown(/Delete it in the settings of that program/)).toBe(entryLeft);
    expect(isShown(/entries in Codex and Claude Code are removed/)).toBe(!entryLeft);

    // After a restart nobody knows, so nothing is called deleted.
    send({ ...read(name), remaining: null });
    expect(isShown(/are deleted|are removed/)).toBe(false);
  });

  it("does not offer to delete keys when no wallet is known, only the entries of the agents", async () => {
    const { service } = await show("blocked-no-wallet");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove from agents…" }));
    expect(screen.getByText(/it is not known whether keys/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Remove the entries" });
    await act(async () => fireEvent.click(confirm));
    expect(service.act).toHaveBeenCalledWith(read("blocked-no-wallet"), { kind: "delete" });
  });

  it("quits from the settings", async () => {
    const { service } = await show("unconfigured");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Settings" })));
    await act(async () => fireEvent.click(screen.getByText("Quit YouKnow Wallet")));
    expect(service.quit).toHaveBeenCalled();
  });
});

describe("news from the service", () => {
  it("does not replace an event with an older answer", async () => {
    let answer: ((view: View) => void) | undefined;
    const { send } = await show("ready", {
      getView: () => new Promise((resolve) => (answer = resolve)),
    });
    send(read("disabled"));
    await act(async () => answer?.(read("ready")));
    expect(heading()).toBe("The wallet is disconnected");
  });

  it("shows nothing old while the service is gone, and goes on after it", async () => {
    const { send } = await show("ready");
    send(null);
    expect(heading()).toBe("The wallet service does not answer");
    expect(document.body.textContent).not.toContain("24.75");
    send(read("ready"));
    expect(heading()).toBe("Your wallet is connected");
  });

  it("drops the request and its notice when the profile changes", async () => {
    const { send } = await show("consent-pay");
    await act(async () => fireEvent.click(screen.getByText("Review and confirm…")));
    send({ ...read("unconfigured"), generation: 2 });
    expect(heading()).toBe("Connect your Coinbase wallet");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("leaves the settings when a request arrives", async () => {
    const { send } = await show("ready");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Settings" })));
    send(read("consent-pay"));
    expect(heading()).toBe("Codex wants to buy a forecast");
  });

  it("says that the service does not answer", async () => {
    await show("ready", { getView: () => Promise.reject(new Error("MARKER-KEY-SECRET")) });
    expect(screen.getByRole("alert").textContent).toContain("started again by itself");
    expect(document.body.textContent).not.toContain("MARKER");
  });
});

it("refuses a view with a field that has no place on the page", () => {
  expect(viewSchema.safeParse({ ...views.ready, keyId: "MARKER-KEY-ID" }).success).toBe(false);
});

it.each([
  ["0", "0.00"],
  ["1", "0.000001"],
  ["50000", "0.05"],
  ["1230000", "1.23"],
  ["1234567890000", "1,234,567.89"],
])("writes %s base units as %s", (units, text) => {
  expect(formatUsdc(units)).toBe(text);
});
