import { read, route, shape, unit } from './transport.mjs'
import districts from './data/regions.json' with { type: 'json' }

const cache = new Map()
export function cached(key, ttl, load) {
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && now < hit.until) return hit.value
  const entry = { until: Infinity, value: Promise.resolve().then(load) }
  cache.set(key, entry)
  entry.value.then(
    () => {
      entry.until = Date.now() + ttl * 1000
      if (cache.size > 400) {
        for (const [k, v] of cache) if (v.until < Date.now() || cache.size > 380) cache.delete(k)
      }
    },
    () => cache.delete(key),
  )
  return entry.value
}
export const api = async ({ pathname, searchParams: q }, loadDirectory) => {
  const [, , resource, id] = pathname.split('/')
  if (resource === 'directory')
    return cached(resource, 3600, async () => {
      const data = await loadDirectory()
      const { catalog, lines, stops, updated } = JSON.parse(data)
      return { catalog, lines, stops: Object.values(stops), updated }
    })
  if (resource === 'live')
    return cached(resource, 7, async () =>
      (await read('getUnitsInRect', { minlat: 51, maxlat: 57, minlong: 53, maxlong: 61 })).map(unit),
    )
  if (resource === 'regions') return districts.list
  if (resource === 'vehicle' && /^[\d-]{1,22}$/.test(id)) {
    return cached(pathname, 12, async () =>
      (await read('getUnitArrive', { u_id: id })).map((a) => ({
        name: a.st_title,
          id: String(a.st_id),
          route: String(a.mr_id),
          code: a.rl_racetype,
        time: a.ta_arrivetime,
        now: a.ta_systime,
      })),
    )
  }
  if (!/^\d{1,10}$/.test(id)) return
  const mr_id = id
  switch (resource) {
    case 'region': {
      const region = districts.regions[id]
      if (!region) return
      const { lat, lng, ids } = region
      const { catalog } = await api({ pathname: '/api/directory' }, loadDirectory)
      return { lat, lng, catalog: catalog.filter((route) => ids.includes(route.id)) }
    }
    case 'forecast':
      return cached(pathname, 12, async () =>
        (await read('getStopArrive', { st_id: id })).map((a) => ({
          route: String(a.mr_id),
          num: a.mr_num,
          type: +a.tt_id,
          to: a.laststation_title,
          code: a.rl_racetype,
          time: a.tc_arrivetime,
          now: a.tc_systime,
          accessible: +a.u_inv === 1,
        })),
      )
    case 'route':
      return cached(pathname, 3600, async () => {
        const detail = await read('getRoute', { mr_id })
        return { ...route(detail), races: detail.races.map(shape) }
      })
    case 'fleet':
      return cached(pathname, 4, async () => (await read('getUnits', { marshList: [mr_id] })).map(unit))
    case 'schedule': {
      const data = q.get('date'),
        rl_racetype = q.get('code')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^[\wА-Яа-я-]{1,8}$/.test(rl_racetype)) return
      return cached(resource + id + data + rl_racetype, 1800, async () => {
        const result = await read('getRaspisanie', { mr_id, data, rl_racetype, rc_kkp: '', st_id: 0 })
        return (result?.stopList || []).map((s) => ({
          id: String(s.st_id),
          name: s.st_title,
          times: (s.hours || []).flatMap((h) =>
            h.minutes.map((m) => String(h.hour).padStart(2, '0') + ':' + String(m.minute).padStart(2, '0')),
          ),
        }))
      })
    }
  }
}
