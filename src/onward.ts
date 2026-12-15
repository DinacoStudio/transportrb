import { useEffect, useState } from 'react'
import {
  clock,
  day,
  dist,
  intercity,
  minutes,
  type Forecast,
  type Prediction,
  type Race,
  type Unit,
} from './data'
import { trackFor } from './projection'
import { schedule595 } from './regular'
import { tripStops } from './trips'

const metres = new WeakMap<Race, number[]>()
function distances(race: Race) {
  const cached = metres.get(race)
  if (cached) return cached
  const track = trackFor(race.path)
  const result = [0]
  let prior = track?.locate(race.stops[0]) ?? -1
  for (let i = 1; i < race.stops.length; i++) {
    const direct = dist(race.stops[i - 1], race.stops[i])
    const next = track?.locate(race.stops[i], undefined, prior >= 0 ? prior + direct : undefined) ?? -1
    const road = next - prior
    const leg = prior >= 0 && road > 0 && road <= direct * 4 + 300 ? road : direct
    result.push(result[i - 1] + Math.max(leg, 50))
    prior = next
  }
  metres.set(race, result)
  return result
}

const plus = (time: string, base: number) => (minutes(time) - base + 1440) % 1440
const hhmm = (n: number) =>
  String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
type Anchor = { i: number; min: number; row: Prediction }

function anchorsFor(race: Race, rows: Prediction[], now: number) {
  const anchors: Anchor[] = []
  const base = minutes(clock(now))
  for (const row of rows) {
    const prev = anchors.at(-1)
    const i = race.stops.findIndex((s, j) => j > (prev?.i ?? -1) && s.id === row.id)
    const min = base + plus(row.time, base)
    if (i < 0 || min < (prev?.min ?? base)) continue
    anchors.push({ i, min, row: { ...row, index: i, source: row.approximate ? 'speed' : undefined } })
  }
  return anchors
}

type StopTimes = Record<string, Forecast[]>
function extend(unit: Unit, race: Race, anchors: Anchor[], observations: StopTimes, now: number) {
  const stops = race.stops,
    km = distances(race)
  const first = anchors[0],
    last = anchors[anchors.length - 1]
  const plan =
    unit.route === '273'
      ? schedule595(
          race.code,
          day(now),
          anchors.map((a) => a.row),
        )
      : undefined
  const planned = (i: number) => plan?.get(stops[i].id) ?? NaN
  const regional = intercity(unit.num)
  // A bus's recent average includes dwell time. A single speed reading does not.
  const average = ((km[last.i] - km[first.i]) * 0.06) / (last.min - first.min)
  const speed =
    Number.isFinite(average) && average > 0 ? Math.max(8, Math.min(90, average)) : regional ? 45 : 20
  const pace = 0.06 / speed
  const plannedAnchor = anchors.findLast((a) => Number.isFinite(planned(a.i)))
  const points = anchors.slice()
  // Stop forecasts identify the line and direction but not the individual bus.
  // Use a unique, plausible time only. Never replace a vehicle-specific arrival.
  const base = minutes(clock(now))
  for (let i = last.i + 1; i < stops.length; i++) {
    const stop = stops[i]
    const candidates = (observations[stop.id] || []).filter(
      (r) => r.route === unit.route && r.code === unit.code,
    )
    if (candidates.length !== 1) continue
    const row = candidates[0],
      previous = points[points.length - 1]
    const min = base + plus(row.time, base),
      gap = min - previous.min
    const distance = km[i] - km[previous.i]
    const byPlan = planned(i) - planned(previous.i)
    const expected = byPlan > 0 ? byPlan : distance * pace
    if (
      gap < 0 ||
      gap + 1 < (distance * 0.06) / 125 ||
      Math.abs(gap - expected) > Math.max(6, expected * 0.75)
    )
      continue
    points.push({
      i,
      min,
      row: {
        id: stop.id,
        name: stop.name,
        index: i,
        time: row.time,
        now: row.now,
        approximate: true,
        source: 'stop',
      },
    })
  }
  const result: Prediction[] = []
  for (let k = 0; k < points.length; k++) {
    const start = points[k],
      end = points[k + 1]
    result.push(start.row)
    const until = end?.i ?? stops.length
    // Carry the latest delay forward. Fill gaps bounded by two known times
    // using distance, including stops with no published timetable.
    let origin = start.i,
      time = start.min
    for (let i = start.i + 1; i < until; i++) {
      let boundary = end?.i ?? stops.length,
        arrival = end?.min
      if (!end && plannedAnchor) {
        for (let j = i; j < until; j++) {
          const delta = planned(j) - planned(plannedAnchor.i)
          if (delta > 0 && plannedAnchor.min + delta > time) {
            boundary = j
            arrival = plannedAnchor.min + delta
            break
          }
        }
      }
      const fraction = boundary < stops.length ? (km[i] - km[origin]) / (km[boundary] - km[origin]) : 0
      const value =
        boundary < stops.length ? time + fraction * (arrival - time) : time + (km[i] - km[origin]) * pace
      const scheduled = boundary === i
      if (scheduled) {
        origin = i
        time = value
      }
      result.push({
        id: stops[i].id,
        index: i,
        name: stops[i].name,
        time: hhmm(Math.round(value)),
        now: start.row.now,
        approximate: true,
        source: scheduled ? 'schedule' : 'distance',
      })
    }
  }
  return result
}

