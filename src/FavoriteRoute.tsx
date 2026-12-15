import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LocateFixed, Radio } from 'lucide-react'
import { Badge, Favorite } from './RoutePanel'
import {
  day,
  eta,
  pretty,
  stopName,
  useApi,
  type Detail,
  type Prediction,
  type Route,
  type Unit,
} from './data'
import { terminal595 } from './regular'
import { gpsStatus, routeFleet, tripStops } from './trips'
import starter from '../data/595.json'
import './trips.css'

type Props = {
  route: Route
  live: Unit[]
  now: number
  rev: number
  favorite: () => void
  open: () => void
  track: (unit: Unit, stop?: string) => void
}

export function FavoriteRoute({ route, live, now, rev, favorite, open, track }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, show] = useState(false)
  const [selected, select] = useState('')
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => show(entry.isIntersecting), {
      rootMargin: '160px',
    })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const fleet = useApi<Unit[]>(visible ? 'fleet/' + route.id : undefined, 10000, rev)
  const units = routeFleet(route.id, fleet.data, live)
  const vehicle = units.find((u) => u.id === selected) ?? units[0]
  const arrivals = useApi<Prediction[]>(visible && vehicle ? 'vehicle/' + vehicle.id : undefined, 15000, rev)
  const fallback = route.id === '273' ? (starter as Detail) : undefined
  const detail = useApi<Detail>(
    visible && !fallback && vehicle && arrivals.data?.length === 0 ? 'route/' + route.id : undefined,
    0,
    rev,
  )
  const race = (fallback ?? detail.data)?.races.find((r) => r.code === vehicle?.code)
  const rows = tripStops(vehicle, race, arrivals.data, now)
  const terminal =
    fallback && race ? terminal595(race.code, day(now), rows, race.stops.at(-1)!.id) : undefined
  const first = rows[0]
  return (
    <div ref={ref} className="saved-route">
      <div className="list-row">
        <button onClick={() => (vehicle ? track(vehicle) : open())}>
          <Badge type={route.type} num={route.num} />
          <span className="grow">
            <strong>{vehicle ? pretty(vehicle.from) + ' → ' + pretty(vehicle.to) : route.name}</strong>
            {vehicle ? (
              <small className="green">На линии · {units.length}</small>
            ) : (
              <small>
                {fleet.loading ? 'Проверяем GPS…' : fleet.error ? 'GPS недоступен' : 'Нет машин с GPS'}
              </small>
            )}
          </span>
        </button>
        <Favorite active toggle={favorite} />
      </div>
      {vehicle && (
        <div className="trip-preview">
          <div className="row">
            <label className="trip-picker">
              <Radio size={16} /> {vehicle.plate || 'Автобус'}
              {units.length > 1 && (
                <>
                  <ChevronDown size={16} />
                  <select
                    aria-label={'Автобус №' + route.num}
                    value={vehicle.id}
                    onChange={(e) => select(e.target.value)}
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.plate} → {pretty(u.to)}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </label>
            <button className="link" onClick={() => track(vehicle)}>
              <LocateFixed size={16} /> На карте
            </button>
          </div>
          <div className="gps-status">{gpsStatus(vehicle, now)}</div>
          {first ? (
            <>
              <div className="row trip-heading">
                <b>{first.approximate ? 'Оценка по скорости' : 'Прогноз прибытия'}</b>
                <strong>{eta(first, now)}</strong>
              </div>
              {rows.slice(0, 5).map((a, i) => (
                <button className="trip-stop" key={a.id + '-' + i} onClick={() => track(vehicle, a.id)}>
                  <span>{stopName(a.name)}</span>
                  <time>
                    {a.approximate ? '≈ ' : ''}
                    {a.time}
                  </time>
                </button>
              ))}
              {terminal && (
                <div className="trip-end">
                  <span>{pretty(vehicle.to)} · оценка по расписанию</span>
                  <b>≈ {terminal}</b>
                </div>
              )}
            </>
          ) : (
            <div className="trip-pending">
              {arrivals.loading
                ? 'Загружаем прогноз…'
                : arrivals.error
                  ? 'Прогноз временно недоступен'
                  : 'Портал пока не дал прогноз этого рейса'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
