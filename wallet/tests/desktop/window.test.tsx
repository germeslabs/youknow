// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../desktop/src/app";
import type { Service } from "../../desktop/src/service";
import { formatUsdc, newerView, type View, viewSchema } from "../../desktop/src/view";
import views from "../../desktop/fixtures/views.json" with { type: "json" };

afterEach(cleanup);

type Name = keyof typeof views;
const read = (name: Name): View => viewSchema.parse(views[name]);

function fakeService(first: View, overrides: Partial<Service> = {}) {
  let listener: ((view: View) => void) | undefined;
  const service = {
    getView: vi.fn(async () => first),
    onView: vi.fn(async (next: (view: View) => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    }),
    requestImport: vi.fn<Service["requestImport"]>(async () => "unavailable"),
    requestReview: vi.fn<Service["requestReview"]>(async () => "started"),
    quit: vi.fn(async () => {}),
    ...overrides,
  };
  return { service, send: (view: View) => act(() => listener?.(view)) };
}
async function show(name: Name, overrides?: Partial<Service>) {
  const fake = fakeService(read(name), overrides);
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
    ["disabled", "The wallet is disconnected"],
    ["delete-pending", "Not everything is deleted yet"],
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
    expect(service.requestImport).toHaveBeenCalledWith(read("unconfigured"));
    expect(screen.getByRole("status").textContent).toContain("not part of this version yet");
  });

  it("has no button that approves", async () => {
    const { service } = await show("consent-pay");
    expect(screen.getByText("0.05")).toBeTruthy();
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual(["Wallet", "Settings", "Review and confirm…"]);
    await act(async () => fireEvent.click(screen.getByText("Review and confirm…")));
    expect(service.requestReview).toHaveBeenCalledWith(read("consent-pay"), "0a".repeat(16));
    expect(screen.getByRole("status").textContent).toBe("Continue in the window of your system.");
  });

  it("quits from the settings", async () => {
    const { service } = await show("unconfigured");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Settings" })));
    await act(async () => fireEvent.click(screen.getByText("Quit YouKnow Wallet")));
    expect(service.quit).toHaveBeenCalled();
  });
});

describe("news from the service", () => {
  it("ignores an older view that arrives late", async () => {
    const { send } = await show("ready");
    send({ ...read("disabled"), revision: 5 });
    expect(heading()).toBe("The wallet is disconnected");
    send({ ...read("ready"), revision: 4 });
    expect(heading()).toBe("The wallet is disconnected");
    expect(newerView(undefined, read("ready"))).toEqual(read("ready"));
  });

  it("drops the request and its notice when the profile changes", async () => {
    const { send } = await show("consent-pay");
    await act(async () => fireEvent.click(screen.getByText("Review and confirm…")));
    send({ ...read("unconfigured"), revision: 2, generation: 2 });
    expect(heading()).toBe("Connect your Coinbase wallet");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("leaves the settings when a request arrives", async () => {
    const { send } = await show("ready");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Settings" })));
    send({ ...read("consent-pay"), revision: 2 });
    expect(heading()).toBe("Codex wants to buy a forecast");
  });

  it("says that the service does not answer", async () => {
    await show("ready", { getView: () => Promise.reject(new Error("MARKER-KEY-SECRET")) });
    expect(screen.getByRole("alert").textContent).toContain("Nothing was signed or paid");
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
