import { type AppErrorKind, isAppError } from "#/core/errors/app-error";

/** The rate limit counts by the minute. */
export const RETRY_AFTER_SECONDS = 60;

const statusByKind: Record<AppErrorKind, number> = {
	validation: 400,
	unauthorized: 401,
	payment_required: 402,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
	wrong_type: 415,
	too_many: 429,
	unavailable: 503,
};

/** Expected failures keep their code and message; everything else becomes an opaque 500. */
export function toErrorResponse(error: unknown): Response {
	if (isAppError(error)) {
		return Response.json(
			{ error: { code: error.code, message: error.message } },
			{
				status: statusByKind[error.kind],
				headers:
					error.code === "requests.too_many"
						? { "Retry-After": String(RETRY_AFTER_SECONDS) }
						: {},
			},
		);
	}
	console.error("Unhandled API error", error);
	return Response.json(
		{ error: { code: "internal", message: "Internal server error" } },
		{ status: 500 },
	);
}
