import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { address, createSolanaRpc, signature } from '@solana/kit';
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { TOKEN_2022_PROGRAM_ADDRESS } from '@solana-program/token-2022';
import { simulateBatch, type ReclaimBatch } from '../src/core/index.ts';
import { handleRpc } from '../server/rpc.ts';

const SECRET_URL = 'https://rpc.example.invalid/?api-key=secret-key';

function req(body: unknown, headers: Record<string, string> = {}, host = 'leftoversol.pages.dev') {
  return new Request(`https://${host}/api/rpc`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const POST = (request: Request) => handleRpc(request, SECRET_URL);
const call = (method: string, params: unknown[] = []) => ({ jsonrpc: '2.0', id: 1, method, params });

let errors: string[];
beforeEach(() => {
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
});
afterEach(() => vi.unstubAllGlobals());

describe('rpc proxy', () => {
  it('forwards an allowed call with only the JSON-RPC fields', async () => {
    const fetch = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, result: 42 }));
    vi.stubGlobal('fetch', fetch);
    const res = await POST(req({ ...call('getBlockHeight'), extra: 'dropped' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: 42 });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(SECRET_URL);
    expect(JSON.parse(init.body as string)).toEqual(call('getBlockHeight'));
  });

  it('rejects other origins and requests without one', async () => {
    expect((await POST(req(call('getBlockHeight'), { origin: 'https://evil.example' }))).status).toBe(403);
    const noOrigin = req(call('getBlockHeight'));
    noOrigin.headers.delete('origin');
    expect((await POST(noOrigin)).status).toBe(403);
    expect((await POST(req(call('getBlockHeight'), { origin: 'http://leftoversol.pages.dev' }))).status).toBe(403);
  });

  it('forwards every call exactly as the app sends it, and nothing costlier', async () => {
    // Capture the bodies kit builds for the app's calls (src/core/scan.ts, send.ts, src/ui/reclaim.ts).
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent.push(init.body as string);
      return Response.json({ jsonrpc: '2.0', id: 0, result: null });
    });
    const rpc = createSolanaRpc('https://rpc.example.invalid');
    const owner = address('11111111111111111111111111111112');
    const sig = signature('1111111111111111111111111111111111111111111111111111111111111111');
    const calls = [
      rpc.getTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ADDRESS }, { encoding: 'base64', commitment: 'confirmed' }),
      rpc.getTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ADDRESS }, { encoding: 'base64', commitment: 'confirmed' }),
      rpc.getMinimumBalanceForRentExemption(165n),
      rpc.getLatestBlockhash({ commitment: 'confirmed' }),
      rpc.getBlockHeight({ commitment: 'confirmed' }),
      rpc.getBalance(owner, { commitment: 'confirmed' }),
      rpc.getSignatureStatuses([sig]),
    ];
    for (const c of calls) await c.send().catch(() => {});
    await rpc.sendTransaction('AQID' as never, { encoding: 'base64', preflightCommitment: 'confirmed' }).send().catch(() => {});

    const upstream = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 0, result: 1 }));
    vi.stubGlobal('fetch', upstream);
    expect(sent).toHaveLength(8);
    for (const body of sent) expect((await POST(req(body))).status, body).toBe(200);

    const o = owner as string;
    for (const [method, params] of [
      ['getTokenAccountsByOwner', [o, { programId: o }, { encoding: 'base64' }]],
      ['getTokenAccountsByOwner', [o, { mint: o }, { encoding: 'base64' }]],
      ['getTokenAccountsByOwner', [o, { programId: TOKEN_PROGRAM_ADDRESS }, { encoding: 'jsonParsed' }]],
      ['getTokenAccountsByOwner', [o, { programId: TOKEN_PROGRAM_ADDRESS }]],
      ['getMinimumBalanceForRentExemption', [1e9]],
      ['getBalance', [o, { commitment: 'confirmed', minContextSlot: 1 }]],
      ['getBlockHeight', [{ commitment: 'confirmed' }, 'extra']],
      ['getSignatureStatuses', [[sig], { searchTransactionHistory: true }]],
      ['getSignatureStatuses', [Array(257).fill('x')]],
      ['sendTransaction', ['AQID', { encoding: 'base64', skipPreflight: true }]],
      ['sendTransaction', ['AQID', { encoding: 'base64', maxRetries: 100 }]],
      ['sendTransaction', ['AQID']],
    ] as const) {
      const res = await POST(req(call(method, [...params])));
      expect(res.status, `${method} ${JSON.stringify(params)}`).toBe(403);
    }
    expect(upstream).toHaveBeenCalledTimes(8);
  });

  it('accepts only the host the request came to, so a preview deployment serves its own page', async () => {
    const fetch = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, result: 1 }));
    vi.stubGlobal('fetch', fetch);
    const preview = 'abc123.leftoversol.pages.dev';
    expect((await POST(req(call('getBlockHeight'), {}, preview))).status).toBe(200);
    expect((await POST(req(call('getBlockHeight'), { origin: 'https://leftoversol.pages.dev' }, preview))).status).toBe(403);
    expect((await POST(req(call('getBlockHeight'), { origin: `https://${preview}` }))).status).toBe(403);
    expect((await POST(req(call('getBlockHeight'), { origin: 'https://other.pages.dev' }))).status).toBe(403);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('answers 500 without an upstream and never calls out', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const res = await handleRpc(req(call('getBlockHeight')), undefined);
    expect(res.status).toBe(500);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends nosniff and no-store on every answer', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ jsonrpc: '2.0', id: 1, result: 1 }));
    for (const res of [await POST(req(call('getBlockHeight'))), await POST(req(call('getProgramAccounts')))]) {
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('rejects methods outside the allowlist, batches, bad JSON and big bodies', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect((await POST(req(call('getProgramAccounts')))).status).toBe(403);
    expect((await POST(req([call('getBlockHeight')]))).status).toBe(400);
    expect((await POST(req('{not json'))).status).toBe(400);
    expect((await POST(req({ ...call('getBalance'), params: 'x' }))).status).toBe(400);
    expect((await POST(req(call('getBalance', ['x'.repeat(17 * 1024)])))).status).toBe(413);
    expect((await POST(req(call('getBalance'), { 'content-type': 'text/plain' }))).status).toBe(415);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never leaks the upstream URL in responses or logs', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError(`fetch failed: ${SECRET_URL}`);
    });
    const failed = await POST(req(call('getBlockHeight')));
    expect(failed.status).toBe(502);

    vi.stubGlobal('fetch', async () => new Response(`bad key ${SECRET_URL}`, { status: 401 }));
    const rejected = await POST(req(call('getBlockHeight')));
    expect(rejected.status).toBe(502);

    vi.stubGlobal('fetch', async () => new Response('slow down', { status: 429 }));
    expect((await POST(req(call('getBlockHeight')))).status).toBe(429);

    const bodies = [await failed.text(), await rejected.text()];
    for (const text of [...bodies, ...errors]) expect(text).not.toContain('secret-key');
    expect(errors.length).toBe(3);
  });

  it('forwards the simulation the app sends', async () => {
    // Capture the request kit builds for simulateBatch, then hand that exact body to the proxy.
    let sent = '';
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent = init.body as string;
      return Response.json({ jsonrpc: '2.0', id: 0, result: { context: { slot: 1 }, value: { err: null, logs: [] } } });
    });
    const batch = { transaction: new Uint8Array([1, 2, 3]) } as ReclaimBatch;
    expect(await simulateBatch(createSolanaRpc('https://rpc.example.invalid'), batch)).toBeNull();

    const upstream = vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 0, result: 1 }));
    vi.stubGlobal('fetch', upstream);
    expect((await POST(req(sent))).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('rejects simulations that could check signatures, swap the blockhash or read accounts', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const ok = { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' };
    const simulate = (params: unknown[]) => POST(req(call('simulateTransaction', params)));
    for (const params of [
      [],
      ['AQID'],
      ['AQID', null],
      [42, ok],
      ['AQID', ok, 'extra'],
      ['AQID', { ...ok, encoding: 'base58' }],
      ['AQID', { ...ok, sigVerify: true }],
      ['AQID', { encoding: 'base64', replaceRecentBlockhash: false }],
      ['AQID', { ...ok, replaceRecentBlockhash: true }],
      ['AQID', { ...ok, accounts: { addresses: ['x'], encoding: 'base64' } }],
      ['AQID', { ...ok, innerInstructions: true }],
    ]) {
      const res = await simulate(params);
      expect(res.status, JSON.stringify(params)).toBe(403);
      expect(((await res.json()) as { error: { message: string } }).error.message).toBe('These simulateTransaction params are not allowed.');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 504 when upstream times out', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    expect((await POST(req(call('getBlockHeight')))).status).toBe(504);
  });
});

describe('pages function', () => {
  it('answers only on the custom domain', async () => {
    const { onRequestPost } = await import('../functions/api/rpc.ts');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, result: 1 })));
    const env = { RPC_URL: SECRET_URL };
    expect((await onRequestPost({ request: req(call('getBlockHeight'), {}, 'leftoversol.com'), env })).status).toBe(200);
    expect((await onRequestPost({ request: req(call('getBlockHeight')), env })).status).toBe(403);
    expect((await onRequestPost({ request: req(call('getBlockHeight'), {}, 'abc.leftoversol.pages.dev'), env })).status).toBe(403);
  });
});
