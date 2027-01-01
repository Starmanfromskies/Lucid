// The real launch screen with a simulated Electron bridge: node tests/launch-lab/serve.mjs
import { createServer } from 'vite'

const port = Number(process.env.PORT) || 5291
const server = await createServer({
  root: new URL('../..', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, ''),
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
  plugins: [
    {
      name: 'open-lab',
      configureServer(s) {
        s.middlewares.use((req, res, next) => {
          if (req.url !== '/') return next()
          res.writeHead(302, { Location: '/tests/launch-lab/index.html' }).end()
        })
      },
    },
  ],
})
await server.listen()
console.log(`Launch lab on http://127.0.0.1:${port}`)
