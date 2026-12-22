// All proposals use offsets from the original drawing. Never carry a rounded
// position or an altered simulation setting from one trial to another.
import { change, describe, inspect, objects } from './layout.js'
import { selectable } from './drawing.js'
import { usageZones } from './spatial.js'
import { compareRoutes, walkLabel } from './comparison.js'
import { simulate, options, scenarios, solveRoutes, areaAt } from './simulation.js'

export function constraints(list, input = {}) {
  const { lockedIds = [], onlyIds = null, maxMoveMm = 800, maxItems = 3 } = input
  for (const ids of [lockedIds, ...(onlyIds === null ? [] : [onlyIds])]) {
    if (!Array.isArray(ids) || ids.some((id) => !list.some((o) => o.id === id)))
      throw Error('请核对可移动或锁定的家具 id')
  }
  if (
    !Number.isInteger(maxMoveMm) ||
    maxMoveMm < 0 ||
    maxMoveMm > 2000 ||
    !Number.isInteger(maxItems) ||
    maxItems < 1 ||
    maxItems > 3
  )
    throw Error('每件最大位移范围为 0–2000 mm，每套最多移动 1–3 件')
  return { lockedIds, onlyIds, maxMoveMm, maxItems }
}

function metrics(r) {
  const tight = r.profiles.reduce(
    (count, p) => count + p.routes.filter((t) => !t.reason && t.gap && t.gap.mm - p.width < 50).length,
    0,
  )
  return {
    priorityMeters: r.routes[r.priority]?.meters ?? null,
    tight,
    score: r.quality.score,
    trips: r.tripsOk,
    total: r.total,
    warnings: r.quality.warnings,
    issues: r.issues.length,
    meters: r.meters,
    pressure: r.profiles.map((p) => ({
      width: p.width,
      passed: p.passed,
      total: p.routes.length,
      trips: p.routes.reduce((sum, t) => sum + (t.reason ? 0 : t.count), 0),
    })),
  }
}

function diagnose(list, r) {
  const targets = new Map(),
    notes = new Set()
  function target(id, weight) {
    const obj = list.find((i) => i.id === id)
    if (!obj) return
    if (!targets.has(id)) targets.set(id, { obj, weight: 0, vectors: [] })
    const t = targets.get(id)
    t.weight += weight
    return t
  }
  if (r.priority != null) {
    const route = r.routes[r.priority]
    notes.add('重点路线 ' + route.name + '，单条绕行上限 ' + r.maxDetour + '%')
    for (const key of route.id.split('/')) if (key.startsWith('item:')) target(key.slice(5), 10)
  }
  const roomsUsed = new Set(r.routes.flatMap((route) => route.ends.map(areaAt)))
  for (const issue of inspect(list)) {
    if (roomsUsed.has(issue.room)) target(issue.id, 100)
    notes.add(issue.message)
  }
  for (const p of r.profiles) {
    for (const route of p.routes) {
      const g = route.gap
      if (route.reason) {
        if (route.pinch)
          notes.add(
            g.pair.join('与') + '之间约 ' + g.mm + ' mm，' + p.width / 10 + ' cm 档差 ' + g.deficit + ' mm',
          )
        else notes.add(route.name + ' · ' + route.reason)
      }
      if (!g || g.mm > p.width + 200) continue
      for (const [index, id] of g.ids.entries()) {
        const t = target(
          id,
          route === p.routes[r.priority]
            ? 200
            : route.reason
              ? route.count * (p.width === r.width ? 6 : 3)
              : 1,
        )
        if (!t || !g.mm) continue
        const sign =
          g.ids.length === 2 ? (index === 0 ? -1 : 1) : g.pair[0] === objects[t.obj.key][0] ? -1 : 1
        t.vectors.push({
          x: (sign * (g.to[0] - g.from[0])) / g.mm,
          y: (sign * (g.to[1] - g.from[1])) / g.mm,
          need: Math.max(0, p.width - g.mm),
        })
      }
    }
  }
  // Usage warnings in unrelated rooms alone are not a reason to move
  // furniture, e.g. shifting the dining table to improve a night trip.
  for (const z of r.zones) if (z.hits.length && roomsUsed.has(z.room)) target(z.id, 2)
  // For a fully obstructed route with no reference path, try obstacles close
  // to known endpoints. This remains a heuristic and needs a full path retest.
  for (const route of r.routes.filter((t) => t.reason && !t.pinch && !t.reason.includes('缺少设施'))) {
    for (const obj of list)
      if (route.ends.some(([x, y]) => Math.hypot(x - obj.x, y - obj.y) < 1800)) target(obj.id, 4)
  }
  if (r.quality.warnings) notes.add(r.quality.warnings + ' 处家具使用区受限')
  return { notes: [...notes], targets: [...targets.values()].sort((a, b) => b.weight - a.weight) }
}

