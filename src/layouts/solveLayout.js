import { assess, improves, compareValues } from '../../shared/planning/exploration.js'
import { spatialScene } from '../../shared/layouts/relations.js'
import { clearance } from '../../shared/layouts/geometry.js'
import { envelope, rect, overlap, transform } from '../../shared/layouts/geometry.js'
import { diningTable, diningSeat, diningIssues } from '../../shared/layouts/dining.js'
import { alignmentText, measureAlignment, openings } from '../../shared/layouts/alignment.js'
import { simulateFloor, floorStats, associations } from '../../shared/simulation/floorSimulation.js'
import { externalGrid, analyzePath } from '../../shared/layouts/external.js'
import { protectedRoutes } from '../../shared/simulation/protectedRoutes.js'
import { verifyRequirements } from '../../shared/layouts/validator.js'

function offsets(plan, item, door) {
  const [x, y, r, b] = envelope(item.parts)
  const positions = new Map()
  const add = (dx, dy) => {
    dx = Math.round(dx)
    dy = Math.round(dy)
    if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && r + dx <= plan.width && b + dy <= plan.height)
      positions.set([dx, dy].join(), [dx, dy])
  }
  for (const d of openings(plan)) {
    if (door !== 'any' && d.id !== door) continue
    if (d.horizontal) {
      add(d.start - r, 0)
      add(d.end - x, 0)
    } else {
      add(0, d.start - b)
      add(0, d.end - y)
    }
  }
  const step = Math.max(200, Math.ceil(Math.max(plan.width, plan.height) / 50))
  for (let i = -Math.floor(x / step); i <= (plan.width - r) / step; i++)
    for (let j = -Math.floor(y / step); j <= (plan.height - b) / step; j++) add(i * step, j * step)
  return [...positions.values()].sort(([a, b], [c, d]) => Math.hypot(a, b) - Math.hypot(c, d))
}

// Keep the whole set together. A second row chair may need a free end of the table.
function arrangements(plan, item) {
  const group = new Map([[item.id, [0, 0]]])
  if (!diningTable.test(item.name)) return [group]
  const [l, t, r, b] = envelope(item.parts)
  const loose = []
  for (const [seat, table] of associations(plan)) {
    if (table !== item || !diningSeat.test(seat.name) || seat.fixed) continue
    const [x, y, u, v] = envelope(seat.parts)
    const gap = Math.max(l - u, x - r, t - v, y - b)
    if (gap > 1000) continue
    group.set(seat.id, [0, 0])
    if (gap > 350) loose.push({ seat, x, y, u, v })
  }
  const variants = [group]
  for (const { seat, x, y, u, v } of loose.slice(0, 2)) {
    const cx = (l + r - x - u) / 2,
      cy = (t + b - y - v) / 2
    for (const [dx, dy] of [
      [cx, t - v - 50],
      [cx, b - y + 50],
      [l - u - 50, cy],
      [r - x + 50, cy],
    ])
      variants.push(new Map(group).set(seat.id, [Math.round(dx), Math.round(dy)]))
  }
  return variants
}

function translate(plan, group, x, y) {
  const moves = []
  const furniture = []
  for (const f of plan.furniture) {
    if (!group.has(f.id)) {
      furniture.push(f)
      continue
    }
    const [a, b] = group.get(f.id)
    const dx = x + a,
      dy = y + b
    const parts = transform(f.parts, { x: dx, y: dy, angle: 0 })
    const swept = [rect(...envelope([...f.parts, ...parts]))]
    if (f.fixed || overlap(swept, plan.walls) || plan.doors.some((d) => overlap(swept, [d.parts]))) return
    moves.push({ id: f.id, name: f.name, dx, dy })
    furniture.push({ ...f, parts, dx: (f.dx || 0) + dx, dy: (f.dy || 0) + dy })
  }
  return { plan: { ...plan, furniture }, moves, changed: moves.map((m) => m.id) }
}

