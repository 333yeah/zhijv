import { clearance, envelope } from '../layouts/geometry.js'
import { spatialScene } from '../layouts/relations.js'
import { structure } from '../simulation/spatial.js'
import { roomBounds } from './decision.js'
import { mentions } from './spatialMemory.js'

import { clauses } from './clauses.js'
const fields = (v, names) =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => names.includes(k))
export function validateExplore(task, text, items, reject) {
  if (task.mode === 'query' && task.explore === undefined) return
  const x = task.explore === undefined ? { preferences: [], ignored: [] } : task.explore
  const parts = clauses(text)
  const one = (q) =>
    typeof q === 'string' && text.includes(q) && clauses(q).length === 1 && parts.includes(clauses(q)[0])
  const quote = (q) => typeof q === 'string' && q.trim().length >= 2 && text.includes(q)
  if (
    task.mode !== 'adjust' ||
    !fields(x, ['preferences', 'access', 'quantity', 'ignored']) ||
    !Array.isArray(x.preferences) ||
    x.preferences.length > 2 ||
    !Array.isArray(x.ignored) ||
    x.ignored.length > 8 ||
    x.ignored.some((q) => !parts.includes(q)) ||
    ('quantity' in x && !parts.includes(x.quantity)) ||
    ('access' in x && (!one(x.access) || /[0-9０-９]|厘米|毫米|公分|米宽/.test(x.access)))
  )
    reject('请核对方案数量、通行要求和偏好。通行仅支持最宽模拟档 80 cm，指定数值请单独提交。')
  const seen = new Set()
  for (const p of x.preferences) {
    if (
      !fields(p, ['id', 'target', 'quote', 'direction']) ||
      p.direction !== 'near' ||
      !one(p.quote) ||
      !quote(p.quote) ||
      p.target === p.id ||
      !task.goals.some((g) => g.id === p.id && !['lock', 'facing'].includes(g.relation)) ||
      seen.has(JSON.stringify([p.id, p.target]))
    )
      reject('靠近偏好必须指明可移动主体和不同的参照物。')
    const names = items.map((f) => ({ ...f, name: f.name.replace('（含餐椅）', '') }))
    if (
      p.target === 'kitchen'
        ? !p.quote.includes('厨房')
        : !mentions(p.quote, names).some((m) => m.id === p.target)
    )
      reject('无法确认靠近偏好的参照物，请明确家具名称或厨房。')
    seen.add(JSON.stringify([p.id, p.target]))
  }
  const goalQuotes = task.goals.flatMap((g) => {
    const segments = clauses(g.quote)
    if (
      g.moveQuote &&
      (clauses(g.moveQuote).length !== 1 || (g.relation !== 'distance' && !one(g.moveQuote)))
    )
      reject('请单独引用移动主体。')
    if (segments.length <= 1) return [g.quote, g.moveQuote]
    if (g.relation === 'distance' && segments.length === 2 && one(g.moveQuote) && segments[0] === g.moveQuote)
      return segments
    reject('请为每个空间条件分别引用原话。')
  })
  const evidence = [
    ...goalQuotes,
    ...x.preferences.map((p) => p.quote),
    x.access,
    x.quantity,
    ...x.ignored,
  ].filter(Boolean)
  const covered = new Set(evidence.flatMap(clauses))
  const missing = parts.filter((part) => !covered.has(part))
  if (missing.length) reject('以下原话未被完整处理：' + missing.join('，'))
}
export function kitchenPoint(plan, scene) {
  const sample = Array.isArray(plan)
  const rooms = sample ? [] : plan.rooms.filter((r) => r.name.includes('厨房'))
  const unclear = () => {
    throw Error('厨房或厨房门不唯一，请明确参照位置。')
  }
  if (rooms.length > 1) unclear()
  if (rooms.length) {
    const box = roomBounds(plan, rooms[0])
    const doors = scene.doors.filter((d, i) => {
      const a = d.horizontal ? 0 : 1,
        b = 1 - a
      const bounds = envelope([plan.doors[i].parts])
      return (
        !d.exterior &&
        Math.min(Math.abs(d.line - box[b]), Math.abs(d.line - box[b + 2])) <=
          (bounds[b + 2] - bounds[b]) / 2 + 1 &&
        d.start >= box[a] - 1 &&
        d.end <= box[a + 2] + 1
      )
    })
    if (doors.length > 1) unclear()
    if (doors.length) {
      const d = doors[0],
        m = (d.start + d.end) / 2
      return { label: '厨房门中点', point: d.horizontal ? [m, d.line] : [d.line, m] }
    }
  }
  const counters = (sample ? structure : scene.items).filter(
    (f) => (sample || f.fixed) && f.name.includes('橱柜'),
  )
  if (counters.length === 1) {
    const [l, t, r, b] = envelope(counters[0].parts)
    return { label: '固定橱柜中心', point: [(l + r) / 2, (t + b) / 2] }
  }
  if (rooms.length) return { label: '厨房标注点', point: [rooms[0].x, rooms[0].y] }
  unclear()
}