const offsets = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const signature = (actions) =>
  actions
    .map((a) => [a.id, a.dx, a.dy].join(':'))
    .sort()
    .join('|')
const distance = (a) => Math.hypot(a.dx, a.dy)
const travel = (actions) => Math.round(actions.reduce((n, a) => n + distance(a), 0))
const move = (id, dx, dy) => ({ op: 'move', id, dx: Math.round(dx), dy: Math.round(dy) })
function propose(list, t, r, limit) {
  const { obj, vectors } = t
  const unique = new Map()
  const room = describe(obj).room
  function add(x, y) {
    const action = move(obj.id, x, y)
    const key = signature([action])
    if (!distance(action) || distance(action) > limit || unique.has(key)) return
    try {
      const { next } = change(list, [action])
      if (describe(next.find((i) => i.id === obj.id)).room !== room) return
      const warnings = usageZones(selectable(next), r.doors, r.rules).filter((z) => z.hits.length).length
      const gain =
        vectors.reduce((n, v) => n + Math.min(v.need + 75, action.dx * v.x + action.dy * v.y), 0) /
        Math.max(1, vectors.length)
      unique.set(key, {
        action,
        value: gain - 100 * (warnings - r.quality.warnings) - distance(action) * 0.12,
      })
    } catch {
      /* Invalid positions are never submitted for simulation. */
    }
  }
  for (const [x, y] of offsets) for (const d of [75, 125, 200, 300, 450, limit]) add(x * d, y * d)
  for (const { x, y, need } of vectors) for (const d of [need, need + 50, need + 150]) add(x * d, y * d)
  const rows = [...unique.values()].sort((a, b) => b.value - a.value)
  if (!rows.length) return []
  const best = rows[0].action,
    near = rows
      .slice()
      .sort((a, b) => distance(a.action) - distance(b.action))
      .find((p) => p.action.dx * best.dx + p.action.dy * best.dy > 0)
  return [
    best,
    near?.action,
    rows.find((p) => Math.hypot(p.action.dx - best.dx, p.action.dy - best.dy) >= 100)?.action,
  ].filter(Boolean)
}

// The chosen scene keeps its custom frequencies. Other scenes have
// different routes, so use their own frequencies on the same floor grid.
function scenariosFor(items, result) {
  return [result.scene, ...Object.keys(scenarios).filter((s) => s !== 'custom' && s !== result.scene)].map(
    (scene) => ({
      scene,
      profiles:
        scene === result.scene
          ? result.profiles
          : solveRoutes(items, { scene, width: result.width }, result.grid).profiles,
    }),
  )
}

const detourLimit = 5
export function crossCheck(original, candidate, settings = {}) {
  const checks = []
  for (const [i, { scene, profiles }] of original.entries()) {
    for (const [j, before] of profiles.entries()) {
      const after = candidate[i].profiles[j]
      const diff = compareRoutes(before, after)
      const index = settings.priority
      let priority = null
      if (scene === settings.scene && index != null) {
        const a = before.routes[index],
          b = after.routes[index]
        if (
          !a.reason &&
          (b.reason ||
            Math.round(b.meters * 100) * 100 > Math.round(a.meters * 100) * (100 + settings.maxDetour))
        )
          return null
        priority = { name: a.name, before: a.meters, after: b.meters }
      }
      if (
        diff.lost.length ||
        Math.round(diff.right * 100) * 100 > Math.round(diff.left * 100) * (100 + detourLimit)
      )
        return null
      checks.push({
        scene,
        priority,
        width: before.width,
        before: before.passed,
        after: after.passed,
        total: before.routes.length,
        ...diff,
      })
    }
  }
  return checks
}

