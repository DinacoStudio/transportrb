import http from 'node:http'
import { readFile } from 'node:fs/promises'

import gateway from './api/gateway.js'
const types = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  webmanifest: 'application/manifest+json',
  png: 'image/png',
}
let vite
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname.startsWith('/map/') || url.pathname.startsWith('/api/')) return gateway(req, res)
  if (vite) return vite.middlewares(req, res)
  const file = url.pathname === '/' ? '/index.html' : url.pathname
  if (!/^\/(assets\/)?[\w.-]+$/.test(file)) return res.writeHead(404).end()
  try {
    const bytes = await readFile('dist' + file)
    res.setHeader('content-type', types[file.split('.').pop()] || 'application/octet-stream')
    if (file.startsWith('/assets/')) res.setHeader('cache-control', 'public, max-age=31536000, immutable')
    res.end(bytes)
  } catch {
    res.writeHead(404).end()
  }
})
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite')
  vite = await createServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' })
}
const port = Number(process.env.PORT) || 5173
const host = process.env.HOST || '0.0.0.0'
server.listen(port, host, () => console.log('Транспорт РБ · http://localhost:' + port))
