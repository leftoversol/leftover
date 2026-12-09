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
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), rpcProxy()],
})
