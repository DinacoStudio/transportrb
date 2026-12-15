import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  BusFront,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
  Heart,
  MapPin,
  Radio,
  Share2,
  WifiOff,
  TramFront,
  LocateFixed,
  Navigation2,
} from 'lucide-react'
import {
  clock,
  day,
  dist,
  eta,
  intercity,
  meters,
  minutes,
  pretty,
  stopName,
  types,
  useApi,
  waitTime,
  type Stop,
  type Point,
  type Race,
  type Choice,
  type Detail,
  type Forecast,
  type Prediction,
  type Timetable,
  type Unit,
} from './data'
import { regular, station } from './regular'

export function Badge({ type = 1, num }: { type?: number; num: string }) {
  return (
    <span className={'badge type' + type}>
      {type === 3 ? <TramFront size={18} /> : <BusFront size={18} />}
      {num}
    </span>
  )
}
export function Favorite({ active, toggle }: { active: boolean; toggle: () => void }) {
  return (
    <button
      className={'icon heart ' + (active ? 'active' : '')}
      aria-label={active ? 'Убрать из избранного' : 'В избранное'}
      aria-pressed={active}
      onClick={toggle}
    >
      <Heart size={21} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export const Loading = () => (
  <div className="loader" role="status" aria-label="Загрузка">
    <i />
  </div>
)
export function Failure({ retry }: { retry: () => void }) {
  return (
    <div className="empty">
      <WifiOff />
      Нет связи с Транспортом РБ
      <button className="link" onClick={retry}>
        Повторить
      </button>
    </div>
  )
}

type Props = {
  me?: Point
  locate: () => void
  route: Detail
  race: Race
  stop: Stop
  units: Unit[]
  estimate: boolean
  selected?: string
  rev: number
  now: number
  fav: boolean
  toggle: () => void
  back: () => void
  share: () => void
  change: (c: Choice) => void
  stopPage: (s: Stop) => void
  failed: boolean
  showUnit: (u: Unit) => void
  autoStop: boolean
}

export function RoutePanel({
  me,
  locate,
  route,
  race,
  stop,
  units,
  estimate,
  selected,
  rev,
  now,
  fav,
  toggle,
  back,
  share,
  change,
  stopPage,
  failed,
  showUnit,
  autoStop,
}: Props) {
  const [tab, setTab] = useState(0),
    [offset, setOffset] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const current = day(now),
    tomorrow = day(now + 86400000),
    date = day(now + offset * 86400000)
  const forecast = useApi<Forecast[]>('forecast/' + stop.id, 15000, rev)
  const scheduleURL = 'schedule/' + route.id + '?code=' + encodeURIComponent(race.code) + '&date='
  const today = useApi<Timetable[]>(scheduleURL + current, 0, rev)
  const next = useApi<Timetable[]>(scheduleURL + tomorrow, 0, rev)
  const later = useApi<Timetable[]>(offset > 1 ? scheduleURL + date : undefined, 0, rev)
  const fallback = route.id === '273'
  const timesFor = (data: Timetable[] | undefined, d: string) =>
    data?.length ? data : fallback ? regular(race.code, d) : []
  const at = (table: Timetable[], s: Stop) => table.find((t) => t.id === s.id)?.times || []
  const nowM = minutes(clock(now))
  const todayTable = timesFor(today.data, current),
    nextTable = timesFor(next.data, tomorrow)
  const table = offset === 0 ? todayTable : offset === 1 ? nextTable : timesFor(later.data, date)
  const nextTime = at(todayTable, stop).find((t) => minutes(t) >= nowM)
  const plan = nextTime || at(nextTable, stop)[0]
  const wait = plan ? minutes(plan) - nowM + (nextTime ? 0 : 1440) : 0
  const dayLabel = nextTime ? 'Сегодня' : 'Завтра'
  const mine = units.filter((u) => u.code === race.code)
  const vehicle = selected ? mine.find((u) => u.id === selected) : mine[0]
  const predictions = useApi<Prediction[]>(vehicle ? 'vehicle/' + vehicle.id : undefined, 15000, rev)
  useEffect(() => {
    const upcoming = predictions.data?.find((t) => race.stops.some((s) => s.id === t.id))
    if (autoStop && upcoming) change({ route: route.id, code: race.code, unit: selected, stop: upcoming.id })
  }, [predictions.data, autoStop])
  const arrival =
    predictions.data?.find((t) => t.id === stop.id) ??
    (!selected ? forecast.data?.find((a) => a.route === route.id && a.code === race.code) : undefined)
  const fallbackUsed = fallback && !(offset === 0 ? today : offset === 1 ? next : later).data?.length
  const first = race.stops[0],
    last = race.stops.at(-1)!
  const index = race.stops.indexOf(stop)
  const dest = pretty(race.to),
    origin = pretty(race.from)
  const switchRace = (other: Race) => {
    const target =
      other.stops.find((s) => s.name === stop.name) ??
      other.stops.find((s) => dist(s, stop) < 300) ??
      other.stops[0]
    change({ route: route.id, code: other.code, stop: target.id })
  }
  const choose = (s: Stop) => change({ route: route.id, code: race.code, stop: s.id, unit: selected })
  const closest = me && race.stops.reduce((a, b) => (dist(me, b) < dist(me, a) ? b : a))
  const opposite = route.races.find((r) => r.from === race.to && r.to === race.from && r.code !== race.code)
  const reverse = opposite ?? route.races[(route.races.indexOf(race) + 1) % route.races.length]
  const displayName =
    route.id === '273'
      ? 'через Кандры'
      : (route.name.match(/(?:через|ч\/з)\s+.+/i)?.[0] ??
        (intercity(route.num)
          ? 'Междугородний маршрут'
          : types[route.type] + ' · ' + race.stops.length + ' ост.'))
  const missing = forecast.error || failed
  useEffect(() => {
    setShowAll(false)
  }, [race.code])
  const empty = !fallback && today.loading
  const days = [
    'Сегодня',
    'Завтра',
    ...Array.from({ length: 5 }, (_, i) =>
      new Date(day(now + (i + 2) * 86400000) + 'T12:00Z').toLocaleDateString('ru', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
    ),
  ]
  return (
    <>
      <div className="route-head">
        <div className="row toolbar">
          <button className="icon back" aria-label="Назад" onClick={back}>
            <ArrowLeft size={21} />
          </button>
          <Badge type={route.type} num={route.num} />
          <span className="category">{intercity(route.num) ? 'Межгород' : types[route.type]}</span>
          <div className="grow" />
          <button className="icon" aria-label="Поделиться" onClick={share}>
            <Share2 size={20} />
          </button>
          <Favorite active={fav} toggle={toggle} />
        </div>
        <div className="row title-row">
          <div className="grow">
            <h1 className={dest.length + origin.length > 32 ? 'long' : ''}>
              {origin} <ArrowRight size={22} strokeWidth={2.25} /> {dest}
            </h1>
            <div className="sub">{race.path.length ? displayName : 'Схема по остановкам · ' + race.stops.length + ' ост.'}</div>
          </div>
          {route.races.length > 1 && (
            <button
              className="switch"
              aria-label="Сменить направление"
              title="Сменить направление"
              onClick={() => switchRace(reverse)}
            >
              <ArrowRightLeft size={20} />
            </button>
          )}
        </div>
        {route.races.length > 2 && (
          <label className="select-line">
            Вариант {race.code} · {race.stops.length} ост.
            <ChevronDown size={16} />
            <select
              aria-label="Вариант рейса"
              value={race.code}
              onChange={(e) => switchRace(route.races.find((r) => r.code === e.target.value)!)}
            >
              {route.races.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code} · {r.from} → {r.to} ({r.stops.length} ост.)
                </option>
              ))}
            </select>
          </label>
        )}
        <div className={'eta ' + (arrival ? 'online' : '')}>
          <div className="row">
            <label className="select-stop">
              <MapPin size={19} />
              <strong>{pretty(stop.name)}</strong>
              <ChevronDown size={17} />
              <select
                aria-label="Моя остановка"
                value={stop.id}
                onChange={(e) => choose(race.stops.find((s) => s.id === e.target.value)!)}
              >
                {race.stops.map((s, i) => (
                  <option value={s.id} key={i}>
                    {stopName(s.name)}
                  </option>
                ))}
              </select>
            </label>
            <span className="grow" />
            <span className="source-tag">
              {arrival ? <Radio size={14} /> : <Clock3 size={14} />}
              {arrival ? 'Прогноз' : plan ? 'По расписанию' : 'Ожидание'}
            </span>
          </div>
          {arrival || plan ? (
            <div className="row eta-metrics">
              <div className="grow">
                <b>{arrival ? eta(arrival, now) : waitTime(wait)}</b>
                <small>
                  {arrival
                    ? 'Прогноз прибытия к ' + arrival.time
                    : (index === 0 ? 'Отправление ' : 'Прибытие ') + dayLabel.toLowerCase() + ' в ' + plan}
                </small>
              </div>
              <button title="Открыть остановку" aria-label="Открыть остановку" onClick={() => stopPage(stop)}>
                <ChevronRight size={21} />
              </button>
            </div>
          ) : (
            <button className="eta-empty" onClick={() => stopPage(stop)}>
              {empty || forecast.loading
                ? 'Проверяем время…'
                : missing
                  ? 'Нет связи с порталом'
                  : 'Пока нет прогноза'}{' '}
              <ChevronRight size={18} />
            </button>
          )}
        </div>
        <div className="where">
          <button onClick={locate} aria-pressed={!!me} aria-label={me ? 'Выключить геолокацию' : 'Где я'}>
            <LocateFixed size={17} /> {me ? 'От меня до остановки · ' + meters(dist(me, stop)) : 'Где я'}
          </button>
          {me && closest && closest.id !== stop.id && (
            <button className="near-stop" onClick={() => choose(closest)}>
              Ближайшая · {pretty(closest.name)} · {meters(dist(me, closest))}
            </button>
          )}
        </div>
        {vehicle && (
          <div className="fleet">
            <div className="row">
              <button className="vehicle-link" onClick={() => setShowAll(!showAll)}>
                <Radio size={16} />
                {mine.length} на линии · {vehicle.plate} <ChevronDown size={15} />
              </button>
              <button className="link locate-bus" onClick={() => showUnit(vehicle)}>
                <LocateFixed size={16} /> На карте
              </button>
            </div>
            <small>
              {estimate && <strong className="estimate-note">≈ По скорости · </strong>}
              {vehicle.speed} км/ч · сигнал в {vehicle.time}
              {predictions.data?.[0]
                ? ' · ' + predictions.data[0].name + ' в ' + predictions.data[0].time
                : ''}
            </small>
            {showAll &&
              mine.map((u) => (
                <button key={u.id} onClick={() => showUnit(u)} className="bus-row">
                  <Navigation2 size={15} />
                  {u.plate} · {u.speed} км/ч · {u.time}
                </button>
              ))}
          </div>
        )}
        {!vehicle && (
          <div className={'no-gps ' + (selected ? 'lost' : '')}>
            <Radio size={15} />
            {failed
              ? 'Портал не передал координаты автобусов'
              : selected
                ? 'Автобус перестал передавать данные'
                : 'Нет GPS в этом направлении'}
          </div>
        )}
      </div>
      <div className="tabs">
        <button className={tab === 0 ? 'on' : ''} onClick={() => setTab(0)}>
          Остановки <small>{race.stops.length}</small>
        </button>
        <button className={tab === 1 ? 'on' : ''} onClick={() => setTab(1)}>
          <CalendarDays size={16} /> Расписание
        </button>
      </div>
      {tab === 0 ? (
        <div className="timeline">
          {race.stops.map((s, i) => {
            const pred = predictions.data?.find((a) => a.id === s.id)
            const times = at(todayTable, s)
            const time = times.find((t) => minutes(t) >= nowM) ?? at(nextTable, s)[0]
            return (
              <button
                className={
                  (stop.id === s.id ? 'chosen ' : '') + (s === first ? 'first' : s === last ? 'last' : '')
                }
                key={i}
                onClick={() => choose(s)}
              >
                <span className="track">
                  <i />
                </span>
                <span className="stop-title">{stopName(s.name)}</span>
                <time
                  className={pred ? 'green' : ''}
                  title={
                    pred
                      ? 'Прогноз'
                      : time
                        ? times.some((t) => minutes(t) >= nowM)
                          ? 'Сегодня'
                          : 'Завтра'
                        : 'Нет данных'
                  }
                >
                  {pred?.time || time || '—'}
                </time>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="schedule">
          <div className="day-picker">
            {days.map((d, i) => (
              <button key={d} className={offset === i ? 'on' : ''} onClick={() => setOffset(i)}>
                {d}
              </button>
            ))}
          </div>
          <div className="sub">{stopName(stop.name)} · местное время</div>
          <div className="times">
            {at(table, stop).map((t, i) => (
              <span className={offset === 0 && minutes(t) < nowM ? 'past' : ''} key={i}>
                {t}
              </span>
            ))}
          </div>
          {!at(table, stop).length && (
            <p>
              {(offset === 0 ? today : offset === 1 ? next : later).loading
                ? 'Загрузка…'
                : 'На эту дату расписание не опубликовано'}
            </p>
          )}
          <button className="link" onClick={() => stopPage(stop)}>
            Все маршруты остановки <ChevronRight size={15} />
          </button>
        </div>
      )}
      <div className="source">
        {fallbackUsed && (
          <>
            Плановые рейсы № 595 по данным{' '}
            <a href={station} target="_blank" rel="noreferrer">
              автовокзалов Башкирии
            </a>{' '}
            на 14.12.2026. Возможны изменения.{' '}
          </>
        )}
        Движение и прогнозы ·{' '}
        <a href="https://transportrb.ru/" target="_blank" rel="noreferrer">
          Транспорт РБ
        </a>
      </div>
    </>
  )
}
