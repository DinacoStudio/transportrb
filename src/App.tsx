import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowUpDown,
  BusFront,
  ChevronDown,
  ChevronRight,
  CornerUpRight,
  Heart,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Moon,
  Sun,
  RefreshCw,
  Route as RouteIcon,
  Search,
  X,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import starter from '../data/595.json'
import { TransitMap } from './TransitMap'
import { FavoriteRoute } from './FavoriteRoute'
import { routeFleet } from './trips'
import { Settings, preferences, storageKey, type Preferences } from './Settings'
import { Badge, Failure, Favorite, Loading, RoutePanel } from './RoutePanel'
import {
  clock,
  DEFAULT,
  dist,
  eta,
  intercity,
  meters,
  norm,
  plan,
  pretty,
  stopDiagram,
  stopName,
  useApi,
  type Choice,
  type Detail,
  type Directory,
  type Forecast,
  type Point,
  type Route,
  type Stop,
  type Unit,
} from './data'
import './style.css'
import './theme.css'

type Screen = 'map' | 'routes' | 'inter' | 'fav' | 'route' | 'stop' | 'search' | 'planner'
type Page = { screen: Screen; choice?: Choice; stop?: Stop; term?: string; onLine?: boolean }
const q = new URLSearchParams(location.search)
const initial: Page = q.has('map')
  ? { screen: 'map' }
  : q.has('inter')
    ? { screen: 'inter' }
    : {
        screen: 'route',
        choice: q.has('route')
          ? { route: q.get('route')!, code: q.get('dir') || undefined, stop: q.get('stop') || undefined }
          : DEFAULT,
      }
const empty: Directory = { catalog: [], stops: [], lines: {} }
const noUnits: Unit[] = []
const home = { lat: 54.7365, lng: 55.959 }
const tabs = [
  ['map', 'Карта', MapIcon],
  ['routes', 'Маршруты', RouteIcon],
  ['inter', 'Межгород', BusFront],
  ['fav', 'Избранное', Heart],
] as const
const urlFor = (p: Page) =>
  p.choice
    ? '?route=' + p.choice.route + '&dir=' + (p.choice.code || '') + '&stop=' + (p.choice.stop || '')
    : p.screen === 'map' || p.screen === 'inter'
      ? '?' + p.screen
      : '/'
const fallback = starter as Detail
const loadFavorites = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem('saved') || '[]')
  } catch {
    return []
  }
}

