import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LocateFixed, Radio } from 'lucide-react'
import { Badge, Favorite } from './RoutePanel'
import { eta, pretty, stopName, useApi, type Detail, type Prediction, type Route, type Unit } from './data'
import { sourceLabel, useTrip } from './onward'
import { gpsStatus, routeFleet } from './trips'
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
  // Keep the list height stable when a long trip scrolls out of view.
  const fleet = useApi<Unit[]>('fleet/' + route.id, 10000, rev, visible)
  const units = routeFleet(route.id, fleet.data, live)
  const vehicle = units.find((u) => u.id === selected) ?? units[0]
  const arrivals = useApi<Prediction[]>(vehicle ? 'vehicle/' + vehicle.id : undefined, 15000, rev, visible)
  const fallback = route.id === '273' ? (starter as Detail) : undefined
  const detail = useApi<Detail>(vehicle ? 'route/' + route.id : undefined, 0, rev, visible)
  const race = (detail.data ?? fallback)?.races.find((r) => r.code === vehicle?.code)
  const rows = useTrip(
    vehicle,
    race,
    arrivals.data,
    now,
    visible && units.filter((u) => u.code === vehicle?.code).length === 1,
  )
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
              {rows.some((a) => a.approximate) && (
                <small className="trip-key">≈ Расчётное время, уточняется в пути</small>
              )}
              {rows.map((a, i) => (
                <button
                  className={
                    'trip-stop' +
                    (a.index !== undefined && a.index === (race?.stops.length ?? 0) - 1 ? ' trip-end' : '') +
                    (a.approximate ? ' calculated' : '')
                  }
                  key={a.id + '-' + i}
                  onClick={() => track(vehicle, a.id)}
                >
                  <span>{stopName(a.name)}</span>
                  <time title={sourceLabel(a)}>
                    {a.approximate ? '≈ ' : ''}
                    {a.time}
                  </time>
                </button>
              ))}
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
