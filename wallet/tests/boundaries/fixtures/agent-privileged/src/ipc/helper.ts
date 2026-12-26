import { spawn } from "node:child_process";
import { sign } from "../security/signer";

export const helper = () => [spawn, sign];
