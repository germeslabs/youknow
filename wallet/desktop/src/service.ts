import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import { type View, viewSchema } from "./view";

const outcomeSchema = z.enum(["started", "unavailable", "stale"]);
/** `failed` is ours: the service did not answer, or not in the agreed form. */
export type Outcome = z.infer<typeof outcomeSchema> | "failed";

/** All that this page can do. Nothing here takes a file, a text to sign or a consent. */
export type Service = {
  getView: () => Promise<View>;
  /** Returns the function that stops listening. */
  onView: (listener: (view: View) => void) => Promise<() => void>;
  requestImport: (view: View) => Promise<Outcome>;
  requestReview: (view: View, requestId: string) => Promise<Outcome>;
  quit: () => Promise<void>;
};

const ask = async (command: string, input: Record<string, unknown>): Promise<Outcome> => {
  try {
    return outcomeSchema.parse(await invoke(command, input));
  } catch {
    return "failed";
  }
};

export const tauriService: Service = {
  getView: async () => viewSchema.parse(await invoke("get_view")),
  onView: (listener) =>
    listen("view", ({ payload }) => {
      const view = viewSchema.safeParse(payload);
      if (view.success) listener(view.data);
    }),
  requestImport: ({ generation }) => ask("request_import", { generation }),
  requestReview: ({ generation }, requestId) => ask("request_review", { generation, requestId }),
  quit: async () => {
    await invoke("quit");
  },
};
