import type { McpServer } from "@modelcontextprotocol/server";
import type { ServiceLink } from "#/ipc/transport";
import { registerWalletTool } from "./register-tool";

export function registerGetWallet(server: McpServer, link: ServiceLink): void {
  registerWalletTool(server, link, "get_wallet", {
    text: {
      title: "See the connected wallet",
      description:
        "Shows the wallet that the owner connected on this computer: its state, public address and USDC balance on Base Sepolia, which is test money. Call it before a purchase. canBuy says whether the wallet is ready to buy, not whether the balance is enough for a certain forecast. balance and maxPrice are USDC base units: 1000000 is 1 USDC. A null balance means that it could not be read, not that it is zero. maxPrice is the limit of one purchase, not of a day. checks say what has been proven about the wallet, and it cannot buy until all three are true. markets are the contracts that may be paid. If the state is not ready, only the owner can continue: call setup_wallet once and tell them.",
    },
    hints: { readOnlyHint: true },
  });
}
