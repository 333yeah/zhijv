import { envelope, rect } from '../layouts/geometry.js'
import { blocked, footprint, objects, rooms } from '../layouts/layout.js'

// Stop at door thresholds as well as solid walls so a room cannot spill
// into the adjacent room even when the label lines up with a doorway.
export function roomBounds(plan, { x, y }) {
  let l = 0,
    t = 0,
    r = plan.width,
    b = plan.height
  for (const poly of [...plan.walls, ...plan.doors.map((d) => d.parts)]) {
    const [a, c, u, v] = envelope([poly])
    if (y >= c && y <= v) {
      if (u <= x) l = Math.max(l, u)
      if (a >= x) r = Math.min(r, a)
    }
    if (x >= a && x <= u) {
      if (v <= y) t = Math.max(t, v)
      if (c >= y) b = Math.min(b, c)
    }
  }
  return [Math.ceil(l), Math.ceil(t), Math.floor(r), Math.floor(b)]
}

// Side of the largest clear square on a 10 cm grid. A cell intersecting
// a footprint's bounding box is occupied, including partial edge cells.
function clearSquare([l, t, r, b], obstacles) {
  const cols = Math.floor((r - l) / 100),
    rows = Math.floor((b - t) / 100)
  if (cols < 1 || rows < 1) return 0
  const taken = new Uint8Array(cols * rows)
  for (const part of obstacles) {
    const [x, y, u, v] = envelope([part])
    const start = Math.max(0, Math.floor((x - l) / 100)),
      end = Math.min(cols, Math.ceil((u - l) / 100))
    if (end <= start) continue
    for (let j = Math.max(0, Math.floor((y - t) / 100)); j < Math.min(rows, Math.ceil((v - t) / 100)); j++)
      taken.fill(1, j * cols + start, j * cols + end)
  }
  const dp = new Uint16Array(cols + 1)
  let best = 0
  for (let j = 0; j < rows; j++) {
    let diagonal = 0
    for (let i = 1; i <= cols; i++) {
      const above = dp[i]
      dp[i] = taken[j * cols + i - 1] ? 0 : 1 + Math.min(above, diagonal, dp[i - 1])
      best = Math.max(best, dp[i])
      diagonal = above
    }
  }
  return best / 10
}

export function windowGap(parts, windows) {
  if (!windows?.length) return null
  const [x, y, u, v] = envelope(parts)
  return Math.round(
    Math.min(
      ...windows.map((win) => {
        const [l, t, r, b] = envelope([win])
        return Math.hypot(Math.max(0, l - u, x - r), Math.max(0, t - v, y - b))
      }),
    ),
  )
}

export function assess(row, original, sampleWindows) {
  const { plan, stats } = row
  const furniture = plan
    ? plan.furniture
    : row.items.map((item) => ({
        ...item,
        name: objects[item.key][0],
        parts: footprint(item),
      }))
  const living = plan?.rooms.find((r) => /客厅|客餐|起居|living/i.test(r.name))
  const bounds = plan ? living && roomBounds(plan, living) : rooms.find((r) => r[0] === '客餐厅').slice(1)
  const obstacles = plan
    ? [...plan.walls, ...plan.doors.map((d) => d.zone)]
    : blocked.map(([, ...box]) => rect(...box))
  const square = bounds ? clearSquare(bounds, [...obstacles, ...furniture.flatMap((f) => f.parts)]) : null
  const anchors = [],
    gaps = []
  let added = 0,
    moved = 0,
    travel = 0
  for (const f of furniture) {
    const [l, t, r, b] = envelope(f.parts)
    const x = (l + r) / 2,
      y = (t + b) / 2
    const bed = /床(?!头|边)|\bbed\b/i.test(f.name) && !/沙发|床头柜/.test(f.name)
    if (bed) {
      const gap = windowGap(f.parts, plan?.windows || sampleWindows)
      if (gap != null) gaps.push(gap)
    }
    if (!f.fixed && (bed || /餐桌|沙发|书桌|办公桌|sofa|desk|dining table/i.test(f.name)))
      anchors.push([f.name, x, y])
    if (!plan) continue
    const old = original.furniture.find((o) => o.id === f.id)
    if (!old) {
      added++
      continue
    }
    const [a, c, u, v] = envelope(old.parts)
    const distance = Math.hypot(x - (a + u) / 2, y - (c + v) / 2)
    if (distance || (old.angle != null && old.angle !== f.angle) || r - l !== u - a) moved++
    travel += distance
  }
  if (!plan) {
    moved = row.actions.length
    travel = row.actions.reduce((n, a) => n + Math.hypot(a.dx, a.dy), 0)
  }
  const routes = stats.all ?? stats.pressure.reduce((n, p) => n + p.passed, 0)
  const total = plan ? 3 * stats.total : stats.pressure.reduce((n, p) => n + p.total, 0)
  return {
    square,
    window: gaps.length ? Math.min(...gaps) : null,
    anchors,
    added,
    moved,
    travel: Math.round(travel),
    routes,
    total,
  }
}

function affinity(row, reference) {
  if (!reference) return 0
  return (
    reference.reduce(
      (sum, [name, x, y]) =>
        sum +
        Math.min(
          2500,
          ...row.metrics.anchors.filter((a) => a[0] === name).map(([, a, b]) => Math.hypot(x - a, y - b)),
        ),
      0,
    ) / reference.length
  )
}

// Preferences only arbitrate among already feasible designs. No weighting can
// buy back a newly blocked activity, a longer wait or a missed guidance target.
export function compareChoices(a, b, p = {}) {
  const x = a.metrics,
    y = b.metrics
  const day = a.day && b.day && (a.day.blocked - b.day.blocked || a.day.seconds - b.day.seconds)
  const target = Number(!!b.meetsTarget) - Number(!!a.meetsTarget)
  if (day || target || !x || !y) return day || target || 0
  const gap = (n) => Math.min(n, 800)
  const window =
    p.window && x.window != null && y.window != null
      ? p.window === 'far'
        ? gap(y.window) - gap(x.window)
        : x.window - y.window
      : 0
  const access =
    y.routes - x.routes ||
    (x.routes === x.total && y.routes === y.total
      ? a.stats.meters - b.stats.meters
      : b.stats.score - a.stats.score)
  const space = y.square - x.square || a.stats.warnings - b.stats.warnings
  const effort = x.added - y.added || x.moved - y.moved || x.travel - y.travel
  const match = affinity(a, p.reference) - affinity(b, p.reference)
  const priority =
    p.mode === 'access' ? access : p.mode === 'space' ? space : p.mode === 'effort' ? effort : 0
  return (p.elder && y.routes - x.routes) || window || priority || match || (p.elder && access) || 0
}

export function ordered(rows, p) {
  return rows.slice().sort((a, b) => compareChoices(a, b, p))
}
