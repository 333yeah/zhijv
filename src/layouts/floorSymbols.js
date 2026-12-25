import { catalog, offset } from '../../shared/layouts/layout.js'
import { envelope } from '../../shared/layouts/geometry.js'

const aliases = [
  [/床头柜|nightstand/i, 'night'],
  [/单人床|儿童床|single bed/i, 'single'],
  [/床|bed/i, 'bed'],
  [/转角沙发|L型沙发/i, 'sofa'],
  [/单人沙发|扶手椅|armchair/i, 'armchair'],
  [/沙发|sofa|couch/i, 'couch'],
  [/书椅|办公椅|电脑椅|office chair/i, 'office'],
  [/椅|chair/i, 'chair'],
  [/餐桌|饭桌|dining table/i, 'table'],
  [/茶几|coffee table/i, 'coffee'],
  [/桌|desk/i, 'desk'],
  [/衣柜|衣橱|wardrobe|closet/i, 'wardrobe'],
  [/书柜|书架|shelf/i, 'shelf'],
  [/电视柜|餐边柜|橱柜|sideboard|tv stand/i, 'shelf'],
  [/冰箱|fridge/i, 'fridge'],
]
// Only bundled symbols are renderable. Imported names never become SVG markup.
export function floorSymbol(f, walls = []) {
  const [l, t, r, b] = envelope(f.parts)
  const w = r - l,
    h = b - t
  let key =
    Object.keys(catalog).find((k) => catalog[k][0] === f.name) ||
    aliases.find(([pattern]) => pattern.test(f.name))?.[1]
  if (!key) return null
  if (key === 'bed' && Math.min(w, h) <= 1200) key = 'single'
  if (key === 'dining' && f.parts.length === 1 && Math.max(w / h, h / w) > 1.35) key = 'table'
  const [, , width, depth] = key === 'table' ? [null, null, 1800, 900] : catalog[key]
  let angle = f.angle ?? (w > h !== width > depth ? 90 : 0)
  if (
    f.angle == null &&
    ['bed', 'single', 'smallBed', 'couch', 'armchair', 'desk', 'largeDesk'].includes(key)
  ) {
    let distance = Infinity
    for (const wall of walls) {
      const [x, y, u, v] = envelope([wall])
      if (angle % 180) {
        if (Math.min(v, b) <= Math.max(t, y)) continue
        if (u <= l && l - u < distance) {
          angle = 270
          distance = l - u
        }
        if (x >= r && x - r < distance) {
          angle = 90
          distance = x - r
        }
      } else {
        if (Math.min(u, r) <= Math.max(l, x)) continue
        if (v <= t && t - v < distance) {
          angle = 0
          distance = t - v
        }
        if (y >= b && y - b < distance) {
          angle = 180
          distance = y - b
        }
      }
    }
  }
  const rotated = angle % 180 !== 0
  const sx = (rotated ? h : w) / width,
    sy = (rotated ? w : h) / depth
  const [x, y] = offset(key === 'table' ? 'dining' : key, 0)
  return {
    key,
    angle,
    transform:
      'translate(' +
      [(l + r) / 2, (t + b) / 2].join(' ') +
      ') rotate(' +
      angle +
      ') scale(' +
      sx +
      ' ' +
      sy +
      ') translate(' +
      -x +
      ' ' +
      -y +
      ')',
  }
}
