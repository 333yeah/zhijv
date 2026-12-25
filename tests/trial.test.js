import test from 'node:test'
import assert from 'node:assert/strict'
import { chat } from '../server/agent/agent.js'
import { initial, selectable } from '../server/api/drawing.js'
import { change, measure } from '../shared/layouts/layout.js'
import { simulate, summary } from '../shared/simulation/simulation.js'
import { conversationBase } from '../shared/layouts/projects.js'
import { confirmTrial, registerTrial, sourceFor, startTrial } from '../server/agent/trial.js'
import { entities, rememberChanges, resolveReference } from '../shared/planning/spatialMemory.js'
import { requirements, verifyRequirements } from '../shared/layouts/validator.js'
import { customSource, examplePlan } from '../shared/layouts/customPlan.js'
import { floorMove } from '../shared/simulation/floorSimulation.js'
import { validateIntent } from '../shared/planning/floorIntent.js'

const table = initial.find((i) => i.key === 'dining')
const sofa = initial.find((i) => i.key === 'sofa')
const move = (dy, id = table.id, dx = 0) => ({ op: 'move', id, dx, dy })
const trial = (...actions) => ['check_collisions', { actions }]
const distance = ['measure_distance', { id: table.id, target: '橱柜' }]
const session = () => ({ list: initial, memory: {}, drafts: new Map() })
async function execute(s, text, calls, id, selected) {
  const source = sourceFor(s, id)
  const workspace = startTrial(source.list, text, selected, source)
  const events = [],
    results = []
  let i = 0
  const ask = async (messages) => {
    const msg = messages.at(-1)
    if (msg.role === 'tool') results.push(JSON.parse(msg.content))
    if (i === calls.length) return { content: '模型自称全部完成' }
    const [name, args = {}] = calls[i++]
    return {
      role: 'assistant',
      tool_calls: [{ id: String(i), type: 'function', function: { name, arguments: JSON.stringify(args) } }],
    }
  }
  const answer = await chat(
    source.list,
    [],
    text,
    selected,
    (e) => events.push(e),
    ask,
    true,
    {},
    undefined,
    workspace,
  )
  registerTrial(s, workspace, source)
  return { answer, events, results, proposal: workspace.proposals[0] }
}

test('multiple tool rounds share positions and simulation, without mutating the drawing', async () => {
  const s = session()
  const { results, proposal, answer } = await execute(s, '试摆', [
    ['get_layout'],
    trial(move(-250)),
    trial(move(-100)),
    ['simulate_life', { width: 650 }],
    ['get_layout'],
  ])
  assert.equal(proposal.list.find((i) => i.id === table.id).y, 6400)
  assert.deepEqual(results[3], summary(simulate(selectable(proposal.list), { width: 650 })))
  assert.equal(results[2].version, proposal.candidateId)
  assert.equal(answer.next, initial)
  assert.equal(table.y, 6750)
})

test('re-measure on preview, follow up by ID across turns, guard stale and tampered apply', async () => {
  const s = session()
  const first = await execute(s, '把餐桌上移25厘米', [['get_layout'], trial(move(-250)), distance])
  assert.equal(first.results[2].mm, 795)
  assert.match(first.answer.reply, /795 mm/)
  const a = first.proposal
  assert.deepEqual(a.memory.pair, [table.id, '橱柜'])
  const query = await execute(s, '再量一下', [['get_layout'], distance], a.candidateId)
  assert.equal(query.results[1].mm, 795)
  const second = await execute(s, '再向上移动10厘米', [['get_layout'], trial(move(-100))], a.candidateId)
  const b = second.proposal
  assert.equal(measure(b.list, table.id, '橱柜').mm, 895)
  assert.equal(measure(a.list, table.id, '橱柜').mm, 795)
  assert.equal(measure(s.list, table.id, '橱柜').mm, 545)
  assert.throws(() => confirmTrial(s, b.candidateId, a.list), /版本/)
  assert.equal(confirmTrial(s, b.candidateId, b.list).last[0].dy, -100)
  assert.throws(() => sourceFor(session(), b.candidateId), /过期/)
  s.drafts.clear()
  assert.throws(() => confirmTrial(s, b.candidateId, b.list), /过期/)
})

test('a late failure invalidates the whole turn even after a successful measurement', async () => {
  const s = session()
  const { answer, events } = await execute(s, '试摆', [
    ['get_layout'],
    trial(move(-250)),
    trial(move(-2000)),
    distance,
  ])
  assert.match(answer.reply, /未完成.*\n.*越过/)
  assert.doesNotMatch(answer.reply, /确认应用|模型自称/)
  assert.ok(events.at(-1).invalidateTrial)
  assert.equal(s.drafts.size, 0)
})

test('795 mm fails an 800 mm goal and moving further violates an exact 250 mm request', async () => {
  const s = session()
  const text = '把餐桌上移25厘米，并确保到橱柜的净距至少80厘米'
  const { answer, results } = await execute(s, text, [['get_layout'], trial(move(-250))])
  assert.equal(results[1].accepted, false)
  assert.match(answer.reply, /未满足.*795 mm.*800 mm/)
  assert.doesNotMatch(answer.reply, /确认应用/)
  const retry = await execute(s, text, [['get_layout'], trial(move(-255))])
  assert.match(retry.answer.reply, /未满足.*255 mm/)
  assert.equal(s.drafts.size, 0)
})

