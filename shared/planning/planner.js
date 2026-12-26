import { catalog, measure } from '../layouts/layout.js'
import { clearance } from '../layouts/geometry.js'
import { simulate } from '../simulation/simulation.js'
import { simulateFloor } from '../simulation/floorSimulation.js'
import { editPlan, findFreeSpace, getItem } from '../layouts/placement.js'
import { validateSteps } from '../layouts/planSchema.js'
import { verificationText, verifyRequirements } from '../layouts/validator.js'

const tasks = {
  move: '移动',
  add: '添置',
  remove: '移除',
  rotate: '旋转',
  place_relative: '相对摆放',
  find_free_space: '搜索空位',
  measure_distance: '测量净距',
  simulate_life: '模拟动线',
  verify_requirements: '核验需求',
}
const edits = new Set(['move', 'add', 'remove', 'rotate', 'place_relative'])
export const repairLimit = 2
function label(step, base) {
  let name = step.key && catalog[step.key]?.[0]
  if (step.id === '@last') name = '新家具'
  else if (step.id)
    name = (Array.isArray(base) ? base : base.furniture).some((i) => i.id === step.id)
      ? getItem(base, step.id).name
      : '待确认对象'
  return tasks[step.op] + (name ? ' · ' + name : '')
}

function distance(plan, id, target) {
  if (Array.isArray(plan)) return measure(plan, id, target)
  const a = getItem(plan, id),
    b = getItem(plan, target)
  if (id === target) throw Error('请选择两件不同的家具。')
  const result = clearance(a.parts, b.parts)
  const component = (i) =>
    result.collision ? 0 : Math.round(Math.abs(result.from[i] - result.to[i]) * 10) / 10
  return {
    id,
    target,
    name: a.name,
    label: b.name,
    mm: Math.round(result.mm * 10) / 10,
    horizontalMm: component(0),
    verticalMm: component(1),
  }
}

function expand(steps) {
  const result = []
  for (const step of steps) {
    if (
      step.op === 'add' &&
      step.room != null &&
      step.x == null &&
      !step.near &&
      result.at(-1)?.op !== 'find_free_space'
    )
      result.push({ ...step, op: 'find_free_space' })
    result.push(step)
  }
  if (steps.some((s) => edits.has(s.op))) {
    const lastEdit = result.findLastIndex((s) => edits.has(s.op))
    if (!result.slice(lastEdit + 1).some((s) => s.op === 'simulate_life'))
      result.push({ op: 'simulate_life' })
  }
  if (result.at(-1).op !== 'verify_requirements') result.push({ op: 'verify_requirements' })
  return result
}

// A replan can change placement coordinates, but cannot drop an operation,
// switch its object, or introduce an unrelated edit.
function signature(steps) {
  return steps
    .filter((s) => edits.has(s.op) || s.op === 'measure_distance')
    .map((s) => [s.op, s.id, s.key, s.near, s.side, s.room, s.target].join('/'))
    .sort()
    .join('|')
}
function localRepair(steps, rules) {
  const updated = steps.map((s) => ({ ...s }))
  for (const rule of rules.filter((r) => !r.soft && r.type === 'move' && r.op === '=')) {
    const moves = updated.filter((s) => s.op === 'move' && s.id === rule.id && s.dx != null)
    if (moves.length === 1) moves[0]['d' + rule.key] = rule.sign * rule.value
  }
  for (const rule of rules.filter((r) => !r.soft && r.newWord && r.op === '=')) {
    const action = updated.find(
      (s) => s.near === rule.id && s.key && catalog[s.key][0].includes(rule.newWord),
    )
    if (action) action.gap = rule.value
  }
  if (JSON.stringify(updated) !== JSON.stringify(steps)) return updated
  // Keep user-specified direction and gap; only vary a free choice of location.
  if (
    steps.some(
      (s) =>
        ['add', 'find_free_space', 'place_relative'].includes(s.op) &&
        (s.room != null || (s.near && !s.side)) &&
        s.x == null,
    )
  )
    return updated
}

// Only consecutive explicit translations of distinct objects form a batch.
// A read, relative placement or second move of one object observes the prior state.
function moveBatches(steps) {
  const pending = new Map()
  let group = []
  for (const step of steps) {
    if (step.op !== 'move' || step.id === '@last' || (step.dx == null && step.x == null)) {
      group = []
      continue
    }
    if (group.some((s) => s.id === step.id)) group = []
    for (const earlier of group) pending.get(earlier).add(step.id)
    group.push(step)
    pending.set(step, new Set())
  }
  return pending
}

