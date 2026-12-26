import process from "node:process";
import type { Connection } from "#/ipc";
import { absentParts } from "./absent-parts";
import { startService } from "./service";

/**
 * The wallet service. The native host starts it and speaks with it over stdin and stdout, see `src/ipc/host`. Nothing else
 * may write to stdout. When the host is gone, stdin ends and so does this process.
 */
const host: Connection = {
  send: (bytes) => void process.stdout.write(bytes),
  onData: (listener) => void process.stdin.on("data", listener),
  onClose: (listener) => {
    process.stdin.once("close", listener);
    // A write to a host that is gone. Without a listener it would be thrown.
    process.stdout.once("error", listener);
  },
  close: () => void process.stdin.destroy(),
};

startService(host, absentParts, () => process.exit());
