import { geometrySearch, sidePenalty } from './geometrySearch.js'
import { clauses } from './clauses.js'
import { validateExplore, preferencesFor, assess, improves, distinct, sideLayouts } from './exploration.js'
import { associations } from '../simulation/floorSimulation.js'
import { envelope } from '../layouts/geometry.js'
import { mentions } from './spatialMemory.js'
import { observe, spatialScene } from '../layouts/relations.js'
import { validateDoor } from '../layouts/alignment.js'
import { verifyRequirements } from '../layouts/validator.js'
import { diningSeat, diningTable } from '../layouts/dining.js'
import { protectedRoutes, requireWideRoutes } from '../simulation/protectedRoutes.js'
import { runAgentPlan } from './planner.js'

export const relations = [
  'visible',
  'facing',
  'left',
  'right',
  'above',
  'below',
  'distance',
  'aligned',
  'lock',
  'shiftX',
  'shiftY',
]
export function rejectSpatial(message) {
  throw Object.assign(Error(message), { code: 'SPATIAL_INPUT' })
}
const exactKeys = (obj, keys) =>
  obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).every((k) => keys.includes(k))
const shift = (r) => r.relation === 'shiftX' || r.relation === 'shiftY'
export function checkConflicts(rules) {
  const locked = new Set(rules.filter((r) => r.type === 'lock' && !r.soft).map((r) => r.id))
  if (
    rules.some((r) => !r.soft && ['move', 'rotate', 'remove', 'travel'].includes(r.type) && locked.has(r.id))
  )
    rejectSpatial('同一件家具同时要求锁定和调整，请先明确是否允许移动。')
}
export function validateGoals(input, text, items, doors) {
  if (
    !exactKeys(input, ['mode', 'goals', 'unhandledRelations', 'explore']) ||
    !['query', 'adjust'].includes(input.mode) ||
    !Array.isArray(input.goals) ||
    !input.goals.length ||
    input.goals.length > 6 ||
    !Array.isArray(input.unhandledRelations) ||
    input.unhandledRelations.length
  )
    rejectSpatial('存在未核验的条件，请分开说明需要调整的家具和目标。')
  for (const g of input.goals) {
    if (
      !exactKeys(g, ['relation', 'id', 'target', 'quote', 'expected', 'op', 'value', 'moveQuote']) ||
      !relations.includes(g.relation) ||
      typeof g.id !== 'string' ||
      !items.some((f) => f.id === g.id) ||
      typeof g.quote !== 'string' ||
      g.quote.trim().length < 2 ||
      !text.includes(g.quote) ||
      typeof g.expected !== 'boolean'
    )
      rejectSpatial('空间目标、原话或家具编号无效。')
    const unary = g.relation === 'lock' || shift(g)
    if (unary && (g.target != null || !g.expected || input.mode === 'query'))
      rejectSpatial('锁定或位移条件不完整。')
    if (!unary) {
      const door = doors.some((d) => d.id === g.target)
      if (typeof g.target !== 'string' || g.target === g.id) rejectSpatial('请明确两个不同的对象。')
      if (g.relation === 'aligned' || (door && ['visible', 'facing'].includes(g.relation)))
        validateDoor(doors, g.target, g.quote)
      else if (!items.some((i) => i.id === g.target)) rejectSpatial('参照物不存在，请重新选择。')
    }
    if (g.relation === 'visible' && input.mode !== 'query')
      rejectSpatial('只能查询平面遮挡，无法根据未知的家具高度保证视野。')
    if (
      g.moveQuote != null &&
      (input.mode !== 'adjust' ||
        g.relation === 'lock' ||
        typeof g.moveQuote !== 'string' ||
        g.moveQuote.trim().length < 2 ||
        !text.includes(g.moveQuote))
    )
      rejectSpatial('请明确允许移动的家具。')
    if (g.relation === 'distance') {
      const other = items.find((i) => i.id === g.target)
      if (
        input.mode === 'adjust' &&
        !other.fixed &&
        !input.goals.some((r) => r?.relation === 'lock' && r.id === other.id) &&
        (!g.moveQuote ||
          !mentions(
            g.moveQuote,
            items.map((f) => ({ ...f, name: f.name.replace('（含餐椅）', '') })),
          ).some((m) => m.id === g.id) ||
          g.moveQuote.includes(other.name))
      )
        rejectSpatial('需要调整净距，请说明移动哪一件家具，或指定另一件不动。')
      if (
        !['min', 'max', 'eq'].includes(g.op) ||
        !Number.isInteger(g.value) ||
        g.value < 0 ||
        g.value > 40000
      )
        rejectSpatial('请给出有效净距和比较方式。')
    } else if (
      g.op != null ||
      (shift(g) ? !Number.isInteger(g.value) || !g.value || Math.abs(g.value) > 24000 : g.value != null)
    )
      rejectSpatial('请核对位移毫米数与空间关系参数。')
  }
  validateExplore(input, text, items, rejectSpatial)
  return input
}