export default function App() {
  const [page, setPage] = useState<Page>(initial)
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  const [prefs, setPrefs] = useState(preferences)
  const [settings, setSettings] = useState(false)
  const [stored, setStored] = useState(true)
  const [estimate, setEstimate] = useState(false)
  function changePrefs(next: Preferences) {
    setPrefs(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setStored(true)
    } catch {
      setStored(false)
    }
  }
  const [me, setMe] = useState<Point>()
  useEffect(() => {
    const theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#141d2e' : '#ffffff')
    try {
      localStorage.setItem('theme', theme)
    } catch {
      setStored(false)
    }
  }, [dark])
  const [rev, refresh] = useState(0),
    [now, setNow] = useState(Date.now)
  const [fav, setFav] = useState(loadFavorites)
  const [fit, setFit] = useState(0),
    [focus, setFocus] = useState<Point>(),
    [center, setCenter] = useState<Point>(home)
  const [region, setRegion] = useState(''),
    [filter, setFilter] = useState(0)
  const onLine = !!page.onLine
  const [toast, say] = useState(''),
    [sheet, setSheet] = useState(1),
    [locateReq, locate] = useState(0)
  const [justUpdated, animate] = useState(false)
  const scroll = useRef<HTMLDivElement>(null),
    drag = useRef(0)
  const { screen, choice } = page,
    term = page.term || ''
  const directory = useApi<Directory>('directory', 0, rev)
  const all = directory.data ?? empty
  const regions = useApi<{ name: string; id: string }[]>('regions', 0, rev)
  const local = useApi<{ catalog: Route[] } & Point>(region ? 'region/' + region : undefined, 0, rev)
  const live = useApi<Unit[]>(
    choice && !prefs.others ? undefined : 'live',
    prefs.eco ? 30000 : choice ? 15000 : 8000,
    rev,
  )
  const fleet = useApi<Unit[]>(choice ? 'fleet/' + choice.route : undefined, prefs.interval * 1000, rev)
  const updated = fleet.at ?? live.at
  const route = useApi<Detail>(choice ? 'route/' + choice.route : undefined, 0, rev)
  const detail = useMemo(() => {
    if (!choice || route.data) return route.data
    return choice.route === '273' ? fallback : stopDiagram(all, choice.route)
  }, [all, route.data, choice?.route])
  const noPositions = choice ? !!fleet.error && (!prefs.others || !!live.error) : !!live.error
  const vehicles = live.data || noUnits
  const selectedUnits = useMemo(
    () => routeFleet(choice?.route, fleet.data, vehicles),
    [fleet.data, vehicles, choice?.route],
  )
  const others = useMemo(
    () => (choice && prefs.others ? vehicles.filter((u) => u.route !== choice.route) : noUnits),
    [vehicles, choice?.route, prefs.others],
  )
  const race =
    detail?.races.find((r) => r.code === (choice?.code ?? selectedUnits[0]?.code)) ?? detail?.races[0]
  const stop = race?.stops.find((s) => s.id === choice?.stop) ?? race?.stops[0] ?? page.stop
  const forecast = useApi<Forecast[]>(
    screen === 'stop' && stop ? 'forecast/' + stop.id : undefined,
    15000,
    rev,
  )
  const [a, setA] = useState<Stop>(),
    [b, setB] = useState<Stop>()
  const itineraries = useMemo(() => (a && b ? plan(all, a, b) : []), [a, b, all])
  const activeTab = choice
    ? intercity(detail?.num || '')
      ? 'inter'
      : 'routes'
    : screen === 'stop'
      ? 'map'
      : screen
  const setScreen = (p: Page, replace = false) => {
    if (replace) history.replaceState({ ...p, depth: history.state?.depth || 0 }, '', urlFor(p))
    else history.pushState({ ...p, depth: (history.state?.depth || 0) + 1 }, '', urlFor(p))
    setPage(p)
  }
  const go = (p: Page) => {
    setScreen(p)
    setFilter(0)
    setFocus(undefined)
    setFit((n) => n + 1)
  }
  const back = () => {
    if (history.state?.depth) history.back()
    else go({ screen: choice && intercity(detail?.num || '') ? 'inter' : 'map' })
  }
  const choose = (c: Choice) => {
    setScreen({ screen: 'route', choice: c }, true)
    if (scroll.current) scroll.current.scrollTop = 0
    if (choice?.code !== c.code) setFocus(undefined)
  }
  const openRoute = (route: string, code?: string, s?: string) => {
    go({ screen: 'route', choice: route === '273' && !code && !s ? DEFAULT : { route, code, stop: s } })
  }
  const openStop = (s: Stop) => go({ screen: 'stop', stop: s })
  const toggle = (key: string) => {
    const next = fav.includes(key) ? fav.filter((x) => x !== key) : [...fav, key]
    setFav(next)
    try {
      localStorage.setItem('saved', JSON.stringify(next))
    } catch {
      say('Не удалось сохранить в браузере')
    }
  }
  const showUnit = (u: Unit, target?: string) => {
    const same = choice?.route === u.route && choice.code === u.code
    const c = {
      route: u.route,
      code: u.code,
      unit: u.id,
      stop: target ?? (same ? stop?.id : undefined),
      followNext: !target && (!same || choice?.followNext),
    }
    if (choice?.route === u.route) choose(c)
    else go({ screen: 'route', choice: c })
    setFocus({ lat: u.lat, lng: u.lng })
    setSheet(1)
  }
  useEffect(() => {
    if (!history.state?.screen) history.replaceState({ ...initial, depth: 0 }, '', location.href)
    const pop = () => {
      setPage(history.state?.screen ? history.state : initial)
      setFocus(undefined)
      setFilter(0)
      setFit((n) => n + 1)
    }
    window.addEventListener('popstate', pop)
    const timer = setInterval(() => setNow(Date.now()), 10000)
    return () => {
      clearInterval(timer)
      window.removeEventListener('popstate', pop)
    }
  }, [])
  useEffect(() => {
    setSheet(['routes', 'inter', 'fav', 'search', 'planner'].includes(screen) ? 2 : 1)
    if (scroll.current) scroll.current.scrollTop = 0
  }, [screen, choice?.route, page.stop?.id])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => say(''), 3800)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    if (screen === 'map' && local.data) setFocus({ lat: local.data.lat, lng: local.data.lng })
  }, [local.data?.lat, region])
  const linked = useMemo(() => {
    const map = new Map<string, Route[]>()
    for (const r of all.catalog) {
      const ids = new Set((all.lines[r.id] || []).flatMap(([, ...ids]) => ids.map(String)))
      for (const id of ids) {
        if (!map.has(id)) map.set(id, [])
        map.get(id)!.push(r)
      }
    }
    return map
  }, [all])
  const nearby = useMemo(
    () =>
      ['map', 'fav', 'search'].includes(screen)
        ? all.stops.map((s) => ({ s, d: dist(center, s) })).sort((a, b) => a.d - b.d)
        : [],
    [center, all, screen],
  )
  const query = norm(term)
  const words = term.split(/\s+/).map(norm).filter(Boolean)
  const regionLines = useMemo(() => {
    const points = new Map(all.stops.map((s) => [+s.id, s]))
    return new Set(
      all.catalog
        .filter((r) => {
          if (intercity(r.num)) return true
          const line = all.lines[r.id]?.[0]
          if (!line || r.type !== 1) return false
          const [, ...ids] = line
          const a = points.get(ids[0]),
            b = points.get(ids[ids.length - 1])
          return a && b && dist(a, b) >= (parseInt(r.num) >= 100 && parseInt(r.num) < 200 ? 8000 : 28000)
        })
        .map((r) => r.id),
    )
  }, [all])
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const u of vehicles) result.set(u.route, (result.get(u.route) || 0) + 1)
    return result
  }, [vehicles])
  const routeList = (
    screen === 'route' || screen === 'map' || screen === 'stop' || screen === 'planner'
      ? []
      : screen === 'routes' && region
        ? local.data?.catalog || []
        : all.catalog
  ).filter((r) => {
    if (
      (screen === 'inter' && !regionLines.has(r.id)) ||
      (screen === 'fav' && !fav.includes('r' + r.id)) ||
      (filter && filter !== r.type)
    )
      return false
    if (onLine && !counts.has(r.id)) return false
    const name = norm(r.num + r.name)
    return !query || words.every((w) => name.includes(w))
  })
  const liveRoutes = counts
  routeList.sort((a, b) => {
    const score = (r: Route) =>
      Number(norm(r.num) === query) * 100 +
      Number(r.id === '273') * 10 +
      Number(fav.includes('r' + r.id)) * 5 +
      Number(liveRoutes.has(r.id)) * 2 +
      Number(screen === 'inter' && intercity(r.num)) * 3
    return score(b) - score(a)
  })
  const allowed = new Set(routeList.map((r) => r.id))
  const shown = choice
    ? noUnits
    : screen === 'inter' || screen === 'fav'
      ? vehicles.filter((v) => allowed.has(v.route))
      : vehicles.filter(
          (u) =>
            (!filter || filter === u.type) &&
            (!region || !local.data || local.data.catalog.some((r) => r.id === u.route)),
        )
  const onMap = screen === 'map'
  const searchMode = ['search', 'routes', 'inter', 'fav'].includes(screen)
  const clear = () => setScreen({ ...page, term: '' }, true)
  const search = (s: string) => setScreen({ ...page, term: s }, true)
  async function share() {
    try {
      const url = location.origin + location.pathname + urlFor(page)
      if (navigator.share) await navigator.share({ title: detail?.name, url })
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url)
        say('Ссылка скопирована')
      } else prompt('Ссылка на маршрут', url)
    } catch {}
  }
  const iconBack = (
    <button className="back icon" aria-label="Назад" onClick={back}>
      <ArrowLeft size={21} />
    </button>
  )
  const renderRoute = (r: Route) => {
    if (screen === 'fav')
      return (
        <FavoriteRoute
          key={r.id}
          route={r}
          now={now}
          rev={rev}
          live={vehicles}
          favorite={() => toggle('r' + r.id)}
          open={() => openRoute(r.id)}
          track={showUnit}
        />
      )
    const count = counts.get(r.id) || 0
    return (
      <div key={r.id} className="list-row">
        <button onClick={() => openRoute(r.id)}>
          <Badge type={r.type} num={r.num} />
          <span className="grow">
            <strong>{r.name}</strong>
            {count > 0 && <small className="green">На линии · {count}</small>}
          </span>
        </button>
        <Favorite active={fav.includes('r' + r.id)} toggle={() => toggle('r' + r.id)} />
      </div>
    )
  }
  const renderStop = (s: Stop, d?: number) => {
    const lines = linked.get(s.id) ?? []
    return (
      <div key={s.id} className="list-row">
        <button onClick={() => openStop(s)}>
          <span className="circle">
            <MapPin size={20} />
          </span>
          <span className="grow">
            <strong>{stopName(s.name)}</strong>
            <span className="chips">
              {d !== undefined && <small>{meters(d)}</small>}
              {lines.slice(0, 4).map((r) => (
                <i className={'type' + r.type} key={r.id}>
                  {r.num}
                </i>
              ))}
              {lines.length > 4 && <small>+{lines.length - 4}</small>}
            </span>
          </span>
        </button>
        <Favorite active={fav.includes('s' + s.id)} toggle={() => toggle('s' + s.id)} />
      </div>
    )
  }
  const filterBar = (
    <div className="filter-bar">
      {['Все', 'Автобусы', 'Троллейбусы', 'Трамваи'].map((name, i) => (
        <button className={filter === i ? 'on' : ''} onClick={() => setFilter(i)} key={name}>
          {name}
        </button>
      ))}
    </div>
  )
  const regionSelect = (
    <label className="region">
      <MapPin size={16} />
      {regions.data?.find((r) => r.id === region)?.name || 'Все районы'}
      <ChevronDown size={16} />
      <select
        value={region}
        aria-label="Город или район"
        onChange={(e) => {
          setRegion(e.target.value)
          if (!e.target.value && onMap) setFocus(home)
        }}
      >
        <option value="">Все районы</option>
        {regions.data?.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  )
  const planEntry = (
    <button
      className="directions"
      title="Как доехать"
      aria-label="Как доехать"
      onClick={() => go({ screen: 'planner' })}
    >
      <CornerUpRight size={22} strokeWidth={2.6} />
    </button>
  )
  const searchBox = (
    <div className="searchbox">
      {searchMode ? (
        <>
          <Search size={21} />
          <input
            aria-label="Поиск"
            autoFocus={screen === 'search'}
            placeholder={screen === 'inter' ? 'Номер или город' : 'Маршрут или остановка'}
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') back()
            }}
          />
          {(term || screen === 'search') && (
            <button className="icon" aria-label="Очистить" onClick={term ? clear : back}>
              <X size={18} />
            </button>
          )}
        </>
      ) : (
        <button className="search-btn" onClick={() => go({ screen: 'search' })}>
          <Search size={21} />
          Маршрут или остановка
        </button>
      )}
      {planEntry}
    </div>
  )
  function listView() {
    const stops = nearby.filter(({ s }) =>
      screen === 'fav'
        ? fav.includes('s' + s.id) && norm(s.name).includes(query)
        : screen === 'search' && query && norm(s.name).includes(query),
    )
    return (
      <div className="listing">
        <div className="row heading">
          {screen === 'search' && iconBack}
          <h2>
            {screen === 'routes'
              ? 'Маршруты'
              : screen === 'inter'
                ? 'Межгород'
                : screen === 'fav'
                  ? 'Избранное'
                  : query
                    ? 'Результаты'
                    : 'Поиск'}
          </h2>
          <div className="grow" />
          {screen === 'routes' ? (
            regionSelect
          ) : screen === 'inter' ? (
            <button
              className={'live-filter ' + (onLine ? 'on' : '')}
              aria-pressed={onLine}
              onClick={() => setScreen({ ...page, onLine: !onLine }, true)}
            >
              <i />
              На линии
            </button>
          ) : null}
        </div>
        {screen === 'routes' && filterBar}
        {screen === 'inter' && (
          <>
            <button className="build" onClick={() => go({ screen: 'planner' })}>
              <RouteIcon size={18} /> Подобрать поездку <ChevronRight size={17} />
            </button>
            <h3>Междугородние и пригородные автобусы</h3>
          </>
        )}
        {directory.error || (screen === 'routes' && local.error) ? (
          <Failure retry={() => refresh(rev + 1)} />
        ) : directory.loading || (screen === 'routes' && local.loading) ? (
          <Loading />
        ) : (
          <>
            {screen === 'inter' && onLine ? (
              vehicles
                .filter((u) => allowed.has(u.route))
                .sort((a, b) => Number(intercity(b.num)) - Number(intercity(a.num)))
                .map((u) => (
                  <div className="list-row" key={u.id}>
                    <button onClick={() => showUnit(u)}>
                      <Badge num={u.num} />
                      <span className="grow">
                        <strong>
                          {pretty(u.from)} → {pretty(u.to)}
                        </strong>
                        <small>
                          {u.plate} · {u.speed} км/ч · {u.time}
                        </small>
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  </div>
                ))
            ) : (
              <>
                {stops.length > 0 && (
                  <>
                    <h3>Остановки</h3>
                    {stops.slice(0, screen === 'fav' ? 100 : 10).map(({ s }) => renderStop(s))}
                  </>
                )}
                {routeList.length > 0 && (screen === 'search' || stops.length > 0) && <h3>Маршруты</h3>}
                {routeList.map(renderRoute)}
              </>
            )}
            {!routeList.length &&
              !stops.length &&
              (onLine && live.error ? (
                <Failure retry={() => refresh(rev + 1)} />
              ) : (
                <div className="empty">
                  {screen === 'fav' && !term ? (
                    <>
                      <Heart />
                      Сохраняйте маршруты и остановки, нажимая на сердце
                    </>
                  ) : onLine ? (
                    'Нет подходящих автобусов с GPS'
                  ) : (
                    'Ничего не найдено'
                  )}
                </div>
              ))}
          </>
        )}
      </div>
    )
  }
  function stopView(s: Stop) {
    const routes = linked.get(s.id) || []
    return (
      <div className="listing">
        <div className="row heading">
          {iconBack}
          <h2 className="grow">{stopName(s.name)}</h2>
          <Favorite active={fav.includes('s' + s.id)} toggle={() => toggle('s' + s.id)} />
        </div>
        <h3>Ближайшие прибытия</h3>
        {forecast.loading ? (
          <Loading />
        ) : forecast.error ? (
          <Failure retry={() => refresh(rev + 1)} />
        ) : forecast.data?.length ? (
          forecast.data.map((f, i) => (
            <div className="list-row" key={i}>
              <button onClick={() => openRoute(f.route, f.code, s.id)}>
                <Badge type={f.type} num={f.num} />
                <span className="grow">
                  <strong>{f.to}</strong>
                  <small>Прогноз на {f.time}</small>
                </span>
                <b className="green">{eta(f, now)}</b>
              </button>
            </div>
          ))
        ) : (
          <p>Пока нет прогноза для этой остановки</p>
        )}
        <h3>Маршруты остановки</h3>
        {routes.map((r) => (
          <div className="list-row" key={r.id}>
            <button
              onClick={() =>
                openRoute(r.id, all.lines[r.id].find(([, ...ids]) => ids.includes(+s.id))?.[0], s.id)
              }
            >
              <Badge type={r.type} num={r.num} />
              <span className="grow">
                <strong>{r.name}</strong>
              </span>
              <ChevronRight size={16} />
            </button>
          </div>
        ))}
      </div>
    )
  }
  function planner() {
    return (
      <div className="listing planner">
        <div className="heading row">
          {iconBack}
          <h2>Как доехать</h2>
        </div>
        <div className="inputs">
          <PointInput placeholder="Откуда" all={all} value={a} change={setA} />
          <PointInput placeholder="Куда" all={all} value={b} change={setB} />
          <button
            title="Поменять местами"
            onClick={() => {
              setA(b)
              setB(a)
            }}
          >
            <ArrowUpDown size={20} />
          </button>
        </div>
        {a && b ? (
          itineraries.length ? (
            <>
              <h3>{itineraries[0].length === 1 ? 'Без пересадок' : 'С одной пересадкой'}</h3>
              {itineraries.map((parts, i) => (
                <div className="journey" key={i}>
                  {parts.map(({ route: r, code, from, to, n }) => (
                    <button key={r.id} onClick={() => openRoute(r.id, code, from.id)}>
                      <Badge type={r.type} num={r.num} />
                      <span className="grow">
                        <strong>
                          {from.name} → {to.name}
                        </strong>
                        <small>
                          {n} ост. · {r.name}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              ))}
              <p>Варианты по схеме движения. Проверьте отправление каждого рейса.</p>
            </>
          ) : (
            <p>Нет подходящего маршрута с одной пересадкой или без неё.</p>
          )
        ) : (
          <p>Выберите две остановки из списка</p>
        )}
      </div>
    )
  }
  function panel() {
    if (choice)
      return detail && race && stop ? (
        <RoutePanel
          key={choice.route}
          me={me}
          locate={() => locate((n) => n + 1)}
          route={detail}
          race={race}
          stop={stop}
          units={selectedUnits}
          estimate={estimate}
          selected={choice.unit}
          rev={rev}
          now={now}
          fav={fav.includes('r' + choice.route)}
          toggle={() => toggle('r' + choice.route)}
          back={back}
          change={choose}
          autoStop={!choice.stop || !!choice.followNext}
          share={share}
          stopPage={openStop}
          failed={noPositions}
          showUnit={showUnit}
        />
      ) : route.loading ? (
        <Loading />
      ) : (
        <div className="listing">
          {iconBack}
          {route.error ? <Failure retry={() => refresh(rev + 1)} /> : <p>Схема маршрута отсутствует</p>}
        </div>
      )
    if (screen === 'stop' && stop) return stopView(stop)
    if (screen === 'planner') return planner()
    if (onMap)
      return (
        <div className="listing">
          <div className="row heading">
            <h2>Рядом на карте</h2>
            <span className="grow" />
            {regionSelect}
          </div>
          {filterBar}
          <button className="build" onClick={() => locate(locateReq + 1)}>
            <LocateFixed size={18} /> {me ? 'Выключить геолокацию' : 'Найти меня'}
          </button>
          <h3>Остановки от центра карты</h3>
          {directory.error ? (
            <Failure retry={() => refresh(rev + 1)} />
          ) : directory.loading ? (
            <Loading />
          ) : (
            nearby
              .filter(({ s }) => !filter || linked.get(s.id)?.some((r) => r.type === filter))
              .slice(0, 30)
              .map(({ s, d }) => renderStop(s, d))
          )}
        </div>
      )
    return listView()
  }
  function dragEnd(e: PointerEvent) {
    const delta = e.clientY - drag.current
    setSheet(
      Math.abs(delta) < 14 ? (sheet === 1 ? 2 : 1) : Math.max(0, Math.min(2, sheet + (delta < 0 ? 1 : -1))),
    )
  }
  return (
    <div className={'app size' + sheet + (prefs.arrows ? '' : ' hide-direction')}>
      <header>
        <button className="brand" onClick={() => go(initial)}>
          <img alt="" src="/bus.svg" />
          Транспорт РБ
        </button>
        <nav>
          {tabs.map(([name, label, Icon]) => (
            <button
              key={name}
              onClick={() => go({ screen: name })}
              className={activeTab === name ? 'active' : ''}
            >
              <Icon size={20} />
              {label}
            </button>
          ))}
        </nav>
        <button
          className="refresh"
          title="Обновить данные"
          aria-label="Обновить данные"
          onClick={() => {
            refresh(rev + 1)
            animate(true)
            setTimeout(() => animate(false), 850)
          }}
        >
          <i className={noPositions ? 'bad' : ''} />
          {noPositions ? 'GPS недоступен' : updated ? 'Обновлено в ' + clock(updated) : 'Обновление'}
          <RefreshCw className={justUpdated ? 'spin' : ''} size={16} />
        </button>
      </header>
      <main>
        <button
          className="theme-toggle"
          aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
          title={dark ? 'Светлая тема' : 'Тёмная тема'}
          onClick={() => setDark(!dark)}
        >
          {dark ? <Sun size={21} /> : <Moon size={21} />}
        </button>
        <TransitMap
          prefs={prefs}
          openSettings={() => setSettings(true)}
          onEstimate={setEstimate}
          races={detail?.races}
          dark={dark}
          mode={screen}
          fit={fit}
          focus={focus}
          zoom={choice?.unit ? 14 : screen === 'inter' ? 7 : undefined}
          race={race}
          active={stop}
          units={choice ? selectedUnits : shown}
          selected={choice?.unit}
          others={others}
          stops={all.stops}
          center={setCenter}
          onUnit={showUnit}
          offline={noPositions}
          onStop={(s) => {
            if (choice) choose({ ...choice, stop: s.id, followNext: false })
            else openStop(s)
            setSheet(1)
          }}
          notify={say}
          locateReq={locateReq}
          locate={setMe}
          showMap={() => setSheet(1)}
        />
        <section className="sidebar">
          {searchBox}
          <section className="card">
            <button
              className="handle"
              aria-label="Изменить размер панели"
              onPointerDown={(e) => {
                drag.current = e.clientY
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerUp={dragEnd}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setSheet(sheet === 2 ? 1 : 2)
              }}
            >
              <i />
            </button>
            <div className="scroll" ref={scroll}>
              {panel()}
            </div>
          </section>
        </section>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </main>
      {settings && (
        <Settings
          value={prefs}
          change={changePrefs}
          dark={dark}
          theme={setDark}
          close={() => setSettings(false)}
          saved={stored}
        />
      )}
    </div>
  )
}
function PointInput({
  all,
  value,
  change,
  placeholder,
}: {
  all: Directory
  value?: Stop
  change: (s?: Stop) => void
  placeholder: string
}) {
  const [term, set] = useState('')
  const options = term
    ? all.stops
        .filter((s) => norm(s.name).includes(norm(term)))
        .sort((a, b) => a.name.length - b.name.length)
        .slice(0, 12)
    : []
  return (
    <div className="field">
      <MapPin size={18} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value?.name ?? term}
        onChange={(e) => {
          change(undefined)
          set(e.target.value)
        }}
      />
      {(value || term) && (
        <button
          aria-label={'Очистить ' + placeholder}
          onClick={() => {
            set('')
            change(undefined)
          }}
        >
          <X size={15} />
        </button>
      )}
      {term && (
        <div className="options">
          {options.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                change(s)
                set('')
              }}
            >
              {s.name} <small>№ {s.id}</small>
            </button>
          ))}
          {!options.length && <p>Нет остановок</p>}
        </div>
      )}
    </div>
  )
}
