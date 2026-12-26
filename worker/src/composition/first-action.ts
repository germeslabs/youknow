import type { ChooseActionFn } from "#/features/transactions/usecases/create-sender";

/** Asks in this order and takes the first action. So the order of the list is the priority within one wallet. */
export function firstAction(choices: ChooseActionFn[]): ChooseActionFn {
  return async (state) => {
    for (const choose of choices) {
      const action = await choose(state);
      if (action) return action;
    }
    return undefined;
  };
}
