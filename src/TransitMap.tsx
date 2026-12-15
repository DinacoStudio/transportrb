import L from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { Settings2, Maximize, Minus, Navigation, Plus, Radio } from 'lucide-react'
import type { Preferences } from './Settings'
import { signalAge } from './projection'
import { attachBase } from './base'
import { VehicleMarkers } from './motion'
import { dist, intercity, pretty, type Point, type Race, type Stop, type Unit } from './data'
import 'leaflet/dist/leaflet.css'

type Props = {
  prefs: Preferences
  races?: Race[]
  onEstimate: (estimated: boolean) => void
  openSettings: () => void
  race?: Race
  active?: Stop
  units: Unit[]
  others: Unit[]
  stops: Stop[]
  focus?: Point
  selected?: string
  mode: string
  fit: number
  zoom?: number
  onStop: (s: Stop) => void
  onUnit: (u: Unit) => void
  center: (p: Point) => void
  notify: (s: string) => void
  dark: boolean
  locate: (p?: Point) => void
  showMap: () => void
  locateReq: number
  offline: boolean
}
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const busIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="4" y="3" width="16" height="17" rx="4"/><path d="M4 13h16M4.5 7h15M7 20v2m10-2v2M8 16.5h.2m7.6 0h.2"/></svg>'
const pin =
  '<svg viewBox="0 0 38 46" fill="#225df6"><path d="M19 44C16 39 2 28 2 19a17 17 0 1 1 34 0c0 9-14 20-17 25Z" stroke="white" stroke-width="2.5"/><circle cx="19" cy="19" r="6.5" fill="white"/></svg>'

const direction =
  '<em aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10.86 3.52a1.27 1.27 0 0 1 2.28 0L20.45 19a1.2 1.2 0 0 1-1.6 1.61L12 17.56l-6.85 3.05A1.2 1.2 0 0 1 3.55 19Z" fill="currentColor"/></svg></em>'

