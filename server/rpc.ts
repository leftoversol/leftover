// JSON-RPC proxy: the browser talks only to /api/rpc, so the upstream URL (and any key in it) stays server-side.
// functions/api/rpc.ts serves it on Cloudflare Pages; vite.config.ts serves it in development.

type Check = (value: unknown) => boolean;
const TOKEN_PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);
const isString: Check = (v) => typeof v === 'string';
const isAddress: Check = (v) => typeof v === 'string' && v.length <= 44;
const isCommitment: Check = (v) => v === 'processed' || v === 'confirmed' || v === 'finalized';
const is = (expected: unknown): Check => (v) => v === expected;

/** An options object holding only the keys in spec, each passing its check, with every key in required present. */
function options(spec: Record<string, Check>, required: string[] = []): Check {
  return (value) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(([key, v]) => Object.hasOwn(spec, key) && spec[key](v)) &&
    required.every((key) => Object.hasOwn(value, key));
}
const optional = (check: Check): Check => (v) => v === undefined || check(v);
const commitmentOnly = optional(options({ commitment: isCommitment }));

// Only what the app calls, each with the params it sends. That leaves out the options that make a call costly
// or turn it into something else: jsonParsed encoding, searchTransactionHistory, skipPreflight, maxRetries,
// and a simulation that checks signatures, swaps the blockhash or reads accounts.
const METHODS: Record<string, Check[]> = {
  getTokenAccountsByOwner: [
    isAddress,
    options({ programId: (v) => TOKEN_PROGRAMS.has(v as string) }, ['programId']),
    options({ encoding: is('base64'), commitment: isCommitment }, ['encoding']),
  ],
  getMinimumBalanceForRentExemption: [(v) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 10_240, commitmentOnly],
  getLatestBlockhash: [commitmentOnly],
  getBlockHeight: [commitmentOnly],
  getBalance: [isAddress, commitmentOnly],
  simulateTransaction: [
    isString,
    options(
      { encoding: is('base64'), sigVerify: is(false), replaceRecentBlockhash: is(false), commitment: isCommitment },
      ['encoding', 'sigVerify', 'replaceRecentBlockhash'],
    ),
  ],
  sendTransaction: [isString, options({ encoding: is('base64'), preflightCommitment: isCommitment }, ['encoding'])],
  getSignatureStatuses: [(v) => Array.isArray(v) && v.length > 0 && v.length <= 256 && v.every(isString), optional(options({}))],
};

function allowedParams(method: string, params: unknown[] | undefined): boolean {
  const checks = METHODS[method];
  const list = params ?? [];
  return list.length <= checks.length && checks.every((check, i) => check(list[i]));
}
// A signed 1232-byte transaction is about 1.7 KB in base64; a status poll for 100 signatures is about 9 KB.
const MAX_BODY = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;

type Id = string | number | null;
// Pages does not apply public/_headers to Function responses.
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function rpcError(status: number, id: Id, message: string): Response {
  return Response.json(
    { jsonrpc: '2.0', id, error: { code: -32600, message } },
    { status, headers: HEADERS },
  );
}

/** Answers one POST to /api/rpc. upstream is the RPC endpoint, from a server-only secret. */
export async function handleRpc(request: Request, upstream: string | undefined): Promise<Response> {
  const origin = request.headers.get('origin');
  // Browsers always send Origin on a POST. This stops other sites from using the proxy from their pages;
  // scripts can forge it, which is what the WAF rate limit is for.
  if (origin !== new URL(request.url).origin) {
    return rpcError(403, null, 'This endpoint only serves the Leftover app.');
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return rpcError(415, null, 'Send the request as JSON.');
  }
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY) return rpcError(413, null, 'The request is too large.');

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return rpcError(413, null, 'The request is too large.');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(400, null, 'The request is not valid JSON.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return rpcError(400, null, 'Send one JSON-RPC request at a time.');
  }
  const { jsonrpc, id, method, params } = body as Record<string, unknown>;
  const safeId: Id = typeof id === 'string' || typeof id === 'number' ? id : null;
  if (jsonrpc !== '2.0' || typeof method !== 'string' || (params !== undefined && !Array.isArray(params))) {
    return rpcError(400, safeId, 'The request is not valid JSON-RPC.');
  }
  if (!Object.hasOwn(METHODS, method)) return rpcError(403, safeId, `The method ${method.slice(0, 64)} is not allowed.`);
  if (!allowedParams(method, params)) return rpcError(403, safeId, `These ${method} params are not allowed.`);

  if (!upstream) {
    console.error('rpc proxy: RPC_URL is not set');
    return rpcError(500, safeId, 'The server is not configured.');
  }
  let response: Response;
  try {
    response = await fetch(upstream, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Re-serialized from the checked fields only, so nothing else from the client reaches upstream.
      body: JSON.stringify({ jsonrpc: '2.0', id: safeId, method, params }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    // The error's message can contain the upstream host; log only its kind.
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    console.error(`rpc proxy: upstream ${timedOut ? 'timed out' : 'request failed'} for ${method}`);
    return rpcError(timedOut ? 504 : 502, safeId, 'The Solana network did not answer. Try again.');
  }
  if (!response.ok) {
    // Upstream error bodies are not passed on: some providers echo the request URL in them.
    console.error(`rpc proxy: upstream status ${response.status} for ${method}`);
    if (response.status === 429) return rpcError(429, safeId, 'Too many requests. Wait a moment and try again.');
    return rpcError(502, safeId, 'The Solana network returned an error. Try again.');
  }
  return new Response(response.body, { status: 200, headers: HEADERS });
}
