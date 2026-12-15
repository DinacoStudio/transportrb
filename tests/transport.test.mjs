import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
import { readFile } from 'node:fs/promises'

const baseURL = process.env.SITE_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
after(() => browser.close())
const errors = []
async function phone(t) {
  const page = await browser.newPage({
    ...devices['iPhone 13'],
    baseURL,
    timezoneId: 'Asia/Yekaterinburg',
    locale: 'ru-RU',
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(err.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  return page
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
const ready = async (p) => {
  await p.goto('/')
  await p.locator('.eta').waitFor()
}
test('Индекс направлений — координаты и остановки', async () => {
  const data = JSON.parse(await readFile('data/all.json', 'utf8'))
  const { list, regions } = JSON.parse(await readFile('data/regions.json', 'utf8'))
  const ids = new Set(data.catalog.map((r) => r.id))
  assert.ok(regions['80450'].ids.includes('273'))
  for (const { id } of list) {
    const region = regions[id]
    assert.ok(Number.isFinite(region.lat + region.lng))
    assert.ok(region.ids.every((route) => ids.has(route)))
  }
  assert.ok(data.catalog.length > 800)
  for (const route of data.catalog) {
    for (const [, ...stops] of data.lines[route.id]) {
      for (const id of stops) assert.ok(Number.isFinite(data.stops[id].lat))
    }
  }
  assert.equal(data.lines['273'][0].length, 16)
  assert.equal(data.lines['273'][1].length, 13)
})
test('При сбое портала доступны схема другого маршрута и расписание Кандров', async (t) => {
  const p = await phone(t)
  await p.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (/^\/api\/(directory|regions|region\/\d+)$/.test(url.pathname)) return route.continue()
    await route.fulfill({ status: 502, json: { error: 'transport_unavailable' } })
  })
  await ready(p)
  await p.locator('.refresh', { hasText: 'GPS недоступен' }).waitFor()
  await p.locator('.source-tag', { hasText: 'По расписанию' }).waitFor()
  await p.goto('/?route=278')
  await p.locator('.route-head .sub', { hasText: 'Схема по остановкам' }).waitFor()
  assert.ok((await p.locator('.timeline button').count()) >= 2)
  assert.equal(await p.locator('.vehicle').count(), 0)
})
test('Мобильная карта, поиск, маршрут 595, расписание, обратная остановка и избранное', async (t) => {
  const p = await phone(t)
  await ready(p)
  await p.waitForFunction(() => document.querySelectorAll('.leaflet-tile-loaded').length > 5)
  await click(p, 'Маршрут или остановка')
  await p.getByLabel('Поиск', { exact: true }).fill('595')
  await p.locator('.list-row button').filter({ hasText: 'Туймазы' }).first().click()
  await p.locator('h1', { hasText: 'Туймазы' }).waitFor()
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2555')
  assert.equal(await p.locator('.timeline button').count(), 15)
  await click(p, 'В избранное')
  await click(p, 'Сменить направление')
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2535')
  assert.equal(await p.locator('.timeline button').count(), 12)
  await click(p, 'Изменить размер панели')
  await click(p, 'Расписание')
  await click(p, 'Завтра')
  await p.locator('.times span').first().waitFor()
  await click(p, 'Избранное')
  await p.locator('.list-row .badge', { hasText: '595' }).waitFor()
  await click(p, 'Как доехать')
  for (const [field, term] of [
    ['Откуда', 'Кандры'],
    ['Куда', 'Уфа Юж'],
  ]) {
    await p.getByPlaceholder(field, { exact: true }).fill(term)
    await p.locator('.options button').first().click()
  }
  await p.locator('.journey button', { hasText: '595' }).first().click()
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2555')
  await p.setViewportSize({ width: 320, height: 680 })
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 320)
})
test('Нет машины — плановое время. Прогноз приходит — показываем его и GPS', async (t) => {
  const p = await phone(t)
  const now = new Date('2026-12-15T00:50:00Z')
  await p.clock.install({ time: now })
  let online = false
  const stop = { id: '2555', name: 'Кандры', time: '06:03', now: '05:50:00' }
  // These data live only inside this browser context.
  const unit = {
    lat: 54.55,
    lng: 54.02,
    plate: 'TEST',
    id: '1-999',
    route: '273',
    num: '595',
    type: 1,
    code: 'A',
    to: 'Уфа',
    speed: 52,
    time: '05:49:45',
    course: 75,
  }
  await p.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const name = url.pathname.split('/')[2]
    if (['fleet', 'vehicle', 'forecast', 'schedule', 'live'].includes(name)) {
      const json = online && name === 'fleet' ? [unit] : online && name === 'vehicle' ? [stop] : []
      return route.fulfill({ json })
    }
    await route.continue()
  })
  await ready(p)
  await p.locator('.eta-metrics b', { hasText: 'Через 22 мин' }).waitFor()
  assert.equal(await p.locator('.vehicle').count(), 0)
  online = true
  await click(p, 'Обновить данные')
  await p.locator('.online .eta-metrics b', { hasText: 'Через 13 мин' }).waitFor()
  await p.locator('.vehicle-link', { hasText: 'TEST' }).waitFor()
  await click(p, 'На карте')
  await p.locator('.vehicle.current').waitFor({ state: 'attached' })
  await p.waitForTimeout(300)
  const pos = await p.locator('.vehicle.current div').boundingBox()
  assert.ok(pos.x > 50 && pos.x < 300 && pos.y > 65 && pos.y < 400)
  await p.getByLabel('Моя остановка').selectOption('2481')
  // The prediction for Kandry is nine minutes ahead of schedule, so the
  // selected trip reaches Starye Bogady at about 06:33 instead of 06:42.
  await p.locator('.eta-metrics small', { hasText: 'Ориентировочно к 06:33' }).waitFor()
  assert.match(await p.locator('.source-tag').innerText(), /По расписанию рейса/)
})
test('Один GPS-маркер плавно проходит между точками и останавливается на последней', async (t) => {
  const p = await phone(t)
  let step = 0
  await p.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/fleet/273') {
      return r.fulfill({
        json: [
          {
            id: '1-999',
            num: '595',
            type: 1,
            code: 'A',
            route: '273',
            plate: 'TEST',
            to: 'Уфа',
            speed: 36,
            lat: 54.55,
            lng: 54.02 + step * 0.0007,
            course: step ? 10 : 350,
            time: ['12:00:00', '12:00:05', '12:00:10'][step],
          },
        ],
      })
    }
    if (/^\/api\/(live|forecast|schedule|vehicle)/.test(path)) return r.fulfill({ json: [] })
    await r.continue()
  })
  await ready(p)
  await click(p, 'На карте')
  const marker = p.locator('.vehicle.current')
  const original = await marker.elementHandle()
  await p.waitForTimeout(300)
  const box = await marker.locator('div').boundingBox()
  const x = () => original.evaluate((el) => (el.isConnected ? new DOMMatrix(el.style.transform).m41 : null))
  const start = await x()
  step = 1
  await click(p, 'Обновить данные')
  await p.locator('.fleet small', { hasText: '12:00:05' }).waitFor()
  await p.waitForTimeout(1300)
  const mid = await x()
  assert.ok(mid > start)
  assert.ok(Math.abs((await marker.locator('div').boundingBox()).x - box.x) < 6)
  assert.match(await marker.locator('em').getAttribute('style'), /370deg/)
  await click(p, 'Обновить данные')
  await p.waitForTimeout(3800)
  const end = await x()
  assert.ok(end > mid)
  await p.waitForTimeout(600)
  assert.equal(await x(), end)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  step = 2
  await click(p, 'Обновить данные')
  await p.locator('.fleet small', { hasText: '12:00:10' }).waitFor()
  await p.waitForTimeout(200)
  const immediate = await x()
  assert.ok(immediate > end)
  await p.waitForTimeout(400)
  assert.equal(await x(), immediate)
})
test('Прогноз следует повороту, плавно исправляется и останавливается по свежему GPS', async (t) => {
  const p = await phone(t)
  await p.clock.install({ time: new Date('2026-12-15T07:00:00Z') })
  const unit = {
    lat: 54.55,
    lng: 54.02,
    plate: 'TEST',
    id: '1-999',
    route: '273',
    num: '595',
    type: 1,
    code: 'A',
    to: 'Уфа',
    speed: 36,
    time: '12:00:00',
    course: 90,
  }
  const route = JSON.parse(await readFile('data/595.json', 'utf8'))
  route.races[0].path = [
    [54.55, 54.02],
    [54.55, 54.02092],
    [54.56, 54.02092],
  ]
  await p.route('**/api/**', async (r) => {
    const name = new URL(r.request().url()).pathname.split('/')[2]
    if (['fleet', 'route', 'live', 'forecast', 'schedule', 'vehicle'].includes(name))
      return r.fulfill({ json: name === 'fleet' ? [unit] : name === 'route' ? route : [] })
    return r.continue()
  })
  await ready(p)
  await click(p, 'На карте')
  const icon = p.locator('.vehicle.current div')
  await p.locator('.vehicle.current .estimated').waitFor()
  const coords = () =>
    icon.evaluate((el) => {
      const mat = new DOMMatrix(el.parentElement.style.transform)
      const [x, y = 0] = el.style.translate.split(' ').map(parseFloat)
      return [mat.m41 + x, mat.m42 + y]
    })
  const first = await coords()
  await p.clock.runFor(2700)
  const second = await coords()
  assert.ok(second[0] > first[0] + 2)
  await p.clock.runFor(6500)
  const third = await coords()
  assert.ok(third[1] < second[1] - 3)
  unit.speed = 0
  unit.time = '12:00:10'
  unit.lng = 54.02092
  await click(p, 'Обновить данные')
  await p.locator('.fleet small', { hasText: '12:00:10' }).waitFor()
  const correcting = await coords()
  await p.clock.runFor(3000)
  const stopped = await coords()
  assert.ok(stopped[1] > correcting[1] + 2)
  assert.equal(await p.locator('.vehicle.current .estimated').count(), 0)
  await p.clock.runFor(6000)
  assert.deepEqual(await coords(), stopped)
})
test('Одинаковые сигналы не продлевают прогноз, расчёт заканчивается на конечной', async (t) => {
  const p = await phone(t)
  await p.clock.install({ time: new Date('2026-12-15T19:00:10Z') })
  const route = JSON.parse(await readFile('data/595.json', 'utf8'))
  route.races[0].path = [
    [54.55, 54.02],
    [54.55, 54.035],
  ]
  const unit = {
    lat: 54.55,
    lng: 54.02,
    plate: 'TEST',
    id: '1-999',
    route: '273',
    num: '595',
    type: 1,
    code: 'A',
    to: 'Уфа',
    speed: 36,
    time: '23:58:50',
    course: 90,
  }
  await p.route('**/api/**', async (r) => {
    const name = new URL(r.request().url()).pathname.split('/')[2]
    if (['fleet', 'route', 'live', 'forecast', 'schedule', 'vehicle'].includes(name))
      return r.fulfill({ json: name === 'fleet' ? [unit] : name === 'route' ? route : [] })
    await r.continue()
  })
  await ready(p)
  await click(p, 'На карте')
  const icon = p.locator('.vehicle.current .estimated')
  await icon.waitFor()
  const pos = () => icon.evaluate((el) => new DOMMatrix(el.parentElement.style.transform).m41)
  const start = await pos()
  await p.clock.runFor(13000)
  const frozen = await pos()
  assert.ok(frozen > start)
  await p.clock.runFor(5500)
  assert.equal(await pos(), frozen)
  unit.lng = 54.0347
  unit.time = '00:00:28'
  await click(p, 'Обновить данные')
  await p.locator('.fleet small', { hasText: '00:00:28' }).waitFor()
  await p.clock.runFor(4500)
  const end = await pos()
  assert.ok(end > frozen)
  await p.clock.runFor(5500)
  assert.equal(await pos(), end)
})
test('Параметры карты сохраняются на устройстве и сбрасываются без удаления избранного', async (t) => {
  const p = await phone(t)
  await p.setViewportSize({ width: 320, height: 640 })
  await ready(p)
  await click(p, 'В избранное')
  await click(p, 'Настройки')
  const toggle = (name) => p.getByRole('switch', { name })
  await click(p, '60 с')
  await click(p, '10 с')
  for (const name of [
    'Экономия заряда',
    'Стрелки направления',
    'Промежуточные остановки',
    'Другие маршруты',
    'Тёмная тема',
  ])
    await toggle(name).click()
  await toggle('Прогноз движения').click()
  await click(p, 'Готово')
  await p.reload()
  await click(p, 'Настройки')
  assert.equal(await toggle('Прогноз движения').getAttribute('aria-checked'), 'false')
  assert.equal(await toggle('Стрелки направления').getAttribute('aria-checked'), 'false')
  assert.equal(await toggle('Экономия заряда').getAttribute('aria-checked'), 'true')
  assert.equal(await toggle('Другие маршруты').getAttribute('aria-checked'), 'false')
  assert.equal(
    await p.getByRole('button', { name: '10 с', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await toggle('Прогноз движения').click()
  assert.equal(
    await p.getByRole('button', { name: '60 с', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  assert.equal(await p.locator('dialog').evaluate((el) => el.clientWidth >= el.scrollWidth), true)
  await click(p, 'Сбросить')
  await p.keyboard.press('Escape')
  await p.reload()
  await p.getByRole('button', { name: 'Убрать из избранного' }).first().waitFor()
  assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await p.locator('.hide-direction').count(), 0)
})
test('Сохранённый 595 показывает текущий рейс после Кандров и более свежий GPS', async (t) => {
  const p = await phone(t)
  await p.clock.install({ time: new Date('2026-12-15T01:57:00Z') })
  const unit = {
    lat: 54.6468,
    lng: 54.57222,
    plate: 'TEST',
    id: '1-999',
    route: '273',
    num: '595',
    type: 1,
    code: 'A',
    from: 'Туймазы',
    to: 'Уфа',
    speed: 76,
    time: '06:56:40',
    course: 75,
  }
  const rows = [
    { name: 'Старые Санны', id: '2456', time: '07:04', now: '06:57:00' },
    { name: 'Первомайский', id: '2458', time: '07:08', now: '06:57:00' },
    { name: 'Кашкалаши', id: '1889', time: '07:38', now: '06:57:00' },
  ]
  await p.addInitScript(() => localStorage.setItem('saved', '["r273"]'))
  await p.route('**/api/**', async (r) => {
    const name = new URL(r.request().url()).pathname.split('/')[2]
    if (['fleet', 'live', 'forecast', 'vehicle', 'schedule'].includes(name)) {
      const json =
        name === 'live'
          ? [unit]
          : name === 'fleet'
            ? [{ ...unit, time: '06:51:01', speed: 0 }]
            : name === 'vehicle'
              ? rows
              : []
      return r.fulfill({ json })
    }
    return r.continue()
  })
  await ready(p)
  await click(p, 'Избранное')
  await p.locator('.trip-stop', { hasText: 'Старые Санны' }).waitFor()
  assert.match(await p.locator('.trip-preview').innerText(), /Через 7 мин/)
  assert.match(await p.locator('.gps-status').innerText(), /06:56:40/)
  assert.match(await p.locator('.trip-end').innerText(), /08:47/)
  assert.equal(await p.locator('.trip-stop').count(), 9)
  assert.match(await p.locator('.trip-stop', { hasText: 'Чишмы' }).innerText(), /≈ 07:56/)
  assert.match(await p.locator('.trip-stop', { hasText: 'Дёма' }).innerText(), /≈ 08:/)
  await click(p, 'На карте')
  await p.locator('.vehicle.current').waitFor({ state: 'attached' })
  await p.locator('.eta-metrics small', { hasText: '07:04' }).waitFor()
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2456')
  rows.shift()
  await click(p, 'Обновить данные')
  await p.locator('.eta-metrics small', { hasText: '07:08' }).waitFor()
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2458')
  await p.getByLabel('Моя остановка').selectOption('2555')
  await click(p, 'Обновить данные')
  await p.locator('.eta-metrics small', { hasText: 'Следующий рейс' }).waitFor()
  assert.equal(await p.getByLabel('Моя остановка').inputValue(), '2555')
  await p.locator('.trip-next', { hasText: 'Первомайский' }).waitFor()
})
test('За пятью прогнозами идут все остановки до конечной с учётом направления и полуночи', async (t) => {
  const p = await phone(t)
  await p.clock.install({ time: new Date('2026-12-15T18:45:00Z') })
  const unit = {
    lat: 54.55,
    lng: 54.02,
    plate: 'TEST',
    id: '1-999',
    route: '278',
    num: '1',
    type: 1,
    code: 'B',
    from: 'Начало',
    to: 'Конечная',
    speed: 22,
    time: '23:44:55',
    course: 90,
  }
  const stops = Array.from({ length: 10 }, (_, i) => ({
    id: String(300 + i),
    name: i === 9 ? 'Конечная' : 'Пункт ' + i,
    lat: 54.55,
    lng: 54.02 + i * 0.01,
  }))
  const race = { code: 'B', from: unit.from, to: unit.to, stops, path: stops.map((s) => [s.lat, s.lng]) }
  const route = { id: '278', num: '1', name: 'Тест', type: 1, races: [race] }
  const rows = stops
    .slice(1, 6)
    .map((s, i) => ({ ...s, route: unit.route, code: 'B', time: '23:' + (48 + i * 2), now: '23:45:00' }))
  const directory = JSON.parse(await readFile('data/all.json', 'utf8'))
  await p.addInitScript(() => localStorage.setItem('saved', '["r278"]'))
  await p.route('**/api/**', async (request) => {
    const [, , name, id] = new URL(request.request().url()).pathname.split('/')
    let json = []
    if (name === 'directory') json = { ...directory, stops: Object.values(directory.stops) }
    if (name === 'vehicle') json = rows
    if (name === 'live' || name === 'fleet') json = [unit]
    if (name === 'route') json = route
    if (name === 'forecast' && id === '309')
      json = [
        { route: '278', code: 'A', time: '23:57', now: '23:45:00' },
        { route: '278', code: 'B', time: '00:06', now: '23:45:00' },
      ]
    await request.fulfill({ json })
  })
  await p.goto('/?map')
  await click(p, 'Избранное')
  await p.locator('.trip-end', { hasText: '00:06' }).waitFor()
  assert.equal(await p.locator('.trip-stop').count(), 9)
  assert.equal(await p.locator('.trip-stop.calculated').count(), 4)
  assert.equal(await p.locator('.trip-stop time').nth(4).innerText(), '23:56')
  await p.locator('.trip-end').click()
  await p.locator('.eta-metrics small', { hasText: '00:06' }).waitFor()
  assert.match(await p.locator('.eta-metrics b').innerText(), /21 мин/)
  assert.equal(await p.locator('.timeline .calculated').count(), 4)
  assert.equal(await p.locator('.timeline .passed').count(), 1)
})
test('Геолокация телефона повторяет запрос при временно недоступном GPS', async (t) => {
  const p = await phone(t)
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition: (_, fail) => {
          setTimeout(() => fail({ code: 2 }), 20)
          return 123
        },
        clearWatch: () => {},
        getCurrentPosition: (success, _, opts) => {
          if (!opts.enableHighAccuracy)
            success({ coords: { latitude: 54.55, longitude: 54.11, accuracy: 80 } })
        },
      },
    })
  })
  await ready(p)
  await click(p, 'Где я')
  await p.locator('.my-location').waitFor({ state: 'attached' })
  await p.locator('.toast', { hasText: 'приблизительное' }).waitFor()
  await p.locator('.where button').first().click()
  await p.locator('.my-location').waitFor({ state: 'detached' })
})
test('Межгород и городской транспорт в браузере', async (t) => {
  const p = await phone(t)
  await ready(p)
  await click(p, 'Межгород')
  await click(p, 'На линии')
  await p.locator('.listing .list-row, .listing .empty').first().waitFor()
  await click(p, 'Карта')
  await p.locator('.listing .list-row').first().waitFor()
  await p.getByLabel('Город или район').selectOption('80450')
  await p.waitForFunction(() => document.querySelector('.region')?.innerText.includes('Туймазы'))
  await click(p, 'Маршруты')
  await p.locator('.listing .list-row').first().waitFor()
  await p.getByLabel('Поиск', { exact: true }).fill('595')
  await p.locator('.list-row button', { hasText: '595' }).first().waitFor()
})
test('Темы и геолокация без закрытия маршрута', async (t) => {
  const page = await phone(t)
  const context = page.context()
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 54.55154, longitude: 54.10838, accuracy: 13 })
  await ready(page)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click(page, 'Светлая тема')
  await page.reload()
  await page.locator('html[data-theme="light"]').waitFor()
  await click(page, 'Тёмная тема')
  await page.locator('html[data-theme="dark"]').waitFor()
  assert.equal(await page.locator('.my-location').count(), 0)
  await click(page, 'Где я')
  await page.locator('.my-location span').waitFor()
  await page.locator('.where button', { hasText: '429 м' }).waitFor()
  assert.equal(await page.getByLabel('Моя остановка').inputValue(), '2555')
  assert.equal(await page.locator('.route-head .badge').innerText(), '595')
  await context.setGeolocation({ latitude: 54.575465, longitude: 54.230564, accuracy: 10 })
  await page.locator('.near-stop', { hasText: 'Тюпкильды' }).click()
  assert.equal(await page.getByLabel('Моя остановка').inputValue(), '2503')
  await page.locator('.where button').first().click()
  await page.locator('.my-location').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.route-head .badge').innerText(), '595')
})
test('При запрете геолокации остаются доступны остановки и расписание', async (t) => {
  const p = await phone(t)
  await p.context().grantPermissions([])
  await ready(p)
  await click(p, 'Где я')
  await p.locator('.toast', { hasText: 'геолокации' }).waitFor()
  assert.equal(await p.locator('.my-location').count(), 0)
  await click(p, 'Расписание')
  await p.locator('.times span').first().waitFor()
})
