import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { customSource } from '../shared/layouts/customPlan.js'
import { openings } from '../shared/layouts/alignment.js'
import { verifyRequirements, requirements } from '../shared/layouts/validator.js'
import { floorIntent, floorActions } from '../server/agent/agent.js'
import { beginSpatial, claimRound } from '../server/agent/spatialTools.js'
import { runSpatialTask } from '../shared/planning/spatialTask.js'
const base = customSource(JSON.parse(readFileSync('docs/phase2-check/lounge.json'))).plan
const text = '把茶几放在沙发右边，沙发别动'
const task = {
  mode: 'adjust',
  goals: [
    { relation: 'right', id: 'item1', target: 'item0', expected: true, quote: '把茶几放在沙发右边' },
    { relation: 'lock', id: 'item0', quote: '沙发别动', expected: true },
  ],
  unhandledRelations: [],
}
const settings = { scene: 'daily', width: 650 }
const context = { openings: openings(base), furniture: base.furniture }
const options = { base, settings, task, text, custom: true, previous: requirements(text, base, {}) }
const move = (dx, dy = 0, id = 'item1') => [{ op: 'move', id, dx, dy }]
const call = (name, args) => ({
  tool_calls: [{ id: 'test', function: { name, arguments: JSON.stringify(args) } }],
})

test('declare, fail a relation, act with measured gap, verify on confirm and preserve locks', async () => {
  const d = await floorIntent(text, context, null, async () => call('spatial_task', task))
  const job = beginSpatial(text, context, d.task)
  const log = []
  const run = await runSpatialTask({
    ...options,
    task: d.task,
    act: async (feedback) => {
      log.push(feedback)
      claimRound(job, { text, taskId: job.id, feedback, task })
      const steps = await floorActions(job, feedback, null, async (m, r, s, tools) => {
        assert.deepEqual(
          tools.map((t) => t.function.name),
          ['propose_steps'],
        )
        return call('propose_steps', { steps: feedback.round === 1 ? move(100) : move(1700, -950) })
      })
      job.last = steps
      return steps
    },
  })
  assert.equal(log.length, 2)
  assert.equal(log[1].code, 'GOAL')
  assert.equal(log[1].metrics[0].gap, -1200)
  assert.equal(run.plan.furniture[1].dx, 1700)
  assert.equal(run.plan.furniture[0], base.furniture[0])
  assert.ok(verifyRequirements(base, run.plan, run.rules, settings).passed)
  assert.equal(verifyRequirements(base, base, run.rules, settings).passed, false)
  assert.equal(base.furniture[1].dx, undefined)
})
test('wrong subjects, repeats, over-budget and delayed actions never publish changes', async () => {
  await assert.rejects(runSpatialTask({ ...options, act: async () => move(10, 0, 'item0') }), /超出/)
  await assert.rejects(runSpatialTask({ ...options, act: async () => move(100) }), /重复/)
  let count = 0
  await assert.rejects(runSpatialTask({ ...options, act: async () => move(++count) }), /本轮未找到/)
  assert.equal(count, 3)
  const controller = new AbortController()
  await assert.rejects(
    runSpatialTask({
      ...options,
      signal: controller.signal,
      act: async () => {
        controller.abort()
        return move(1700, -950)
      },
    }),
    { name: 'AbortError' },
  )
})
test('continuations reject swapped goals, expired jobs, fabricated feedback and replay', () => {
  const job = beginSpatial(text, context, task)
  const data = { taskId: job.id, text, task, feedback: { round: 1, code: 'INITIAL', metrics: [] } }
  assert.throws(() => claimRound(job, { ...data, task: { ...task, mode: 'query' } }))
  assert.throws(() => claimRound(job, { ...data, feedback: { ...data.feedback, messages: [] } }))
  claimRound(job, data)
  assert.throws(() => claimRound(job, data))
  assert.throws(() => claimRound({ ...job, round: 0, expires: 0 }, data))
  assert.throws(() => claimRound(null, data))
})
test('facing, query-only visibility, native restrictions and conflicting goals', async () => {
  const quote = '让沙发朝向电视柜'
  const goal = { quote, id: 'item0', target: 'item2', relation: 'facing', expected: true }
  const cfg = {
    ...options,
    previous: [],
    text: quote,
    task: { ...task, goals: [goal] },
    act: async () => [{ op: 'rotate', id: 'item0', angle: -90 }],
  }
  assert.equal((await runSpatialTask(cfg)).plan.furniture[0].angle, 270)
  await assert.rejects(runSpatialTask({ ...cfg, custom: false }), /原生/)
  await assert.rejects(
    runSpatialTask({ ...cfg, task: { ...task, goals: [{ ...goal, relation: 'visible' }] } }),
    /平面/,
  )
  const query = await runSpatialTask({
    ...cfg,
    task: { ...task, mode: 'query', goals: [{ ...goal, relation: 'visible' }] },
  })
  assert.match(query.notes[0], /采样线/)
  assert.ok(!query.plan)
  await assert.rejects(runSpatialTask({ ...cfg, previous: [{ type: 'lock', id: 'item0' }] }), /锁定/)
})

