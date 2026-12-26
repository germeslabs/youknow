import { helper } from "../ipc/helper";
export * from "#/tools/reexport";

export const load = () => import("#/market/service/client");
export const computed = (name: string) => import(name);
helper();
