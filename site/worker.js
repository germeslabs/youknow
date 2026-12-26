// Serves /video/* and /music/* in parts (HTTP Range, status 206). Safari on iPhone and Mac doesn't play them without it,
// and Cloudflare static files don't support ranges. The rest of the site bypasses this code, see run_worker_first in wrangler.jsonc.
// /forecast answers HTTP 402 Payment Required: JSON for an agent, the page 402.html for a browser (forecast-402.js).
import { forecast402 } from './forecast-402.js';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/forecast') return forecast402(request, env);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
    if (request.method !== 'GET' || !range || (!range[1] && !range[2])) {
      return withHeaders(await env.ASSETS.fetch(request));
    }

    const file = await env.ASSETS.fetch(new Request(request.url));
    const ifRange = request.headers.get('If-Range');
    if (file.status !== 200 || (ifRange && ifRange !== file.headers.get('ETag'))) return withHeaders(file);

    let body = file.body;
    let size = Number(file.headers.get('Content-Length'));
    if (!size) {
      const bytes = await file.arrayBuffer();
      size = bytes.byteLength;
      body = new Response(bytes).body;
    }

    // "bytes=-500" is the last 500 bytes, "bytes=500-" is from byte 500 to the end
    const start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) {
      await body.cancel();
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }

    const part = withHeaders(new Response(cut(body, start, end), { status: 206, headers: file.headers }));
    part.headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    part.headers.set('Content-Length', String(end - start + 1));
    return part;
  },
};

function withHeaders(response) {
  const copy = new Response(response.body, response);
  copy.headers.set('Accept-Ranges', 'bytes');
  return copy;
}

// Skips the bytes before start and closes the stream after end
function cut(body, start, end) {
  const reader = body.getReader();
  let position = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        const from = Math.max(start - position, 0);
        const to = Math.min(end + 1 - position, value.byteLength);
        position += value.byteLength;
        if (from < to) controller.enqueue(value.subarray(from, to));
        if (position > end) {
          controller.close();
          await reader.cancel();
          return;
        }
        if (from < to) return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return stream.pipeThrough(new FixedLengthStream(end - start + 1));
}
