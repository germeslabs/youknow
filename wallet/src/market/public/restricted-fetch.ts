import { MARKET_URL, refuse, type WireError } from "#/contracts/public";

/** A page has at most 50 items and is sent twice, as text and as an object. */
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;

export type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

/** Retry-After in seconds. The market does not use the form with a date. */
function readRetryAfter({ headers }: Response): number | undefined {
  const value = headers.get("retry-after") ?? "";
  return /^[1-9]\d{0,4}$/.test(value) ? Math.min(Number(value), 86_400) : undefined;
}

async function readBody(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    // Leaving the loop cancels the rest of the body.
    if (size > MAX_ANSWER_BYTES) throw new Error("The answer is too large");
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * All that the MCP client may do on the network: POST to the market, without redirects, with a limited answer. The
 * answer is read to its end here, so a connection lost in the middle is a failure and never a shorter answer.
 *
 * The MCP client wraps errors or tries another protocol version after them, so the first failure is kept here, and
 * nothing more is sent after it.
 */
export function restrictFetch(
  send: Fetch,
  signal: AbortSignal,
): { fetch: Fetch; failure: () => WireError | undefined } {
  let failure: WireError | undefined;
  const fail = (error: WireError): never => {
    failure = error;
    throw new Error("The market was not read");
  };

  const exchange = async (init: RequestInit) => {
    const response = await send(MARKET_URL, {
      ...init,
      redirect: "manual",
      credentials: "omit",
      signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal,
    });
    return { response, body: await readBody(response) };
  };

  return {
    failure: () => failure,
    fetch: async (url, init) => {
      if (failure) return fail(failure);
      // The client also tries to open a stream for messages of the server. The market has none.
      if (init?.method !== "POST") return new Response(null, { status: 405 });
      if (String(url) !== MARKET_URL) return fail(refuse("market_unavailable").error);

      const answer = await exchange(init).catch(() => null);
      if (!answer) return fail(refuse("market_unavailable").error);
      const { response, body } = answer;
      const { status, headers } = response;
      if (status === 429) return fail(refuse("rate_limited", readRetryAfter(response) ?? 60).error);
      if (status >= 500) return fail(refuse("market_unavailable", readRetryAfter(response)).error);
      if (status >= 300 && status < 400) return fail(refuse("market_unavailable").error);
      return new Response(status === 204 ? null : body, { status, headers });
    },
  };
}
