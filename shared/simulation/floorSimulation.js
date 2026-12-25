import { assess, compareChoices } from '../planning/decision.js'
import { focusGain } from '../planning/guidance.js'
import { externalGrid, analyzePath, moveInPlan } from '../layouts/external.js'
import { rect, envelope, overlap } from '../layouts/geometry.js'
import { diningIssues } from '../layouts/dining.js'
import { STEP, widths, routeColors } from './simulation.js'

export const centerOf = (parts) => {
  const [x, y, u, v] = envelope(parts)
  return [(x + u) / 2, (y + v) / 2]
}

// Keep room coordinates constant while testing alternatives. A layout cannot
// improve a trip by moving the destination into a different room.
export function floorTrips(plan, from, to) {
  const rooms = plan.rooms.map(({ name, x, y }) => ({ name, point: [x, y] }))
  const find = (pattern) => rooms.find((r) => pattern.test(r.name))
  const beds = rooms.filter((r) => /卧|儿童房|老人房|睡房|bedroom/i.test(r.name))
  const bath = find(/卫|浴|厕所|洗手间|bath|toilet/i)
  const living = find(/客厅|客餐|起居|living/i)
  const kitchen = find(/厨|kitchen/i)
  const dining = find(/餐|dining/i) || living
  const hall = find(/玄关|门厅|入户|entry/i)
  const outside = plan.doors
    .map((d) => centerOf([d.parts]))
    .find(([x, y]) => x === 0 || y === 0 || x === plan.width || y === plan.height)
  const entry =
    hall ||
    (outside && {
      name: '入口',
      point: outside.map((n, i) => Math.max(500, Math.min(n, (i ? plan.height : plan.width) - 500))),
    })
  const sets = { daily: [], night: [], party: [], custom: [] }
  function add(scene, a, b, count) {
    const rows = sets[scene]
    if (!a || !b || String(a.point) === String(b.point) || rows.length >= 8) return
    const key = [String(a.point), String(b.point)].sort().join('/')
    if (rows.some((t) => t.key === key)) return
    rows.push({ key, name: a.name + ' → ' + b.name, from: a.point, to: b.point, count })
  }
  const hub = living || dining || rooms[0]
  add('daily', entry, hub, 6)
  add('daily', hub, kitchen, 10)
  for (const bed of beds) {
    add('night', bed, bath, 2)
    add('daily', bed, bath, 4)
    add('daily', bed, hub, 6)
  }
  for (const r of rooms) add('daily', hub, r, 4)
  add('party', entry, dining, 6)
  add('party', kitchen, dining, 18)
  add('party', dining, living, 10)
  add('party', dining, bath, 4)
  if (from && to) add('custom', { name: '起点', point: from }, { name: '终点', point: to }, 1)
  return { sets, entry: entry?.point }
}

