import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Serves the proxy handler on the dev server, so local runs go through the same allowlist as production.
// RPC_URL defaults to the public mainnet endpoint, which is rate limited.
function rpcProxy(): Plugin {
  return {
    name: 'rpc-proxy',
    configureServer(server) {
      const upstream = process.env.RPC_URL ?? 'https://api.mainnet-beta.solana.com'
      server.middlewares.use('/api/rpc', async (req, res) => {
        const { handleRpc } = await server.ssrLoadModule('/server/rpc.ts')
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk)
        const headers = new Headers()
        for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value)
        const response: Response =
          req.method === 'POST'
            ? await handleRpc(new Request(`http://${req.headers.host}/api/rpc`, { method: 'POST', headers, body: Buffer.concat(chunks) }), upstream)
            : new Response(null, { status: 405 })
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
      // The sponsor endpoint, so a real wallet can claim from `npm run dev`. PAYER_KEY and FEE_WALLET come from the
      // shell; without them it answers 500, as production would.
      server.middlewares.use('/api/sponsor', async (req, res) => {
        const { handleSponsor } = await server.ssrLoadModule('/server/sponsor.ts')
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk)
        const headers = new Headers()
        for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value)
        const env = { PAYER_KEY: process.env.PAYER_KEY, FEE_WALLET: process.env.FEE_WALLET, RPC_URL: upstream }
        const response: Response =
          req.method === 'POST'
            ? await handleSponsor(new Request(`http://${req.headers.host}/api/sponsor`, { method: 'POST', headers, body: Buffer.concat(chunks) }), env)
            : new Response(null, { status: 405 })
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
      // The real count from the chain, with an in-memory store standing in for KV. Needs FEE_WALLET; without it, or
      // with ?stats=none on the page, it answers 503 and the landing hides the total.
      const memory = new Map<string, string>()
      const kv = { get: async (key: string) => memory.get(key) ?? null, put: async (key: string, value: string) => void memory.set(key, value) }
      server.middlewares.use('/api/stats', async (req, res) => {
        const { handleStats } = await server.ssrLoadModule('/server/stats.ts')
        const feeWallet = req.headers.referer?.includes('stats=none') ? undefined : process.env.FEE_WALLET
        const response: Response = await handleStats({ kv, rpcUrl: upstream, feeWallet }, (task: Promise<unknown>) => void task)
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(await response.text())
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), rpcProxy()],
})
