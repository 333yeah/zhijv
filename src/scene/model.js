import { envelope } from '../../shared/layouts/geometry.js'
import { floorSymbol } from '../layouts/floorSymbols.js'
import { objects } from '../../shared/layouts/layout.js'
import { doorStates } from '../../shared/simulation/spatial.js'

// Always work in plan millimetres. The renderer maps (x,y) to (x,height,z).
export function pieces(plan, items) {
  if (items) return items.map((i) => ({ ...i, w: objects[i.key][2], d: objects[i.key][3] }))
  return plan.furniture.map((f) => {
    const [l, t, r, b] = envelope(f.parts)
    const symbol = floorSymbol(f, plan.walls)
    const fixture = [
      [/浴缸|bathtub/i, 'bathtub'],
      [/马桶|坐便|toilet/i, 'toilet'],
      [/洗手|面盆|basin/i, 'washbasin'],
      [/橱柜|kitchen/i, 'kitchen'],
    ].find(([re]) => re.test(f.name))
    const key = fixture?.[1] || symbol?.key || 'unknown'
    const angle =
      f.angle ??
      symbol?.angle ??
      (objects[key] && r - l > b - t !== objects[key][2] > objects[key][3] ? 90 : 0)
    const [w, d] = angle % 180 ? [b - t, r - l] : [r - l, b - t]
    return { id: f.id, key, angle, x: (l + r) / 2, y: (t + b) / 2, w, d, fixed: f.fixed }
  })
}

export function layoutModel(plan, items, doors) {
  return {
    plan,
    pieces: pieces(plan, items),
    doors: items ? doors || doorStates(items) : [],
    sample: !!items,
  }
}

// Split the wall solids around actual windows. Door gaps are already cut by readFloor.
export function wallRuns(plan) {
  const runs = []
  for (const wall of plan.walls) {
    const [l, t, r, b] = envelope([wall])
    const vertical = r - l < b - t
    const [start, end, a, c] = vertical ? [t, b, l, r] : [l, r, t, b]
    const axis = (a + c) / 2,
      outer = vertical ? plan.width : plan.height
    const edge = axis === 0 ? -1 : axis === outer ? 1 : 0
    function add(lo, hi, window = false) {
      if (hi <= lo) return
      runs.push({ vertical, edge, axis, mid: (lo + hi) / 2, length: hi - lo, thickness: c - a, window })
    }
    const cuts = []
    for (const win of plan.windows || []) {
      const [x, y, u, v] = envelope([win])
      if (vertical ? x === l && u === r : y === t && v === b) cuts.push(vertical ? [y, v] : [x, u])
    }
    let cursor = start
    for (const [lo, hi] of cuts.sort((a, b) => a[0] - b[0])) {
      if (hi <= cursor || lo >= end) continue
      add(cursor, lo)
      add(Math.max(lo, cursor), Math.min(hi, end), true)
      cursor = Math.max(hi, cursor)
    }
    add(cursor, end)
  }
  return runs
}

export function between(points, t) {
  if (!points?.length || t < 0 || t >= points.length) return null
  const i = Math.floor(t),
    a = points[i],
    b = points[i + 1] || a
  return [a[0] + (b[0] - a[0]) * (t - i), a[1] + (b[1] - a[1]) * (t - i)]
}

export function compare(before, after, oldResult, newResult) {
  const original = new Map(before.pieces.map((p) => [p.id, p]))
  const targets = new Map(after.pieces.map((p) => [p.id, p]))
  const changes = after.pieces.filter((p) => {
    const o = original.get(p.id)
    return !o || o.x !== p.x || o.y !== p.y || o.angle !== p.angle
  })
  const removed = before.pieces.filter((p) => !targets.has(p.id))
  // Match the camera to the same trip on both plans. Use measured clearance
  // only where both simulations supply it (imported plans may not).
  const center = changes.map((p) => original.get(p.id) || p).concat(removed)
  const ranked = newResult.routes
    .map((route, i) => {
      const old = oldResult.routes.find((r) => r.id === route.id)
      const gain = route.gap?.mm - old?.gap?.mm
      let nearest = Infinity,
        point
      for (const p of center)
        for (const [x, y] of route.points) {
          const distance = (p.x - x) ** 2 + (p.y - y) ** 2
          if (distance < nearest) {
            nearest = distance
            point = p
          }
        }
      const score = route.reason
        ? Infinity
        : old?.reason
          ? -1e9
          : i === newResult.priority
            ? -1e8
            : gain > 0
              ? -gain
              : nearest
      const focus = old?.pinch || (gain > 0 && old.gap) || point || center[0]
      return { route, old, score, focus, gain }
    })
    .sort((a, b) => a.score - b.score)
  const pick = ranked[0]
  const label = pick?.route.name || ''
  const change =
    pick?.gain > 0
      ? '净宽 ' + pick.old.gap.mm + ' → ' + pick.route.gap.mm + ' mm'
      : pick?.old?.reason && !pick.route.reason
        ? '受阻 → 可达'
        : ''
  return {
    original,
    removed,
    focus: pick?.focus || center[0],
    old: pick?.old,
    route: pick?.route,
    label: [label, change].filter(Boolean).join(' · '),
    changed: new Set(changes.map((p) => p.id)),
  }
}
