import L from 'leaflet'
import Pbf from 'pbf'
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'

type Label = { x: number; y: number; text: string; angle: number; priority: number; kind: string }
const points = new WeakMap<HTMLElement, Label[]>()
const tiles = new Map<string, Promise<VectorTile>>()
async function loadTile(key: string) {
  const match = tiles.get(key)
  if (match) return match
  const task = (async () => {
    const r = await fetch('/map/' + key, { signal: AbortSignal.timeout(24000) })
    if (!r.ok) throw new Error('Не удалось загрузить карту')
    return new VectorTile(new Pbf(new Uint8Array(await r.arrayBuffer())))
  })()
  tiles.set(key, task)
  if (tiles.size > 90) tiles.delete(tiles.keys().next().value!)
  try {
    return await task
  } catch (e) {
    tiles.delete(key)
    throw e
  }
}

const areas: Record<string, string> = {
  wood: '#baddb5',
  forest: '#baddb5',
  grass: '#d9ecd0',
  farmland: '#f6f5ea',
  wetland: '#c0e0d6',
  park: '#c2e6bf',
  pitch: '#c9e6c6',
  cemetery: '#daead2',
  hospital: '#f7e2e4',
  industrial: '#e9e6e5',
  commercial: '#ecebec',
  retail: '#f3ebe4',
  school: '#f6efe0',
  residential: '#eaeae7',
  village_green: '#d7ebca',
  university: '#f6efe0',
}
const nightAreas: Record<string, string> = {
  wood: '#19383b',
  forest: '#19383b',
  grass: '#1c3238',
  farmland: '#1a2636',
  wetland: '#163543',
  park: '#193a3c',
  pitch: '#194044',
  cemetery: '#213b3d',
  hospital: '#393244',
  industrial: '#263140',
  commercial: '#253146',
  retail: '#2b3346',
  school: '#333743',
  residential: '#202e40',
  village_green: '#203e42',
  university: '#333743',
}
const night = () => document.documentElement.dataset.theme === 'dark'
const roads: Record<string, number> = {
  motorway: 4.7,
  trunk: 4.6,
  primary: 3.7,
  secondary: 2.9,
  tertiary: 2.5,
  minor: 1.55,
  service: 0.85,
  track: 0.7,
  path: 0.5,
  rail: 1,
}
function render(canvas: HTMLCanvasElement, tile: VectorTile, coords: L.Coords, scale: number) {
  const z = coords.z
  const ctx = canvas.getContext('2d')!
  const dpr = canvas.width / 256
  const size = 256 * scale,
    left = (coords.x % scale) * 256,
    top = (coords.y % scale) * 256
  ctx.scale(dpr, dpr)
  const dark = night()
  ctx.fillStyle = dark ? (z >= 12 ? '#192537' : '#182536') : z >= 12 ? '#f0f0ec' : '#f1f3e9'
  ctx.fillRect(0, 0, 256, 256)
  ctx.translate(-left, -top)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  function each(key: string, fn: (f: VectorTileFeature, c: string, s: number) => void) {
    const l = tile.layers[key]
    if (!l) return
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i)
      fn(f, String(f.properties.class), size / f.extent)
    }
  }
  function path(f: VectorTileFeature, s: number) {
    const p = new Path2D()
    for (const line of f.loadGeometry()) {
      p.moveTo(line[0].x * s, line[0].y * s)
      for (let i = 1; i < line.length; i++) p.lineTo(line[i].x * s, line[i].y * s)
    }
    return p
  }
  for (const layer of ['landuse', 'landcover', 'park', 'water', 'building']) {
    if (layer === 'building' && z < 14) continue
    each(layer, (f, c, s) => {
      const color =
        layer === 'water'
          ? dark
            ? '#17456b'
            : '#9ccff5'
          : layer === 'building'
            ? dark
              ? '#2b3a51'
              : '#dbddde'
            : layer === 'park'
              ? dark
                ? '#1a3b3e'
                : '#cce8c5'
              : (dark ? nightAreas : areas)[c]
      if (color) {
        ctx.fillStyle = color
        ctx.fill(path(f, s), 'evenodd')
      }
    })
  }
  each('waterway', (f, c, s) => {
    ctx.strokeStyle = dark ? '#23507a' : '#94caf5'
    ctx.lineWidth = c === 'river' ? (z >= 11 ? 2.4 : 1.55) : 0.85
    ctx.stroke(path(f, s))
  })
  const paths: { p: Path2D; c: string; w: number }[] = []
  each('transportation', (f, c, s) => {
    if (!roads[c] || (c === 'path' && z < 15)) return
    const w = roads[c] * Math.max(0.83, Math.pow(1.33, z - 11))
    paths.push({ p: path(f, s), c, w })
  })
  paths.sort((a, b) => a.w - b.w)
  for (const border of [true, false])
    for (const { p, c, w } of paths) {
      const big = c === 'motorway' || c === 'trunk' || (c === 'primary' && z < 14)
      if (c === 'rail') {
        ctx.lineWidth = border ? 1.4 : 0.75
        ctx.strokeStyle = dark ? (border ? '#43526a' : '#718299') : border ? '#c7c7c6' : '#fff'
        if (!border) ctx.setLineDash([4, 4])
      } else {
        ctx.lineWidth = w + (border ? 1.35 : 0)
        ctx.strokeStyle = dark
          ? border
            ? '#172331'
            : big
              ? '#917551'
              : '#3e5068'
          : border
            ? big
              ? '#e4c080'
              : '#dbdbd5'
            : big
              ? '#ffdc90'
              : '#fff'
      }
      ctx.stroke(p)
      ctx.setLineDash([])
    }
  const labels: Label[] = []
  for (const layer of ['place', 'waterway', 'transportation_name', 'poi', 'housenumber']) {
    if ((layer === 'housenumber' && z < 17) || (layer === 'poi' && z < 14)) continue
    each(layer, (f, c, s) => {
      let text = String(f.properties['name:ru'] || f.properties.name || f.properties.housenumber || '')
      if (!text) return
      let priority = 1,
        kind = layer
      if (layer === 'place') {
        priority = (
          { city: 10, town: 9, suburb: 7, village: 5, hamlet: 3, neighbourhood: 3 } as Record<string, number>
        )[c]
        if (!priority || (priority > 8 && z > 13) || (priority <= 5 && z > 14)) return
        kind = c
      } else if (layer === 'transportation_name') {
        if (!roads[c] || z < 11 || c === 'service') return
        priority = roads[c] + 1
        text = text.replace('улица ', 'ул. ').replace(' улица', ' ул.').replace('проспект ', 'пр. ')
      } else if (layer === 'waterway') {
        if (c !== 'river') return
        priority = 4
      } else if (layer === 'poi') {
        if (
          ![
            'park',
            'hospital',
            'railway',
            'theatre',
            'stadium',
            'museum',
            'university',
            'college',
            'mall',
          ].includes(c) ||
          text.length > 36
        )
          return
        priority = c === 'park' ? 6 : 3
        kind = c === 'park' ? 'park' : 'poi'
      }
      const line = f.loadGeometry()[0]
      if (!line?.length) return
      const mid = Math.floor(line.length / 2)
      const a = line[Math.max(0, mid - 2)],
        b = line[Math.min(line.length - 1, mid + 2)]
      let angle = Math.atan2(b.y - a.y, b.x - a.x)
      if (angle > Math.PI / 2) angle -= Math.PI
      if (angle < -Math.PI / 2) angle += Math.PI
      const x = (line.length === 2 ? (a.x + b.x) / 2 : line[mid].x) * s - left,
        y = (line.length === 2 ? (a.y + b.y) / 2 : line[mid].y) * s - top
      if (x < 0 || y < 0 || x >= 256 || y >= 256) return
      labels.push({ x, y, angle, text, kind, priority })
    })
  }
  points.set(canvas, labels)
}