import { initial } from '../server/api/drawing.js'
import { chat } from '../server/agent/agent.js'
import { startTrial, registerTrial, confirmTrial } from '../server/agent/trial.js'
test('sample shares read-only queries and keeps the table chair footprint explicit', async () => {
  const text = '餐桌正对入户门吗？'
  const id = initial.find((i) => i.key === 'dining').id
  const w = startTrial(initial, text)
  const result = await chat(
    initial,
    [],
    text,
    null,
    () => {},
    async () =>
      call('spatial_task', {
        mode: 'query',
        goals: [{ relation: 'aligned', id, target: '入户门', quote: text, expected: true }],
        unhandledRelations: [],
      }),
    true,
    settings,
    undefined,
    w,
  )
  assert.match(result.reply, /含餐椅/)
  assert.match(result.reply, /重叠 0 mm/)
  assert.equal(w.proposals.length, 0)
})
test('sample reuses measurement, rollback, preview and confirmation without applying directly', async () => {
  const text = '沙发右移20厘米'
  const id = initial.find((i) => i.key === 'sofa').id
  const w = startTrial(initial, text)
  const answers = [
    call('spatial_task', {
      mode: 'adjust',
      goals: [{ relation: 'shiftX', id, value: 200, expected: true, quote: text }],
      unhandledRelations: [],
    }),
    call('propose_steps', { steps: move(100, 0, id) }),
    call('propose_steps', { steps: move(200, 0, id) }),
  ]
  const result = await chat(
    initial,
    [],
    text,
    null,
    () => {},
    async () => answers.shift(),
    true,
    settings,
    undefined,
    w,
  )
  assert.equal(result.next, initial)
  assert.equal(w.proposals.length, 1, result.reply)
  assert.equal(answers.length, 0)
  const row = w.proposals[0]
  assert.equal(row.list.find((f) => f.id === id).x, initial.find((f) => f.id === id).x + 200)
  const session = { drafts: new Map() }
  registerTrial(session, w, {})
  assert.ok(confirmTrial(session, row.candidateId, row.list))
  assert.throws(() => confirmTrial(session, row.candidateId, initial))
})

test('contradictory commands stop before sample inference', async () => {
  const text = '沙发不要动，同时把沙发左移20厘米'
  const w = startTrial(initial, text)
  let calls = 0
  const result = await chat(
    initial,
    [],
    text,
    null,
    () => {},
    async () => {
      calls++
      return {}
    },
    true,
    settings,
    undefined,
    w,
  )
  assert.match(result.reply, /锁定和调整/)
  assert.equal(calls, 0)
  assert.equal(w.proposals.length, 0)
})
test('distance adjustment requires an explicit movable subject', async () => {
  const quote = '移动茶几，让茶几和沙发净距至少60厘米'
  const goal = {
    relation: 'distance',
    id: 'item1',
    target: 'item0',
    expected: true,
    quote,
    op: 'min',
    value: 600,
  }
  const run = (moveQuote) =>
    runSpatialTask({
      ...options,
      previous: [],
      text: quote,
      task: { ...task, goals: [{ ...goal, moveQuote }] },
      act: async () => move(0, 300),
    })
  await assert.rejects(run(undefined), /说明移动/)
  await assert.rejects(run('沙发'), /说明移动/)
  assert.equal((await run('移动茶几')).plan.furniture[1].dy, 300)
})