// Unknown furniture orientation: check whether at least one side offers
// a clear standing area. Door clearances come from the actual opening strips.
function usage(plan) {
  const access = new Map()
  const unavailable = new Set(diningIssues(plan, access).map(i => i.id))
  const zones = plan.doors.map((d) => ({
    poly: d.zone,
    hits: plan.furniture.filter((f) => overlap(f.parts, [d.zone])).map((f) => f.name),
  }))
  for (const f of plan.furniture) {
    const [x, y, u, v] = envelope(f.parts)
    const cx = (x + u) / 2,
      cy = (y + v) / 2,
      dx = Math.min(300, (u - x) / 2),
      dy = Math.min(300, (v - y) / 2)
    const sides = [
      rect(cx - dx, v, cx + dx, v + 600),
      rect(cx - dx, y - 600, cx + dx, y),
      rect(x - 600, cy - dy, x, cy + dy),
      rect(u, cy - dy, u + 600, cy + dy),
    ]
    if (access.has(f.id) || unavailable.has(f.id)) {
      zones.push({ poly: access.get(f.id) || rect(x,y,u,v), hits: unavailable.has(f.id) ? [f.name] : [] })
      continue
    }
    const free = sides.find(
      (poly) =>
        poly.every(([a, b]) => a >= 0 && b >= 0 && a <= plan.width && b <= plan.height) &&
        !overlap([poly], plan.walls) &&
        !plan.furniture.some((other) => other !== f && overlap([poly], other.parts)),
    )
    zones.push({ poly: free || rect(x, y, u, v), hits: free ? [] : [f.name] })
  }
  return zones
}
const cell = (grid, [x, y]) => Math.round(y / STEP) * grid.cols + Math.round(x / STEP)
export function simulateFloor(
  plan,
  settings,
  grid = externalGrid(plan),
  trips = floorTrips(plan, settings.from, settings.to),
) {
  const { scene, width } = settings
  const active = trips.sets[scene]
  const profiles = widths.map((w) => {
    const routes = active.map((t, i) => {
      const path = analyzePath(grid, t.from, t.to, w)
      return { ...t, id: t.key, points: [], cells: [], ends: [t.from, t.to], color: routeColors[i], ...path }
    })
    return { width: w, routes, passed: routes.filter((r) => !r.reason).length }
  })
  const current = profiles.find((p) => p.width === width)
  const meters = current.routes.reduce((sum, r) => sum + (r.meters || 0) * r.count, 0)
  const zones = usage(plan)
  const warnings = zones.filter((z) => z.hits.length).length
  const routes = profiles.flatMap((p) => p.routes)
  const passed = routes.filter((r) => !r.reason)
  const margin = passed.reduce(
    (sum, r) => sum + r.cells.reduce((s, i) => s + Math.min(1, grid[i] / 600), 0) / r.cells.length,
    0,
  )
  const score = routes.length
    ? Math.round(
        (60 * passed.length + 20 * margin) / routes.length + 20 * (1 - warnings / Math.max(1, zones.length)),
      )
    : null
  const origin = scene === 'custom' ? settings.from : trips.entry || active[0]?.from
  return {
    ...settings,
    ...current,
    total: current.routes.reduce((sum, route) => sum + route.count, 0),
    tripsOk: current.routes.reduce((sum, route) => sum + (route.reason ? 0 : route.count), 0),
    profiles,
    grid,
    zones,
    doors: [],
    quality: { score, warnings },
    meters: Math.round(meters * 100) / 100,
    floor: { width: plan.width, height: plan.height },
    startCell: origin ? cell(grid, origin) : -1,
    hasEntry: !!trips.entry,
  }
}

export function floorMove(plan, id, dx, dy) {
  const f = plan.furniture.find((f) => f.id === id)
  if (!f || f.fixed || ![dx, dy].every(Number.isSafeInteger)) throw Error('请选择可移动家具和整数毫米位移。')
  const [x, y] = centerOf(f.parts)
  const next = moveInPlan(plan, id, x + dx, y + dy)
  const swept = rect(...envelope([...f.parts, ...next.furniture.find((g) => g.id === id).parts]))
  if (overlap([swept], plan.walls) || plan.doors.some((d) => overlap([swept], [d.parts])))
    throw Error('移动会穿过墙体或门洞。')
  return next
}

export function floorStats(r) {
  return {
    score: r.quality.score,
    passed: r.passed,
    total: r.routes.length,
    meters: r.meters,
    all: r.profiles.reduce((n, p) => n + p.passed, 0),
    warnings: r.quality.warnings,
  }
}

export function preserves(before, after) {
  return before.profiles.every((p, i) =>
    p.routes.every((r, j) => {
      const next = after.profiles[i].routes[j]
      return r.reason || (!next.reason && next.meters <= r.meters * 1.05 + 0.01)
    }),
  )
}

// Local traffic edits may not separate a chair or bedside table from its partner.
export function associations(plan) {
  const pairs = []
  for (const f of plan.furniture) {
    const pattern = /床头柜|nightstand/i.test(f.name)
      ? /床(?!头)|bed(?!side)/i
      : /餐椅/.test(f.name)
        ? /餐桌|dining table/i
        : /椅|凳|chair/i.test(f.name)
          ? /桌|desk|table/i
          : /茶几|coffee table/i.test(f.name)
            ? /沙发|sofa|couch/i
            : null
    if (!pattern) continue
    const [x, y] = centerOf(f.parts)
    const candidates = plan.furniture
      .filter((g) => g !== f && pattern.test(g.name) && !/椅|凳|chair|茶几/i.test(g.name))
      .map((g) => {
        const [a, b] = centerOf(g.parts)
        return { g, d: Math.hypot(x - a, y - b) }
      })
      .sort((a, b) => a.d - b.d)
    if (candidates.length) pairs.push([f, candidates[0].g])
  }
  return pairs
}

function differentEdits(a, b) {
  const changes = new Map(a.moves.map((m) => [m.id, m]))
  for (const m of b.moves) {
    const other = changes.get(m.id)
    if (!other) return true
    // A longer slide along the same axis isn't a new strategy.
    if (Math.sign(m.dx) !== Math.sign(other.dx) || Math.sign(m.dy) !== Math.sign(other.dy)) return true
    changes.delete(m.id)
  }
  return changes.size > 0
}

