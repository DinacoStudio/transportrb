import { mkdirSync, writeFileSync, readFileSync, existsSync, renameSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { read, routes, stop, route, shape } from './transport.mjs'

const region = process.argv[2] || 'all'
if (!/^(all|\d+)$/.test(region)) throw new Error('Укажите код региона')
mkdirSync('data', { recursive: true })
const file = 'data/' + region + '.json'
const temp = file + '.tmp'
const catalog = await routes(region === 'all' ? '' : region)
const index = existsSync(temp)
  ? JSON.parse(readFileSync(temp, 'utf8'))
  : { region, updated: new Date().toISOString(), stops: {}, lines: {} }
index.catalog = catalog
console.log('Маршрутов', catalog.length)
let missing = 0
for (const r of [...catalog].sort((a, b) => parseInt(b.num) - parseInt(a.num))) {
  if (index.lines[r.id]) continue
  try {
    const detail = await read('getRoute', { mr_id: r.id })
    if (r.id === '273')
      writeFileSync('data/595.json', JSON.stringify({ ...route(detail), races: detail.races.map(shape) }))
    const races = detail.races.filter((race) => race.stopList.length > 1)
    index.lines[r.id] = races.map((race) => {
      for (const s of race.stopList) index.stops[s.st_id] = stop(s)
      return [race.rl_racetype, ...race.stopList.map((s) => +s.st_id)]
    })
  } catch (err) {
    missing++
    console.warn(r.id, err.message)
    if (missing > 8) throw err
  }
  if (Object.keys(index.lines).length % 10 === 0) {
    console.log(Object.keys(index.lines).length, Object.keys(index.stops).length)
    writeFileSync(temp, JSON.stringify(index))
  }
  await pause(900)
}
writeFileSync(temp, JSON.stringify(index))
renameSync(temp, file)
console.log('Индекс сохранён', file, 'Пропущено', missing)
if (region === 'all') {
  const list = (await read('getOkatoList')).map((o) => ({ id: o.ok_id, name: o.ok_title.replace(/^г\.\s*/, '') }))
  const regions = {}
  for (const { id } of list) {
    const [center] = await read('getRegionCenter', { ok_id: id })
    const ids = (await routes(id)).map((r) => r.id)
    regions[id] = { lat: +center.centerLat, lng: +center.centerLong, ids }
    await pause(900)
  }
  writeFileSync('data/regions.json', JSON.stringify({ list, regions }))
}