function preserves(base, r) {
  return (
    r.quality.score >= base.quality.score &&
    r.quality.warnings <= base.quality.warnings &&
    r.issues.length <= base.issues.length &&
    r.doors.every((d, i) => d.angle >= base.doors[i].angle)
  )
}
const pressure = (m) => m.pressure.reduce((n, p) => n + p.trips, 0)
// One extra move costs one point, plus one point per metre of travel.
const utility = (row) => row.stats.score - row.actions.length - travel(row.actions) / 1000
const compare = (a, b) =>
  Number(a.stats.priorityMeters === null) - Number(b.stats.priorityMeters === null) ||
  b.stats.trips - a.stats.trips ||
  pressure(b.stats) - pressure(a.stats) ||
  a.stats.priorityMeters - b.stats.priorityMeters ||
  a.stats.tight - b.stats.tight ||
  utility(b) - utility(a) ||
  b.stats.score - a.stats.score ||
  a.stats.issues - b.stats.issues ||
  a.stats.warnings - b.stats.warnings ||
  a.actions.length - b.actions.length ||
  travel(a.actions) - travel(b.actions) ||
  a.stats.meters - b.stats.meters
function improvement(stats, original) {
  if (
    original.priorityMeters != null &&
    stats.priorityMeters != null &&
    stats.priorityMeters < original.priorityMeters
  )
    return true
  if (original.trips < original.total) return stats.trips > original.trips
  return (
    pressure(stats) > pressure(original) ||
    stats.issues < original.issues ||
    (stats.score > original.score && stats.meters < original.meters)
  )
}
function distinctive(a, b) {
  return (
    a.actions.length !== b.actions.length ||
    a.actions.some((m) => !b.actions.some((n) => n.id === m.id && Math.hypot(m.dx - n.dx, m.dy - n.dy) < 100))
  )
}
function explain(original, stats) {
  const gains = []
  if (stats.trips > original.trips) gains.push('当前场景多通过 ' + (stats.trips - original.trips) + ' 次行程')
  for (const [i, p] of stats.pressure.entries()) {
    const n = p.passed - original.pressure[i].passed
    if (n > 0) gains.push(p.width / 10 + ' cm 档多通 ' + n + ' 条路线')
  }
  if (stats.issues < original.issues) gains.push('减少 ' + (original.issues - stats.issues) + ' 处碰撞')
  if (stats.warnings < original.warnings)
    gains.push('减少 ' + (original.warnings - stats.warnings) + ' 处使用受限')
  if (original.priorityMeters != null && stats.priorityMeters < original.priorityMeters)
    gains.push(
      '重点路线缩短 ' + Math.round((original.priorityMeters - stats.priorityMeters) * 100) / 100 + ' m',
    )
  if (!gains.length) gains.push('空间质量提高 ' + (stats.score - original.score) + ' 分')
  return gains.join('，')
}
// Compare only the same route, diameter and obstacles. A rerouted path
// through a different opening must not be presented as a widened gap.
function improvements(before, after) {
  const facts = new Set()
  for (const [i, profile] of before.profiles.entries()) {
    for (const [j, route] of profile.routes.entries()) {
      const now = after.profiles[i].routes[j],
        a = route.pinch,
        b = now.gap
      if (
        !a ||
        now.reason ||
        !b ||
        a.mm >= b.mm ||
        a.pair.join() !== b.pair.join() ||
        a.ids.join() !== b.ids.join()
      )
        continue
      facts.add(a.pair.join('与') + '之间的参考净宽 ' + a.mm + ' → ' + b.mm + ' mm')
    }
  }
  for (const [i, d] of before.doors.entries()) {
    const now = after.doors[i]
    if (now.angle > d.angle) facts.add(d.name + '开度 ' + d.angle + '° → ' + now.angle + '°')
  }
  return [...facts]
}
export function optimize(list, input = {}, limits = {}, progress = () => {}) {
  const settings = options(input)
  const { lockedIds, onlyIds, maxMoveMm, maxItems } = constraints(list, limits)
  const base = simulate(selectable(list), settings),
    original = metrics(base)
  const { notes, targets } = diagnose(list, base)
  // When all requested routes fail on fixed doors, moving other furniture
  // cannot satisfy the user's goal. Avoid recommending unrelated score gains.
  const fixedBarrier = base.routes.every(
    (r) =>
      r.reason &&
      (r.reason.includes('缺少设施') ||
        (r.pinch?.pair.includes('门框') &&
          r.pinch.pair.some((name) =>
            base.doors.some((d) => d.name === name && !d.obstacle && d.mm < base.width),
          ))),
  )
  if (fixedBarrier) {
    return {
      settings,
      original,
      notes,
      rounds: [],
      tested: 0,
      alternatives: [],
      limits,
      blocked: '当前路线受固定门洞、指定开度或缺失设施限制。仅移动家具无法恢复通行，保留当前布局。',
    }
  }
  const candidates = targets
    .filter(({ obj }) => !lockedIds.includes(obj.id) && (!onlyIds || onlyIds.includes(obj.id)))
    .slice(0, 5)
  progress({
    step: '完成诊断 · ' + base.issues.length + ' 处碰撞，' + base.quality.blocked + ' 次行程受阻',
    notes,
  })
  const seen = new Set(),
    valid = [],
    rounds = []
  let tested = 0,
    rejected = 0,
    baseline
  function evaluate(title, proposals, budget) {
    const before = tested
    for (const actions of proposals) {
      const key = signature(actions)
      if (
        seen.has(key) ||
        actions.length > maxItems ||
        actions.some((a) => !distance(a) || distance(a) > maxMoveMm)
      )
        continue
      seen.add(key)
      let next
      try {
        next = change(list, actions).next
      } catch {
        continue
      }
      if (
        actions.some(
          (a) =>
            describe(next.find((i) => i.id === a.id)).room !== describe(list.find((i) => i.id === a.id)).room,
        )
      )
        continue
      const items = selectable(next)
      const result = simulate(items, settings)
      tested++
      progress({ step: title + ' · 已模拟 ' + tested + ' 套', tested, budget: 19, title })
      if (preserves(base, result)) {
        baseline ??= scenariosFor(selectable(list), base)
        const checks = crossCheck(baseline, scenariosFor(items, result), settings)
        if (!checks) rejected++
        else
          valid.push({
            actions,
            items,
            checks,
            facts: improvements(base, result),
            stats: metrics(result),
            remaining: result.routes.filter((t) => t.reason).map((t) => t.name + ' · ' + t.reason),
            issues: result.issues,
          })
      }
      if (tested - before >= budget) break
    }
    valid.sort(compare)
    const best = valid.find((row) => improvement(row.stats, original))?.stats || original
    const round = { title, count: tested - before, score: best.score, trips: best.trips }
    if (!round.count) return
    rounds.push(round)
    progress({ step: title + ' · 复测 ' + round.count + ' 套，当前优选 ' + best.score + ' 分', round })
  }
  const moves = candidates.map((t) => propose(list, t, base, maxMoveMm))
  const singles = [0, 1, 2].flatMap((i) =>
    moves
      .map((row) => row[i])
      .filter(Boolean)
      .map((a) => [a]),
  )
  evaluate('单件试摆', singles, 8)
  const seeds = valid.slice()
  const combined = []
  if (maxItems > 1) {
    for (const a of seeds)
      for (const b of seeds)
        if (a.actions[0].id !== b.actions[0].id) combined.push([...a.actions, ...b.actions])
  }
  evaluate('组合调整', combined, 5)
  const refined = []
  for (const seed of valid.slice(0, 2)) {
    if (seed.actions.length < maxItems) {
      for (const other of seeds)
        if (!seed.actions.some((a) => a.id === other.actions[0].id))
          refined.push([...seed.actions, ...other.actions])
    }
    for (const a of seed.actions) {
      for (const delta of [-50, 50, -25, 25]) {
        const scale = 1 + delta / distance(a)
        refined.push(seed.actions.map((m) => (m === a ? move(m.id, m.dx * scale, m.dy * scale) : m)))
      }
    }
  }
  evaluate('优选微调', refined, 6)
  const better = valid.filter((row) => improvement(row.stats, original))
  const shortlist = []
  // Offer a smaller intervention alongside the strongest combined proposal.
  const simple = better.slice().sort((a, b) => a.actions.length - b.actions.length || compare(a, b))[0]
  const highScore = better.slice().sort((a, b) => b.stats.score - a.stats.score || compare(a, b))[0]
  for (const row of [better[0], simple, highScore, ...better]) {
    if (!row || !shortlist.every((prev) => distinctive(prev, row))) continue
    shortlist.push(row)
    if (shortlist.length === 3) break
  }
  const alternatives = shortlist.map((row, i) => ({
    ...row,
    name: i === 0 ? '推荐方案' : '备选 ' + i,
    moveMm: travel(row.actions),
    reason: explain(original, row.stats),
    changes: row.actions.map((a) => {
      const item = describe(list.find((o) => o.id === a.id))
      return (
        item.room +
        item.name +
        [
          a.dx ? (a.dx > 0 ? '右移' : '左移') + Math.abs(a.dx) / 10 + ' 厘米' : '',
          a.dy ? (a.dy > 0 ? '下移' : '上移') + Math.abs(a.dy) / 10 + ' 厘米' : '',
        ]
          .filter(Boolean)
          .join('、')
      )
    }),
  }))
  return {
    settings,
    original,
    notes,
    rounds,
    tested,
    rejected,
    detourLimit,
    alternatives,
    limits: { lockedIds, onlyIds, maxMoveMm, maxItems },
  }
}