// Reuse the public stop endpoint. Limit concurrent requests across all favorites
// and sample long routes at regular intervals, always including the terminus.
const cache = new Map<string, { expiry: number; promise: Promise<Forecast[]> }>()
let active = 0
const queue: Array<() => void> = []
async function fetchStop(id: string) {
  if (active >= 2) await new Promise<void>((resolve) => queue.push(resolve))
  active++
  try {
    if (document.hidden) return []
    const r = await fetch('/api/forecast/' + id, { signal: AbortSignal.timeout(9000) })
    if (!r.ok) return []
    return (await r.json()) as Forecast[]
  } catch {
    return []
  } finally {
    active--
    queue.shift()?.()
  }
}
function stopData(id: string) {
  const hit = cache.get(id)
  if (hit && hit.expiry > Date.now()) return hit.promise
  if (cache.size >= 100) cache.delete(cache.keys().next().value!)
  const promise = fetchStop(id)
  cache.set(id, { promise, expiry: Date.now() + 35000 })
  return promise
}
export function useTrip(
  unit: Unit | undefined,
  race: Race | undefined,
  rows: Prediction[] | undefined,
  now: number,
  single: boolean,
) {
  const direct = tripStops(unit, race, rows, now)
  const anchors = race ? anchorsFor(race, direct, now) : []
  const last = anchors.at(-1)
  const ids: string[] = []
  if (single && last && race) {
    const remaining = race.stops.length - last.i - 1
    const count = Math.min(remaining, unit?.route === '273' ? 12 : 6)
    for (let i = count; i > 0; i--) ids.push(race.stops[last.i + Math.ceil((i * remaining) / count)].id)
  }
  const key = ids.length ? [...new Set(ids)].join(',') : ''
  const [extra, setExtra] = useState<{ key: string; data: StopTimes }>({ key: '', data: {} })
  useEffect(() => {
    if (!key) return
    let closed = false,
      busy = false
    const refresh = async () => {
      if (document.hidden || closed || busy) return
      busy = true
      const pending = key.split(',')
      async function worker() {
        while (!closed && pending.length) {
          const id = pending.shift()!
          const values = await stopData(id)
          if (!closed)
            setExtra((prev) => ({ key, data: { ...(prev.key === key ? prev.data : {}), [id]: values } }))
        }
      }
      await Promise.all([worker(), worker()])
      busy = false
    }
    void refresh()
    const timer = setInterval(refresh, 45000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      closed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key])
  if (!unit || !race || !anchors.length) return direct
  return extend(unit, race, anchors, key && key === extra.key ? extra.data : {}, now)
}

export function sourceLabel(row: Prediction) {
  switch (row.source) {
    case 'schedule':
      return 'По расписанию рейса'
    case 'distance':
      return 'Оценка по пути'
    case 'speed':
      return 'По скорости'
    case 'stop':
      return 'По остановке'
    default:
      return 'Прогноз'
  }
}
