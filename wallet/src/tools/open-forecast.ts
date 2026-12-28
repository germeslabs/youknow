import type { McpServer } from "@modelcontextprotocol/server";
import type { ServiceLink } from "#/ipc/transport";
import { registerWalletTool } from "./register-tool";

export function registerOpenForecast(server: McpServer, link: ServiceLink): void {
  registerWalletTool(server, link, "open_forecast", {
    text: {
      title: "Open a bought forecast",
      description:
        "Opens a forecast that this wallet has bought. Free. Pass entry as get_round returns it. wait: call again with the same entry after retryAfterSeconds. If opensAt is in the future, the round has not started. If it is in the past, the owner has to agree in the YouKnow Wallet window that you may see the forecast: tell the user. open: the forecast, proven by the blockchain. probability is in basis points, that the price ends higher than it started, or, when the benchmark of the round in get_round is not USD, does better than the benchmark. isUnsure means no firm opinion. It is the opinion of a seller, not a promise.",
    },
    hints: { readOnlyHint: true },
  });
}
