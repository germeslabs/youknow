import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { type AppError, isAppError } from "#/core/errors/app-error";
import { RETRY_AFTER_SECONDS } from "#/platform/http/error-response";
import { generateId } from "#/platform/runtime/generate-id";

type CheckRate = (headers: Headers, kind: "read" | "write") => void;

type Tool<Input extends z.ZodObject, Output extends z.ZodObject> = {
	name: string;
	title: string;
	description: string;
	/** Use `z.strictObject`, so that a misspelled argument is refused and not ignored. */
	input: Input;
	output: Output;
	/** False for a tool that can spend money: the client may ask its user first, and the rate limit is stricter. */
	isReadOnly: boolean;
	run: (
		input: z.output<Input>,
		headers: Headers,
	) => z.input<Output> | Promise<z.input<Output>>;
};

function errorResult(error: {
	code: string;
	message: string;
	retryAfterSeconds?: number;
}) {
	return {
		isError: true,
		content: [{ type: "text" as const, text: JSON.stringify({ error }) }],
	};
}

/** When it makes sense to repeat the same call. Nothing for a refusal that a repeat does not change. */
function retryAfter({ kind, code }: AppError): { retryAfterSeconds?: number } {
	if (kind === "too_many" || code === "payments.paused")
		return { retryAfterSeconds: RETRY_AFTER_SECONDS };
	return kind === "unavailable" ? { retryAfterSeconds: 5 } : {};
}

/**
 * The type and the places in the code, without the message: messages of failed contract calls
 * contain the arguments, and those can be a forecast or a signature. The stack repeats the message, and a line of it can
 * look like a place in the code, so the message is cut off first. If it is not found there, no place is logged.
 */
function describeFailure(error: unknown) {
	if (!(error instanceof Error)) return { type: typeof error };
	const stack = error.stack ?? "";
	const messageAt = stack.indexOf(error.message);
	const places = (
		messageAt < 0 ? "" : stack.slice(messageAt + error.message.length)
	)
		.split("\n")
		.filter((line) => /^\s+at /.test(line));
	return { type: error.name, places: places.slice(0, 8) };
}

/**
 * Every tool goes through here. An `AppError` reaches the agent with its code and message. Anything else is logged and
 * the agent gets only an id: without this, `mcp-handler` sends the text of any error to the client.
 * Arguments and results are never logged.
 */
export function registerTool<
	Input extends z.ZodObject,
	Output extends z.ZodObject,
>(server: McpServer, checkRate: CheckRate, tool: Tool<Input, Output>): void {
	const run = async (input: z.output<Input>, context: ServerContext) => {
		const startedAt = performance.now();
		const log = (outcome: string, details: object = {}) =>
			JSON.stringify({
				event: "mcp.tool",
				tool: tool.name,
				ms: Math.round(performance.now() - startedAt),
				outcome,
				...details,
			});
		try {
			const headers = context.http?.req?.headers ?? new Headers();
			checkRate(headers, tool.isReadOnly ? "read" : "write");
			const result = tool.output.parse(await tool.run(input, headers));
			console.info(log("ok"));
			return {
				structuredContent: result as Record<string, unknown>,
				// Some clients show the model only the text, some only the structured content.
				content: [{ type: "text" as const, text: JSON.stringify(result) }],
			};
		} catch (error) {
			if (isAppError(error)) {
				console.info(log("refused", { code: error.code }));
				return errorResult({
					code: error.code,
					message: error.message,
					...retryAfter(error),
				});
			}
			const errorId = generateId("err");
			console.error(log("failed", { errorId, ...describeFailure(error) }));
			return errorResult({
				code: "internal",
				message: `Something broke on our side. Try again. If it repeats, report the id ${errorId}.`,
			});
		}
	};

	server.registerTool(
		tool.name,
		{
			title: tool.title,
			description: tool.description,
			inputSchema: tool.input,
			outputSchema: tool.output,
			annotations: { readOnlyHint: tool.isReadOnly, openWorldHint: false },
		},
		// The SDK derives this type from the schema, which it cannot do for a schema that is still generic.
		run as never,
	);
}