export function recommendation(run) {
  const { settings, original, notes, tested, alternatives } = run
  const best = alternatives[0]
  const lines = [
    '已检查' +
      scenarios[settings.scene].name +
      '和各档通行宽度。' +
      (notes.length ? notes.slice(0, 3).join('，') + '。' : ''),
  ]
  if (run.blocked) return lines.concat(run.blocked).join('\n')
  if (!tested)
    return lines.concat('本次未找到与目标路线相关且符合限制的试摆位置，建议保留当前布局。').join('\n')
  if (run.rejected)
    lines.push(
      '跨场景复测排除 ' +
        run.rejected +
        ' 套新增受阻路线或共同可达行程绕行超过 ' +
        run.detourLimit +
        '% 的方案。',
    )
  if (!best)
    return lines
      .concat('复测 ' + tested + ' 套后，未找到满足约束且有改善的方案，建议保留当前布局。')
      .join('\n')
  lines.push(
    '复测 ' + tested + ' 套，保留 ' + alternatives.length + ' 套。推荐将' + best.changes.join('，') + '。',
  )
  lines.push(
    settings.width / 10 +
      ' cm 档评分 ' +
      original.score +
      ' → ' +
      best.stats.score +
      ' 分，可达行程 ' +
      original.trips +
      ' → ' +
      best.stats.trips +
      ' 次（共 ' +
      original.total +
      ' 次）。' +
      best.reason +
      '。',
  )
  const active = best.checks.find((c) => c.scene === settings.scene && c.width === settings.width)
  lines.push(walkLabel(active) + '。日常、夜间和聚餐各档均未新增受阻路线。')
  if (active.priority) {
    const p = active.priority
    lines.push(
      '重点路线 ' +
        p.name +
        '，' +
        (p.before == null ? '受阻' : p.before + ' m') +
        ' → ' +
        (p.after == null ? '受阻' : p.after + ' m') +
        '，单条绕行上限 ' +
        settings.maxDetour +
        '%。',
    )
  }
  if (best.remaining.length) lines.push('当前宽度仍受阻的路线有 ' + best.remaining.join('、') + '。')
  if (best.facts.length) lines.push(best.facts.slice(0, 2).join('，') + '。')
  const higher = alternatives.find((a) => a.stats.score > best.stats.score)
  if (higher && higher.actions.length > best.actions.length)
    lines.push(
      '与 ' +
        higher.stats.score +
        ' 分的备选相比，推荐方案少移动 ' +
        (higher.actions.length - best.actions.length) +
        ' 件家具。',
    )
  const wide = best.stats.pressure.at(-1)
  if (wide.width !== settings.width && wide.passed < wide.total)
    lines.push(wide.width / 10 + ' cm 档仍有 ' + (wide.total - wide.passed) + ' 条路线受阻。')
  if (best.issues.length) lines.push('仍有冲突，' + best.issues.join('、') + '。')
  lines.push('图纸未更改，请对比后确认应用。')
  return lines.join('\n')
}
