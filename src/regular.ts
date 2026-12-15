// Regular scheduled runs, checked on 14.12.2026 against the station's individual trip pages.
// Missing or contradictory times are left blank. Never used as vehicle positions.
import { minutes, type Prediction, type Timetable } from './data'
export const station = 'https://xn----7sbafca9axlzb3ar7k.xn--p1ai/kp-kandry/raspisanie-avtobusov/'
const runs = {
  A: {
    ids: '2500 2555 2503 2482 2481 2459 2456 2458 2462 2469 1889 5505 1897 1899 1680',
    trips: [
      ['123456', '05:30 06:12 06:26 06:34 06:42 06:51 07:02 07:05 07:12 07:25 07:36 07:54 08:06 - 08:45'],
      ['123456', '15:05 15:45 15:57 16:05 16:13 16:21 16:32 - 16:42 16:55 17:04 17:22 17:33 - 18:10'],
      ['0', '06:25 07:05 - - - 07:40 - - - 08:15 - 08:40 - - 09:30'],
    ],
  },
  B: {
    ids: '1680 1827 5506 2433 2467 2464 2461 2505 5796 2480 2535 2500',
    trips: [
      ['123456', '09:00 09:39 09:50 10:08 10:18 10:31 - 10:41 10:52 11:02 11:29 12:10'],
      ['0123456', '11:45 - 12:35 - 13:01 - - - 13:37 - 14:20 15:00'],
      ['0123456', '19:10 19:47 19:58 20:16 20:25 20:38 - 20:48 20:59 21:07 21:32 22:15'],
    ],
  },
}
export function regular(code: string, date: string): Timetable[] {
  const run = runs[code as 'A' | 'B']
  if (!run) return []
  const dow = String(new Date(date + 'T12:00Z').getUTCDay())
  const trips = run.trips.filter(([days]) => days.includes(dow))
  return run.ids.split(' ').map((id, i) => ({
    id,
    name: '',
    times: trips.map((t) => t[1].split(' ')[i]).filter((t) => t && t !== '-'),
  }))
}

// Extend only an identifiable 595 run, using scheduled travel time from the
// last stop for which the portal has supplied a prediction.
export function terminal595(code: string, date: string, upcoming: Prediction[], last: string) {
  const run = runs[code as 'A' | 'B']
  const anchor = upcoming.at(-1)
  if (!run || !anchor || anchor.approximate || anchor.id === last) return
  const ids = run.ids.split(' ')
  const index = ids.indexOf(anchor.id)
  if (index < 0 || ids.at(-1) !== last) return
  const dow = String(new Date(date + 'T12:00Z').getUTCDay())
  const matches = run.trips
    .filter(([days]) => days.includes(dow))
    .map(([, row]) => row.split(' '))
    .filter((times) => times[index] !== '-' && Math.abs(minutes(times[index]) - minutes(anchor.time)) <= 60)
  if (matches.length !== 1) return
  const times = matches[0]
  const arrival = minutes(anchor.time) + minutes(times.at(-1)!) - minutes(times[index])
  if (!Number.isFinite(arrival) || arrival < 0 || arrival >= 1440) return
  return String(Math.floor(arrival / 60)).padStart(2, '0') + ':' + String(arrival % 60).padStart(2, '0')
}
