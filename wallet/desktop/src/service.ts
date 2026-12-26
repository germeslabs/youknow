import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import { type View, viewSchema } from "#/contracts/public";

const outcomeSchema = z.enum(["started", "unavailable", "stale"]);
/** `failed` is ours: the host did not answer, or not in the agreed form. */
export type Outcome = z.infer<typeof outcomeSchema> | "failed";

/** The buttons for which the wallet service has something to do. */
export type Action =
  | { kind: "import" | "reconnect" | "disconnect" | "delete" }
  | { kind: "choose_address"; address: string };

/** All that this page can do. Nothing here takes a file, a text to sign or a consent. */
export type Service = {
  /** Null while the wallet service is not running. */
  getView: () => Promise<View | null>;
  /** Returns the function that stops listening. */
  onView: (listener: (view: View | null) => void) => Promise<() => void>;
  act: (view: View, action: Action) => Promise<Outcome>;
  requestReview: (view: View, requestId: string) => Promise<Outcome>;
  quit: () => Promise<void>;
};

const shownSchema = viewSchema.nullable();

const ask = async (command: string, input: Record<string, unknown>): Promise<Outcome> => {
  try {
    return outcomeSchema.parse(await invoke(command, input));
  } catch {
    return "failed";
  }
};

export const tauriService: Service = {
  getView: async () => shownSchema.parse(await invoke("get_view")),
  onView: (listener) =>
    listen("view", ({ payload }) => {
      const view = shownSchema.safeParse(payload);
      if (view.success) listener(view.data);
    }),
  act: ({ generation }, action) => ask("act", { generation, action }),
  requestReview: ({ generation }, requestId) => ask("request_review", { generation, requestId }),
  quit: async () => {
    await invoke("quit");
  },
};
