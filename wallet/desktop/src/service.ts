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

const placeSchema = z.strictObject({ server: z.string(), project: z.string().nullable() });
const problemSchema = z.strictObject({ reason: z.string(), places: z.array(placeSchema) });
const foundShape = {
  client: z.enum(["codex", "claude-code"]),
  /** Null when there is no entry that this app wrote. */
  removal: z.strictObject({ id: z.string(), settings: z.string(), entry: z.string() }).nullable(),
};
/** An agent client on this computer, with the change that would connect it or the reason why there is none. */
const foundSchema = z.union([
  z.strictObject({
    ...foundShape,
    offer: z.strictObject({
      id: z.string(),
      settings: z.string(),
      change: z.enum(["add", "update", "nothing"]),
      entry: z.string(),
      directWallets: z.array(placeSchema),
    }),
  }),
  z.strictObject({ ...foundShape, problem: problemSchema }),
]);
const writtenSchema = z.union([
  z.enum(["done", "stale"]),
  z.strictObject({ problem: problemSchema }),
]);
export type Place = z.infer<typeof placeSchema>;
export type RegistrationProblem = z.infer<typeof problemSchema>;
export type FoundClient = z.infer<typeof foundSchema>;
export type Offer = Extract<FoundClient, { offer: unknown }>["offer"];
export type Removal = NonNullable<FoundClient["removal"]>;
/** `failed`: nobody knows whether the change was written. */
export type Written = z.infer<typeof writtenSchema> | "failed";

/** All that this page can do. Nothing here takes a file, a text to sign or a consent. */
export type Service = {
  /** Null while the wallet service is not running. */
  getView: () => Promise<View | null>;
  /** Returns the function that stops listening. */
  onView: (listener: (view: View | null) => void) => Promise<() => void>;
  act: (view: View, action: Action) => Promise<Outcome>;
  requestReview: (view: View, requestId: string) => Promise<Outcome>;
  /** Writes nothing. The changes of an earlier call are void. Null when the app could not look. */
  findClients: () => Promise<FoundClient[] | null>;
  /** Writes the entry to the settings of its client, or takes it out. It can take some seconds. */
  changeClient: (change: Offer | Removal) => Promise<Written>;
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
  findClients: async () => {
    try {
      return z.array(foundSchema).parse(await invoke("find_clients"));
    } catch {
      return null;
    }
  },
  changeClient: async ({ id }) => {
    try {
      return writtenSchema.parse(await invoke("connect_client", { id }));
    } catch {
      return "failed";
    }
  },
  quit: async () => {
    await invoke("quit");
  },
};
