import { parseAbi } from "viem";

/**
 * Errors of the Pyth contract and of our price source. They come through the market unchanged and are not in its ABI, so
 * without them the log would show only a number.
 */
export const pythErrors = parseAbi([
  "error WrongFee(uint256 sent, uint256 required)",
  "error InsufficientFee()",
  "error InvalidUpdateData()",
  "error InvalidUpdateDataSource()",
  "error InvalidWormholeVaa()",
  "error PriceFeedNotFoundWithinRange()",
]);
