import { useEffect, useRef, type ReactNode } from 'react'
import {
  Moon,
  Sun,
  MapPin,
  BusFront,
  Navigation2,
  Gauge,
  Route,
  Timer,
  RotateCcw,
  X,
  Check,
} from 'lucide-react'
import './settings.css'

export const defaults = {
  predict: true,
  horizon: 90,
  interval: 5,
  arrows: true,
  stops: true,
  others: true,
  eco: false,
}
export type Preferences = typeof defaults
export const storageKey = 'transport.preferences.v1'
export function preferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
    const clean = { ...defaults }
    for (const key of ['predict', 'arrows', 'stops', 'others', 'eco'] as const)
      if (typeof saved[key] === 'boolean') clean[key] = saved[key]
    if ([30, 60, 90, 120].includes(saved.horizon)) clean.horizon = saved.horizon
    if ([5, 10, 20].includes(saved.interval)) clean.interval = saved.interval
    return clean
  } catch {
    return defaults
  }
}

type Props = {
  value: Preferences
  change: (value: Preferences) => void
  dark: boolean
  theme: (v: boolean) => void
  close: () => void
  saved: boolean
}

function Switch({
  label,
  detail,
  icon,
  on,
  toggle,
}: {
  label: string
  detail?: string
  icon: ReactNode
  on: boolean
  toggle: () => void
}) {
  return (
    <button className="pref-switch" role="switch" aria-label={label} aria-checked={on} onClick={toggle}>
      {icon}
      <span className="grow">
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <i />
    </button>
  )
}
function Options({
  label,
  values,
  value,
  change,
}: {
  label: string
  values: number[]
  value: number
  change: (n: number) => void
}) {
  return (
    <div className="pref-options" role="group" aria-label={label}>
      {values.map((n) => (
        <button key={n} aria-pressed={n === value} onClick={() => change(n)}>
          {n} с
        </button>
      ))}
    </div>
  )
}
export function Settings({ value: v, change, dark, theme, close, saved }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const set = (part: Partial<Preferences>) => change({ ...v, ...part })
  return (
    <dialog
      className="prefs"
      aria-labelledby="prefs-title"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="prefs-inner">
        <div className="pref-head row">
          <h2 className="grow" id="prefs-title">
            Настройки
          </h2>
          <button className="icon" aria-label="Закрыть настройки" onClick={close}>
            <X size={21} />
          </button>
        </div>
        <div className="pref-body">
          <h3>Движение транспорта</h3>
          <div className="pref-group">
            <Switch
              label="Прогноз движения"
              detail="Знак ≈ показывает расчётную позицию по скорости и линии маршрута."
              icon={<Route />}
              on={v.predict}
              toggle={() => set({ predict: !v.predict })}
            />
            {v.predict && (
              <div className="pref-choice">
                <span>Время прогноза после GPS-сигнала</span>
                <Options
                  label="Время прогноза"
                  values={[30, 60, 90, 120]}
                  value={v.horizon}
                  change={(horizon) => set({ horizon })}
                />
              </div>
            )}
            <div className="pref-choice">
              <span>
                <Timer /> Обновлять маршрут каждые
              </span>
              <Options
                label="Частота обновления"
                values={[5, 10, 20]}
                value={v.interval}
                change={(interval) => set({ interval })}
              />
            </div>
            <Switch
              label="Экономия заряда"
              detail="Меньше кадров и обновлений карты"
              icon={<Gauge />}
              on={v.eco}
              toggle={() => set({ eco: !v.eco })}
            />
          </div>
          <h3>Карта и оформление</h3>
          <div className="pref-group">
            <Switch
              label="Тёмная тема"
              icon={dark ? <Moon /> : <Sun />}
              on={dark}
              toggle={() => theme(!dark)}
            />
            <Switch
              label="Стрелки направления"
              icon={<Navigation2 />}
              on={v.arrows}
              toggle={() => set({ arrows: !v.arrows })}
            />
            <Switch
              label="Промежуточные остановки"
              icon={<MapPin />}
              on={v.stops}
              toggle={() => set({ stops: !v.stops })}
            />
            <Switch
              label="Другие маршруты"
              icon={<BusFront />}
              on={v.others}
              toggle={() => set({ others: !v.others })}
            />
          </div>
          <div className="pref-note">
            {saved
              ? 'Сохраняется на этом устройстве'
              : 'Хранилище недоступно. Изменения действуют до перезагрузки.'}
          </div>
        </div>
        <div className="pref-actions row">
          <button
            onClick={() => {
              change(defaults)
              theme(true)
            }}
          >
            <RotateCcw size={16} /> Сбросить
          </button>
          <button onClick={close}>
            <Check size={18} /> Готово
          </button>
        </div>
      </div>
    </dialog>
  )
}
