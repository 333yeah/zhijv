import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { customSource } from '../shared/layouts/customPlan.js'
import { planSpatialTask } from '../shared/planning/spatialTask.js'
import { spatialScene, observe } from '../shared/layouts/relations.js'
import { requirements, verifyRequirements } from '../shared/layouts/validator.js'

const base = customSource(JSON.parse(readFileSync('docs/phase2-check/lounge.json'))).plan
const settings = { scene: 'daily', width: 650 }
const side = (relation, quote) => ({ relation, id: 'item1', target: 'item0', quote, expected: true })
const facing = { relation: 'facing', id: 'item0', target: 'item2', expected: true, quote: '让沙发朝着电视柜' }
async function solve(goals, explore, signal) {
  const text = [
    ...goals.map((g) => g.quote),
    ...(explore?.preferences.map((p) => p.quote) || []),
    explore?.quantity,
  ]
    .filter(Boolean)
    .join('，')
  const task = { mode: 'adjust', goals, unhandledRelations: [], ...(explore ? { explore } : {}) }
  const result = await planSpatialTask({
    task,
    base,
    text,
    settings,
    custom: true,
    signal,
    previous: requirements(text, base, {}),
    act: () => assert.fail('model coordinate generation should not be needed'),
  })
  assert.equal(result.computed, true)
  assert.ok(result.tested <= 9)
  for (const row of result.alternatives)
    assert.ok(verifyRequirements(base, row.plan, result.rules, settings).passed)
  return result
}
test('relative placement uses measured edges on both axes and never edits the reference', async () => {
  for (const [direction, name] of [
    ['left', '左'],
    ['right', '右'],
    ['above', '上'],
  ]) {
    const goal = side(direction, '茶几摆在沙发' + name + '侧')
    const result = await solve([goal])
    assert.equal(result.plan.furniture[0], base.furniture[0])
    const measured = observe(spatialScene(result.plan), goal)
    assert.ok(measured.actual && measured.gap > 0)
  }
})
test('solve a rotation and relative placement against the rotated footprint', async () => {
  const goal = side('right', '茶几放沙发右侧')
  const result = await solve([goal, facing])
  assert.equal(result.plan.furniture[0].angle, 270)
  const measured = observe(spatialScene(result.plan), goal)
  assert.ok(measured.actual && measured.gap > 0)
  assert.equal(result.actions.length, 2)
})
test('clearance uses exact user units and does not round a hard goal to a search grid', async () => {
  for (const [op, value] of [
    ['eq', 537],
    ['min', 610],
    ['max', 215],
  ]) {
    const goal = {
      ...side(
        'distance',
        '移动茶几，茶几和沙发净距' + { min: '至少', max: '最多', eq: '' }[op] + value + '毫米',
      ),
      moveQuote: '移动茶几',
      op,
      value,
    }
    const result = await solve([goal])
    assert.equal(observe(spatialScene(result.plan), goal).gap, value)
  }
})
test('formerly failed real declaration yields reproducible ranked alternatives with no model actions', async () => {
  const row = readFileSync('docs/phase3-check/calls.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .find((r) => r.error?.includes('1900 mm'))
  const { goals, explore } = row.data.task
  const first = await solve(goals, explore)
  const second = await solve(goals, explore)
  assert.equal(first.alternatives.length, 3)
  assert.deepEqual(
    first.alternatives.map((r) => r.actions),
    second.alternatives.map((r) => r.actions),
  )
  assert.ok(first.alternatives[0].values[0] <= first.alternatives[2].values[0])
  assert.equal(base.furniture[1].dx, undefined)
})
test('a cancelled geometry search cannot publish a pending preview', async () => {
  const controller = new AbortController()
  const pending = solve([side('left', '茶几放到沙发左侧')], undefined, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})
