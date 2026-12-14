import L from 'leaflet'
import { dist, type Point, type Race, type Unit } from './data'

function seconds(time: string) {
  const [h, m, s = 0] = (time || '').split(':').map(Number)
  return h * 3600 + m * 60 + s
}

// Locate a GPS fix on a segment, including long stretches between vertices.
function segment(path: Race['path'], point: Point) {
  const scale = Math.cos((point.lat * Math.PI) / 180)
  let best = 45,
    index = -1
  for (let i = 1; i < path.length; i++) {
    const [a, b] = path[i - 1],
      [c, d] = path[i]
    const x = (b - point.lng) * scale,
      y = a - point.lat,
      dx = (d - b) * scale,
      dy = c - a
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const error = Math.hypot(x + t * dx, y + t * dy) * 111200
    if (error < best) {
      best = error
      index = i
    }
  }
  return index
}

function waypoints(from: L.LatLng, to: L.LatLng, path?: Race['path']) {
  const direct = [from, to]
  if (!path?.length || dist(from, to) < 15) return direct
  const i = segment(path, from),
    j = segment(path, to)
  if (i < 0 || j <= i) return direct
  const points = [from, ...path.slice(i, j).map((p) => L.latLng(p)), to]
  let length = 0
  for (let k = 1; k < points.length; k++) length += dist(points[k - 1], points[k])
  // A crossing or overlapping section can match a different lap of the route.
  return length <= dist(from, to) * 2 + 25 ? points : direct
}

type Entry = {
  marker: L.Marker
  unit: Unit
  course: number
  frame?: number
  style: string
}

function move(entry: Entry, unit: Unit, path?: Race['path']) {
  const { marker, unit: prev } = entry
  const from = marker.getLatLng(),
    to = L.latLng(unit.lat, unit.lng)
  const elapsed = (seconds(unit.time) - seconds(prev.time) + 86400) % 86400
  const distance = dist(from, to)
  if (entry.frame !== undefined) cancelAnimationFrame(entry.frame)
  entry.frame = undefined
  if (
    document.hidden ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    prev.route !== unit.route ||
    prev.code !== unit.code ||
    distance < 2 ||
    distance > 1800 ||
    !Number.isFinite(elapsed) ||
    elapsed > 100 ||
    (elapsed > 0 && distance > elapsed * 48 + 60)
  ) {
    marker.setLatLng(to)
    return 0
  }
  const points = waypoints(from, to, path)
  const lengths = [0]
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + dist(points[i - 1], points[i]))
  const total = lengths[lengths.length - 1]
  const duration = Math.min(
    8000,
    Math.max(1200, (total * 1000) / Math.max(6, (unit.speed || 0) / 3.6)),
    elapsed ? elapsed * 900 : 5000,
  )
  const start = performance.now()
  let i = 1
  const tick = (now: number) => {
    const progress = Math.max(0, (now - start) / duration)
    if (progress >= 1 || document.hidden) {
      marker.setLatLng(to)
      entry.frame = undefined
      return
    }
    const position = progress * total
    while (i < points.length - 1 && lengths[i] <= position) i++
    const a = points[i - 1],
      b = points[i]
    const t = (position - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1)
    marker.setLatLng([a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t])
    entry.frame = requestAnimationFrame(tick)
  }
  entry.frame = requestAnimationFrame(tick)
  return duration
}

export class VehicleMarkers {
  private entries = new Map<string, Entry>()
  constructor(
    private map: L.Map,
    private select: (u: Unit) => void,
  ) {}

  update(
    unit: Unit,
    style: string,
    icon: () => L.DivIcon,
    title: string,
    priority: number,
    path?: Race['path'],
  ) {
    let entry = this.entries.get(unit.id)
    if (!entry) {
      const marker = L.marker(unit, {
        icon: icon(),
        title,
        autoPanOnFocus: false,
        zIndexOffset: priority,
      }).addTo(this.map)
      entry = { marker, unit, style, course: unit.course }
      this.entries.set(unit.id, entry)
      marker.on('click', () => this.select(entry!.unit))
      marker.getElement()?.setAttribute('aria-label', title)
      return 0
    }
    const { marker, unit: old } = entry
    if (style !== entry.style || unit.num !== old.num) {
      marker.setIcon(icon()).setZIndexOffset(priority)
      entry.style = style
      entry.course = unit.course
    }
    const el = marker.getElement()
    if (el && (el.title !== title || el.getAttribute('aria-label') !== title)) {
      marker.options.title = el.title = title
      el.setAttribute('aria-label', title)
    }
    if (old.course !== unit.course) {
      entry.course += ((unit.course - (entry.course % 360) + 540) % 360) - 180
      const arrow = el?.querySelector('em')
      if (arrow) arrow.style.transform = 'rotate(' + entry.course + 'deg)'
    }
    const duration = old.lat !== unit.lat || old.lng !== unit.lng ? move(entry, unit, path) : undefined
    entry.unit = unit
    return duration
  }

  prune(visible: Set<string>) {
    for (const [id, entry] of this.entries)
      if (!visible.has(id)) {
        if (entry.frame !== undefined) cancelAnimationFrame(entry.frame)
        entry.marker.remove()
        this.entries.delete(id)
      }
  }
}