test('explicit selection, ambiguous objects, added IDs, deletion and competing referents', async () => {
  const s = session()
  const add = { op: 'add', key: 'coffee', near: sofa.id, side: 'front', gap: 300 }
  const first = await execute(s, '新增一张茶几', [['get_layout'], trial(add)])
  const id = first.results[1].changes[0].id
  const list = first.proposal.list
  const memory = first.proposal.memory
  assert.equal(resolveReference('旋转刚才新增的那个', entities(list), sofa.id, memory).id, id)
  const erased = rememberChanges(memory, list, change(list, [{ op: 'remove', id }]).next)
  assert.ok(resolveReference('把它移走', entities(initial), '', erased).error)
  assert.ok(resolveReference('把床头柜右移5厘米', entities(initial)).error)
  assert.equal(resolveReference('把它左移', entities(list), table.id, memory).id, table.id)
  const wrong = await execute(
    s,
    '把它向上移动10厘米',
    [['get_layout'], trial(move(-100))],
    first.proposal.candidateId,
  )
  assert.match(wrong.answer.reply, /指代/)
  assert.equal(wrong.proposal, undefined)
})

test('alternative identity survives reordering, explicit original and out of range choice', () => {
  const a = { order: 0 },
    b = { order: 1 }
  const preview = { optimization: { alternatives: [b, a] } }
  assert.equal(conversationBase(preview, '继续优化方案B'), b)
  assert.equal(conversationBase(preview, '继续优化第二个方案'), a)
  assert.equal(conversationBase(preview, '测量原图'), undefined)
  assert.throws(() => conversationBase(preview, '方案C'), /没有/)
})

test('inherited locks, unsupported mandatory requests, soft wishes and route width are distinct', () => {
  const after = selectable(change(initial, [move(-250)]).next)
  const first = startTrial(initial, '沙发不动，保证餐桌到橱柜的净距至少75厘米')
  assert.equal(first.evaluate(after, {}).verification.passed, true)
  const next = startTrial(
    after.filter((i) => !i.fixed),
    '继续调整',
    null,
    { rules: first.rules },
  )
  assert.equal(
    next.evaluate(
      selectable(
        change(
          after.filter((i) => !i.fixed),
          [move(0, sofa.id, 500)],
        ).next,
      ),
      {},
    ).verification.passed,
    false,
  )
  const hard = startTrial(initial, '必须保证房间隔音')
  assert.equal(hard.evaluate(after, {}).verification.checks.at(-1).status, 'unknown')
  assert.equal(hard.evaluate(after, {}).verification.passed, false)
  assert.equal(startTrial(initial, '尽量更开阔').evaluate(after, {}).verification.passed, true)
  const route = startTrial(initial, '主卧到卫生间通道至少90厘米').evaluate(after, {}).verification
  assert.equal(route.passed, false)
  assert.match(route.checks.at(-1).detail, /900 mm 通行模拟，0\/1/)
})

test('imported plan selection and continued move use the same memory and actual geometry', () => {
  const { plan } = customSource(examplePlan)
  const [a, b] = plan.furniture
  const shifted = floorMove(plan, a.id, 100, 0)
  const memory = rememberChanges({}, plan, shifted)
  const text = '再往右移动5厘米'
  const ref = resolveReference(text, entities(shifted), null, memory)
  assert.equal(ref.id, a.id)
  const rules = requirements(text, shifted, ref)
  assert.throws(() =>
    validateIntent({ action: 'move', id: b.id, dx: 50, dy: 0 }, shifted, text, memory.last, ref),
  )
  assert.equal(verifyRequirements(shifted, floorMove(shifted, a.id, 50, 0), rules).passed, true)
  assert.equal(verifyRequirements(shifted, plan, rules).passed, false)
})

test('same-sentence pronoun, Chinese units and cumulative directions are normalized', () => {
  const a = startTrial(initial, '把餐桌上移二十厘米，再向上移动十厘米，并确保它到橱柜的净距至少80厘米')
  assert.equal(a.ref.id, table.id)
  assert.equal(a.ref.error, undefined)
  assert.equal(a.evaluate(selectable(change(initial, [move(-300)]).next), {}).verification.passed, true)
  const b = startTrial(initial, '沿刚才的方向再移十厘米', null, { memory: { last: [move(-300)] } })
  assert.equal(b.evaluate(selectable(change(initial, [move(100)]).next), {}).verification.passed, false)
  assert.equal(b.evaluate(selectable(change(initial, [move(-100)]).next), {}).verification.passed, true)
})

test('no intermediate trial is published on failure, and no unverified model success is relayed', async () => {
  const { events } = await execute(session(), '试摆', [['get_layout'], trial(move(-250)), trial(move(-2000))])
  assert.equal(
    events.some((e) => e.preview),
    false,
  )
  const { answer } = await execute(session(), '把餐桌上移25厘米', [['get_layout']])
  assert.doesNotMatch(answer.reply, /模型自称/)
})

test('an unrelated success cannot mask a rejected step', async () => {
  const result = await execute(session(), '试摆', [
    ['get_layout'],
    trial(move(-2000)),
    trial(move(0, sofa.id, 300)),
  ])
  assert.match(result.answer.reply, /未完成/)
  assert.equal(result.proposal, undefined)
  const retry = await execute(session(), '试摆', [['get_layout'], trial(move(-2000)), trial(move(-250))])
  assert.ok(retry.proposal)
})
