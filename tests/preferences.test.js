import test from 'node:test'
import assert from 'node:assert/strict'
import { learn, labels, preferences } from '../shared/planning/preferences.js'
import { ordered, assess } from '../shared/planning/decision.js'
import { floorIntent } from '../server/agent/agent.js'
import { presets } from '../src/layouts/floorPresets.js'
import { customSource, updatedDocument } from '../shared/layouts/customPlan.js'
import { standardItems, furnish, basicHomeItems, regroup } from '../src/layouts/furnish.js'
import { newTab, readTabs, writeTabs } from '../src/layouts/floorProjects.js'
import { optimize } from '../server/agent/optimizer.js'
import { initial } from '../server/api/drawing.js'

const settings = { scene: 'daily', width: 650 }
const chair = (item) => item.name === '餐椅'

test('learn explicit feedback in a short conversation, correct it and ignore hypotheticals', () => {
  const first = learn({}, '一家三口，帮我设计一下')
  const anchors = [['双人床', 1250, 1500]]
  const second = learn(first, '我更喜欢第二套，但是我不喜欢床靠窗，而且客厅要宽敞一点', [
    {},
    { metrics: { anchors } },
  ])
  assert.deepEqual(first, { people: 3 })
  assert.deepEqual(second, { ...first, reference: anchors, window: 'far', mode: 'space' })
  const third = learn(second, '现在家里老人要来住了，重新设计一下')
  assert.deepEqual(third, { ...second, elder: true })
  const updated = learn(third, '现在两人住，老人不住了，床靠窗吧，预算优先')
  assert.deepEqual(updated, { reference: anchors, people: 2, window: 'near', mode: 'effort' })
  assert.deepEqual(learn(updated, '如果有老人呢？床别靠窗好不好？'), updated)
  assert.deepEqual(learn(updated, '清空偏好'), {})
  assert.deepEqual(learn({}, '不喜欢第二套'), {})
  assert.throws(() => learn({}, '我更喜欢第三套', []), /没有这套/)
  assert.deepEqual(
    labels(preferences({ mode: 'toString', reference: [null], people: 25, window: 3, elder: 'false' })),
    [],
  )
})

test('floor model can contribute only supported preference values quoting this turn', async () => {
  const text = '给孩子腾出玩耍的地方'
  const response = await floorIntent(text, {}, undefined, async () => ({
    tool_calls: [
      {
        function: {
          name: 'floor_task',
          arguments: JSON.stringify({
            action: 'optimize',
            lockedIds: ['item1'],
            preferences: [
              { quote: text, value: 'space' },
              { quote: '少搬家具', value: 'effort' },
              { quote: text, value: 'near' },
            ],
          }),
        },
      },
    ],
  }))
  assert.deepEqual(response, {
    intent: { action: 'optimize', lockedIds: ['item1'] },
    prefs: { mode: 'space' },
  })
})

test('windows remain solid wall obstacles and survive export, old drawings keep unknown distances', () => {
  const source = customSource(presets[0])
  assert.deepEqual(customSource(updatedDocument(source, source.plan)).plan.windows, source.plan.windows)
  assert.deepEqual(customSource({ ...presets[0], windows: undefined }).plan.walls, source.plan.walls)
  assert.throws(() => customSource({ ...presets[0], windows: presets[0].doors }), /重叠/)
  assert.throws(() => customSource({ ...presets[0], windows: [[20, 30, 40, 30]] }), /墙上/)
  const blank = { ...source.plan, windows: [] }
  assert.equal(assess({ plan: blank, stats: { all: 0, total: 0 } }, blank).window, null)
})

test('real two-bedroom preview reranks without editing, and remembers only this tab after reload', () => {
  const source = customSource(presets[1])
  const text = '一家三口，帮我设计一下'
  const prefs = learn({}, text)
  const items = standardItems(source.plan)
  const incomplete = items.filter((i) => !chair(i)).concat(items.filter(chair).slice(0, 2))
  assert.equal(incomplete.filter(chair).length, 2)
  assert.equal(basicHomeItems(source.plan, text + '，书房加一张桌子'), undefined)
  const run = furnish(
    source.plan,
    settings,
    { action: 'furnish', items: incomplete },
    undefined,
    undefined,
    text,
    prefs,
  )
  assert.match(run.tradeoff, /三人/)
  const rows = run.alternatives
  assert.ok(rows.length >= 2)
  assert.ok(rows.every((r) => r.plan.furniture.filter(chair).length >= 3 && r.stats.all === run.original.all))
  const choice = learn(prefs, '喜欢第二套', rows)
  assert.equal(ordered(rows, choice)[0], rows[1])
  const next = learn(choice, '我不喜欢床靠窗，客厅要宽敞')
  const winner = ordered(rows, next)[0]
  assert.ok(winner.metrics.window > 0)
  assert.ok(ordered(rows, { mode: 'space' })[0].metrics.square >= winner.metrics.square)
  assert.equal(source.plan.furniture.length, 0)
  const tab = newTab(source, '两居室', next)
  tab.state.plan = winner.plan
  const storage = new Map()
  writeTabs({ setItem: (k, v) => storage.set(k, v) }, [tab, newTab(source)], 1, false)
  const restored = readTabs({ getItem: (k) => storage.get(k) })
  assert.deepEqual(restored.tabs[0].state.prefs, next)
  assert.deepEqual(restored.tabs[1].state.prefs, {})
  assert.equal(updatedDocument(source, winner.plan).prefs, undefined)
  const again = regroup(restored.tabs[0].source.plan, settings, { prefs: next })
  assert.ok(again.alternatives.every((a) => a.metrics.added === 0 && a.metrics.moved > 0))
})

test('shortlisting respects guidance and household waiting before personal preference', () => {
  const a = {
    day: { blocked: 0, seconds: 3 },
    metrics: { square: 1, window: 0, routes: 5 },
    stats: { meters: 12 },
  }
  const b = {
    day: { blocked: 0, seconds: 4 },
    metrics: { square: 4, window: 1000, routes: 5 },
    stats: { meters: 10 },
  }
  const p = { mode: 'space', window: 'far' }
  assert.equal(ordered([b, a], p)[0], a)
  b.day = { blocked: 1, seconds: 0 }
  assert.equal(ordered([b, a], p)[0], a)
  b.day = a.day
  a.meetsTarget = true
  assert.equal(ordered([b, a], p)[0], a)
  b.meetsTarget = true
  assert.equal(ordered([a, b], p)[0], b)
})

test('sample effort mode selects the fewest moves in the eligible pool', () => {
  const run = optimize(initial, settings, { prefs: { mode: 'effort' }, dayRank: true })
  const rows = run.alternatives
  assert.ok(rows.length > 1)
  assert.equal(rows[0].metrics.moved, Math.min(...rows.map((r) => r.actions.length)))
  assert.ok(rows.every((r) => r.metrics.square > 0 && r.metrics.window != null && !r.metrics.added))
})
