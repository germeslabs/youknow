import { spawn } from "node:child_process";
import { server } from "#/server/main";

export const service = [spawn, server];
