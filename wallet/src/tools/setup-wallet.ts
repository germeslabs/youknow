import type { McpServer } from "@modelcontextprotocol/server";
import type { ServiceLink } from "#/ipc/transport";
import { registerWalletTool } from "./register-tool";

export function registerSetupWallet(server: McpServer, link: ServiceLink): void {
  registerWalletTool(server, link, "setup_wallet", {
    text: {
      title: "Open the wallet window",
      description:
        "Opens the YouKnow Wallet window on this computer, where the owner connects a wallet. Takes no arguments and returns only the state: unconfigured means that the owner has not finished. Calling it again brings the same window to the front, so tell the user to continue there and do not call it in a loop. Never ask for a key or a key file in the chat. If the desktop app is not running, ask the user to open YouKnow Wallet and call this again.",
    },
    hints: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  });
}