const compact = (s) => s.replaceAll(' ', '')
const geometric = (g) => !shift(g) && g.relation !== 'lock'
function compile(base, task, previous, scene, settings, group = false) {
  const goals = task.goals
  const items = scene.items.map((f) => ({ ...f, name: f.name.replace('（含餐椅）', '') }))
  for (const goal of goals) {
    const named = mentions(goal.quote, items).filter((m) => m.id)
    const actions = mentions(goal.moveQuote || '', items)
    if (actions.some((m) => m.ambiguous || (m.id && m.id !== goal.id)))
      throw Error('执行请求与可移动家具不一致。')
    const subjectInAction = actions.some((m) => m.id === goal.id) && named.some((m) => m.id === goal.target)
    if (named.length && !named.some((m) => m.id === goal.id) && !subjectInAction)
      throw Error('目标家具与原话不符，请明确要调整的主体。')
  }
  const rules = previous.filter(
    (r) =>
      !goals.some((g) => {
        if (r.type === 'unknown')
          return (
            (task.explore?.access && compact(r.quote) === compact(clauses(task.explore.access)[0])) ||
            (geometric(g) &&
              clauses(g.quote).length === 1 &&
              compact(r.quote) === compact(clauses(g.quote)[0]))
          )
        if (r.id !== g.id) return false
        if (
          r.type === 'distance' &&
          g.relation === 'distance' &&
          r.target === g.target &&
          r.value === g.value &&
          r.op === { min: '≥', max: '≤', eq: '=' }[g.op] &&
          g.quote.includes(r.quote) &&
          g.expected
        )
          return true
        if (r.type === 'relation') return r.relation === g.relation && r.target === g.target && r.op === g.op
        if (r.type === 'alignment') return g.relation === 'aligned' && r.door === g.target
        return false
      }),
  )
  const scope = { type: 'spatialScope', move: [], rotate: [], quote: '只调整指定家具' }
  for (const g of goals) {
    const { id, quote, relation } = g
    if (relation === 'lock') {
      if (!rules.some((r) => r.type === 'lock' && r.id === id && !r.soft))
        rules.push({ type: 'lock', id, quote, persist: true })
      continue
    }
    const list = relation === 'facing' ? scope.rotate : scope.move
    if (!list.includes(id)) list.push(id)
    if (shift(g)) {
      const key = relation === 'shiftX' ? 'x' : 'y'
      if (
        !rules.some(
          (r) =>
            r.type === 'move' &&
            r.id === id &&
            !r.soft &&
            r.key === key &&
            r.op === '=' &&
            r.sign * r.value === g.value,
        )
      )
        rules.push({
          type: 'move',
          quote,
          id,
          key,
          op: '=',
          sign: Math.sign(g.value),
          value: Math.abs(g.value),
        })
    } else rules.push({ ...g, type: 'relation', persist: true })
  }
  if (group) {
    const [id] = scope.move
    for (const chair of tableChairs(base, id)) scope.move.push(chair.id)
  }
  checkConflicts(rules)
  const movable = [...new Set([...scope.move, ...scope.rotate])]
  for (const id of movable) {
    const item = scene.items.find((f) => f.id === id)
    if (item.fixed || rules.some((r) => r.type === 'lock' && !r.soft && r.id === id))
      throw Error(item.name + '已固定或锁定，不能同时调整。')
  }
  if (!movable.length) throw Error('请明确要调整的家具。')
  if (
    !Array.isArray(base) &&
    base.furniture.some((f) => diningSeat.test(f.name)) &&
    base.furniture.some(
      (f) => movable.includes(f.id) && (diningTable.test(f.name) || diningSeat.test(f.name)),
    )
  )
    rules.push({ type: 'diningAccess', quote: '餐椅可用' })
  rules.push(scope, {
    type: 'preserveAccess',
    paths: task.explore?.access
      ? requireWideRoutes(base, settings, movable)
      : protectedRoutes(base, settings),
    wide: !!task.explore?.access,
    quote: task.explore?.access || '保留原有通行路线',
    persist: true,
  })
  return { scope, rules }
}

