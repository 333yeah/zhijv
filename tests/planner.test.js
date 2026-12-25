import { presets } from '../src/layouts/floorPresets.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable } from '../server/api/drawing.js'
import { chat, floorIntent } from '../server/agent/agent.js'
import { startTrial, registerTrial, confirmTrial } from '../server/agent/trial.js'
import { runAgentPlan } from '../shared/planning/planner.js'
import { findFreeSpace } from '../shared/layouts/placement.js'
import { validateIntent } from '../shared/planning/floorIntent.js'
import { customSource, examplePlan, updatedDocument } from '../shared/layouts/customPlan.js'
import { measure, change, describe } from '../shared/layouts/layout.js'
import { readHabits, recordChoice, habitDefaults } from '../src/utils/habits.js'
import { groupTranslation, requirements } from '../shared/layouts/validator.js'
import { entities, resolveReference } from '../shared/planning/spatialMemory.js'
const base = selectable(initial)
const sofa = initial.find((i) => i.key === 'sofa').id
const table = initial.find((i) => i.key === 'dining').id
const move = (id, dx, dy = 0) => ({ op: 'move', id, dx, dy })
const call = (name, args) => ({
  role: 'assistant',
  tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
})
const create = (gap) => ({ op: 'place_relative', key: 'coffee', near: sofa, gap, side: 'front' })
const text = '沙发右移50厘米，然后在它前面添加一张茶几，间距30厘米，再测距'
const sampleSteps = [move(sofa, 500), create(100), { op: 'measure_distance', id: '@last', target: sofa }]

test('chat executes a dependent plan, rolls back the wrong gap and retains the newly created reference', async () => {
  const w = startTrial(initial, text)
  const calls = [call('get_layout', {}), call('execute_plan', { steps: sampleSteps })]
  const events = []
  const result = await chat(
    initial,
    [],
    text,
    null,
    (e) => events.push(e),
    async () => calls.shift(),
    true,
    {},
    undefined,
    w,
  )
  assert.equal(result.next, initial)
  assert.match(result.reply, /300 mm/)
  assert.equal(events.filter((e) => e.preview).length, 1)
  assert.equal(events.filter((e) => e.phase === 'rollback').length, 1)
  const [row] = w.proposals
  const coffee = row.list.find((i) => i.key === 'coffee')
  assert.equal(row.list.filter((i) => i.key === 'coffee').length, 1)
  assert.equal(row.list.find((i) => i.id === sofa).x, 1950)
  assert.equal(measure(row.list, sofa, coffee.id).mm, 300)
  assert.equal(row.rules.find((r) => r.type === 'distance').target, coffee.id)
  const session = { drafts: new Map() }
  registerTrial(session, w, session)
  assert.deepEqual(confirmTrial(session, row.candidateId, row.list).pair, [coffee.id, sofa])
  const next = startTrial(row.list, '继续调整', null, row)
  assert.equal(
    next.evaluate(selectable(change(row.list, [move(coffee.id, 0, 50)]).next), {}).verification.passed,
    false,
  )
})

test('failed step is replanned from original drawing with an explicit failure location', async () => {
  const plans = []
  const result = await runAgentPlan({
    base,
    steps: [move(sofa, 300), move(table, 0, -4000)],
    replan: async (feedback) => {
      plans.push(feedback)
      return [move(sofa, 300), move(table, 0, -250)]
    },
  })
  assert.equal(plans.length, 1)
  assert.equal(plans[0].failedStep, 2)
  assert.match(plans[0].reason, /越过/)
  assert.equal(result.plan.find((i) => i.id === sofa).x, 1750)
  assert.equal(result.plan.find((i) => i.id === table).y, 6500)
  assert.equal(base.find((i) => i.id === sofa).x, 1450)
})

test('two repairs maximum, no omitted edits, no relaxation of exact values', async () => {
  let attempts = 0
  await assert.rejects(
    runAgentPlan({
      base,
      steps: [move(sofa, 300), move(table, 0, -4000)],
      replan: async () => {
        attempts++
        return [move(sofa, 300)]
      },
    }),
    /更改了原计划/,
  )
  assert.equal(attempts, 2)
  const rules = startTrial(initial, '餐桌上移25厘米，距橱柜至少80厘米').rules
  await assert.rejects(
    runAgentPlan({ base, steps: [move(table, 0, -250)], rules, replan: async () => [move(table, 0, -255)] }),
    /未满足/,
  )
})

test('free search is read-only, candidates are feasible in the selected room', async () => {
  const choices = findFreeSpace(base, { key: 'chair', room: 4 })
  assert.ok(choices.length > 1 && choices.length <= 5)
  for (const row of choices) assert.equal(describe(change(initial, [row.action]).next.at(-1)).room, '客餐厅')
  assert.throws(() => findFreeSpace(base, { room: 1, key: 'chair' }), /房间/)
  const result = await runAgentPlan({ base, steps: [{ op: 'find_free_space', room: 4, key: 'chair' }] })
  assert.equal(result.plan, base)
  assert.equal(result.actions.length, 0)
  assert.match(result.notes[0], /中心坐标/)
})

