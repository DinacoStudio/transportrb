import L from 'leaflet'
import { dist, type Point, type Unit } from './data'
import { estimate, predict, trackFor, seconds, type Track, type Prediction } from './projection'

type Motion = {
  start: number
  duration: number
  from: Point
  forecast?: Prediction
  track?: Track
  begin: number
  end: number
  velocity: number
}
type Entry = {
  marker: L.Marker
  unit: Unit
  style: string
  heading: number
  motion?: Motion
  track?: Track
  progress?: number
  horizon: number
  badge: HTMLElement
  arrow: HTMLElement
  selected: boolean
  nextPan: number
  lastFrame: number
}
function rotate(e: Entry, course: number) {
  if (!Number.isFinite(course)) return
  const delta = ((((course - e.heading) % 360) + 540) % 360) - 180
  if (Math.abs(delta) < 0.5) return
  e.heading += delta
  e.arrow.style.transform = 'rotate(' + e.heading + 'deg)'
}
function position(e: Entry, point: Point, map: L.Map) {
  const px = map.project(point)
  const x = px.x - Math.round(px.x),
    y = px.y - Math.round(px.y)
  e.marker.setLatLng([point.lat, point.lng])
  e.badge.style.translate = x.toFixed(2) + 'px ' + y.toFixed(2) + 'px'
}