function applyEdit(plan, action, custom, pending) {
  if (!pending?.size) return editPlan(plan, action, custom)
  // Omit only old footprints. Every later move still checks every earlier
  // destination. No intermediate state is published if any step fails.
  const sample = Array.isArray(plan)
  const items = sample ? plan : plan.furniture
  const visible = items.filter((f) => !pending.has(f.id))
  const result = editPlan(sample ? visible : { ...plan, furniture: visible }, action, custom)
  const moved = (sample ? result.plan : result.plan.furniture).find((f) => f.id === action.id)
  const all = items.map((f) => f.id === action.id ? moved : f)
  return { plan: sample ? all : { ...plan, furniture: all }, item: result.item }
}

// Offer the model a collision-tested alternative, never silently change user distances.
function suggestMoves(base, steps, failed, rules, settings, signal) {
  const batches = moveBatches(steps)
  if (batches.size !== steps.length || new Set(steps.map(s => s.id)).size !== steps.length) return
  let checked = 0
  for (const mm of [50, 100, 200, 300, 450, 500, 600, 800, 1000, 1200]) {
    for (const [x, y] of [[mm, 0], [-mm, 0], [0, mm], [0, -mm]]) {
      for (const together of steps.length > 1 ? [true, false] : [true]) {
        signal?.throwIfAborted()
        const candidate = steps.map((s, i) => {
          if (!together && i !== failed) return s
          return s.x == null ? { ...s, dx: s.dx + x, dy: s.dy + y } : { ...s, x: s.x + x, y: s.y + y }
        })
        let plan = base
        try {
          for (const [i, action] of candidate.entries()) {
            const before = getItem(plan, action.id)
            const result = applyEdit(plan, action, false, batches.get(steps[i]))
            if (result.item.x === before.x && result.item.y === before.y) throw Error('未移动')
            plan = result.plan
          }
        } catch {
          continue
        }
        if (verifyRequirements(base, plan, rules, settings).passed) return candidate
        if (++checked >= 5) return
      }
    }
  }
}