test('custom and sample adapters share searches, additions, relative placement and simulation', async () => {
  const { plan } = customSource(examplePlan)
  const steps = [
    { op: 'add', key: 'chair', room: 0 },
    { op: 'rotate', id: '@last', angle: 90 },
    { op: 'measure_distance', id: '@last', target: plan.furniture[0].id },
  ]
  const parsed = await floorIntent('给客厅加一把餐椅并旋转', {}, undefined, async () =>
    call('floor_task', { action: 'plan', steps }),
  )
  const intent = validateIntent(parsed.intent, plan)
  const result = await runAgentPlan({
    base: plan,
    steps: intent.steps,
    custom: true,
    settings: { scene: 'daily', width: 650 },
  })
  assert.equal(result.plan.furniture.length, plan.furniture.length + 1)
  assert.equal(result.measurements.length, 1)
  assert.equal(result.simulation.width, 650)
  assert.equal(result.trace[0].activity.length, 6)
  assert.equal(updatedDocument(customSource(examplePlan), result.plan).angles.at(-1), 90)
  const near = await runAgentPlan({
    base: plan,
    steps: [{ op: 'place_relative', near: plan.furniture[0].id, key: 'coffee', side: 'below', gap: 300 }],
    custom: true,
    settings: { scene: 'daily', width: 650 },
  })
  assert.equal(near.plan.furniture.length, 4)
})

test('OpenCalque import keeps movement-only export and uses real IDs for multiple moves', async () => {
  const { plan } = customSource(examplePlan)
  const [a, b] = plan.furniture
  const text = '沙发右移5厘米，床左移5厘米'
  const rules = requirements(text, plan, resolveReference(text, entities(plan)))
  const result = await runAgentPlan({
    base: plan,
    text,
    rules,
    steps: [move(a.id, 50), move(b.id, -50)],
    settings: { scene: 'daily', width: 650 },
  })
  assert.equal(result.plan.furniture[0].dx, 50)
  assert.equal(result.plan.furniture[1].dx, -50)
  assert.equal(result.verification.passed, true)
  await assert.rejects(
    runAgentPlan({ base: plan, steps: [{ op: 'rotate', id: a.id, angle: 90 }] }),
    /仅支持平移/,
  )
})

