import { objects, footprint, describe } from '../layouts/layout.js'
import { rect, transform, overlap, clearance, envelope } from '../layouts/geometry.js'

// Inner faces split at openings in the bundled OpenCalque house, including the kitchen counter.
export const structure = [
  [3750, 150, 3850, 4050],
  [6350, 150, 6450, 4050],
  [9150, 150, 9250, 4050],
  [150, 3950, 2850, 4050],
  [3700, 3950, 3950, 4050],
  [4700, 3950, 6550, 4050],
  [7400, 3950, 9350, 4050],
  [10200, 3950, 11850, 4050],
  [3800, 5150, 9000, 5250],
  [9850, 5150, 11850, 5250],
  [8350, 5250, 8450, 8850],
  [5250, 8250, 7650, 8850],
  [0, 0, 150, 9000],
  [0, 0, 12000, 150],
  [11850, 0, 12000, 9000],
  [0, 8850, 12000, 9000],
].map((box, i) => ({ name: i === 11 ? '橱柜' : i > 11 ? '外墙' : '隔墙', parts: [rect(...box)] }))

export const doorSpecs = [
  ['主卧门', 2850, 3950, 850, -1],
  ['卫生间门', 3950, 3950, 750, -1],
  ['儿童房门', 6550, 3950, 850, -1],
  ['次卧门', 9350, 3950, 850, -1],
  ['书房门', 9000, 5250, 850, 1],
]
export const solids = (items) =>
  items.map((item) => ({ name: objects[item.key][0], id: item.id, parts: footprint(item) }))
export function doorStates(items, angles = {}) {
  const furniture = solids(items)
  return doorSpecs.map(([name, x, y, length, sign]) => {
    const requested = angles[name] ?? 90
    const leaf = (a) => transform([rect(0, -20, length, 20)], { x, y, angle: sign * a })
    const nearby = furniture.filter((f) =>
      overlap([rect(x - 21, y - length - 21, x + length + 21, y + length + 21)], f.parts),
    )
    const hit = (a) => nearby.find((f) => overlap(leaf(a), f.parts))
    let angle = requested,
      obstacle = null
    // Search from closed to open. Testing the final leaf alone misses mid-swing obstructions.
    for (let a = 0; a <= requested && nearby.length; a++) {
      const f = hit(a)
      if (!f) continue
      obstacle = f.name
      let low = Math.max(0, a - 1),
        high = a
      for (let j = 0; j < 12; j++) {
        const mid = (low + high) / 2
        if (hit(mid)) high = mid
        else low = mid
      }
      angle = Math.floor(low * 10) / 10
      break
    }
    const parts = leaf(angle)
    const jamb = rect(x + length, Math.min(y, y - sign * 100), x + length + 100, Math.max(y, y - sign * 100))
    const gap = clearance(parts, [jamb])
    return {
      name,
      x,
      y,
      sign,
      length,
      requested,
      angle,
      obstacle,
      parts,
      mm: Math.round(gap.mm * 10) / 10,
      from: gap.from ?? [x + length, y],
      to: gap.to ?? [x + length, y],
    }
  })
}

export const defaults = { wardrobe: 800, desk: 900, dining: 750, fridge: 900, bed: 600, sofa: 400 }
export const ruleLabels = {
  wardrobe: '柜前',
  desk: '桌前拉椅',
  dining: '餐椅后',
  fridge: '冰箱前',
  bed: '床侧',
  sofa: '沙发前',
}
export function usageZones(items, doors, rules = defaults) {
  const obstacles = [...structure, ...solids(items), ...doors]
  const zones = []
  for (const item of items) {
    const { id, key } = item
    const [, , w, h] = objects[key]
    function zone(rule, label, shape) {
      const parts = transform([shape], item)
      const hits = obstacles.filter((o) => o.id !== id && overlap(parts, o.parts))
      // A chair at its own desk occupies the intended seating space.
      if (rule === 'desk') {
        const chair = hits.findIndex((o) => ['办公椅', '餐椅'].includes(o.name))
        if (chair >= 0) hits.splice(chair, 1)
      }
      zones.push({
        id,
        name: objects[key][0],
        room: describe(item).room,
        label,
        mm: rules[rule],
        poly: parts[0],
        hits: [...new Set(hits.map((o) => o.name))],
      })
    }
    const rule = {
      wardrobe: 'wardrobe',
      closet: 'wardrobe',
      desk: 'desk',
      largeDesk: 'desk',
      fridge: 'fridge',
      couch: 'sofa',
      armchair: 'sofa',
      chair: 'dining',
    }[key]
    if (rule)
      zone(
        rule,
        ruleLabels[rule],
        rule === 'dining'
          ? rect(-w / 2, -h / 2 - rules.dining, w / 2, -h / 2)
          : rect(-w / 2, h / 2, w / 2, h / 2 + rules[rule]),
      )
    if (key === 'sofa') {
      zone('sofa', '沙发前', rect(-400, 0, 1300, rules.sofa))
      zone('sofa', '转角前', rect(-1300, 900, -400, 900 + rules.sofa))
    }
    if (['bed', 'single', 'smallBed'].includes(key)) {
      // Exclude the bedside cabinet strip at the headboard.
      zone('bed', '左侧', rect(-w / 2 - rules.bed, -h / 2 + 450, -w / 2, h / 2))
      zone('bed', '右侧', rect(w / 2, -h / 2 + 450, w / 2 + rules.bed, h / 2))
    }
    if (key === 'dining')
      for (const [i, x] of [-600, 0, 600].entries()) {
        zone('dining', '上排座位' + (i + 1), rect(x - 225, -955 - rules.dining, x + 225, -955))
        zone('dining', '下排座位' + (i + 1), rect(x - 225, 955, x + 225, 955 + rules.dining))
      }
  }
  return zones
}

