import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { customSource } from '../shared/layouts/customPlan.js'
import { spatialScene } from '../shared/layouts/relations.js'
import { requirements, verifyRequirements } from '../shared/layouts/validator.js'
import { doorSearch, runSpatialTask } from '../shared/planning/spatialTask.js'
import { kitchenPoint, improves, compareValues } from '../shared/planning/exploration.js'
import { solveLayout } from '../src/layouts/solveLayout.js'
import { chat, floorIntent } from '../server/agent/agent.js'
import { beginSpatial, claimRound } from '../server/agent/spatialTools.js'
import { startTrial, registerTrial, confirmTrial } from '../server/agent/trial.js'
import { initial, selectable } from '../server/api/drawing.js'
import { doorStates } from '../shared/simulation/spatial.js'
import { solveRoutes, buildGrid } from '../shared/simulation/simulation.js'
import { lostRoutes, requireWideRoutes } from '../shared/simulation/protectedRoutes.js'

const plan = (file) => customSource(JSON.parse(readFileSync('docs/' + file + '.json'))).plan
const c1 = plan('spatial-check/C1'),
  base = plan('phase2-check/lounge')
const settings = { scene: 'daily', width: 650 }
const a = '餐桌不要正对门',
  b = '尽量靠近厨房',
  c = '保证老人通行'
const aligned = { id: 'item0', relation: 'aligned', target: 'any', quote: a, expected: false }
const task = {
  mode: 'adjust',
  goals: [aligned],
  unhandledRelations: [],
  explore: {
    access: c,
    ignored: [],
    preferences: [{ id: 'item0', direction: 'near', target: 'kitchen', quote: b }],
  },
}
const search = (text, t = task, extra = []) =>
  doorSearch(c1, t, text, [...requirements(text, c1, {}), ...extra], settings)
const call = (name, args) => ({
  tool_calls: [{ id: 'id', function: { name, arguments: JSON.stringify(args) } }],
})
test('compound door search uses kitchen door, keeps chairs and verifies all wide routes', () => {
  const { rules, limits } = search([a, b, c].join('，'))
  assert.equal(limits.preferences[0].label, '厨房门中点')
  const run = solveLayout(c1, settings, { ...limits, rules })
  assert.ok(run.alternatives.length)
  for (const row of run.alternatives) {
    assert.ok(row.values[0] < limits.preferences[0].before)
    assert.equal(row.plan.furniture.length, c1.furniture.length)
    assert.ok(verifyRequirements(c1, row.plan, rules, settings).passed)
    assert.ok(rules.find((r) => r.wide).paths.every((p) => p.width === 800))
  }
  assert.throws(() => search([a, b, c].join('，'), task, [{ type: 'lock', id: 'item1' }]), /锁定/)
  assert.throws(
    () => kitchenPoint({ ...c1, rooms: c1.rooms.concat(c1.rooms[2]) }, spatialScene(c1)),
    /不唯一/,
  )
})
test('coordinating words share clause boundaries and unrelated mandatory rules survive', () => {
  for (const join of ['，同时', '并', '，']) {
    const q = join === '并' ? '并' + c : '同时' + c
    const text = a + '，' + b + join + c
    const { rules } = search(text, { ...task, explore: { ...task.explore, access: join === '，' ? c : q } })
    assert.ok(!rules.some((r) => r.type === 'unknown'))
  }
  const quote = '同时餐桌不能对着门'
  assert.ok(search(b + '，' + quote + '，' + c, { ...task, goals: [{ ...aligned, quote }] }))
  assert.throws(
    () => search([a, b, c].join('，'), task, [{ type: 'unknown', quote: '必须保留阳台' }]),
    /无法核验/,
  )
})
test('omitted preferences, undeclared clauses and legacy single-door calls fail closed', async () => {
  const { explore, ...bare } = task
  assert.throws(() => search(a + '，' + b, bare), /未被完整处理/)
  assert.throws(
    () => search(a + '，' + b, { ...bare, goals: [{ ...aligned, quote: a + '，' + b }] }),
    /分别引用/,
  )
  const quote = '家里有老人，帮我优化一下，餐桌避开门'
  await assert.rejects(
    floorIntent(quote, { furniture: c1.furniture, openings: spatialScene(c1).doors }, null, async () =>
      call('check_alignment', { subject: 'item0', door: 'any', quote, query: false, expected: false }),
    ),
    /多个分句/,
  )
})
test('preference thresholds and priority bins', () => {
  assert.equal(improves([{ before: 1000 }], [901]), false)
  assert.equal(improves([{ before: 1000 }], [900]), true)
  assert.ok(compareValues([101, 300], [100, 400]) < 0)
})
const quote = '茶几移到沙发右边',
  pref = '尽量靠近电视柜'
