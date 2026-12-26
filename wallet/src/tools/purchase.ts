import type { McpServer } from "@modelcontextprotocol/server";
import type { ServiceLink } from "#/ipc/transport";
import { registerWalletTool } from "./register-tool";

/** The agent names an entry and a limit. Orders, signatures and texts to sign never pass through this process. */
export function registerPurchase(server: McpServer, link: ServiceLink): void {
  registerWalletTool(server, link, "buy_forecast", {
    text: {
      title: "Buy one forecast",
      description:
        "Buys one copy of a forecast with test USDC from the wallet connected in YouKnow Wallet. Call get_rules and get_round first. entry is the whole reference from get_round, and maxPrice is the most that may be paid, in USDC base units: 50000 is 0.05 USDC. It returns an operationId at once, before anything is paid. Then the owner has to agree in a window on this computer: tell the user, and ask get_purchase_status for the result. Calling it again for the same entry returns the same operation and does not pay twice.",
    },
    hints: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  });
  registerWalletTool(server, link, "get_purchase_status", {
    text: {
      title: "Read the state of a purchase",
      description:
        "Shows what became of a buy_forecast, by its operationId. verified: bought, and the forecast can be opened from opensAt on. awaiting_consent: the owner has not answered yet. submitted, queued, sent and pending_verification: the result is not known yet, ask again in some seconds and do not pay again. refused and cancelled: nothing was bought, reason says why. not_charged: the money was not taken or came back. conflict: money moved without the expected purchase, so give the user txHash and stop.",
    },
    hints: { readOnlyHint: true, idempotentHint: true },
  });
}
