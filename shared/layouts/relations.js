import { clearance, envelope, rect } from './geometry.js'
import { alignment, alignmentText, openings } from './alignment.js'
import { describe, footprint } from './layout.js'
import { doorSpecs, structure } from '../simulation/spatial.js'
import { roomBounds } from '../planning/decision.js'

const center = ([l, t, r, b]) => [(l + r) / 2, (t + b) / 2]
const round = (n) => Math.round(n * 10) / 10
const directional = /沙发|椅|衣柜|书柜|书架|冰箱|电视柜|sofa|chair|wardrobe/i

export function frontAngle(f) {
  if (f.frontUnknown || !Number.isFinite(f.angle) || !directional.test(f.name)) return null
  return ((f.angle % 360) + 360) % 360
}

// Keep the navigation grid boundary intact. Only the observation scene uses
// the entrance and actual wall centre lines from data/house.opencalque.
export function spatialScene(plan) {
  const sample = Array.isArray(plan)
  const doors = sample
    ? [
        { id: '入户门', horizontal: false, line: 12000, start: 4150, end: 5100, exterior: true },
        ...doorSpecs.map(([id, x, y, w, sign]) => ({
          id,
          horizontal: true,
          line: y - sign * 50,
          start: x,
          end: x + w,
          exterior: false,
        })),
      ]
    : openings(plan)
  const walls = sample
    ? structure
        .flatMap((s) => s.parts)
        .flatMap((p) => {
          const [l, t, r, b] = envelope([p])
          return l === 11850 && r === 12000 ? [rect(l, t, r, 4150), rect(l, 5100, r, b)] : [p]
        })
    : plan.walls
  const items = (sample ? plan : plan.furniture).map((raw) => {
    const f = sample ? describe(raw) : raw
    const parts = sample ? footprint(raw) : raw.parts
    const box = envelope(parts),
      point = center(box)
    const room = sample
      ? f.room
      : plan.rooms.findIndex((r) => {
          const [l, t, u, v] = roomBounds(plan, r)
          return point[0] >= l && point[0] <= u && point[1] >= t && point[1] <= v
        })
    return {
      id: f.id,
      name: f.name + (f.key === 'dining' ? '（含餐椅）' : ''),
      parts,
      box,
      point,
      room,
      fixed: !!f.fixed,
      front: frontAngle(f),
    }
  })
  return { items, doors, walls }
}

// Clip the open sight segment to the strict interior of a convex footprint.
// Collinear grazing and a single contact at a corner do not block the ray.
function crosses(a, b, p) {
  let lo = 0,
    hi = 1
  const cross = ([x, y], [u, v]) => x * v - y * u
  const sub = ([x, y], [u, v]) => [x - u, y - v]
  const sign = Math.sign(p.reduce((s, v, i) => s + cross(v, p[(i + 1) % p.length]), 0))
  for (let i = 0; i < p.length; i++) {
    const e = sub(p[(i + 1) % p.length], p[i])
    const v = sign * cross(e, sub(a, p[i])),
      d = sign * cross(e, sub(b, a))
    if (Math.abs(d) < 1e-7) {
      if (v <= 1e-7) return false
    } else if (d > 0) lo = Math.max(lo, -v / d)
    else hi = Math.min(hi, -v / d)
    if (hi - lo < 1e-8) return false
  }
  return true
}