export function optimizeFloor(plan, settings, limits = {}, report = () => {}, ranking) {
  const trips = floorTrips(plan, settings.from, settings.to)
  const grid = externalGrid(plan)
  const base = simulateFloor(plan, settings, grid, trips)
  const original = floorStats(base)
  if (!original.total) throw Error('当前场景缺少路线，请先在图上选择起点和终点。')
  const linked = new Set(associations(plan).flat())
  const movable = plan.furniture.filter(
    (f) =>
      !f.fixed &&
      !linked.has(f) &&
      !limits.lockedIds?.includes(f.id) &&
      (!limits.onlyIds?.length || limits.onlyIds.includes(f.id)),
  )
  if (!movable.length && limits.focus != null) return {tested:0, original, alternatives:[], blocked:'没有可单独移动的家具，请检查锁定条件或尝试整套重排。'}
  if (!movable.length) throw Error('没有可移动的独立家具。请检查锁定条件或使用整套重排。')
  const other = Object.keys(trips.sets).filter(
    (s) => s !== settings.scene && s !== 'custom' && trips.sets[s].length,
  )
  const checks = other.map((scene) => simulateFloor(plan, { ...settings, scene }, grid, trips))
  const max = limits.maxMoveMm ?? 800
  const options = []
  for (const item of movable) {
    const [x, y] = centerOf(item.parts)
    const distance = Math.min(
      ...base.routes.map((r) => {
        const [a, b] = r.from,
          [u, v] = r.to
        const t = Math.max(
          0,
          Math.min(1, ((x - a) * (u - a) + (y - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2)),
        )
        return Math.hypot(x - a - t * (u - a), y - b - t * (v - b))
      }),
    )
    options.push({ item, distance })
  }
  options.sort((a, b) => a.distance - b.distance)
  let tested = 0
  const best = []
  const budget = grid.length > 350000 ? 12 : 28
  const seen = new Set()
  function test(parent, item, dx, dy) {
    if (tested >= budget || (!dx && !dy)) return
    const key = [parent?.moves[0]?.id, item.id, dx, dy].join('/')
    if (seen.has(key)) return
    seen.add(key)
    let next
    try {
      next = floorMove(parent?.plan || plan, item.id, dx, dy)
    } catch {
      return
    }
    if (diningIssues(next).length) return
    report(++tested)
    const nextGrid = externalGrid(next)
    const after = simulateFloor(next, settings, nextGrid, trips)
    const stats = floorStats(after)
    const focus = limits.focus == null ? null : focusGain(base, after, limits.focus)
    if (focus === 0) return
    const gain =
      (focus || 0) +
      (stats.passed - original.passed) * 1000 +
      (stats.all - original.all) * 100 +
      (stats.score - original.score) * 2 +
      (original.meters - stats.meters)
    if (
      gain < 0.05 ||
      stats.score < original.score ||
      stats.warnings > original.warnings ||
      !preserves(base, after)
    )
      return
    if (
      !other.every((scene, i) =>
        preserves(checks[i], simulateFloor(next, { ...settings, scene }, nextGrid, trips)),
      )
    )
      return
    const moves = [...(parent?.moves || []), { id: item.id, name: item.name, dx, dy }]
    const row = { plan: next, moves, stats, gain }
    if (!ranking || ranking.accept(row, nextGrid)) {
      row.metrics = assess(row,plan)
      best.push(row)
    }
  }
  for (const step of new Set([max, Math.round(max / 2), Math.round(max / 4)])) {
    for (const { item } of options.slice(0, 4)) {
      for (const [dx, dy] of [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step],
      ])
        test(null, item, dx, dy)
      if (tested >= budget - 6) break
    }
    if (tested >= budget - 6) break
  }
  const rank = (a, b) =>
    compareChoices(a, b, limits.prefs) ||
    b.gain - a.gain ||
    a.moves.length - b.moves.length ||
    Math.abs(a.moves[0].dx + a.moves[0].dy) - Math.abs(b.moves[0].dx + b.moves[0].dy)
  const parent = best.sort(rank)[0]
  if (parent && (limits.maxItems ?? 2) > 1) {
    for (const { item } of options.slice(0, 4))
      if (item.id !== parent.moves[0].id)
        for (const [dx, dy] of [
          [max, 0],
          [-max, 0],
          [0, max],
          [0, -max],
        ])
          test(parent, item, dx, dy)
  }
  const alternatives = []
  for (const candidate of best.sort(rank)) {
    if (alternatives.every((other) => differentEdits(candidate, other))) alternatives.push(candidate)
    if (alternatives.length === 3) break
  }
  return { tested, original, alternatives }
}
