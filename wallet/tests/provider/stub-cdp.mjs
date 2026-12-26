// Stands in for `dist/index.js` of the Coinbase CLI. Knows no network. Behaves as `scenario.json` next to it says.
/* oxlint-disable node/no-process-env -- the stub reports the environment it got */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const here = import.meta.dirname;
const scenario = JSON.parse(readFileSync(join(here, "scenario.json"), "utf8"));
const print = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const answer = (id, result) => print({ jsonrpc: "2.0", id, result });
const text = (value, isError = false) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
  isError,
});

process.stderr.write(`${process.env.CDP_KEY_SECRET} stderr must not get anywhere\n`);

/** The first thing that is wrong with how this process was started, or "clean". */
function inspectStart() {
  const expected = [
    "CDP_CONFIG_DIR",
    "CDP_ENV",
    "CDP_KEY_ID",
    "CDP_KEY_SECRET",
    "CDP_NO_HISTORY",
    "CDP_NO_UPDATE_CHECK",
    "CDP_URL",
    "HOME",
    ...(scenario.signs ? ["CDP_WALLET_SECRET"] : []),
  ];
  // The system adds the first one on macOS, and SystemRoot is ours on Windows.
  const allowed = [...expected, "__CF_USER_TEXT_ENCODING", "SystemRoot"];
  if (expected.some((name) => !process.env[name])) return "environment-incomplete";
  if (process.env.CDP_URL !== "https://api.cdp.coinbase.com/platform/v2")
    return "address-of-coinbase";
  const names = Object.keys(process.env);
  if (process.platform !== "win32" && names.some((name) => !allowed.includes(name)))
    return "environment-inherited";
  if (!scenario.signs && names.some((name) => /wallet/i.test(name))) return "wallet-secret";
  if (process.argv.slice(2).join(" ") !== "mcp") return "arguments";
  const refuses = (action) => {
    try {
      action();
      return false;
    } catch (error) {
      return error.code === "ERR_ACCESS_DENIED";
    }
  };
  if (!refuses(() => execFileSync(process.execPath, ["--version"]))) return "can-start-programs";
  if (!refuses(() => writeFileSync(join(here, "written"), ""))) return "can-write";
  if (!refuses(() => readFileSync(process.execPath))) return "can-read-other-files";
  if (homedir() !== process.env.CDP_CONFIG_DIR) return "home";
  return "clean";
}

/** @returns {boolean} whether the usual answer must not follow */
function misbehave(step, id) {
  const fault = scenario.faults?.[step];
  if (!fault) return false;
  if (fault.kind === "hang") return true;
  if (fault.kind === "exit") process.exit(fault.code);
  if (fault.kind === "raw") process.stdout.write(fault.text);
  if (fault.kind === "bytes") process.stdout.write(Buffer.from(fault.hex, "hex"));
  if (fault.kind === "flood") process.stdout.write("x".repeat(2_000_000));
  if (fault.kind === "result") answer(id, fault.result);
  if (fault.kind === "error") answer(id, text(fault.text, true));
  if (fault.kind === "wrong-id") answer(id + 1, {});
  if (fault.kind === "twice") {
    answer(id, fault.result);
    answer(id, fault.result);
  }
  return true;
}

function page(pages, token) {
  const index = token === undefined ? 0 : Number(token.slice(5));
  const isLast = index + 1 >= pages.length;
  return { index, next: isLast ? {} : { nextPageToken: `page-${index + 1}` } };
}

function callTool(name, input) {
  if (name === "cdp_evm_accounts_sign_typed_data" || name === "cdp_evm_accounts_sign_message") {
    if (!process.env.CDP_WALLET_SECRET) return text("HTTP 401: unauthorized — no secret", true);
    return text({ signature: scenario.signature, start: scenario.signs && inspectStart() });
  }
  if (scenario.probe)
    return text({ accounts: [{ address: scenario.probe, name: inspectStart() }] });
  if (name === "cdp_evm_accounts_list") {
    const { index, next } = page(scenario.accounts, input.pageToken);
    return text({ accounts: scenario.accounts[index], ...next });
  }
  if (name === "cdp_evm_accounts_get") {
    const account = scenario.accounts
      .flat()
      .find(({ address }) => address.toLowerCase() === input.address.toLowerCase());
    return account ? text(account) : text("HTTP 404: not_found — no such account", true);
  }
  if (name === "cdp_data_evm_token_balances") {
    if (input.network !== "base-sepolia") return text("HTTP 400: wrong network", true);
    const { index, next } = page(scenario.balances, input.pageToken);
    return text({ balances: scenario.balances[index], ...next });
  }
  if (name === "cdp_policy_engine_policies_list") {
    const pages = input.scope === "project" ? scenario.projectPolicies : [[]];
    const { index, next } = page(pages, input.pageToken);
    return text({ policies: pages[index], ...next });
  }
  if (name === "cdp_policy_engine_policies_get") {
    const policy = scenario.accountPolicies[input.policyId];
    return policy ? text(policy) : text("HTTP 404: not_found — no such policy", true);
  }
  return text(`Unknown tool: ${name}`, true);
}

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    if (misbehave(method === "tools/call" ? params.name : method, id)) return;
    if (method === "initialize")
      answer(id, {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "cdp", version: scenario.version ?? "2.0.182" },
        capabilities: { tools: {} },
      });
    if (method === "tools/list") answer(id, { tools: scenario.tools });
    if (method === "tools/call") {
      // Like the real CLI: it deletes its secrets from the environment and does not keep them for a second call.
      if (process.env.CDP_KEY_SECRET) answer(id, callTool(params.name, params.arguments));
      else answer(id, text("Environment error: API key secret could not be retrieved", true));
      delete process.env.CDP_KEY_SECRET;
      delete process.env.CDP_WALLET_SECRET;
    }
  })
  .on("close", () => process.exit(0));