test('unknown step, fixed edit, unsolicited removal, invalid alias and cancellation all stop the transaction', async () => {
  await assert.rejects(runAgentPlan({ base, steps: [{ op: 'other' }] }), /步骤/)
  await assert.rejects(runAgentPlan({ base, steps: [move(base.at(-1).id, 200)] }), /固定/)
  await assert.rejects(runAgentPlan({ base, steps: [{ op: 'remove', id: sofa }] }), /授权/)
  await assert.rejects(runAgentPlan({ base, steps: [move('@last', 100)] }), /@last/)
  const controller = new AbortController()
  await assert.rejects(
    runAgentPlan({
      base,
      steps: [move(sofa, 400), move(table, 0, -100)],
      signal: controller.signal,
      emit: (event) => {
        if (event.phase === 'done') controller.abort()
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(base.find((i) => i.id === sofa).x, 1450)
})

test('habit history is opt-in, bounded, sanitized and requires consistent choices', () => {
  const off = readHabits('corrupt')
  const prefs = { people: 4, elder: true, window: 'near', reference: [['沙发', 20, 45]], mode: 'space' }
  assert.deepEqual(recordChoice(off, prefs), off)
  let profile = readHabits(JSON.stringify({ enabled: true, history: [] }))
  profile = recordChoice(profile, prefs)
  assert.deepEqual(habitDefaults(profile), {})
  for (let i = 0; i < 15; i++) profile = recordChoice(profile, prefs)
  assert.equal(profile.history.length, 12)
  assert.deepEqual(habitDefaults(profile), { mode: 'space', window: 'near' })
  assert.doesNotMatch(JSON.stringify(profile), /沙发|people|elder|reference/)
  assert.deepEqual(readHabits(JSON.stringify(profile)), profile)
  const selected = { metrics: { routes: 3, square: 800, added: 0, moved: 1 } }
  const other = { metrics: { routes: 1, square: 800, added: 0, moved: 1 } }
  let inferred = { enabled: true, history: [] }
  for (let i = 0; i < 2; i++) inferred = recordChoice(inferred, {}, selected, [selected, other])
  assert.deepEqual(habitDefaults(inferred), { mode: 'access' })
})

test('chat passes failure evidence to a bounded DeepSeek replan and publishes one result', async () => {
  let iteration = 0
  const events = []
  const response = await chat(
    initial,
    [],
    '试摆两个家具',
    null,
    (e) => events.push(e),
    async (messages, readOnly, signal, tools) => {
      iteration++
      if (iteration === 1) return call('get_layout', {})
      if (iteration === 2) return call('execute_plan', { steps: [move(sofa, 300), move(table, 0, -2000)] })
      assert.equal(readOnly, true)
      assert.deepEqual(
        tools.map((t) => t.function.name),
        ['execute_plan'],
      )
      assert.match(messages.at(-1).content, /越过/)
      return call('execute_plan', { steps: [move(sofa, 300), move(table, 0, -250)] })
    },
    true,
  )
  assert.equal(iteration, 3)
  const trials = events.filter((e) => e.preview)
  assert.equal(trials.length, 1)
  assert.equal(trials[0].preview.items.find((i) => i.id === sofa).x, 1750)
  assert.equal(response.next, initial)
  assert.match(response.reply, /确认应用/)
})

test('model cannot remap an exact movement to an unrelated item, skip rotation or cancel locks', async () => {
  const s = startTrial(initial, '沙发不动，餐桌上移25厘米')
  await assert.rejects(
    runAgentPlan({ base, steps: [move(sofa, 50), move(table, 0, -250)], rules: s.rules }),
    /锁定/,
  )
  const required = startTrial(initial, '把餐桌上移25厘米')
  await assert.rejects(
    runAgentPlan({ base, steps: [{ op: 'simulate_life' }], rules: required.rules }),
    /未满足/,
  )
  const { plan } = customSource(examplePlan)
  const request = '添加一把餐椅，旋转90度'
  const rules = requirements(request, plan, resolveReference(request, entities(plan)))
  await assert.rejects(
    runAgentPlan({
      base: plan,
      custom: true,
      rules,
      settings: { scene: 'daily', width: 650 },
      steps: [{ op: 'add', room: 0, key: 'chair' }],
    }),
    /未满足/,
  )
})

const diningSettings = { scene: 'daily', width: 650 }
function diningRoom() {
  return customSource({
    ...presets[1],
    furniture: [
      ['六人餐桌', 2550, 6600, 900, 1700, false],
      ['餐椅', 2050, 6750, 450, 450, false],
      ['餐椅', 3500, 6750, 450, 450, false],
      ['餐椅', 4100, 6750, 450, 450, false],
    ],
  }).plan
}

test('two-bedroom trial checks the final dining set, including chairs vacating old positions', async () => {
  const base = diningRoom()
  const steps = [move('item0', -500), move('item1', -500), move('item2', -500)]
  const run = await runAgentPlan({ base, steps, custom: true, settings: diningSettings })
  assert.deepEqual(entities(run.plan).map(i => i.x), [2500, 1775, 3225, 4325])
  assert.equal(run.attempt, 0)
  assert.equal(entities(base)[0].x, 3000)
})

test('real conflicts identify both pieces and provide a checked alternative to the replanner', async () => {
  const base = diningRoom()
  const steps = [move('item0', 500), move('item2', 500)]
  const run = await runAgentPlan({
    base, steps, custom: true, settings: diningSettings,
    replan: async feedback => {
      assert.equal(feedback.failedStep, 2)
      assert.match(feedback.reason, /餐椅.*item2.*4225.*餐椅.*item3/)
      return feedback.suggestion
    },
  })
  assert.equal(run.attempt, 1)
  assert.equal(run.verification.passed, true)
  assert.equal(entities(run.plan)[3].x, 4325)
})

test('batch cannot bypass a lock, a measurement boundary, or a real overlap', async () => {
  const base = diningRoom()
  const left = move('item0', -500)
  const chair = move('item1', -500)
  const run = (steps, rules) => runAgentPlan({ base, steps, rules, settings: diningSettings })
  await assert.rejects(run([left, chair], [{ type: 'lock', id: 'item1' }]), /锁定/)
  await assert.rejects(run([left, {op:'measure_distance', id:'item0', target:'item1'}, chair]), /item1.*冲突/)
  await assert.rejects(run([left, move('item1', -100)]), /item1.*item0.*冲突/)
  await assert.rejects(run([left, chair, move('item1', 500)]), /冲突/)
  await assert.rejects(run([move('item0', 0, 500)]), /边界.*冲突/)
  assert.equal(entities(base)[0].x, 3000)
})

test('explicit group move includes every named chair and preserves spacing without guessing subsets', async () => {
  const base = diningRoom()
  const steps = groupTranslation('把餐桌和所有餐椅整体向左移动50厘米', base)
  assert.deepEqual(steps, base.furniture.map(f => move(f.id, -500)))
  const run = await runAgentPlan({base, steps, settings: diningSettings})
  assert.deepEqual(entities(run.plan).map(i => i.x), [2500, 1775, 3225, 3825])
  assert.equal(groupTranslation('把餐桌和两把餐椅整体向左移动50厘米', base), undefined)
  assert.equal(groupTranslation('不要把餐桌和所有餐椅整体向左移动50厘米', base), undefined)
})
