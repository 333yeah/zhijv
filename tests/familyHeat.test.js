import test from 'node:test'
import assert from 'node:assert/strict'
import { familyTraffic, periods, inPeriod } from '../src/simulation/familyHeat.js'
import { locations, assignRooms, simulateDay } from '../src/simulation/family.js'
import { draftDay } from '../shared/simulation/dayDraft.js'
import { traffic, buildGrid } from '../shared/simulation/simulation.js'
import { initial, selectable } from '../server/api/drawing.js'
import { externalGrid } from '../shared/layouts/external.js'
import { customSource } from '../shared/layouts/customPlan.js'
import { presets } from '../src/layouts/floorPresets.js'

test('each hour belongs to one day part including both sides of midnight', () => {
  for (let h = 0; h < 24; h++) {
    const matches = periods.slice(1).filter((p) => inPeriod(h, p))
    assert.equal(matches.length, 1)
    assert.equal(matches[0].label, h < 6 || h >= 22 ? '夜间' : h < 9 ? '早晨' : h < 17 ? '白天' : '傍晚')
  }
})
const { people } = draftDay(
  '我和爱人上班，和孩子一起7:30出门。孩子晚上6点回来。奶奶一天都在家，中午做饭。我19点下班，老婆21点下班。',
)
for (const doc of [null, ...presets]) {
  test((doc?.name || '样板房') + ' daily heat is the sum of time windows and matches final playback', () => {
    const plan = doc && customSource(doc).plan
    const items = selectable(initial)
    const grid = plan ? externalGrid(plan) : buildGrid(items)
    const rooms = locations({ items, plan, grid, width: 500 })
    const report = simulateDay(assignRooms(people, rooms), rooms, grid, 500, 1)
    const day = familyTraffic(report, grid, plan)
    const all = day.summary(periods[0])
    const parts = periods.slice(1).map((p) => day.summary(p))
    assert.ok(all.count > 0)
    assert.equal(
      all.count,
      day.hours.reduce((a, b) => a + b, 0),
    )
    assert.equal(
      all.count,
      parts.reduce((n, s) => n + s.count, 0),
    )
    assert.ok(all.ranking.every((r) => r.count <= all.count))
    assert.equal(traffic(day.completed(0)).max, 0)
    assert.equal(day.completed(day.walks.length), all.result)
    const fields = parts.map((s) => traffic(s.result))
    assert.ok(fields.every((f) => f.limit === day.limit))
    const sum = traffic(all.result).field
    for (let i = 0; i < sum.length; i++) {
      if (grid[i] <= 1) assert.equal(sum[i], 0)
      if (Math.abs(sum[i] - fields.reduce((n, f) => n + f.field[i], 0)) > 0.0001)
        assert.fail('inconsistent heat at ' + i)
    }
  })
}
test('no heat for blocked routes, same room or unfinished travel, real departure determines hour', () => {
  const plan = customSource(presets[0]).plan
  const grid = externalGrid(plan)
  const rooms = locations({ plan })
  const base = simulateDay(assignRooms(people, rooms), rooms, grid, 500, 1)
  const trip = base.tracks[0].events.find((e) => e.cells)
  const report = {
    tracks: [
      {
        events: [
          { reason: '通道受阻' },
          { frames: [[0, 0]] },
          { ...trip, end: 864001 },
          { ...trip, t: 35999, start: 36000, end: 36050 },
          { ...trip, t: 37000, start: 37000, end: 37050 },
        ],
      },
    ],
  }
  const day = familyTraffic(report, grid, plan)
  assert.equal(day.hours[0], 0)
  assert.equal(day.hours[1], 2)
  assert.equal(day.summary({ start: 0, end: 1 }).max, 0)
  assert.equal(day.summary({ start: 1, end: 2 }).max, 2)
  assert.equal(traffic(day.completed(1)).max, 1)
  assert.equal(familyTraffic({ tracks: [] }, grid, plan).summary(periods[0]).hotspot, null)
})