class Streets extends L.GridLayer {
  createTile(coords: L.Coords, done: L.DoneCallback) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = 512
    const level = Math.min(coords.z, 14)
    const scale = 2 ** (coords.z - level)
    const key = [level, Math.floor(coords.x / scale), Math.floor(coords.y / scale)].join('/')
    loadTile(key)
      .then((t) => {
        render(tile, t, coords, scale)
        done(undefined, tile)
      })
      .catch((e) => done(e, tile))
    return tile
  }
}
export function attachBase(
  map: L.Map,
  onError: (failed: boolean) => void,
  ignore: (label: string) => boolean,
) {
  const base = new Streets({ tileSize: 256, keepBuffer: 1, updateWhenIdle: true, noWrap: true }).addTo(map)
  const overlay = L.DomUtil.create('canvas', 'names', map.createPane('map-labels'))
  map.getPane('map-labels')!.style.zIndex = '350'
  map.getPane('map-labels')!.style.pointerEvents = 'none'
  let frame = 0
  function draw() {
    const { x: w, y: h } = map.getSize()
    overlay.width = w * 2
    overlay.height = h * 2
    overlay.style.width = w + 'px'
    overlay.style.height = h + 'px'
    const ctx = overlay.getContext('2d')!
    ctx.scale(2, 2)
    L.DomUtil.setPosition(overlay, map.containerPointToLayerPoint([0, 0]))
    const bounds = map.getContainer().getBoundingClientRect()
    const labels: Label[] = []
    for (const el of base.getContainer()!.querySelectorAll<HTMLCanvasElement>('.leaflet-tile-loaded')) {
      const r = el.getBoundingClientRect()
      if (!r.width) continue
      for (const label of points.get(el) ?? []) {
        const x = (label.x * r.width) / 256 + r.left - bounds.left,
          y = (label.y * r.height) / 256 + r.top - bounds.top
        if (x > -50 && y > -50 && x < w + 50 && y < h + 50) labels.push({ ...label, x, y })
      }
    }
    const seen: { x: number; y: number; hw: number; hh: number; text: string }[] = []
    labels.sort((a, b) => b.priority - a.priority || a.text.length - b.text.length)
    for (const { text, angle, x, y, kind, priority } of labels) {
      if (ignore(text)) continue
      const size =
        kind === 'city'
          ? 18
          : kind === 'town'
            ? 14
            : kind === 'housenumber'
              ? 10
              : kind === 'village'
                ? 11.5
                : 12
      ctx.font =
        (priority > 7 ? '750' : priority > 5 ? '600' : '500') +
        ' ' +
        size +
        'px "Manrope Variable", Arial, sans-serif'
      const len = ctx.measureText(text).width
      const hw = (Math.abs(Math.cos(angle)) * len) / 2 + 9,
        hh = (Math.abs(Math.sin(angle)) * len) / 2 + size * 0.7
      const gap = kind === 'village' ? 21 : 9
      if (
        seen.some(
          (b) =>
            (Math.abs(x - b.x) < hw + b.hw + gap && Math.abs(y - b.y) < hh + b.hh + gap) ||
            (text === b.text && Math.hypot(x - b.x, y - b.y) < 230),
        )
      )
        continue
      seen.push({ x, y, hw, hh, text })
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeStyle = night() ? '#162131' : 'rgba(255,255,255,.94)'
      ctx.lineWidth = 3.5
      ctx.lineJoin = 'round'
      ctx.strokeText(text, 0, 0)
      ctx.fillStyle =
        kind === 'waterway'
          ? '#4487bd'
          : kind === 'park'
            ? '#538955'
            : priority >= 8
              ? '#586474'
              : kind === 'village'
                ? '#76808a'
                : '#75808c'
      if (night())
        ctx.fillStyle =
          kind === 'waterway'
            ? '#78b6e4'
            : kind === 'park'
              ? '#84c4a4'
              : priority >= 8
                ? '#dce4f2'
                : '#9eafc6'
      ctx.fillText(text, 0, 0)
      ctx.restore()
    }
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  }
  base.on('tileload load', schedule)
  base.on('tileerror', () => onError(true))
  base.on('load', () => {
    if (base.getContainer()?.querySelector('.leaflet-tile-loaded')) onError(false)
  })
  map.on('moveend resize zoomend labelchange', schedule)
  document.fonts.ready.then(schedule)
  return base
}
