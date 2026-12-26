import { isAppError } from "#/core/errors/app-error";

/** What a Server Action returns to the component that called it. Must stay serializable. */
export type ActionResult =
	{ ok: true } | { ok: false; code: string; message: string };

/**
 * Turns expected failures into a result the UI can show. Anything else is rethrown, so Next logs
 * it, hides its details from the browser and renders `error.tsx`.
 */
export async function toActionResult(
	work: () => Promise<unknown>,
): Promise<ActionResult> {
	try {
		await work();
		return { ok: true };
	} catch (error) {
		if (!isAppError(error)) throw error;
		return { ok: false, code: error.code, message: error.message };
	}
}