function sight(scene, subject, observer, origin) {
  // Sample inside the largest convex part, never an empty bounding-box corner.
  const area = (p) =>
    Math.abs(p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length][1] - y * p[(i + 1) % p.length][0], 0))
  const part = subject.parts.reduce((a, b) => (area(a) >= area(b) ? a : b))
  const c = part.reduce((a, p) => a.map((v, i) => v + p[i] / part.length), [0, 0])
  const points = [
    c,
    ...[0, 1, 2, 3].map((i) => part[Math.floor((i * part.length) / 4)].map((n, k) => 0.8 * n + 0.2 * c[k])),
  ]
  let walls = 0,
    objects = 0
  const names = new Set()
  for (const p of points) {
    if (scene.walls.some((w) => crosses(origin, p, w))) {
      walls++
      continue
    }
    const hits = scene.items.filter(
      (f) => f !== subject && f !== observer && f.parts.some((q) => crosses(origin, p, q)),
    )
    if (hits.length) objects++
    for (const hit of hits) names.add(hit.name)
  }
  return {
    walls,
    objects,
    clear: 5 - walls - objects,
    blockers: [...names],
    detail:
      '从' +
      observer.name +
      '到' +
      subject.name +
      '的 5 条平面采样线中，墙挡住 ' +
      walls +
      ' 条，另有 ' +
      objects +
      ' 条经过家具' +
      (names.size ? '（' + [...names].join('、') + '）' : '') +
      '，畅通 ' +
      (5 - walls - objects) +
      ' 条。未计高度，不能据此确定实际视野。',
  }
}

export function observe(scene, rule) {
  const { relation, id, target, value } = rule
  const a = scene.items.find((i) => i.id === id)
  if (!a) throw Error('找不到目标家具。')
  if (relation === 'aligned') {
    const rows = alignment(
      a.parts.map((p) => envelope([p])),
      scene.doors,
      scene.walls.map((p) => envelope([p])),
      target,
    )
    return { actual: rows.some((r) => r.aligned), rows, detail: a.name + ' · ' + alignmentText(rows) }
  }
  const door = scene.doors.find((d) => d.id === target)
  const mid = door && (door.start + door.end) / 2
  const b = door
    ? {
        name: door.exterior ? '入户门' : door.id,
        point: door.horizontal ? [mid, door.line] : [door.line, mid],
      }
    : scene.items.find((i) => i.id === target)
  if (!b || a === b) throw Error('参照对象缺失或与目标相同。')
  if (relation === 'visible') return sight(scene, a, b, b.point)
  const wall = scene.walls.some((p) => crosses(a.point, b.point, p))
  if (relation === 'facing') {
    const dx = b.point[0] - a.point[0],
      dy = b.point[1] - a.point[1]
    if (a.front == null || (!dx && !dy)) return { detail: a.name + '正面未知或中心重合，请先确认朝向。' }
    const delta = Math.abs((((Math.atan2(-dx, dy) * 180) / Math.PI - a.front + 540) % 360) - 180)
    return {
      actual: !wall && delta <= 30 + 1e-7,
      angle: round(delta),
      wall,
      detail:
        a.name +
        '与指向' +
        b.name +
        '的方向相差 ' +
        round(delta) +
        '°（正对范围 ≤30°）' +
        (wall ? '，中间有墙' : ''),
    }
  }
  if (door) throw Error('此关系需要两件家具。')
  if (relation === 'distance') {
    const gap = clearance(a.parts, b.parts).mm
    const actual =
      rule.op === 'min'
        ? gap >= value - 1e-6
        : rule.op === 'max'
          ? gap <= value + 1e-6
          : Math.abs(gap - value) < 1e-6
    return { actual, gap: round(gap), detail: a.name + '到' + b.name + '净距 ' + round(gap) + ' mm' }
  }
  const k = ['left', 'right', 'above', 'below'].indexOf(relation)
  if (k < 0) throw Error('不支持此空间关系。')
  const i = k < 2 ? 0 : 1,
    j = 1 - i
  const gap = k % 2 ? a.box[i] - b.box[i + 2] : b.box[i] - a.box[i + 2]
  const span = Math.min(a.box[j + 2], b.box[j + 2]) - Math.max(a.box[j], b.box[j])
  const same = a.room != null && a.room !== -1 && a.room === b.room && !wall
  const actual = same && gap >= 0 && gap <= 1500 && span > 0
  return {
    actual,
    gap: round(gap),
    span: round(span),
    same,
    detail:
      a.name +
      (actual ? '在' : '不在') +
      b.name +
      ['左侧', '右侧', '上方', '下方'][k] +
      '，该方向间隔 ' +
      round(gap) +
      ' mm，垂直投影重叠 ' +
      round(Math.max(0, span)) +
      ' mm' +
      (same ? '（相邻上限 1500 mm）' : '，隔墙或无法确认同一房间'),
  }
}
