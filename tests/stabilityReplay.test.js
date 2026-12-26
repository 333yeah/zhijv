import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { floorIntent, chat } from '../server/agent/agent.js'
import { startTrial } from '../server/agent/trial.js'
import { initial, selectable } from '../server/api/drawing.js'
import { customSource } from '../shared/layouts/customPlan.js'
import { requirements, verifyRequirements } from '../shared/layouts/validator.js'
import { observe, spatialScene } from '../shared/layouts/relations.js'
import { entities, resolveReference } from '../shared/planning/spatialMemory.js'
import { doorSearch, planSpatialTask } from '../shared/planning/spatialTask.js'
import { solveLayout } from '../src/layouts/solveLayout.js'
const rows = readFileSync('docs/stability-check/calls.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s))
const cases = JSON.parse(readFileSync('docs/stability-check/cases.json'))
const settings = { scene: 'daily', width: 650 }
const load = (file) => customSource(JSON.parse(readFileSync('docs/' + file + '.json'))).plan
const lounge = load('phase2-check/lounge'),
  dining = load('spatial-check/C1')
for (const [index, [entry, text]] of cases.entries()) {
  const id = index + 1
  test('offline replay ' + id + ' · ' + text, async () => {
    const record = rows.findLast((row) => row.id === id)
    assert.equal(record.text, text)
    let n = 0
    const ask = async () => {
      const calls = record.calls[n++]
      assert.ok(calls, 'no additional model request allowed')
      return { tool_calls: calls.map((fn, i) => ({ id: 'call' + i, function: fn })) }
    }
    if (entry === 'S') {
      const w = startTrial(initial, text)
      const result = await chat(initial, [], text, null, () => {}, ask, true, settings, undefined, w)
      if (id >= 15) {
        assert.equal(w.proposals.length, 0)
        assert.match(result.reply, id === 15 ? /墙挡住 5 条/ : /80 cm.*受阻/)
      } else {
        assert.ok(w.proposals.length >= (id === 14 ? 2 : 1), result.reply)
        const items = spatialScene(w.base).items
        const desk = items.find((f) => f.name === '书桌'),
          bed = items.find((f) => f.name === '单人床')
        for (const row of w.proposals) {
          const scene = spatialScene(selectable(row.list))
          assert.deepEqual(scene.items.find((f) => f.id === bed.id).point, bed.point)
          const fact = observe(scene, { relation: 'right', id: desk.id, target: bed.id })
          assert.ok(fact.actual)
        }
        const best = spatialScene(selectable(w.proposals[0].list))
        const measure = observe(best, { relation: 'right', id: desk.id, target: bed.id })
        assert.ok(measure.gap > 0 && measure.span >= 600, measure.detail)
      }
      assert.equal(n, record.calls.length)
      return
    }
    const base = id > 10 ? dining : lounge
    const reference = resolveReference(text, entities(base))
    const context = { reference, furniture: base.furniture, openings: spatialScene(base).doors }
    const declare = () => floorIntent(text, context, null, ask)
    if (id === 10) {
      await assert.rejects(declare(), /未核验/)
      return
    }
    const { task } = await declare()
    assert.ok(task)
    const previous = requirements(text, base, reference)
    const search = doorSearch(base, task, text, previous, settings)
    if (search) {
      const result = solveLayout(base, settings, { ...search.limits, rules: search.rules })
      assert.ok(result.alternatives.length)
      for (const row of result.alternatives) {
        assert.ok(verifyRequirements(base, row.plan, search.rules, settings).passed)
        assert.equal(
          observe(spatialScene(row.plan), {
            id: 'item0',
            relation: 'aligned',
            target: id === 11 ? 'door0' : 'any',
          }).actual,
          false,
        )
        if (id === 11) assert.ok(row.values[0] < search.limits.preferences[0].before)
        else
          assert.ok(
            search.rules.some((r) => r.wide && r.paths.length && r.paths.every((p) => p.width === 800)),
          )
      }
      return
    }
    const result = await planSpatialTask({ base, text, settings, task, custom: true, previous, act: ask })
    if (id === 9) {
      assert.match(result.notes[0], /茶几在沙发下方/)
      assert.ok(!result.plan)
      return
    }
    assert.ok(result.computed)
    if (id === 3) assert.ok(result.alternatives.length >= 2)
    for (const row of result.alternatives) {
      const scene = spatialScene(row.plan)
      if (id < 7) assert.deepEqual(row.plan.furniture[0], base.furniture[0])
      if (id === 7 || id === 8)
        assert.ok(observe(scene, { relation: 'facing', id: 'item0', target: 'item2' }).angle <= 30)
      if (id === 5 || id === 6)
        assert.ok(
          observe(scene, {
            id: 'item1',
            target: 'item0',
            relation: 'distance',
            op: id === 5 ? 'min' : 'eq',
            value: id === 5 ? 700 : 550,
          }).actual,
        )
      const relation = { 1: 'right', 2: 'left', 3: 'above', 4: 'left', 8: 'right' }[id]
      if (relation)
        assert.ok(observe(scene, { id: 'item1', target: id === 4 ? 'item2' : 'item0', relation }).actual)
      if (id === 4) assert.match(row.facts[0], /茶几到沙发净距/)
    }
    assert.equal(n, 1)
  })
}
