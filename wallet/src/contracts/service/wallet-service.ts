import type { Result } from "../public/errors";
import type { ToolInput, ToolOutput, WalletTool } from "../public/tools";
import type { BoundCaller } from "./profile";

/**
 * What the desktop service does for an agent. The profile comes from the bound connection, never from the arguments.
 * `buy_forecast` answers as soon as the operation is reserved, and the purchase goes on without the connection.
 * A signal that fires before `submitted` cancels. Later it changes nothing, and the journal keeps the operation.
 */
export type WalletService = {
  [Name in WalletTool]: (
    caller: BoundCaller,
    input: ToolInput<Name>,
    signal: AbortSignal,
  ) => Promise<Result<ToolOutput<Name>>>;
};
