import test from 'node:test'
import assert from 'node:assert/strict'
import { presets } from '../src/layouts/floorPresets.js'
import { customSource } from '../shared/layouts/customPlan.js'
import { optimizeLayout } from '../src/layouts/furnish.js'
import { diningCapacityNote, diningIssues } from '../shared/layouts/dining.js'

const settings = { scene: 'daily', width: 650 }
const furniture = [
  ['沙发', 700, 3675, 1600, 850],
  ['茶几', 970, 4860, 1050, 550],
  ['六人餐桌', 2560, 6625, 900, 1800],
  ...[2030, 3510].flatMap((x) => [6700, 7300, 7900].map((y) => ['餐椅', x, y, 480, 450])),
  ['餐椅', 4060, 6850, 480, 450],
  ['餐椅', 4060, 7750, 480, 450],
].map((row) => [...row, false])
const { plan } = customSource({ ...presets[1], furniture })
test('automatic optimization repairs double rows without dropping any of eight seats', () => {
  const before = structuredClone(plan)
  assert.equal(diningIssues(plan).length, 5)
  const run = optimizeLayout(plan, settings)
  assert.deepEqual(plan, before)
  assert.ok(run.alternatives.length, run.blocked)
  for (const row of run.alternatives) {
    assert.deepEqual(diningIssues(row.plan), [])
    assert.match(diningCapacityNote(row.plan), /8 把餐椅，超过标称 6 人/)
    assert.deepEqual(
      row.plan.furniture.map((f) => f.id),
      plan.furniture.map((f) => f.id),
    )
    assert.ok(row.stats.passed >= run.original.passed)
    assert.ok(row.stats.warnings < run.original.warnings)
  }
})

test('hard limits cannot be bypassed to fix unusable seating', () => {
  const run = optimizeLayout(plan, settings, { lockedIds: ['item2'] })
  assert.equal(run.alternatives.length, 0)
  assert.match(run.blocked, /5 把餐椅/)
})

test('a wall behind a chair blocks pull-out even with both sides open', () => {
  const at = (x) =>
    customSource({
      ...presets[1],
      furniture: [
        ['餐桌', x + 550, 4700, 900, 1200, false],
        ['餐椅', x, 5000, 450, 450, false],
      ],
    }).plan
  assert.match(diningIssues(at(374))[0].detail, /拉出空间/)
  assert.deepEqual(diningIssues(at(375)), [])
})

test('a lock outside the dining group does not prevent seating repair', () => {
  const { plan: sparse } = customSource({
    ...presets[1],
    furniture: [['衣柜', 100, 100, 1600, 600, false], ...furniture.slice(2)],
  })
  const run = optimizeLayout(sparse, settings, { lockedIds: ['item0'] })
  assert.ok(run.alternatives.length, run.blocked)
  for (const row of run.alternatives) {
    assert.deepEqual(row.plan.furniture[0], sparse.furniture[0])
    assert.deepEqual(diningIssues(row.plan), [])
    assert.match(diningCapacityNote(row.plan), /8 把餐椅，超过标称 6 人/)
  }
})