export function TransitMap(p: Props) {
  const div = useRef<HTMLDivElement>(null)
  const ref = useRef<L.Map>(null),
    base = useRef<L.GridLayer>(null)
  const following = useRef(false)
  const vehicles = useRef<VehicleMarkers | null>(null)
  const blockedPoints = useRef<L.Point[]>([])
  const tracking = useRef<number | null>(null)
  const interrupted = useRef<number | undefined>(undefined)
  const personalFocus = useRef(false)
  const latest = useRef(p)
  latest.current = p
  const [view, setView] = useState(0)
  const { stops: showStops, others: showOthers } = p.prefs
  const shapes = useRef(new Map<string, Race[]>())
  const [loaded, setLoaded] = useState(0)
  const [failed, setFailed] = useState(false),
    [me, setMe] = useState<Point & { accuracy: number }>(),
    [locating, setLocating] = useState(false)
  const inc = () => setView((v) => v + 1)
  function fit(focused = false) {
    const m = ref.current!
    const mobile = window.innerWidth <= 760
    const width = mobile ? 0 : document.querySelector('.sidebar')!.getBoundingClientRect().right
    const top = mobile ? 135 : 55
    const bottom = mobile ? Math.min(window.innerHeight * 0.43, 382) + 64 : 65
    const x = mobile ? 40 : 65
    const paddingTopLeft = L.point(width + x, top + 24),
      paddingBottomRight = L.point(x + (mobile ? 0 : 24), bottom + 30)
    if (!focused) following.current = false
    personalFocus.current = false
    if (p.race?.stops.length && !(focused && p.focus && p.selected)) {
      const coords = p.race.path.length ? p.race.path : p.race.stops
      const bounds = L.latLngBounds(coords)
      if (!focused && me) bounds.extend(me)
      m.fitBounds(bounds, { paddingTopLeft, paddingBottomRight, maxZoom: 16, animate: false })
    } else {
      const center = (p.selected && vehicles.current?.current(p.selected)) ||
        p.units.find((u) => u.id === p.selected) ||
        p.focus ||
        p.active || { lat: 54.7365, lng: 55.959 }
      const zoom = p.zoom ?? (p.active ? 16 : 14)
      const pixel = m.project(center, zoom).subtract(paddingTopLeft.subtract(paddingBottomRight).divideBy(2))
      m.setView(m.unproject(pixel, zoom), zoom, { animate: false })
    }
  }
  useEffect(() => {
    const m = (ref.current = L.map(div.current!, {
      zoomControl: false,
      attributionControl: false,
      minZoom: 5,
      maxZoom: 18,
      zoomSnap: 0.25,
      zoomDelta: 1,
      zoomAnimation: true,
      preferCanvas: true,
    }))
    vehicles.current = new VehicleMarkers(m, (u) => latest.current.onUnit(u), follow)
    base.current = attachBase(m, setFailed, (label) => {
      const { race, active } = latest.current
      return !!race && [race.from, race.to, active?.name || ''].some((name) => pretty(name) === label)
    })
    const update = () => {
      inc()
      const size = m.getSize()
      const mobile = window.innerWidth <= 760
      const center = m.containerPointToLatLng([
        (size.x + (mobile ? 0 : document.querySelector('.sidebar')!.getBoundingClientRect().right)) / 2,
        mobile ? size.y * 0.3 : size.y / 2,
      ])
      if (latest.current.mode !== 'route') latest.current.center({ lat: center.lat, lng: center.lng })
    }
    m.on('moveend', update)
    m.on('dragstart', () => {
      following.current = false
      personalFocus.current = false
    })
    m.on('zoomstart', () => div.current?.classList.add('zooming'))
    m.on('zoomend', () => div.current?.classList.remove('zooming'))
    return () => {
      if (tracking.current !== null) navigator.geolocation.clearWatch(tracking.current)
      window.clearTimeout(interrupted.current)
      vehicles.current?.destroy()
      m.remove()
    }
  }, [])
  useEffect(() => {
    base.current?.redraw()
    ref.current?.fire('labelchange')
  }, [p.dark])
  useEffect(() => {
    ref.current?.fire('labelchange')
  }, [p.active?.id, p.race])
  useEffect(() => {
    following.current = !!p.selected
    fit(true)
  }, [p.race?.code, p.race?.from, p.race?.to, p.fit, p.mode, p.focus, p.selected])
  function follow(followed: Point, duration: number, continuous: boolean) {
    if (!following.current || div.current?.classList.contains('zooming')) return
    const m = ref.current!,
      size = m.getSize()
    const mobile = window.innerWidth <= 760
    const dx = mobile ? 0 : document.querySelector('.sidebar')!.getBoundingClientRect().right / 2
    const dy = mobile ? (Math.min(size.y * 0.43, 382) + 64 - 90) / 2 : 0
    const offset = m
      .latLngToContainerPoint(followed)
      .subtract(size.divideBy(2))
      .subtract(L.point(dx, -dy))
      .round()
    if (continuous && Math.hypot(offset.x, offset.y) < Math.min(38, size.x * 0.08)) return
    if (offset.x || offset.y)
      m.panBy(offset, { animate: duration > 0, duration: duration / 1000, easeLinearity: 1 })
  }
  useEffect(() => {
    const update = () => {
      ref.current?.invalidateSize()
      fit(true)
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [p.race, p.mode, p.focus, p.active])
  useEffect(() => {
    const m = ref.current!
    if (!p.race) return
    const race = p.race
    const line = race.path.length ? race.path : race.stops
    const group = L.layerGroup().addTo(m)
    for (const [weight, color] of [
      [10, p.dark ? '#101b38' : 'white'],
      [6, p.dark ? '#619bff' : '#2863ff'],
    ] as const) {
      L.polyline(line, {
        weight,
        color,
        dashArray: race.path.length ? undefined : '8 12',
        opacity: weight === 10 ? 0.94 : 1,
        interactive: false,
      }).addTo(group)
    }
    return () => {
      group.remove()
    }
  }, [p.race, p.dark])
  useEffect(() => {
    const m = ref.current!
    const group = L.layerGroup().addTo(m)
    const race = p.race
    const z = m.getZoom()
    const frame = m.getBounds().pad(0.1)
    function add(pnt: Point, cls: string, html: string, action: () => void, title: string, priority = 0) {
      const icon = L.divIcon({ className: cls, html, iconSize: [0, 0], iconAnchor: [0, 0] })
      const marker = L.marker(pnt, { icon, title, zIndexOffset: priority, autoPanOnFocus: false }).addTo(
        group,
      )
      marker.getElement()?.setAttribute('aria-label', title)
      marker.on('click', action)
    }
    const blocked: L.Point[] = []
    blockedPoints.current = blocked
    const endpoints: string[] = []
    if (race) {
      const occupied: L.Point[] = []
      for (const [i, s] of race.stops.entries()) {
        const end = i === 0 || i === race.stops.length - 1,
          active = s.id === p.active?.id
        if (!end && !active) continue
        const title = pretty(s.name)
        endpoints.push(s.id)
        const pt = m.latLngToContainerPoint(s)
        blocked.push(pt)
        occupied.push(pt)
        const below = (active && !end) || (pt.y < 135 && m.getSize().x <= 760)
        const cls = 'major-stop ' + (active ? 'active ' : '') + (i === 0 ? 'start' : end ? 'finish' : 'via')
        const align = pt.x > m.getSize().x - 80 ? 'right' : pt.x < 65 ? 'left' : ''
        add(
          s,
          cls,
          (active ? '<b>' + pin + '</b>' : '<i></i>') +
            '<span class="' +
            align +
            (below ? ' below' : '') +
            '">' +
            escape(title) +
            '</span>',
          () => latest.current.onStop(s),
          s.name,
          1100,
        )
      }
      if (showStops)
        for (const s of race.stops) {
          if (endpoints.includes(s.id) || !frame.contains(s)) continue
          const pt = m.latLngToContainerPoint(s)
          if (occupied.some((v) => pt.distanceTo(v) < 12)) continue
          occupied.push(pt)
          add(s, 'small-stop', '<i></i>', () => latest.current.onStop(s), s.name, 300)
        }
    } else if (showStops && z > 12) {
      for (const s of p.stops) {
        if (!frame.contains(s) || p.active?.id === s.id) continue
        const pt = m.latLngToContainerPoint(s)
        if (blocked.some((v) => pt.distanceTo(v) < (z > 15 ? 22 : 47))) continue
        blocked.push(pt)
        add(s, 'station-dot', '<i>' + busIcon + '</i>', () => latest.current.onStop(s), s.name)
      }
    }
    if (!race && p.active)
      add(
        p.active,
        'major-stop active',
        '<b>' + pin + '</b><span class="below">' + escape(p.active.name) + '</span>',
        () => latest.current.onStop(p.active!),
        p.active.name,
        1000,
      )
    if (me) {
      L.circle(me, {
        radius: me.accuracy,
        color: '#1cbca5',
        weight: 1,
        fillOpacity: 0.11,
        interactive: false,
      }).addTo(group)
      add(me, 'my-location', '<i></i><span>Вы здесь</span>', () => centerOnMe(me, true), 'Вы здесь', 3800)
    }
    return () => {
      group.remove()
    }
  }, [p.race, p.stops, p.active, view, showStops, me, p.dark])
  useEffect(() => {
    const m = ref.current!,
      markers = vehicles.current!,
      race = p.race
    const blocked = blockedPoints.current,
      frame = m.getBounds().pad(0.1),
      z = m.getZoom()
    const visible: L.Point[] = []
    const keep = new Set<string>()
    const horizon = p.prefs.predict ? p.prefs.horizon : 0
    const requested = new Set<string>()
    const featured = p.selected ?? p.units.find((u) => u.code === race?.code)?.id
    let estimated = false
    const units = race && showOthers ? p.units.concat(p.others) : p.units
    for (let index = 0; index < units.length; index++) {
      const u = units[index],
        other = index >= p.units.length
      const tracked = u.id === p.selected && following.current
      if ((!tracked && !frame.contains(u)) || !u.num || (other && z < 12 && !intercity(u.num))) continue
      const pt = m.latLngToContainerPoint(u)
      if (other && blocked.some((a) => Math.abs(a.x - pt.x) < 80 && Math.abs(a.y - pt.y) < 70)) continue
      if (other && (pt.x > m.getSize().x - 38 || pt.x < 38)) continue
      if (
        u.id !== p.selected &&
        (other || !race) &&
        visible.some((v) => Math.abs(v.x - pt.x) < 70 && Math.abs(v.y - pt.y) < 44)
      )
        continue
      visible.push(pt)
      const cls =
        'vehicle type' + u.type + (other ? ' secondary' : '') + (p.selected === u.id ? ' current' : '')
      keep.add(u.id)
      const routes = (!other ? p.races : undefined) ?? shapes.current.get(u.route)
      if (
        p.mode === 'map' &&
        horizon &&
        !p.prefs.eco &&
        z >= 12 &&
        u.speed > 0 &&
        signalAge(u.time) < horizon &&
        requested.size < 6
      )
        requested.add(u.route)
      const approx = markers.update(
        u,
        cls,
        () =>
          L.divIcon({
            className: cls,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
            html: '<div>' + direction + busIcon + '<b>' + escape(u.num) + '</b></div>',
          }),
        '№ ' + u.num + ' → ' + u.to + ' · ' + u.plate,
        other ? 600 : 1800,
        routes?.find((r) => r.code === u.code)?.path,
        horizon,
        p.prefs.eco,
        u.id === p.selected,
      )
      if (u.id === featured) estimated = approx
    }
    markers.prune(keep)
    p.onEstimate(estimated)
    for (const route of requested) if (shapes.current.has(route)) requested.delete(route)
    if (!requested.size) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const queue = Array.from(requested)
      const worker = async () => {
        while (queue.length && !controller.signal.aborted) {
          const route = queue.shift()!
          if (!/^\d+$/.test(route)) continue
          try {
            const response = await fetch('/api/route/' + route, { signal: controller.signal })
            if (!response.ok) continue
            const { races } = await response.json()
            if (!controller.signal.aborted && Array.isArray(races)) {
              const cache = shapes.current
              cache.set(route, races)
              if (cache.size > 32) cache.delete(cache.keys().next().value!)
            }
          } catch {}
        }
      }
      await Promise.all([worker(), worker()])
      if (!controller.signal.aborted && Array.from(requested).some((id) => shapes.current.has(id)))
        setLoaded((n) => n + 1)
    }, 600)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [p.race, p.races, p.units, p.others, p.selected, p.active, p.mode, view, p.prefs, loaded])
  function centerOnMe(point: Point, initial = false) {
    const m = ref.current!
    const mobile = window.innerWidth <= 760
    const dx = mobile ? 0 : document.querySelector('.sidebar')!.getBoundingClientRect().right / 2
    const dy = mobile ? (Math.min(window.innerHeight * 0.43, 382) + 64 - 100) / 2 : 0
    const stop = latest.current.active
    const close = stop && dist(point, stop) < 3000
    const zoom = initial ? (close && dist(point, stop) > 350 ? 13.5 : 15) : m.getZoom()
    const px = m.project(point, zoom).subtract(L.point(dx, -dy))
    following.current = false
    personalFocus.current = true
    m.setView(m.unproject(px, zoom), zoom, { animate: false })
  }
  function stopTracking() {
    window.clearTimeout(interrupted.current)
    interrupted.current = undefined
    if (tracking.current !== null) navigator.geolocation.clearWatch(tracking.current)
    tracking.current = null
    personalFocus.current = false
    setLocating(false)
    setMe(undefined)
    latest.current.locate(undefined)
  }
  function locate() {
    if (tracking.current !== null) {
      stopTracking()
      return
    }
    if (!navigator.geolocation || !window.isSecureContext)
      return p.notify('Геолокация доступна по HTTPS или на localhost')
    setLocating(true)
    let first = true
    // Some mobile browsers report POSITION_UNAVAILABLE before a high-accuracy fix.
    // Keep the high-accuracy watch and accept a network fix while waiting.
    let fallbackPending = false
    const success = ({ coords }: GeolocationPosition) => {
      if (watch !== tracking.current) return
      const point = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }
      window.clearTimeout(interrupted.current)
      interrupted.current = undefined
      setLocating(false)
      setMe(point)
      latest.current.locate(point)
      if (first) latest.current.showMap()
      if (first || personalFocus.current) centerOnMe(point, first)
      first = false
    }
    const watch = navigator.geolocation.watchPosition(
      success,
      (error) => {
        if (watch !== tracking.current) return
        if (first && error.code !== 1) {
          if (fallbackPending) return
          fallbackPending = true
          navigator.geolocation.getCurrentPosition(
            (position) => {
              if (!first || watch !== tracking.current) return
              success(position)
              latest.current.notify(
                'Местоположение приблизительное · точность до ' + Math.ceil(position.coords.accuracy) + ' м',
              )
            },
            () => {
              if (!first || watch !== tracking.current) return
              stopTracking()
              latest.current.notify('Не удалось определить место. Проверь геолокацию на телефоне.')
            },
            { timeout: 8000, maximumAge: 15000, enableHighAccuracy: false },
          )
          return
        }
        // Changes between Wi-Fi and GPS can transiently report POSITION_UNAVAILABLE.
        if (!first && error.code !== 1) {
          interrupted.current ??= window.setTimeout(() => {
            if (watch !== tracking.current) return
            stopTracking()
            latest.current.notify('Сигнал потерян. Нажми «Где я», чтобы обновить позицию.')
          }, 15000)
          return
        }
        stopTracking()
        latest.current.notify(
          error.code === 1
            ? 'Разреши доступ к геолокации для этого сайта в настройках браузера.'
            : 'Не удалось определить место. Попробуй ещё раз.',
        )
      },
      { timeout: 15000, maximumAge: 10000, enableHighAccuracy: true },
    )
    tracking.current = watch
  }
  useEffect(() => {
    if (p.locateReq) locate()
  }, [p.locateReq])
  const active = p.race && p.units.filter((u) => u.code === p.race!.code)
  return (
    <>
      <div className="map" ref={div} aria-label="Интерактивная карта транспорта" />
      <div className="tools top-tools">
        <button title="Настройки" aria-label="Настройки" onClick={p.openSettings}>
          <Settings2 />
        </button>
      </div>
      <div className="tools zoom-tools">
        <div>
          <button title="Приблизить" onClick={() => ref.current!.zoomIn()}>
            <Plus />
          </button>
          <button title="Отдалить" onClick={() => ref.current!.zoomOut()}>
            <Minus />
          </button>
        </div>
        <button title="Показать целиком" onClick={() => fit()}>
          <Maximize size={20} />
        </button>
        <button
          title={me ? 'Выключить геолокацию' : 'Моё местоположение'}
          aria-pressed={!!me}
          className={'nav-locate ' + (locating ? 'spin' : '')}
          onClick={locate}
        >
          <Navigation size={22} fill="currentColor" />
        </button>
      </div>
      {active && (
        <div className="map-info">
          <Radio size={17} />
          {!p.race?.path.length
            ? 'Схема по остановкам'
            : p.offline
              ? 'Портал не отвечает'
              : active.length
                ? 'На линии в эту сторону · ' + active.length
                : 'Нет GPS в этом направлении'}
        </div>
      )}
      {failed && (
        <button
          className="map-failed"
          onClick={() => {
            setFailed(false)
            base.current?.redraw()
          }}
        >
          Карта не загрузилась · Повторить
        </button>
      )}
      <div className="credits">
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{' '}
        ·{' '}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          OpenMapTiles
        </a>{' '}
        ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap
        </a>
      </div>
    </>
  )
}
