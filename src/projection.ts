import { dist, type Point, type Race, type Unit } from './data'

type Path = Race['path']
const cache = new WeakMap<Path, Track>()
const wrap = (angle: number) => (((angle % 360) + 540) % 360) - 180

// Distances in metres are shared by all vehicles running in one direction.
export class Track {
  lengths: Float64Array
  courses: Float64Array
  end: number
  constructor(readonly path: Path) {
    this.lengths = new Float64Array(path.length)
    this.courses = new Float64Array(path.length)
    for (let i = 1; i < path.length; i++) {
      const [a, b] = path[i - 1],
        [c, d] = path[i]
      this.lengths[i] = this.lengths[i - 1] + dist({ lat: a, lng: b }, { lat: c, lng: d })
      this.courses[i] = (Math.atan2((d - b) * Math.cos((a * Math.PI) / 180), c - a) * 180) / Math.PI
    }
    this.end = this.lengths[path.length - 1]
  }
  locate(point: Point, heading?: number, near?: number) {
    let best = Infinity,
      position = -1
    const scale = Math.cos((point.lat * Math.PI) / 180)
    for (let i = 1; i < this.path.length; i++) {
      const [a, b] = this.path[i - 1],
        [c, d] = this.path[i]
      const x = (b - point.lng) * scale,
        y = a - point.lat,
        dx = (d - b) * scale,
        dy = c - a
      const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
      const error = Math.hypot(x + t * dx, y + t * dy) * 111200
      if (error > 55) continue
      const at = this.lengths[i - 1] + t * (this.lengths[i] - this.lengths[i - 1])
      const angle = heading === undefined ? 0 : Math.abs(wrap(heading - this.courses[i]))
      if (angle > 120) continue
      const score = error + angle * 0.14 + (near === undefined ? 0 : Math.min(40, Math.abs(at - near) * 0.03))
      if (score < best) {
        best = score
        position = at
      }
    }
    return position
  }
  sample(metres: number) {
    let l = 1,
      r = this.path.length - 1
    while (l < r) {
      const mid = (l + r) >>> 1
      if (this.lengths[mid] < metres) l = mid + 1
      else r = mid
    }
    const [a, b] = this.path[l - 1],
      [c, d] = this.path[l]
    const fraction = Math.min(
      1,
      Math.max(0, (metres - this.lengths[l - 1]) / (this.lengths[l] - this.lengths[l - 1] || 1)),
    )
    return { lat: a + (c - a) * fraction, lng: b + (d - b) * fraction, course: this.courses[l] }
  }
}

export function trackFor(path?: Path) {
  if (!path || path.length < 2) return
  let track = cache.get(path)
  if (!track) {
    track = new Track(path)
    cache.set(path, track)
  }
  return track
}

export function seconds(time: string) {
  const [h, m, s = 0] = (time || '').split(':').map(Number)
  return h * 3600 + m * 60 + s
}

export function signalAge(time: string, now = Date.now()) {
  const local = (now / 1000 + 5 * 3600) % 86400
  const age = (local - seconds(time) + 86400) % 86400
  return age > 86395 ? 0 : age
}

export type Prediction = { track: Track; origin: number; speed: number; start: number; finish: number }
export function predict(
  unit: Unit,
  track: Track | undefined,
  horizon: number,
  now: number,
  near?: number,
): Prediction | undefined {
  if (!track || !(unit.speed > 0 && unit.speed <= 140) || !horizon) return
  const age = signalAge(unit.time)
  if (!Number.isFinite(age) || age >= horizon) return
  const origin = track.locate(unit, unit.speed > 6 ? unit.course : undefined, near)
  if (origin < 0 || origin >= track.end - 1) return
  const speed = unit.speed / 3.6
  const start = now - age * 1000
  return {
    track,
    origin,
    speed,
    start,
    finish: start + Math.min(horizon, (track.end - origin) / speed) * 1000,
  }
}
export function estimate(p: Prediction, now: number) {
  return Math.min(p.track.end, p.origin + (p.speed * Math.max(0, Math.min(now, p.finish) - p.start)) / 1000)
}