export function tableChairs(plan, id) {
  return associations(plan)
    .filter(([seat, table]) => {
      if (table.id !== id || !diningTable.test(table.name) || !diningSeat.test(seat.name)) return false
      const [l, t, r, b] = envelope(table.parts),
        [x, y, u, v] = envelope(seat.parts)
      return Math.max(l - u, x - r, t - v, y - b) <= 1000
    })
    .map(([seat]) => seat)
}
export function doorSearch(base, task, text, previous, settings) {
  const scene = spatialScene(base)
  validateGoals(task, text, scene.items, scene.doors)
  const aligned = task.goals.find((g) => g.relation === 'aligned')
  if (!aligned || task.mode !== 'adjust') return
  const other = task.goals.some(
    (g) => g.relation !== 'lock' && (g.id !== aligned.id || g.relation === 'facing'),
  )
  if (other) {
    if (tableChairs(base, aligned.id).length) throw Error('组合餐桌避门时，请单独调整其他家具。')
    return
  }
  const { rules } = compile(base, task, previous, scene, settings, true)
  const check = verifyRequirements(base, base, rules, settings)
  if (check.checks.some((c) => !c.soft && c.status === 'unknown')) throw Error('有条件无法核验，请拆分要求。')
  const preferences = preferencesFor(base, task.explore || { preferences: [] })
  return {
    rules,
    limits: {
      action: 'solve_layout',
      goal: { ...aligned, door: aligned.target },
      preferences,
      ignored: task.explore?.ignored || [],
      compound: true,
    },
  }
}

export function permittedSteps(steps, scope) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 8) throw Error('未收到有效的试摆动作。')
  for (const s of steps) {
    if (
      s?.op === 'move' &&
      exactKeys(s, ['op', 'id', 'dx', 'dy']) &&
      scope.move.includes(s.id) &&
      [s.dx, s.dy].every((n) => Number.isInteger(n) && Math.abs(n) <= 24000) &&
      (s.dx || s.dy)
    )
      continue
    if (
      s?.op === 'rotate' &&
      exactKeys(s, ['op', 'id', 'angle']) &&
      scope.rotate.includes(s.id) &&
      [-270, -180, -90, 90, 180, 270].includes(s.angle)
    )
      continue
    throw Error('动作超出空间目标允许的家具、位移或旋转范围。')
  }
  return steps
}

function facts(scene, goals) {
  return goals.filter(geometric).map((g) => observe(scene, g))
}
function metrics(facts) {
  return facts.map(({ gap, span, angle, actual, same, wall, rows }) =>
    Object.fromEntries(
      Object.entries({
        gap,
        span,
        angle,
        actual,
        same,
        wall,
        overlap: rows && Math.max(...rows.map((r) => r.overlapMm)),
      }).filter(([, v]) => v !== undefined),
    ),
  )
}
// Both app entry points use local proposals before requesting coordinate tools.
// The lower level runner also accepts model-only batches for protocol replay.
export function planSpatialTask(options) {
  return runSpatialTask({ ...options, propose: geometrySearch })
}

