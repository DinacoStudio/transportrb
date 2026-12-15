import { clock, minutes, type Prediction, type Race, type Unit } from './data'
import { signalAge, trackFor } from './projection'

// The regional feed and route feed refresh independently.
export function routeFleet(id: string | undefined, fleet: Unit[] | undefined, live: Unit[]) {
  if (!id) return []
  const byId = new Map<string, Unit>()
  for (const u of fleet || []) if (u.route === id) byId.set(u.id, u)
  const now = Date.now()
  for (const u of live) {
    if (u.route !== id) continue
    const old = byId.get(u.id)
    const age = signalAge(u.time, now)
    if (old ? age < signalAge(old.time, now) : !fleet || age < 180) byId.set(u.id, u)
  }
  return Array.from(byId.values())
}

export function gpsStatus(unit: Unit, now: number) {
  const age = signalAge(unit.time, now)
  if (!Number.isFinite(age)) return 'Нет времени GPS'
  const stamp = 'GPS ' + unit.time
  if (age >= 120 && age < 43200) return stamp + ' · ' + Math.floor(age / 60) + ' мин назад'
  return stamp + ' · ' + unit.speed + ' км/ч'
}

export function tripStops(
  unit: Unit | undefined,
  race: Race | undefined,
  rows: Prediction[] | undefined,
  now: number,
) {
  if (!unit) return []
  const current = minutes(clock(now))
  const upcoming = (rows || [])
    .filter((row) => {
      if ((row.route && row.route !== unit.route) || (row.code && row.code !== unit.code)) return false
      if (race && !race.stops.some((s) => s.id === String(row.id))) return false
      const gap = (minutes(row.time) - current + 1440) % 1440
      return gap >= 0 && gap < 720
    })
    .map((row) => ({ ...row, id: String(row.id) }))
  if (upcoming.length || !race || !rows) return upcoming
  const age = signalAge(unit.time, now)
  if (!(age < 120 && unit.speed >= 10 && unit.speed <= 140)) return []
  const track = trackFor(race.path)
  if (!track) return []
  const at = track.locate(unit, unit.course)
  if (at < 0) return []
  const speed = unit.speed / 3.6
  for (const s of race.stops) {
    const remaining = track.locate(s) - at
    if (remaining <= 35) continue
    const seconds = remaining / speed - age
    // Do not skip a stop based solely on a speed estimate.
    if (seconds < 0 || seconds > 1800) return []
    return [{ id: s.id, name: s.name, time: clock(now + seconds * 1000), now: clock(now), approximate: true }]
  }
  return []
}