// All attempts are transactions from the same immutable base. The only public
// candidate is the fully verified final plan. Activity events contain no model reasoning.
export async function runAgentPlan({
  base,
  steps,
  rules = [],
  reference = {},
  settings = {},
  custom = false,
  text = '',
  emit = () => {},
  signal,
  replan,
  singleAttempt = false,
  onMeasured,
}) {
  const original = validateSteps(steps)
  const intended = signature(original)
  const trace = []
  const notify = (event) => {
    trace.push(event)
    emit(event)
  }
  let reason, verification
  for (let attempt = 0; attempt <= repairLimit; attempt++) {
    signal?.throwIfAborted()
    const expanded = expand(steps)
    const batches = moveBatches(expanded)
    const activity = expanded.map((s) => label(s, base))
    notify({
      phase: 'plan',
      attempt,
      activity,
      step: attempt ? '重新规划 · 第 ' + attempt + ' 次修正' : '已规划 ' + expanded.length + ' 步',
    })
    let plan = base,
      lastId,
      search,
      simulation,
      index = 0,
      matched = false
    const actions = [],
      log = [],
      notes = [],
      measurements = []
    verification = undefined
    try {
      if (signature(steps) !== intended) throw Error('修正方案更改了原计划的操作或对象。')
      for (const raw of expanded) {
        // Yield between steps so the browser can render the timeline and stop a plan.
        if (signal) await new Promise((resolve) => setTimeout(resolve, 0))
        signal?.throwIfAborted()
        const step = { ...raw }
        for (const name of ['id', 'near', 'target'])
          if (step[name] === '@last') {
            if (!lastId) throw Error('请先新增家具，再引用 @last。')
            step[name] = lastId
          }
        const { op, id, target } = step
        if (op === 'find_free_space' || op === 'place_relative' || op === 'add') {
          const following = expanded[index + (op === 'find_free_space' ? 2 : 1)]
          if (following?.op === 'rotate' && following.id === '@last') step.nextRotation = following.angle
        }
        let detail = activity[index]
        if (op === 'find_free_space') {
          const choices = findFreeSpace(plan, step, custom, signal)
          if (!choices.length) throw Error('未找到可用空位，请调整房间或家具尺寸。')
          search = { step, choices }
          detail += ' · ' + choices.length + ' 处可用'
          if (!expanded.slice(index + 1).some((s) => edits.has(s.op)))
            notes.push(
              detail + '，中心坐标（mm）' + choices.map((p) => '(' + p.x + ', ' + p.y + ')').join('、'),
            )
        } else if (op === 'measure_distance') {
          const m = distance(plan, id, target)
          measurements.push(m)
          detail =
            m.name +
            '到' +
            m.label +
            '净距 ' +
            m.mm +
            ' mm，水平 ' +
            m.horizontalMm +
            ' mm，竖直 ' +
            m.verticalMm +
            ' mm'
          notes.push(detail)
        } else if (op === 'simulate_life') {
          simulation = Array.isArray(plan) ? simulate(plan, settings) : simulateFloor(plan, settings)
          const routes = simulation.routes
          detail += ' · ' + routes.filter((r) => !r.reason).length + '/' + routes.length + ' 条可达'
          if (!actions.length) notes.push(detail)
        } else if (op === 'verify_requirements') {
          onMeasured?.(plan)
          verification = verifyRequirements(base, plan, rules, settings)
          if (
            index === expanded.length - 1 &&
            (actions.length ||
              rules.some((r) => !r.soft && ['add', 'move', 'remove', 'rotate'].includes(r.type))) &&
            !verification.passed
          )
            throw Error(verificationText(verification))
          detail +=
            ' · ' +
            verification.checks.filter((c) => c.status === 'pass').length +
            '/' +
            verification.checks.length +
            ' 项满足'
        } else {
          if (
            op === 'remove' &&
            (!/删除|移除|去掉|删掉|拿走|不要了/.test(text) ||
              /(?:不要|禁止|不许|别|不能)(?:删除|移除|去掉|删掉|拿走)/.test(text))
          )
            throw Error('没有明确授权删除家具。')
          if (id && rules.some((r) => r.type === 'lock' && !r.soft && r.id === id))
            throw Error('指定家具已锁定。')
          if (reference.id && (id === reference.id || step.near === reference.id)) matched = true
          let action = step
          if (op === 'place_relative' || (op === 'add' && step.near)) {
            const choices = findFreeSpace(plan, step, custom, signal)
            if (!choices.length) throw Error('参照家具周围没有满足条件的空位。')
            action = choices[Math.min(attempt, choices.length - 1)].action
          } else if ((op === 'add' || op === 'move') && step.x == null && step.dx == null) {
            if (
              !search ||
              search.step.id !== id ||
              search.step.key !== step.key ||
              (step.room != null && search.step.room !== step.room)
            )
              throw Error('请先为同一家具搜索空位。')
            action = search.choices[Math.min(attempt, search.choices.length - 1)].action
          }
          const result = applyEdit(plan, action, custom, batches.get(raw))
          plan = result.plan
          if (action.op === 'add') lastId = result.item.id
          actions.push(action)
          log.push({ ...result.item, op: action.op })
          search = undefined
          simulation = undefined
          if (action.op === 'move' || action.op === 'add')
            detail += ' · (' + result.item.x + ', ' + result.item.y + ') mm'
        }
        notify({ phase: 'done', index, attempt, step: detail })
        index++
      }
      if (reference.needsId && actions.length && !matched) throw Error('操作对象与当前指代不一致。')
      if (
        reference.needsId &&
        !actions.length &&
        measurements.some((m) => ![m.id, m.target].includes(reference.id))
      )
        throw Error('测距对象与当前指代不一致。')
      return { plan, actions, log, notes, measurements, simulation, verification, trace, attempt }
    } catch (e) {
      signal?.throwIfAborted()
      reason = e.message
      notify({
        phase: 'rollback',
        attempt,
        index: Math.min(index, expanded.length - 1),
        step: reason,
        verification,
      })
      if (singleAttempt || attempt === repairLimit || verification?.checks.some((c) => !c.soft && c.status === 'unknown'))
        break
      const local = localRepair(steps, rules)
      let replacement = local
      if ((!local || attempt > 0) && replan) {
        try {
          const suggestion = e.code === 'PLACEMENT_CONFLICT'
            ? suggestMoves(base, steps, index, rules, settings, signal)
            : undefined
          const suggested = await replan({ steps, failedStep: index + 1, reason, attempt: attempt + 1, suggestion })
          signal?.throwIfAborted()
          if (suggested) replacement = validateSteps(suggested)
        } catch {
          signal?.throwIfAborted()
          if (!replacement) break
        }
      }
      if (!replacement) break
      steps = replacement
    }
  }
  throw Object.assign(Error(reason || '无法完成本轮任务。'), { trace, verification })
}