export function solveLayout(plan, settings, limits, report = () => {}, ranking) {
  const { goal, rules, preferences = [], compound } = limits
  const item = plan.furniture.find((f) => f.id === goal.id)
  const before = measureAlignment(plan, goal.id, goal.door)
  const base = simulateFloor(plan, settings)
  const result = {
    spatial: true,
    original: floorStats(base),
    tested: 0,
    alternatives: [],
    notes: [item.name + '原位置 · ' + alignmentText(before)],
  }
  const blocked = (message) => ({ ...result, blocked: message })
  result.relations = !!compound
  if (limits.ignored?.length) result.notes.push('未作为要求处理：' + limits.ignored.join('，'))
  const satisfied =
    before.some((r) => r.aligned) === goal.expected && verifyRequirements(plan, plan, rules, settings).passed
  if (satisfied && !preferences.length)
    return blocked(item.name + '已满足要求，' + alignmentText(before) + '，未移动。')
  if (item.fixed || rules.some((r) => r.type === 'lock' && !r.soft && r.id === item.id))
    return blocked(item.name + '已固定或锁定，保留原图。')
  const groups = arrangements(plan, item)
  const locked = rules.find((r) => !r.soft && r.type === 'lock' && groups[0].has(r.id))
  if (locked)
    return blocked(
      '关联家具「' + plan.furniture.find((f) => f.id === locked.id).name + '」已锁定，无法成组移动。',
    )
  const routes =
    rules.find((r) => r.type === 'preserveAccess' && r.wide)?.paths || protectedRoutes(plan, settings)
  result.routesToKeep = routes
  const choices = result.alternatives
  let simulated = 0
  let positions = offsets(plan, item, goal.door)
  if (preferences.length) {
    const scene = spatialScene(plan)
    const subject = scene.items.find((f) => f.id === item.id)
    const scored = positions.map(([x, y]) => {
      const parts = transform(item.parts, { x, y, angle: 0 })
      const values = preferences.map((p) =>
        p.point
          ? Math.hypot(subject.point[0] + x - p.point[0], subject.point[1] + y - p.point[1])
          : clearance(parts, scene.items.find((f) => f.id === p.target).parts).mm,
      )
      return { offset: [x, y], values }
    })
    positions = scored.sort((a, b) => compareValues(a.values, b.values)).map((r) => r.offset)
  }
  const cheapRules = rules.filter((r) => r.type !== 'preserveAccess')
  search: for (const [x, y] of positions) {
    for (const group of groups) {
      if (result.tested >= 8000 || simulated >= 480 || (!preferences.length && choices.length >= 24))
        break search
      if (++result.tested % 100 === 0) report(result.tested)
      const row = translate(plan, group, x, y)
      if (!row || !verifyRequirements(plan, row.plan, cheapRules, settings).passed) continue
      if (diningTable.test(item.name) && diningIssues(row.plan).length) continue
      simulated++
      const grid = externalGrid(row.plan)
      if (routes.some(({ from, to, width }) => analyzePath(grid, from, to, width).reason)) continue
      const run = simulateFloor(row.plan, settings, grid)
      row.clearance = goal.expected
        ? 0
        : Math.min(...measureAlignment(row.plan, item.id, goal.door).map((d) => d.gapMm))
      row.offset = [x, y]
      row.stats = floorStats(run)
      if (compound) {
        Object.assign(row, assess(plan, row.plan, preferences))
        if (satisfied && !improves(preferences, row.values)) continue
        if (!verifyRequirements(plan, row.plan, rules, settings).passed) continue
      }
      if (ranking && !ranking.accept(row, grid)) continue
      row.effort = row.moves.reduce((sum, m) => sum + Math.hypot(m.dx, m.dy), 0)
      choices.push(row)
    }
  }
  result.offerEntrance = !compound && !choices.length && goal.door === 'any' && !goal.expected
  if (!choices.length && satisfied) return blocked('原图已满足硬要求，本轮未找到至少改善 100 mm 的可用方案。')
  if (!choices.length)
    return blocked(
      (result.tested >= 8000 || simulated >= 480 ? '达到搜索上限，' : '已检查候选网格，') +
        '本轮未找到兼顾门洞、家具使用和通行的摆法，已保留原图。' +
        (goal.door === 'any' ? '目前检查了所有门，可指定只避开入户门或某扇内门。' : ''),
    )
  choices.sort(
    (a, b) =>
      (preferences.length && compareValues(a.values, b.values)) ||
      (compound && a.effort-b.effort) ||
      ranking?.compare(a, b) ||
      b.stats.passed - a.stats.passed ||
      b.clearance - a.clearance ||
      b.stats.score - a.stats.score ||
      a.stats.meters - b.stats.meters ||
      a.effort - b.effort,
  )
  result.alternatives = []
  for (const row of choices) {
    const [x, y] = row.offset
    if (result.alternatives.every((r) => Math.hypot(x - r.offset[0], y - r.offset[1]) >= (compound ? 300 : 400)))
      result.alternatives.push(row)
    if (result.alternatives.length === 3) break
  }
  return result
}
