import { getBuiltinModule as load } from "node:process";
export const shell = load("child_process");
