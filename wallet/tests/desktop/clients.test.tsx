// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentsPage } from "../../desktop/src/agents-page";
import {
  type FoundClient,
  type Offer,
  type Removal,
  type Service,
  tauriService,
  type Written,
} from "../../desktop/src/service";

const invoke = vi.hoisted(() => vi.fn<(command: string, input?: unknown) => Promise<unknown>>());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

beforeEach(() => void invoke.mockReset());
afterEach(cleanup);

const offer = {
  id: "0a".repeat(16),
  settings: "/home/a/.codex/config.toml",
  change: "add",
  entry: '[mcp_servers.youknow]\ncommand = "/opt/youknow/agent"',
  directWallets: [],
} satisfies Offer;
const removal = {
  id: "0b".repeat(16),
  settings: "/home/a/.codex/config.toml",
  entry: '[mcp_servers.youknow]\ncommand = "/opt/youknow/agent"',
} satisfies Removal;
const codex = (changes: Partial<Offer> = {}): FoundClient => ({
  client: "codex",
  offer: { ...offer, ...changes },
  removal: null,
});
const connected: FoundClient = { ...codex({ change: "nothing" }), removal };
const taken: FoundClient = {
  client: "claude-code",
  problem: {
    reason: "the name is taken",
    places: [{ server: "youknow", project: "/home/a/shop" }],
  },
  removal: null,
};

async function show(...answers: (FoundClient[] | null)[]) {
  const findClients = vi.fn<Service["findClients"]>();
  for (const answer of answers) findClients.mockResolvedValueOnce(answer);
  const changeClient = vi.fn<Service["changeClient"]>(async () => "done");
  const service = { ...tauriService, findClients, changeClient };
  await act(async () => void render(<AgentsPage service={service} />));
  return service;
}
const click = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const part = (name: string) => within(screen.getByRole("region", { name }));

it("shows the exact change, and writes it only after a second click", async () => {
  const service = await show([codex()], [codex({ change: "nothing" })]);
  expect(part("Claude Code").getByText("Not found on this computer.")).toBeTruthy();
  await click("Connect Codex…");
  expect(document.querySelector("pre")?.textContent).toBe(offer.entry);
  expect(screen.getByText(offer.settings)).toBeTruthy();
  expect(service.changeClient).not.toHaveBeenCalled();

  await click("Write this entry");
  expect(service.changeClient).toHaveBeenCalledExactlyOnceWith(offer);
  expect(part("Codex").getByRole("status").textContent).toContain("Start Codex again");
  expect(part("Codex").getByText("Connected.")).toBeTruthy();
});

it("writes nothing when the owner goes back", async () => {
  const service = await show([codex()]);
  await click("Connect Codex…");
  await click("Go back");
  expect(screen.getByRole("button", { name: "Connect Codex…" })).toBeTruthy();
  expect(service.changeClient).not.toHaveBeenCalled();
});

it("says that it is writing and takes no second click", async () => {
  const service = await show([codex()], [codex()]);
  let answer: ((written: Written) => void) | undefined;
  service.changeClient.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await click("Connect Codex…");
  await click("Write this entry");
  await click("Write this entry");
  expect(screen.getByRole("status").textContent).toContain("Writing.");
  expect(service.changeClient).toHaveBeenCalledOnce();
  await act(async () => answer?.("failed"));
  expect(part("Codex").getByRole("status").textContent).toContain("may or may not be written");
});

it("says what is in the way, and why a change failed", async () => {
  const service = await show([codex(), taken], [codex(), taken]);
  expect(part("Claude Code").getByRole("alert").textContent).toContain("the name is taken");
  expect(part("Claude Code").getByText("/home/a/shop")).toBeTruthy();
  expect(part("Claude Code").queryByRole("button")).toBeNull();

  service.changeClient.mockResolvedValue({ problem: { reason: "it is busy", places: [] } });
  await click("Connect Codex…");
  await click("Write this entry");
  expect(part("Codex").getByRole("alert").textContent).toContain("it is busy");
  expect(part("Codex").getByRole("button", { name: "Connect Codex…" })).toBeTruthy();
});

it("shows what it removes, and removes it only after a second click", async () => {
  const service = await show([connected], [connected], [codex()]);
  await click("Disconnect Codex…");
  expect(document.querySelector("pre")?.textContent).toBe(removal.entry);
  expect(screen.getByText(removal.settings)).toBeTruthy();
  await click("Go back");
  expect(service.changeClient).not.toHaveBeenCalled();

  await click("Disconnect Codex…");
  await click("Remove this entry");
  expect(service.changeClient).toHaveBeenCalledExactlyOnceWith(removal);
  expect(part("Codex").getByRole("status").textContent).toContain("The entry is removed");
});

it("disconnects a client that it cannot connect any more, and says why a removal failed", async () => {
  const found: FoundClient = { ...taken, removal };
  const service = await show([codex(), found], [codex(), found]);
  expect(part("Codex").queryByRole("button", { name: "Disconnect Codex…" })).toBeNull();
  service.changeClient.mockResolvedValue({ problem: { reason: "it is busy", places: [] } });
  await click("Disconnect Claude Code…");
  await click("Remove this entry");
  expect(part("Claude Code").getByRole("alert").textContent).toContain(
    "could not be disconnected: it is busy",
  );
});

it.each(["add", "nothing"] as const)(
  "warns about direct access to a Coinbase wallet, change %s",
  async (change) => {
    await show([codex({ change, directWallets: [{ server: "cdp", project: null }] })]);
    if (change === "add") await click("Connect Codex…");
    expect(screen.getByText("cdp")).toBeTruthy();
    expect(screen.getByText(/neither sees nor limits/)).toBeTruthy();
  },
);

it("does not say that a client is absent when it could not look", async () => {
  await show(null, [codex()]);
  expect(screen.getByRole("alert").textContent).toContain("could not look");
  expect(screen.queryByText(/Not found/)).toBeNull();
  await click("Look again");
  expect(screen.getByRole("button", { name: "Connect Codex…" })).toBeTruthy();
});

it("reads the answers of the app, and sends only the id of the change", async () => {
  // The answer that the tests of `desktop/src-tauri/src/clients.rs` expect.
  const answer = [codex(), { ...taken, removal }];
  invoke.mockResolvedValueOnce(answer);
  expect(await tauriService.findClients()).toEqual(answer);
  invoke.mockResolvedValueOnce([{ ...codex(), offer: { ...offer, file: "MARKER" } }]);
  expect(await tauriService.findClients()).toBeNull();

  for (const written of ["done", "stale", { problem: { reason: "it is busy", places: [] } }]) {
    invoke.mockResolvedValueOnce(written);
    expect(await tauriService.changeClient(offer)).toEqual(written);
  }
  expect(invoke).toHaveBeenLastCalledWith("connect_client", { id: offer.id });
  invoke.mockResolvedValueOnce("done");
  expect(await tauriService.changeClient(removal)).toBe("done");
  expect(invoke).toHaveBeenLastCalledWith("connect_client", { id: removal.id });
  invoke.mockRejectedValueOnce("internal");
  expect(await tauriService.changeClient(offer)).toBe("failed");
});
