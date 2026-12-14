import { relay } from './relay.mjs'
const endpoint = 'https://transportrb.ru/api/rpc.php'
let requestId = 0
let session
async function direct(body) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error('Transport RB HTTP ' + response.status)
  return response.json()
}
async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: '2.0', method, params, id: ++requestId })
  const { result, error } = await (process.env.TRANSPORT_RELAY ? relay(body) : direct(body))
  if (error || result === undefined) throw new Error(error?.message ?? 'Нет ответа от портала')
  return result
}

// The public portal starts an anonymous session before reading its directory.
export async function read(method, params = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = (session ??= rpc('startSession', {}))
    try {
      const { sid } = await current
      return await rpc(method, { ...params, sid })
    } catch (error) {
      if (current === session && (!attempt || /сесси|session/i.test(error.message))) session = undefined
      if (attempt || !/сесси|session/i.test(error.message)) throw error
    }
  }
}

export const stop = (s) => ({
  id: String(s.st_id),
  name: s.st_title.trim().replace(/\s+/g, ' '),
  lat: +s.st_lat,
  lng: +s.st_long,
})
export const route = (r) => ({
  id: String(r.mr_id),
  num: r.mr_num.trim(),
  type: +r.tt_id,
  name: r.mr_title.trim().replace(/\s+/g, ' '),
})
export async function routes(ok_id) {
  const types = await read('getTransTypeTree', { ok_id })
  return types.flatMap((t) => t.routes.map((r) => route({ ...r, tt_id: t.tt_id })))
}
export function shape(race) {
  return {
    code: race.rl_racetype,
    from: race.rl_firststation,
    to: race.rl_laststation,
    stops: race.stopList.map(stop),
    path: race.coordList.map((p) => [+p.rd_lat, +p.rd_long]),
  }
}
export function unit(u) {
  return {
    id: String(u.u_id),
    type: +u.tt_id,
    num: u.mr_num,
    route: String(u.mr_id),
    lat: +u.u_lat,
    lng: +u.u_long,
    course: +u.u_course,
    speed: +u.u_speed,
    from: u.rl_firststation_title,
    to: u.rl_laststation_title,
    code: u.rl_racetype,
    time: u.u_timenav,
    plate: u.u_statenum,
    carrier: u.pk_title,
    accessible: +u.u_inv === 1,
  }
}
