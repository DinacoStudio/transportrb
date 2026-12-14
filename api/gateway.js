import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { api, cached } from '../api.mjs'

// Vercel passes rewritten route parameters via req.query. The local server uses the original URL.
export default async function gateway(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/api/gateway' || url.pathname === '/api/gateway.js') {
    const params = new URLSearchParams(url.search)
    for (const [k, v] of Object.entries(req.query || {})) if (typeof v === 'string') params.set(k, v)
    const endpoint = params.get('endpoint')
    const entry = params.get('entry')
    if (endpoint === 'tile') {
      url.pathname = '/map/' + ['z', 'x', 'y'].map((k) => params.get(k)).join('/')
    } else if (endpoint && /^[a-z]+$/.test(endpoint) && (!entry || /^[0-9-]+$/.test(entry))) {
      url.pathname = '/api/' + endpoint + (entry ? '/' + entry : '')
    } else return res.writeHead(400).end()
    url.search = params.toString()
  }
  const tile = /^\/map\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})$/.exec(url.pathname)
  if (tile && req.method === 'GET') {
    const [, z, x, y] = tile.map(Number)
    if (z < 5 || z > 14 || x >= 2 ** z || y >= 2 ** z) return res.writeHead(400).end()
    try {
      const buffer = await cached(tile[0], 86400, async () => {
        const pattern = await cached('planet', 3600, async () => {
          const result = await fetch('https://tiles.openfreemap.org/planet', {
            signal: AbortSignal.timeout(8000),
          })
          const url = (await result.json()).tiles[0]
          if (!url.startsWith('https://tiles.openfreemap.org/planet/')) throw Error()
          return url
        })
        const r = await fetch(pattern.replace('{z}/{x}/{y}', [z, x, y].join('/')), {
          signal: AbortSignal.timeout(12000),
        })
        if (!r.ok) throw Error()
        return gzipSync(new Uint8Array(await r.arrayBuffer()), { level: 3 })
      })
      res.writeHead(200, {
        'content-type': 'application/x-protobuf',
        'content-encoding': 'gzip',
        'cache-control': 'max-age=86400, public',
      })
      return res.end(buffer)
    } catch {
      return res.writeHead(502).end()
    }
  }
  if (url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET') return res.writeHead(405).end()
    try {
      const result = await api(url, () => readFile(new URL('../data/all.json', import.meta.url), 'utf8'))
      if (result === undefined) return res.writeHead(400).end()
      const json = JSON.stringify(result)
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      if (json.length > 2000 && /gzip/.test(req.headers['accept-encoding'] || '')) {
        res.setHeader('content-encoding', 'gzip')
        return res.end(gzipSync(json))
      }
      res.end(json)
    } catch (error) {
      const code = error.cause?.code || error.name
      console.warn(url.pathname, code, error.message)
      res.writeHead(502, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ error: 'transport_unavailable', code }))
    }
    return
  }
  res.writeHead(404).end()
}