export class VehicleMarkers {
  private entries = new Map<string, Entry>()
  private running = new Set<Entry>()
  private frame = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private eco = false
  constructor(
    private map: L.Map,
    private select: (u: Unit) => void,
    private follow: (p: Point, duration: number, continuous: boolean) => void,
  ) {
    document.addEventListener('visibilitychange', this.wake)
  }
  private wake = () => {
    if (!this.frame && this.running.size && !document.hidden) this.frame = requestAnimationFrame(this.tick)
  }
  private tick = (now: number) => {
    this.frame = 0
    if (document.hidden) return
    for (const e of this.running) {
      const m = e.motion!
      if (now - e.lastFrame < (this.eco ? 80 : e.selected ? 30 : 60)) continue
      e.lastFrame = now
      const f = m.forecast
      const t = m.duration ? Math.min(1, Math.max(0, (now - m.start) / m.duration)) : 1
      const alpha = f ? t * t * (3 - 2 * t) : t
      let point: Point
      if (m.track) {
        const end = f ? estimate(f, now) : m.end
        const continued = m.begin + (m.velocity * Math.max(0, now - m.start)) / 1000
        e.progress = Math.min(m.track.end, continued + (end - continued) * alpha)
        const sample = m.track.sample(e.progress)
        point = sample
        if (f) rotate(e, sample.course)
      } else if (f) {
        const dest = f.track.sample(estimate(f, now))
        point = {
          lat: m.from.lat + (dest.lat - m.from.lat) * alpha,
          lng: m.from.lng + (dest.lng - m.from.lng) * alpha,
        }
        rotate(e, dest.course)
      } else {
        point = {
          lat: m.from.lat + (e.unit.lat - m.from.lat) * alpha,
          lng: m.from.lng + (e.unit.lng - m.from.lng) * alpha,
        }
      }
      if (!f && t === 1) point = e.unit
      position(e, point, this.map)
      if (e.selected && f && now >= e.nextPan) {
        e.nextPan = now + 650
        this.follow(point, 600, true)
      }
      if (t >= 1 && (!f || now >= f.finish)) {
        this.running.delete(e)
        e.motion = undefined
      }
    }
    this.wake()
  }
  private start(e: Entry, unit: Unit, track: Track | undefined, horizon: number, initial: boolean) {
    const now = performance.now(),
      from = e.marker.getLatLng(),
      previous = e.unit
    const elapsed = (seconds(unit.time) - seconds(previous.time) + 86400) % 86400
    const canAnimate =
      !document.hidden &&
      !this.reduced.matches &&
      previous.route === unit.route &&
      previous.code === unit.code
    const prior = e.track === track ? e.progress : undefined
    const forecast = canAnimate ? predict(unit, track, horizon, now, prior) : undefined
    const target = forecast ? forecast.track.sample(estimate(forecast, now)) : unit
    const distance = dist(from, target)
    const jump = initial || !canAnimate || !Number.isFinite(elapsed) || elapsed > 120 || distance > 3000
    const duration =
      jump || distance < 2
        ? 0
        : unit.speed === 0
          ? 1100
          : forecast || e.motion?.forecast
            ? Math.min(2800, 800 + distance * 5)
            : Math.min(
                8000,
                Math.max(1200, (distance * 1000) / Math.max(6, (unit.speed || 0) / 3.6)),
                elapsed ? elapsed * 900 : 5000,
              )
    const end = forecast ? estimate(forecast, now) : (track?.locate(unit, undefined, prior) ?? -1)
    const begin = duration ? (prior ?? track?.locate(from, undefined, end) ?? -1) : end
    const onTrack = begin >= 0 && end >= 0 && Math.abs(end - begin) <= distance * 2 + 55
    const velocity = forecast && onTrack ? (e.motion?.forecast?.speed ?? 0) : 0
    e.unit = unit
    e.track = track
    e.horizon = horizon
    e.progress = onTrack ? begin : undefined
    e.motion = undefined
    this.running.delete(e)
    e.badge.classList.toggle('estimated', !!forecast)
    if (!duration) position(e, target, this.map)
    rotate(e, target.course)
    if (forecast || duration) {
      e.motion = {
        start: now,
        duration,
        from,
        forecast,
        track: onTrack ? track : undefined,
        begin,
        end,
        velocity,
      }
      e.lastFrame = 0
      this.running.add(e)
      this.wake()
    }
    if (e.selected && (!forecast || !duration)) this.follow(target, duration, false)
  }
  current(id: string) {
    return this.entries.get(id)?.marker.getLatLng()
  }
  update(
    unit: Unit,
    style: string,
    icon: () => L.DivIcon,
    title: string,
    priority: number,
    path: [number, number][] | undefined,
    horizon: number,
    eco: boolean,
    selected: boolean,
  ) {
    this.eco = eco
    const track = trackFor(path)
    let e = this.entries.get(unit.id)
    const initial = !e
    if (!e) {
      const marker = L.marker(unit, {
        icon: icon(),
        title,
        autoPanOnFocus: false,
        zIndexOffset: priority,
      }).addTo(this.map)
      const el = marker.getElement()!
      e = {
        marker,
        unit,
        style,
        heading: unit.course || 0,
        badge: el.querySelector('div')!,
        arrow: el.querySelector('em')!,
        horizon,
        selected,
        nextPan: 0,
        lastFrame: 0,
      }
      e.arrow.style.transform = 'rotate(' + e.heading + 'deg)'
      this.entries.set(unit.id, e)
      marker.on('click', () => this.select(e!.unit))
    }
    const old = e.unit,
      el = e.marker.getElement()!
    if (style !== e.style || unit.num !== old.num) {
      for (const name of e.style.split(' ')) el.classList.remove(name)
      for (const name of style.split(' ')) el.classList.add(name)
      e.style = style
      e.marker.setZIndexOffset(priority)
      el.querySelector('b')!.textContent = unit.num
    }
    const picked = selected && !e.selected
    e.selected = selected
    if (
      initial ||
      old.time !== unit.time ||
      old.lat !== unit.lat ||
      old.lng !== unit.lng ||
      old.speed !== unit.speed ||
      old.code !== unit.code ||
      old.route !== unit.route ||
      e.track !== track ||
      e.horizon !== horizon
    ) {
      this.start(e, unit, track, horizon, initial)
    } else {
      e.unit = unit
      if (!e.motion?.forecast && unit.course !== old.course) rotate(e, unit.course)
    }
    if (picked) this.follow(e.marker.getLatLng(), 0, false)
    const approx = e.badge.classList.contains('estimated')
    const description = title + (approx ? ' · Расчётное положение' : '')
    if (el.getAttribute('aria-label') !== description) {
      e.marker.options.title = el.title = description
      el.setAttribute('aria-label', description)
    }
    return approx
  }
  prune(visible: Set<string>) {
    for (const [id, e] of this.entries)
      if (!visible.has(id)) {
        this.running.delete(e)
        e.marker.remove()
        this.entries.delete(id)
      }
  }
  destroy() {
    cancelAnimationFrame(this.frame)
    document.removeEventListener('visibilitychange', this.wake)
    this.prune(new Set())
  }
}
