import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable } from '../server/api/drawing.js'
import { simulate, modes } from '../shared/simulation/simulation.js'
import { customSource, examplePlan } from '../shared/layouts/customPlan.js'
import { simulateFloor } from '../shared/simulation/floorSimulation.js'
import { presets } from '../src/layouts/floorPresets.js'
import { lifeSummary, peakLocation } from '../src/simulation/lifeSummary.js'

test('overview preserves map indexes and prioritizes blocked routes over frequent trips', () => {
  const result = simulate(selectable(initial), { width: 650 })
  const original = result.routes.map((r) => r.name)
  const report = lifeSummary(result)
  assert.match(report.title, /2 条路线走不通/)
  assert.match(report.text, /10.5 cm/)
  for (const row of report.rows) {
    assert.equal(row.name, original[row.route])
    assert.ok(result.routes[row.route].reason)
  }
  const heat = lifeSummary({ ...result, view: 'heat' })
  assert.equal(heat.rows[0].value, '8 次')
  assert.deepEqual(
    result.routes.map((r) => r.name),
    original,
  )
})

test('imported layouts support every overview and trip counts match the active width', () => {
  const result = simulateFloor(customSource(examplePlan).plan, {
    width: 650,
    scene: 'daily',
    speed: 1,
    people: 4,
    interval: 0,
  })
  assert.ok(result.total > 0)
  assert.equal(
    result.total - result.tripsOk,
    result.routes.reduce((n, r) => n + (r.reason ? r.count : 0), 0),
  )
  for (const view of Object.keys(modes)) {
    const summary = lifeSummary({ ...result, view })
    assert.ok(summary.title && summary.text)
    assert.doesNotMatch(JSON.stringify(summary), /undefined|NaN/)
  }
})

test('custom plans with no endpoints do not report success or invent a heat peak', () => {
  for (const view of ['routes', 'heat', 'stress', 'crowd']) {
    const report = lifeSummary({ view, width: 650, routes: [] }, '请先选点')
    assert.equal(report.text, '请先选点')
    assert.ok(!report.rows)
  }
})

test('the one-bedroom heat report names the peak room and handles missing labels', () => {
  const { plan } = customSource(presets[0])
  const result = simulateFloor(plan, { width: 650, scene: 'daily', view: 'heat' })
  const summary = lifeSummary(result, null, plan)
  assert.equal(summary.hotspot, '客餐厅')
  assert.match(summary.text, /26 次/)
  assert.equal(peakLocation({ x: 500, y: 600 }, { ...plan, rooms: [] }), '图纸左上部')
})
