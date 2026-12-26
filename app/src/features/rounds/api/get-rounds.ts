import { feeds, type RoundPhase } from "@youknow/shared";
import { z } from "zod";
import { toErrorResponse } from "#/platform/http/error-response";
import {
	addressSchema,
	chainIdSchema,
	idSchema,
	parseInput,
} from "#/platform/http/parse";
import type { CheckRate } from "#/platform/http/rate-limit";
import type { Entry, Position, Round } from "../domain/round";

type Paged = { nextCursor: Position | null; asOf: number | null };
type Hex = `0x${string}`;

export type RoundsDeps = {
	checkRate: CheckRate;
	listRounds: (filter: {
		phases?: readonly RoundPhase[] | undefined;
		symbol?: string | undefined;
		cursor?: Position | undefined;
	}) => Promise<{ items: Round[] } & Paged>;
	readRound: (
		id: { chainId: number; market: Hex; roundId: bigint },
		cursor?: Position,
	) => Promise<Round & { entries: Entry[] } & Paged>;
	readEntry: (id: {
		chainId: number;
		market: Hex;
		entryId: bigint;
	}) => Promise<Entry & { asOf: number | null }>;
};

const phases = [
	"open",
	"live",
	"awaiting",
	"reveal",
	"closed",
	"voided",
] as const satisfies readonly RoundPhase[];

const cursorSchema = z
	.string()
	.regex(/^\d{1,15}-\d{1,9}$/)
	.transform((value): Position => {
		const [block, logIndex] = value.split("-").map(Number);
		return { block: block ?? 0, logIndex: logIndex ?? 0 };
	})
	.optional();
const listQuery = z.object({
	phase: z
		.string()
		.transform((value) => value.split(","))
		.pipe(z.array(z.enum(phases)))
		.optional(),
	asset: z.enum(feeds.map(({ symbol }) => symbol)).optional(),
	cursor: cursorSchema,
});
const roundQuery = z.object({ cursor: cursorSchema });
const market = { chainId: chainIdSchema, market: addressSchema };
const roundParams = z.object({ ...market, roundId: idSchema });
const entryParams = z.object({ ...market, entryId: idSchema });

export function getRounds(
	{ checkRate, listRounds }: RoundsDeps,
	request: Request,
): Promise<Response> {
	return answer(checkRate, request, async () => {
		const query = parseInput(listQuery, queryOf(request));
		return withCursor(
			await listRounds({
				phases: query.phase,
				symbol: query.asset,
				cursor: query.cursor,
			}),
		);
	});
}

export function getRound(
	{ checkRate, readRound }: RoundsDeps,
	request: Request,
	params: Promise<unknown>,
): Promise<Response> {
	return answer(checkRate, request, async () => {
		const id = parseInput(roundParams, await params);
		const { cursor } = parseInput(roundQuery, queryOf(request));
		return withCursor(await readRound(id, cursor));
	});
}

export function getEntry(
	{ checkRate, readEntry }: RoundsDeps,
	request: Request,
	params: Promise<unknown>,
): Promise<Response> {
	return answer(checkRate, request, async () =>
		readEntry(parseInput(entryParams, await params)),
	);
}

async function answer(
	checkRate: CheckRate,
	request: Request,
	read: () => Promise<unknown>,
): Promise<Response> {
	try {
		checkRate(request.headers, "read");
		return Response.json(await read(), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return toErrorResponse(error);
	}
}

function queryOf(request: Request): Record<string, string> {
	return Object.fromEntries(new URL(request.url).searchParams);
}

function withCursor<Page extends Paged>(page: Page) {
	const { nextCursor } = page;
	return {
		...page,
		nextCursor: nextCursor && `${nextCursor.block}-${nextCursor.logIndex}`,
	};
}
