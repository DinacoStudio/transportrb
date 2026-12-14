import L from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { Check, Layers3, LocateFixed, Maximize, Minus, Navigation, Plus, Radio, X } from 'lucide-react'
import { attachBase } from './base'
import { VehicleMarkers } from './motion'
import { dist, intercity, pretty, type Point, type Race, type Stop, type Unit } from './data'
import 'leaflet/dist/leaflet.css'

type Props = {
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
  const [view, setView] = useState(0),
    [layers, setLayers] = useState(false),
    [showOthers, setOthers] = useState(true),
    [showStops, setStops] = useState(true)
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
      const center = p.units.find((u) => u.id === p.selected) ||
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
    vehicles.current = new VehicleMarkers(m, (u) => latest.current.onUnit(u))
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
      latest.current.center({ lat: center.lat, lng: center.lng })
    }
    m.on('moveend', update)
    m.on('dragstart', () => {
      following.current = false
      personalFocus.current = false
    })
    m.on('click', () => setLayers(false))
    m.on('zoomstart', () => div.current?.classList.add('zooming'))
    m.on('zoomend', () => div.current?.classList.remove('zooming'))
    return () => {
      if (tracking.current !== null) navigator.geolocation.clearWatch(tracking.current)
      window.clearTimeout(interrupted.current)
      vehicles.current?.prune(new Set())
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
  function follow(followed: Unit, duration: number) {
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
      const line = race.path.length ? race.path : race.stops
      L.polyline(line, {
        weight: 10,
        dashArray: race.path.length ? undefined : '8 12',
        color: p.dark ? '#101b38' : 'white',
        opacity: 0.94,
        interactive: false,
      }).addTo(group)
      L.polyline(line, {
        weight: 6,
        dashArray: race.path.length ? undefined : '8 12',
        color: p.dark ? '#619bff' : '#2863ff',
        opacity: 1,
        interactive: false,
      }).addTo(group)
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
    for (const u of [...p.units, ...(race && showOthers ? p.others : [])]) {
      const other = race && !p.units.includes(u)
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
      const duration = markers.update(
        u,
        cls,
        () =>
          L.divIcon({
            className: cls,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
            html:
              '<div><em style="transform:rotate(' +
              u.course +
              'deg)"></em>' +
              busIcon +
              escape(u.num) +
              '</div>',
          }),
        '№ ' + u.num + ' → ' + u.to + ' · ' + u.plate,
        other ? 600 : 1800,
        !other && race?.code === u.code ? race.path : undefined,
      )
      if (tracked && duration !== undefined) follow(u, duration)
    }
    markers.prune(keep)
  }, [p.race, p.units, p.others, p.selected, p.active, view, showOthers])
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
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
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
      },
      (error) => {
        if (watch !== tracking.current) return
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
        <button title="Слои карты" aria-label="Слои карты" onClick={() => setLayers(!layers)}>
          <Layers3 />
        </button>
        {layers && (
          <div className="layer-pop">
            <b>Слои карты</b>
            <button title="Закрыть" onClick={() => setLayers(false)}>
              <X size={17} />
            </button>
            <button onClick={() => setStops(!showStops)}>Остановки {showStops && <Check />}</button>
            {p.race && (
              <button onClick={() => setOthers(!showOthers)}>
                Другие маршруты {showOthers && <Check />}
              </button>
            )}
          </div>
        )}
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
