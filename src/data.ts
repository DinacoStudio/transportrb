import { useEffect, useState } from 'react'
export type Point = { lat: number; lng: number }
export type Stop = Point & { id: string; name: string }
export type Route = { id: string; name: string; num: string; type: number }
export type Race = { code: string; from: string; to: string; stops: Stop[]; path: [number, number][] }
export type Detail = Route & { races: Race[] }
export type Unit = Point & {
  id: string
  type: number
  num: string
  route: string
  course: number
  speed: number
  from: string
  to: string
  code: string
  time: string
  plate: string
  carrier: string
  accessible: boolean
}
export type Directory = { catalog: Route[]; lines: Record<string, [string, ...number[]][]>; stops: Stop[] }
export function stopDiagram(directory: Directory, id: string): Detail | undefined {
  const route = directory.catalog.find((r) => r.id === id)
  const lines = directory.lines[id]
  if (!route || !lines?.length) return
  const points = new Map(directory.stops.map((s) => [+s.id, s]))
  const races = lines.flatMap(([code, ...ids]): Race[] => {
    const stops = ids.map((i) => points.get(i)).filter((s): s is Stop => !!s)
    if (stops.length < 2) return []
    return [{ code, from: stops[0].name, to: stops[stops.length - 1].name, stops, path: [] }]
  })
  if (races.length) return { ...route, races }
}
export type Arrival = { time: string; now: string }
export type Forecast = Arrival & {
  route: string
  num: string
  type: number
  to: string
  code: string
  accessible: boolean
}
export type Prediction = Arrival & {
  id: string
  name: string
  route?: string
  code?: string
  approximate?: boolean
  source?: 'speed' | 'schedule' | 'stop' | 'distance'
  index?: number
}
export type Timetable = { id: string; name: string; times: string[] }
export type TripPart = { route: Route; code: string; from: Stop; to: Stop; n: number }
export type Choice = { route: string; code?: string; stop?: string; unit?: string; followNext?: boolean }
export const types = ['Все', 'Автобус', 'Троллейбус', 'Трамвай']
export const DEFAULT: Choice = { route: '273', code: 'A', stop: '2555' }
export const intercity = (num: string) => parseInt(num) >= 310
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]/g, '')
export const pretty = (s: string) =>
  s
    .replace(/Автовокзал г\.\s*/i, '')
    .replace(/Уфа Южный АВ/i, 'Уфа')
    .replace(/\s*автовокзал$/i, '')
    .replace(/\s+-/g, ' —')
    .trim() || s
export const stopName = (s: string) =>
  s.replace('Автовокзал г.', 'Автовокзал, ').replace('Уфа Южный АВ', 'Уфа, Южный автовокзал')
export const dist = (a: Point, b: Point) =>
  Math.hypot((a.lat - b.lat) * 111200, (a.lng - b.lng) * 111200 * Math.cos((a.lat * Math.PI) / 180))
export const meters = (d: number) =>
  d < 1000 ? Math.round(d) + ' м' : (d / 1000).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' км'
export const local = (now: number) => new Date(now + 5 * 3600000).toISOString()
export const day = (now: number) => local(now).slice(0, 10)
export const clock = (now: number) => local(now).slice(11, 16)
export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
export function waitTime(min: number) {
  if (min <= 0) return 'Сейчас'
  return 'Через ' + (min >= 60 ? Math.floor(min / 60) + ' ч ' : '') + (min % 60 ? (min % 60) + ' мин' : '')
}
export function eta(a: Arrival, now: number) {
  let m = minutes(a.time) - minutes(clock(now))
  if (m < -720) m += 1440
  return waitTime(m)
}
export function useApi<T>(key: string | undefined, interval = 0, rev = 0, enabled = true) {
  const [state, set] = useState<{ key?: string; data?: T; error?: boolean; at?: number }>({})
  useEffect(() => {
    if (!key || !enabled) return
    let cancelled = false,
      busy = false
    const signal = new AbortController()
    async function fetchData() {
      if (busy || cancelled) return
      busy = true
      try {
        const res = await fetch('/api/' + key, { signal: signal.signal })
        if (!res.ok) throw Error()
        const data = await res.json()
        if (!cancelled) {
          const at = Date.now()
          // A manual refresh can deliver the same geometry after a newer GPS fix.
          // Keep the existing path so it doesn't restart the correction animation.
          set((prev) => {
            const unchanged =
              key?.startsWith('route/') &&
              prev.key === key &&
              prev.data &&
              JSON.stringify(data) === JSON.stringify(prev.data)
            return { key, data: unchanged ? prev.data : data, at }
          })
        }
      } catch {
        if (!cancelled) set({ key, error: true })
      }
      busy = false
    }
    function refresh() {
      if (!document.hidden) void fetchData()
    }
    void fetchData()
    const timer = interval ? setInterval(refresh, interval) : undefined
    if (interval) document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      signal.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key, interval, rev, enabled])
  const result = state.key === key && key ? state : {}
  return { ...result, loading: !!key && !result.data && !result.error }
}
export function plan(d: Directory, from: Stop, to: Stop) {
  const stops = new Map(d.stops.map((s) => [+s.id, s]))
  const near = (a: Stop, b?: Stop) =>
    b && (b.id === a.id || (dist(a, b) < 240 && norm(a.name) === norm(b.name)))
  const starts: TripPart[] = [],
    ends = new Map<string, TripPart[]>()
  const direct: TripPart[][] = []
  for (const route of d.catalog) {
    for (const [code, ...ids] of d.lines[route.id] || []) {
      const list = ids.map((i) => stops.get(i)!)
      const a = list.findIndex((s) => near(from, s)),
        b = list.findLastIndex((s) => near(to, s))
      if (a >= 0 && b > a) {
        direct.push([{ route, code, from: list[a], to: list[b], n: b - a }])
        continue
      }
      if (a >= 0)
        for (let i = a + 1; i < list.length; i++)
          starts.push({ route, code, from: list[a], to: list[i], n: i - a })
      if (b > 0)
        for (let i = 0; i < b; i++) {
          const key = norm(list[i].name)
          if (!ends.has(key)) ends.set(key, [])
          ends.get(key)!.push({ route, code, from: list[i], to: list[b], n: b - i })
        }
    }
  }
  if (direct.length) return direct.sort((a, b) => a[0].n - b[0].n)
  const transfers: TripPart[][] = []
  for (const a of starts)
    for (const b of ends.get(norm(a.to.name)) || []) {
      if (a.route.id !== b.route.id && dist(a.to, b.from) < 250) transfers.push([a, b])
    }
  return transfers.sort((a, b) => a[0].n + a[1].n - b[0].n - b[1].n).slice(0, 30)
}