const text = quote + '，' + pref
const side = {
  mode: 'adjust',
  goals: [{ id: 'item1', target: 'item0', quote, relation: 'right', expected: true }],
  unhandledRelations: [],
  explore: { preferences: [{ id: 'item1', target: 'item2', quote: pref, direction: 'near' }], ignored: [] },
}
const move = (dx, dy = -700, id = 'item1') => [{ op: 'move', dx, dy, id }]
const run = (act) => runSpatialTask({ base, text, settings, custom: true, task: side, act })
test('mixed batch removes unauthorized, duplicate and nearly identical rows and ranks preferences', async () => {
  const result = await run(() => ({ layouts: [move(1, 0, 'item0'), move(1400), move(2000)] }))
  assert.deepEqual(
    result.alternatives.map((r) => r.plan.furniture[1].dx),
    [2000, 1400],
  )
  const similar = await run(() => ({ layouts: [move(1400), move(1400), move(1450)] }))
  assert.equal(similar.alternatives.length, 1)
  await assert.rejects(
    run(() => ({ layouts: [] })),
    /格式/,
  )
})
test('failed batches get bounded local side proposals and immutable feedback', async () => {
  const job = beginSpatial(text, {}, side)
  const result = await run((feedback) => {
    const data = { taskId: job.id, text, task: side, feedback }
    if (job.last)
      assert.throws(() => claimRound(job, { ...data, feedback: { ...feedback, steps: move(777) } }))
    claimRound(job, data)
    return (job.last = { layouts: [move(100 * feedback.round), move(100 * feedback.round, 0)] })
  })
  assert.equal(job.round, 2)
  assert.equal(result.attempt, 2)
  assert.ok(result.alternatives.length)
  assert.equal(base.furniture[1].dx, undefined)
})
test('sample preflight uses grid after removing desk blocking door and original anchors', () => {
  const items = selectable(initial)
  const rest = items.filter(
    (f) => f.key !== 'desk' && f.id !== spatialScene(items).items.find((i) => i.name === '书桌').id,
  )
  assert.notEqual(doorStates(items)[2].angle, doorStates(rest)[2].angle)
  const grid = buildGrid(rest)
  const profile = solveRoutes(items, settings, grid).profiles.find((p) => p.width === 800)
  const paths = profile.routes.map((_, index) => ({ index, width: 800, scene: 'daily' }))
  assert.deepEqual(
    lostRoutes(items, paths, settings, grid),
    paths.filter((p) => profile.routes[p.index].reason),
  )
  assert.throws(() => requireWideRoutes(items, settings, []), /80 cm/)
})
test('sample saves every verified draft and validates the chosen coordinates', async () => {
  const text = '把书桌放到单人床右侧，给几个方案'
  const w = startTrial(initial, text)
  const items = spatialScene(w.base).items
  const id = items.find((f) => f.name === '书桌').id
  const goal = {
    id,
    target: items.find((f) => f.name === '单人床').id,
    quote: text.split('，')[0],
    relation: 'right',
    expected: true,
  }
  const answers = [
    call('spatial_task', {
      ...side,
      goals: [goal],
      explore: { ignored: [], preferences: [], quantity: '给几个方案' },
    }),
  ]
  const result = await chat(
    initial,
    [],
    text,
    null,
    () => {},
    async () => {
      assert.ok(answers.length)
      return answers.shift()
    },
    true,
    settings,
    undefined,
    w,
  )
  assert.ok(w.proposals.length >= 2, result.reply)
  const session = { drafts: new Map() }
  registerTrial(session, w, {})
  for (const row of w.proposals) assert.ok(confirmTrial(session, row.candidateId, row.list))
  assert.throws(() => confirmTrial(session, w.proposals[0].candidateId, w.proposals[1].list))
})
test('replay the recorded unsatisfied side placements with local geometry in the last round', async () => {
  const recorded = readFileSync('docs/phase3-check/calls.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .find((r) => r.error?.includes('1900 mm'))
  const answers = recorded.calls.map(([call]) => JSON.parse(call.arguments))
  const result = await runSpatialTask({
    base,
    text: recorded.text,
    settings,
    custom: true,
    task: answers.shift(),
    previous: requirements(recorded.text, base, {}),
    act: () => answers.shift(),
  })
  assert.ok(result.notes.some((s) => s.includes('本地补充')))
  assert.equal(answers.length, 1)
  assert.equal(result.tested, 9)
  assert.ok(result.alternatives.every((r) => verifyRequirements(base, r.plan, result.rules, settings).passed))
})
test('mixed rotation and translation obey distinct object permissions and cancel between proposals', async () => {
  const facing = {
    id: 'item0',
    target: 'item2',
    relation: 'facing',
    expected: true,
    quote: '让沙发朝向电视柜',
  }
  const task = { ...side, goals: [facing, ...side.goals], explore: { ignored: [], preferences: [] } }
  const config = { base, settings, text: facing.quote + '，' + quote, task, custom: true }
  const steps = [{ op: 'rotate', id: 'item0', angle: 270 }, ...move(2000, -700)]
  const result = await runSpatialTask({ ...config, act: () => ({ layouts: [steps] }) })
  assert.equal(result.plan.furniture[0].angle, 270)
  assert.equal(result.plan.furniture[1].dx, 2000)
  const controller = new AbortController()
  await assert.rejects(
    runSpatialTask({
      ...config,
      signal: controller.signal,
      act: () => {
        setTimeout(() => controller.abort(), 0)
        return { layouts: [steps, steps] }
      },
    }),
    { name: 'AbortError' },
  )
})
