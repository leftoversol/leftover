import { handleSponsor, type SponsorEnv } from '../../server/sponsor.ts';

// Answers only on the zone with the WAF rate limit, like /api/rpc.
const HOST = 'leftoversol.com';

// Cloudflare Pages Function for POST /api/sponsor. PAYER_KEY and RPC_URL are secrets, FEE_WALLET a variable.
export const onRequestPost = ({ request, env }: { request: Request; env: SponsorEnv }) =>
  new URL(request.url).hostname === HOST
    ? handleSponsor(request, env)
    : Response.json({ error: `Use https://${HOST}.` }, { status: 403, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
