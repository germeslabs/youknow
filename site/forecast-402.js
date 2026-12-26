/* GET /forecast answers HTTP 402 Payment Required, the status x402 is built on.
   An agent (or a judge with curl) sees the price, the rules and when rounds open.
   It accepts no payment: "accepts" is empty until the contract is live, so nobody can pay by mistake.
   To use: import { forecast402 } in site/worker.js, call it as forecast402(request, env), and add "/forecast" to run_worker_first in wrangler.jsonc. */
export async function forecast402(request, env) {
  const url = new URL(request.url);
  const wantsHtml = (request.headers.get('Accept') || '').includes('text/html');
  const body = {
    x402Version: 1,
    error: 'Payment Required. This forecast is sealed. Hourly rounds run on Base Sepolia with test money; this endpoint takes no payment.',
    accepts: [],
    preview: {
      product: 'One ETH/SOL price forecast for the next hourly round',
      ceiling_usdc: 10,
      you_pay: 'only in proportion to how right the seller was',
      if_seller_is_confidently_wrong: 'you get your 10 USDC back plus up to 15.04 USDC from the seller\u2019s deposit',
      seller_deposit: '1.6 \u00d7 price per copy',
      network: 'base-sepolia',
      oracle: 'pyth'
    },
    rules: url.origin + '/market.json',
    docs: url.origin + '/llms.txt',
    hint: 'Being confidently wrong is free elsewhere. Not here.',
    note: 'Test network only. Team WHOAMI, ETHChiangmai 2026.'
  };
  const headers = {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'X-YouKnow': 'confidence has a price'
  };
  if (wantsHtml && env && env.ASSETS) {
    // the funny page lives in site/402.html; served here with the real 402 status
    const page = await env.ASSETS.fetch(new Request(new URL('/402.html', request.url)));
    if (page.ok) return new Response(page.body, { status: 402, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  if (wantsHtml) {
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>402 · YouKnow</title>' +
      '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0b0d;color:#eceef1;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;text-align:center;padding:24px}' +
      'p{font-family:ui-monospace,Menlo,monospace;color:#7d848e;letter-spacing:.12em;font-size:13px}h1{font-size:clamp(40px,8vw,88px);letter-spacing:-.045em;line-height:1;margin:16px 0}' +
      'span{color:#c6f432}a{color:#eceef1}</style>' +
      '<div><p>HTTP 402 \u00b7 PAYMENT REQUIRED</p><h1>Sealed.<br><span>Pay only if it\u2019s right.</span></h1>' +
      '<div style="color:#9aa1ab;max-width:34ch;margin:0 auto">This is where agents buy a forecast. ' +
      '<a href="/">Back to YouKnow</a></div></div>',
      { status: 402, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return new Response(JSON.stringify(body, null, 2) + '\n', { status: 402, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}
