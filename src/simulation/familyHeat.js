import { rooms } from '../../shared/layouts/layout.js'
import { STEP, areaAt, traffic } from '../../shared/simulation/simulation.js'
import { roomBounds } from '../layouts/furnish.js'

export const periods = [
  { label: '全天', start: 0, end: 24 },
  { label: '早晨', start: 6, end: 9 },
  { label: '白天', start: 9, end: 17 },
  { label: '傍晚', start: 17, end: 22 },
  { label: '夜间', start: 22, end: 6 },
]

export function inPeriod(hour, { start, end }) {
  return start < end ? hour >= start && hour < end : hour >= start || hour < end
}

// Imported drawings have room labels rather than closed polygons. Stop at
// partition and door lines, and break ties in open spaces by the nearest label.
export function areas(plan) {
  if (!plan) return { names: [...rooms.map((r) => r[0]), '走廊'], locate: areaAt }
  const zones = plan.rooms.map((r) => ({ ...r, bounds: roomBounds(plan, r) }))
  function locate([x, y]) {
    let distance = Infinity,
      name = '其他通道'
    for (const zone of zones) {
      const [l, t, r, b] = zone.bounds
      if (x < l || x > r || y < t || y > b) continue
      const d = (x - zone.x) ** 2 + (y - zone.y) ** 2
      if (d < distance) {
        distance = d
        name = zone.name
      }
    }
    return name
  }
  return { names: zones.map((r) => r.name), locate }
}

function raster(grid, journeys, limit) {
  // simulateDay shares path cells for repeated journeys. Merge them before
  // spreading the heat, so waits and repeated frames add no extra traffic.
  const counts = new Map()
  for (const { cells } of journeys) counts.set(cells, (counts.get(cells) || 0) + 1)
  return {
    grid,
    view: 'heat',
    routes: Array.from(counts, ([cells, count]) => ({ cells, count })),
    heatMode: limit ? 'absolute' : 'relative',
    heatLimit: limit,
    family: true,
  }
}

export function familyTraffic(report, grid, plan) {
  const { names, locate } = areas(plan)
  const hours = Array(24).fill(0)
  const walks = []
  const zones = new Map()
  for (const track of report.tracks)
    for (const e of track.events) {
      if (!e.cells?.length || e.end > 864000) continue
      const hour = Math.floor(e.start / 36000)
      if (!zones.has(e.cells)) {
        const visited = new Set()
        for (const i of e.cells)
          visited.add(locate([(i % grid.cols) * STEP, Math.floor(i / grid.cols) * STEP]))
        zones.set(e.cells, visited)
      }
      hours[hour]++
      walks.push({ hour, cells: e.cells, end: e.end })
    }
  walks.sort((a, b) => a.end - b.end)
  const daily = raster(grid, walks)
  const limit = traffic(daily).max
  const map = (rows) => (rows.length === walks.length ? daily : raster(grid, rows, limit))
  function summary(period) {
    const rows = walks.filter((w) => inPeriod(w.hour, period))
    const result = map(rows)
    const counts = new Map(names.map((name) => [name, 0]))
    for (const w of rows) for (const name of zones.get(w.cells)) counts.set(name, (counts.get(name) || 0) + 1)
    const ranking = Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
    const { peak, max } = traffic(result)
    return { result, count: rows.length, ranking, hotspot: peak && locate([peak.x, peak.y]), max }
  }
  return { hours, limit, walks, summary, completed: (n) => map(walks.slice(0, n)) }
}
