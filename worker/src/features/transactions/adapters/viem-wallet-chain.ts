import {
  type Abi,
  BaseError,
  type Client,
  InsufficientFundsError,
  RpcRequestError,
  serializeTransaction,
  decodeErrorResult,
  type Hex,
  keccak256,
  type LocalAccount,
  parseAbi,
  parseTransaction,
  TransactionReceiptNotFoundError,
} from "viem";
import {
  estimateGas,
  estimateMaxPriorityFeePerGas,
  getBalance,
  getBlock,
  getTransactionCount,
  getTransactionReceipt,
  readContract,
  sendRawTransaction,
} from "viem/actions";
import type { Fees } from "../domain/fees";
import type { WalletChain } from "../ports/chain";

/** The same contract on every network built like Base. It knows the price of publishing data on Ethereum. */
const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
/** Too many requests: this is about the node, not about the call. */
const LIMIT_CODES = new Set([-32005, -32016, 429]);
const gasPriceOracleAbi = parseAbi(["function getL1Fee(bytes) view returns (uint256)"]);

export function createViemWalletChain(deps: {
  client: Client;
  chainId: number;
  account: LocalAccount;
  /** The errors of every contract that a call can reach, to give rejections a name. */
  errorAbi: Abi;
}): WalletChain {
  const { client, chainId, account, errorAbi } = deps;

  async function sign(transaction: {
    to: Hex;
    data: Hex;
    value: bigint;
    nonce: number;
    gas: bigint;
    fees: Fees;
  }) {
    const { fees, ...rest } = transaction;
    const signedBytes = await account.signTransaction({
      type: "eip1559",
      chainId,
      ...rest,
      ...fees,
    });
    return { signedBytes, hash: keccak256(signedBytes) };
  }

  return {
    address: account.address.toLowerCase() as Hex,

    latestBlock: () =>
      safely(async () => {
        const block = await getBlock(client, { blockTag: "latest" });
        return {
          number: block.number,
          timestampMs: Number(block.timestamp) * 1000,
          baseFee: block.baseFeePerGas ?? 0n,
        };
      }),

    // The chain is given only to skip a question to the node: viem reads fee overrides from it.
    priorityFee: () => safely(() => estimateMaxPriorityFeePerGas(client, { chain: null })),

    transactionCount: (at) =>
      safely(() =>
        getTransactionCount(client, {
          address: account.address,
          ...(at === "pending" ? { blockTag: at } : { blockNumber: at }),
        }),
      ),

    balance: (blockNumber) =>
      safely(() => getBalance(client, { address: account.address, blockNumber })),

    simulate: async (call, blockNumber) => {
      try {
        // The address and not the account: the node estimates, nothing is signed.
        return {
          gas: await estimateGas(client, { account: account.address, ...call, blockNumber }),
        };
      } catch (error) {
        if (!(error instanceof BaseError)) throw withoutCallData(error);
        if (error.walk((cause) => cause instanceof InsufficientFundsError))
          return { unfunded: true };
        const rejectedWith = rejection(error, errorAbi);
        if (rejectedWith) return { rejectedWith };
        // The node has answered: something is wrong with this call, and others may still work.
        const answer = error.walk((cause) => cause instanceof RpcRequestError);
        if (answer instanceof RpcRequestError && !LIMIT_CODES.has(answer.code)) {
          return { rejectedWith: withoutCallData(answer).message, byNode: true };
        }
        throw withoutCallData(error);
      }
    },

    sign,

    signAgain: async (signedBytes, chooseFees) => {
      const previous = parseTransaction(signedBytes);
      const { to, data = "0x", value = 0n, nonce = 0, gas } = previous;
      const { maxFeePerGas, maxPriorityFeePerGas = 0n } = previous;
      if (!to || gas === undefined || maxFeePerGas === undefined) {
        throw new Error("the stored transaction is not one of ours");
      }
      const fees = chooseFees({ maxFeePerGas, maxPriorityFeePerGas });
      return fees && sign({ to, data, value, nonce, gas, fees });
    },

    dataFee: ({ fees, ...transaction }) =>
      safely(() =>
        readContract(client, {
          address: GAS_PRICE_ORACLE,
          abi: gasPriceOracleAbi,
          functionName: "getL1Fee",
          args: [serializeTransaction({ type: "eip1559", chainId, ...transaction, ...fees })],
        }),
      ),

    broadcast: async (serializedTransaction) => {
      await safely(() => sendRawTransaction(client, { serializedTransaction }));
    },

    receipt: async (hash) => {
      try {
        const receipt = await getTransactionReceipt(client, { hash });
        return {
          succeeded: receipt.status === "success",
          blockNumber: receipt.blockNumber,
          logs: receipt.logs,
        };
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return undefined;
        throw withoutCallData(error);
      }
    },
  };
}

/** The name of the contract error, or nothing when a contract did not reject the call. */
function rejection(error: BaseError, abi: Abi): string | undefined {
  let name: string | undefined;
  let isRevert = false;
  error.walk((cause) => {
    const {
      code,
      data,
      message = "",
    } = cause as { code?: number; data?: unknown; message?: string };
    // Some nodes wrap the bytes in one more object.
    const bytes = typeof data === "object" && data ? (data as { data?: unknown }).data : data;
    if (typeof bytes === "string" && /^0x[0-9a-f]{8,}$/i.test(bytes)) {
      name ??= errorName(bytes as Hex, abi);
    }
    if (code === 3 || /execution reverted/i.test(message)) isRevert = true;
    return false;
  });
  return name ?? (isRevert ? "unnamed revert" : undefined);
}

function errorName(data: Hex, abi: Abi): string {
  try {
    const { errorName: name, args } = decodeErrorResult({ abi, data });
    return name === "Error" ? `Error: ${String(args?.[0])}` : name;
  } catch {
    return `unknown error ${data.slice(0, 10)}`;
  }
}

async function safely<Result>(request: () => Promise<Result>): Promise<Result> {
  try {
    return await request();
  } catch (error) {
    throw withoutCallData(error);
  }
}

/**
 * viem puts the whole request into the error text, and with it payment signatures and forecasts. Keep only its short
 * message and the node's answer, without long hexadecimal values, and drop the cause.
 */
function withoutCallData(error: unknown): Error {
  const text =
    error instanceof BaseError
      ? [error.name, error.shortMessage, error.details].filter(Boolean).join(": ")
      : String(error);
  return new Error(text.replace(/(0x)?[0-9a-f]{65,}/gi, "[bytes]").slice(0, 300));
}