// A gate is the true shortest segment between two convex parts. Parallel faces
// have a whole band of equivalent segments. Keep its extent to match route crossings.
// Clip an open segment against a convex polygon. A third solid intersecting
// the gap (including a different part of the same object) invalidates it.
function crosses(from, to, poly) {
  let start = 0,
    end = 1
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i],
      [u, v] = poly[(i + 1) % poly.length]
    const side = ([a, b]) => (u - x) * (b - y) - (v - y) * (a - x)
    const left = side(from),
      right = side(to)
    if (Math.max(left, right) <= 1e-6) return false
    if (left < 0) start = Math.max(start, left / (left - right))
    if (right < 0) end = Math.min(end, left / (left - right))
    if (start >= end - 1e-7) return false
  }
  return true
}
export function gates(items, doors) {
  const shapes = [...structure, ...solids(items), ...doors].flatMap((o) =>
    o.parts.map((poly) => ({ o, poly, box: envelope([poly]) })),
  )
  const found = []
  for (const [i, a] of shapes.entries())
    for (const b of shapes.slice(i + 1)) {
      if (a.o === b.o) continue
      const [l, t, r, d] = a.box,
        [x, y, u, v] = b.box
      if (Math.max(l - u, t - v, x - r, y - d) > 2500) continue
      const { mm, from, to } = clearance([a.poly], [b.poly])
      if (mm < 1 || mm > 2500) continue
      const nx = (to[0] - from[0]) / mm,
        ny = (to[1] - from[1]) / mm
      const along = ([px, py]) => (px - from[0]) * nx + (py - from[1]) * ny
      const across = ([px, py]) => (py - from[1]) * nx - (px - from[0]) * ny
      const span = (poly, n) => poly.filter((p) => Math.abs(along(p) - n) < 1e-5).map(across)
      const s = span(a.poly, 0),
        q = span(b.poly, mm)
      const low = Math.max(Math.min(...s), Math.min(...q)),
        high = Math.min(Math.max(...s), Math.max(...q))
      const pair = [a.o.name, b.o.name]
      const door = doors.find((o) => pair.includes(o.name))
      found.push({
        clear: (p, q) => !shapes.some((c) => c !== a && c !== b && crosses(p, q, c.poly)),
        mm,
        from,
        to,
        nx,
        ny,
        along,
        across,
        low,
        high,
        pair,
        door,
        ids: [a.o.id, b.o.id].filter(Boolean),
      })
    }
  return found.sort((a, b) => a.mm - b.mm)
}
function diagnosis(gap, width) {
  const { from, to, pair, door, ids } = gap
  const mm = Math.round(gap.mm * 10) / 10
  const deficit = Math.max(0, Math.round((width - mm) * 10) / 10)
  const hint = door?.obstacle
    ? '先移开' + door.obstacle + '，再复测门扇开度'
    : door && door.requested < 90
      ? '尝试增大' + door.name + '开度后复测'
      : ids.length
        ? '尝试移开' + pair[ids.length === 1 && ['隔墙', '外墙', '橱柜'].includes(pair[0]) ? 1 : 0] + '后复测'
        : '固定边界受限，尝试更小通行宽度'
  return {
    pair,
    ids,
    mm,
    deficit,
    from,
    to,
    x: Math.round((from[0] + to[0]) / 2),
    y: Math.round((from[1] + to[1]) / 2),
    hint: deficit ? hint : '',
  }
}
export function bottleneck(points, candidates, width, step) {
  if (!points.length) return null
  for (const g of candidates) {
    for (const p of points) {
      const n = g.along(p)
      if (n < 1 || n > g.mm - 1) continue
      const s = g.across(p)
      if (s < g.low - step * 0.71 || s > g.high + step * 0.71) continue
      const delta = Math.min(g.high, Math.max(g.low, s))
      const shift = ([x, y]) => [x - g.ny * delta, y + g.nx * delta]
      const from = shift(g.from),
        to = shift(g.to)
      if (g.clear(from, to)) return diagnosis({ ...g, from, to }, width)
    }
  }
  return null
}
export function blockedDoor(anchors, doors, width) {
  if (anchors.some((a) => !a) || anchors[0][2] === anchors[1][2]) return null
  const door = doors
    .filter((d) => anchors.some((a) => a[2] + '门' === d.name) && d.mm < width)
    .sort((a, b) => a.mm - b.mm)[0]
  return door ? diagnosis({ ...door, door, pair: [door.name, '门框'], ids: [] }, width) : null
}