export async function runSpatialTask({
  propose,
  base,
  text,
  task,
  previous = [],
  custom = false,
  settings,
  signal,
  act,
  emit = () => {},
  budget = 3,
}) {
  signal?.throwIfAborted()
  const scene = spatialScene(base)
  validateGoals(task, text, scene.items, scene.doors)
  const initial = facts(scene, task.goals)
  const notes = initial.map((f) => f.detail)
  if (task.mode === 'query') return { notes }
  if (initial.some((f) => f.actual == null)) throw Error(notes.join('。'))
  if (!Array.isArray(base) && !custom && task.goals.some((g) => g.relation === 'facing'))
    throw Error('原生 OpenCalque 仅支持平移，不能旋转家具。')
  const { scope, rules } = compile(base, task, previous, scene, settings)
  const current = verifyRequirements(base, base, rules, settings)
  const prefs = task.explore ? preferencesFor(base, task.explore) : []
  if (task.explore?.ignored.length) notes.push('未作为要求处理：' + task.explore.ignored.join('，'))
  if (current.passed && !prefs.length) return { notes: [...notes, '已满足要求，未移动家具。'] }
  if (current.checks.some((c) => !c.soft && c.status === 'unknown'))
    throw Error('有条件无法核验，请拆分要求。')
  const start = Date.now()
  let tested = 0
  const seen = new Set(),
    trace = []
  const notify = (e) => {
    trace.push(e)
    emit(e)
  }
  const localSteps = propose ? await propose({ base, task, custom, prefs, current, signal }) : []
  signal?.throwIfAborted()
  const computed = localSteps.length > 0
  if (computed) notes.push('按轮廓和朝向在本地计算试摆位置。')
  const accepted = []
  let feedback = { code: 'INITIAL', metrics: metrics(initial) },
    failure
  const rounds = computed ? Math.ceil(localSteps.length / 3) : Math.min(budget, 3)
  for (let i = 0; i < rounds; i++) {
    signal?.throwIfAborted()
    notify({ phase: 'planning', step: '依据测量规划第 ' + (i + 1) + ' 次试摆' })
    const local = !computed && i === 2 && seen.size > 0 && sideLayouts(task, scene)
    if (local) notes.push('按轮廓边界进行本地补充试摆。')
    const answer = computed ? null : local || (await act({ round: i + 1, ...feedback }))
    signal?.throwIfAborted()
    const batch = computed ? localSteps.slice(i * 3, i * 3 + 3) : task.explore ? answer?.layouts : [answer]
    if (
      !Array.isArray(batch) ||
      !batch.length ||
      batch.length > 3 ||
      batch.some((steps) => !Array.isArray(steps) || !steps.length || steps.length > 8)
    )
      throw Error('批量试摆格式错误。')
    for (const steps of batch) {
      if (task.explore || computed) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal?.throwIfAborted()
      }
      tested++
      try {
        permittedSteps(steps, scope)
        for (const s of steps.filter((s) => s.op === 'move')) {
          const moves = task.goals.filter(
            (g) => g.id === s.id && g.relation !== 'facing' && g.relation !== 'lock',
          )
          if (
            moves.every(shift) &&
            ((s.dx && !moves.some((g) => g.relation === 'shiftX')) ||
              (s.dy && !moves.some((g) => g.relation === 'shiftY')))
          )
            throw Error('不能在未指定的方向上附加位移。')
        }
        const key = JSON.stringify(steps.map((s) => [s.op, s.id, s.dx, s.dy, s.angle]))
        if (seen.has(key)) throw Error('重复试摆已停止，保留原图。' + failure)
        seen.add(key)
      } catch (error) {
        if (!task.explore) throw error
        failure = error.message
        feedback = { code: 'PLACEMENT', steps, metrics: metrics(initial) }
        continue
      }
      let measured
      try {
        const run = await runAgentPlan({
          base,
          text,
          steps,
          rules,
          custom,
          settings,
          signal,
          singleAttempt: true,
          emit: (e) => notify({ ...e, attempt: task.explore ? tested - 1 : i }),
          onMeasured: (plan) => {
            measured = metrics(facts(spatialScene(plan), task.goals))
          },
        })
        signal?.throwIfAborted()
        const row = {
          ...run,
          ...assess(base, run.plan, prefs),
          penalty: computed ? sidePenalty(spatialScene(run.plan), task.goals) : 0,
          trace: run.trace.map((event) => ({ ...event, attempt: i })),
        }
        if (current.passed && !improves(prefs, row.values)) {
          failure = '原图满足硬要求，偏好距离未改善 100 mm。'
          feedback = { code: 'GOAL', steps, metrics: measured || metrics(initial) }
          continue
        }
        accepted.push(row)
        if (computed && !task.explore) break
      } catch (error) {
        signal?.throwIfAborted()
        failure = error.message
        const failed = error.verification?.checks.filter((c) => !c.soft && c.status !== 'pass') || []
        if (!task.explore && failed.some((c) => c.quote === '餐椅可用'))
          throw Error('调整会使餐椅无法靠桌或拉出，请单独调整桌椅组合。')
        if (failed.some((c) => c.status === 'unknown')) throw error
        const code = failed.some((c) => c.quote === '保留原有通行路线' || c.quote === task.explore?.access)
          ? 'ROUTE'
          : failed.length
            ? 'GOAL'
            : 'PLACEMENT'
        feedback = { code, steps, metrics: measured || metrics(initial) }
      }
    }
    if (accepted.length) {
      const alternatives = distinct(accepted)
      if (computed && task.explore?.quantity && alternatives.length < 3 && i + 1 < rounds) continue
      return {
        ...alternatives[0],
        alternatives,
        tested,
        computed,
        elapsed: Date.now() - start,
        rules,
        trace,
        attempt: i,
        notes: notes.map((n) => (n.startsWith('未作为') || n.startsWith('按轮廓') ? n : '调整前 · ' + n)),
      }
    }
  }
  throw Error('本轮未找到合格方案，已保留原图。' + (failure || ''))
}
