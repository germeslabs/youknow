export type AppErrorKind =
	| "validation"
	| "unauthorized"
	| "payment_required"
	| "forbidden"
	| "not_found"
	| "conflict"
	| "wrong_type"
	| "too_many"
	| "unavailable";

const appErrorBrand = Symbol.for("youknow.AppError");

/**
 * An expected failure whose message is safe to show to the caller. `kind` picks the HTTP status;
 * `code` is the stable reason clients branch on (e.g. `rounds.already_closed`).
 */
export type AppError = Error & {
	kind: AppErrorKind;
	code: string;
	[appErrorBrand]: true;
};

function createAppError(
	kind: AppErrorKind,
	message: string,
	code: string = kind,
): AppError {
	return Object.assign(new Error(message), {
		name: "AppError",
		kind,
		code,
		[appErrorBrand]: true as const,
	});
}

export function isAppError(error: unknown): error is AppError {
	return error instanceof Error && appErrorBrand in error;
}

export function validation(message: string, code?: string): AppError {
	return createAppError("validation", message, code);
}

/** The caller has not proved who they are. */
export function unauthorized(message: string, code?: string): AppError {
	return createAppError("unauthorized", message, code);
}

/** A payment is missing or cannot be used. Nothing was taken. */
export function paymentRequired(message: string, code?: string): AppError {
	return createAppError("payment_required", message, code);
}

export function forbidden(message: string, code?: string): AppError {
	return createAppError("forbidden", message, code);
}

export function notFound(message: string, code?: string): AppError {
	return createAppError("not_found", message, code);
}

export function conflict(message: string, code?: string): AppError {
	return createAppError("conflict", message, code);
}

/** The body is not in a format we read. */
export function wrongType(message: string, code?: string): AppError {
	return createAppError("wrong_type", message, code);
}

export function tooMany(message: string, code?: string): AppError {
	return createAppError("too_many", message, code);
}

/** Something we depend on does not answer. The caller may repeat the same request later. */
export function unavailable(message: string, code?: string): AppError {
	return createAppError("unavailable", message, code);
}