export function preferenceValues(scene, preferences) {
  return preferences.map((p) => {
    const a = scene.items.find((f) => f.id === p.id)
    const b = scene.items.find((f) => f.id === p.target)
    return Math.round(
      p.point ? Math.hypot(a.point[0] - p.point[0], a.point[1] - p.point[1]) : clearance(a.parts, b.parts).mm,
    )
  })
}
export function preferencesFor(base, x) {
  const scene = spatialScene(base)
  const prefs = x.preferences.map((p) =>
    p.target === 'kitchen'
      ? { ...p, ...kitchenPoint(base, scene) }
      : { ...p, label: scene.items.find((i) => i.id === p.target).name },
  )
  const initial = preferenceValues(scene, prefs)
  return prefs.map((p, i) => ({ ...p, before: initial[i] }))
}
export function improves(prefs, values) {
  for (let i = 0; i < values.length; i++) {
    const diff = prefs[i].before - values[i]
    if (Math.abs(diff) >= 100) return diff > 0
  }
  return false
}
export function compareValues(a, b) {
  for (let i = 0; i < a.length; i++) {
    const d = Math.floor(a[i] / 100) - Math.floor(b[i] / 100)
    if (d) return d
  }
  return 0
}
export function assess(base, plan, prefs) {
  const scene = spatialScene(plan)
  const values = preferenceValues(scene, prefs)
  const positions = scene.items.map((f) => [...f.point, f.front])
  const before = spatialScene(base)
  const effort = Math.round(
    scene.items.reduce((sum, f) => {
      const a = before.items.find((i) => i.id === f.id)
      return sum + Math.hypot(a.point[0] - f.point[0], a.point[1] - f.point[1])
    }, 0),
  )
  const facts = prefs.map(
    (p, i) =>
      scene.items.find((f) => f.id === p.id).name +
      (p.point ? '中心到' : '到') +
      p.label +
      (p.point ? '直线距离' : '净距') +
      ' ' +
      p.before +
      ' → ' +
      values[i] +
      ' mm' +
      (values[i] >= p.before ? '（未缩短）' : ''),
  )
  facts.push('总平移 ' + effort + ' mm')
  return { values, positions, effort, facts }
}
export function distinct(rows) {
  const result = []
  for (const row of rows.sort(
    (a, b) => compareValues(a.values, b.values) || (a.penalty ?? 0) - (b.penalty ?? 0) || a.effort - b.effort,
  )) {
    if (
      result.every((r) =>
        r.positions.some(([x, y, a], i) => {
          const [u, v, b] = row.positions[i]
          return a !== b || Math.hypot(x - u, y - v) >= 300
        }),
      )
    )
      result.push(row)
    if (result.length === 3) break
  }
  return result
}

// Reserve the last attempt for deterministic offsets after two failed model batches.
// Use only a single positive side constraint. Never infer a new movable object.
export function sideLayouts(task, scene) {
  if (!task.explore) return
  const goals = task.goals.filter((g) => g.relation !== 'lock')
  if (goals.length !== 1 || !goals[0].expected) return
  const { id, target, relation } = goals[0]
  const side = ['left', 'right', 'above', 'below'].indexOf(relation)
  if (side < 0) return
  const a = scene.items.find((f) => f.id === id)
  const b = scene.items.find((f) => f.id === target)
  const axis = side < 2 ? 0 : 1,
    other = 1 - axis
  const layouts = [150, 550, 950].map((gap) => {
    const delta = [0, 0]
    delta[axis] = Math.round(
      side % 2 ? b.box[axis + 2] - a.box[axis] + gap : b.box[axis] - a.box[axis + 2] - gap,
    )
    if (Math.min(a.box[other + 2], b.box[other + 2]) <= Math.max(a.box[other], b.box[other]))
      delta[other] = Math.round(b.point[other] - a.point[other])
    return [{ op: 'move', id, dx: delta[0], dy: delta[1] }]
  })
  return { layouts }
}
