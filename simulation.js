// All geometry is in mm. Shared by the Vue overlays and the server's AI tool.
import { footprint, inspect, rooms, describe } from './layout.js'
import { rect, envelope } from './geometry.js'

export const STEP = 50,
  COLS = 241,
  ROWS = 181
const size = COLS * ROWS
export const widths = [500, 650, 800]
export const places = {
  entry: '入户门',
  master: '主卧',
  child: '儿童房',
  guest: '次卧',
  bath: '卫生间',
  sofa: '沙发',
  table: '餐桌',
  kitchen: '厨房',
  study: '书房',
}
export const scenarios = {
  daily: {
    name: '日常起居',
    trips: [
      ['entry', 'sofa', 6],
      ['master', 'bath', 6],
      ['child', 'bath', 4],
      ['guest', 'table', 4],
      ['sofa', 'table', 8],
      ['table', 'kitchen', 12],
      ['master', 'sofa', 4],
      ['study', 'kitchen', 4],
    ],
  },
  night: {
    name: '夜间如厕',
    trips: [
      ['master', 'bath', 4],
      ['child', 'bath', 2],
      ['guest', 'bath', 2],
    ],
  },
  party: {
    name: '多人聚餐',
    trips: [
      ['entry', 'table', 6],
      ['kitchen', 'table', 18],
      ['table', 'sofa', 10],
      ['sofa', 'bath', 4],
      ['sofa', 'entry', 6],
    ],
  },
  custom: { name: '自选路线', trips: [] },
}
export const modes = { routes: '动线分析', heat: '人流热力图', stress: '压力测试' }
export const colors = ['#5847db', '#008673', '#d85825', '#007bbf', '#ba3683', '#b27408', '#58688c', '#32842f']
export const point = (i) => [(i % COLS) * STEP, Math.floor(i / COLS) * STEP]
const at = (x, y) => y * COLS + x

// Inner wall faces split at the actual openings in house.opencalque. Doors are assumed
// open. A separate sweep collision warning flags doors that might not fully open.
const architecture = [
  [3750, 150, 3850, 4050],
  [6350, 150, 6450, 4050],
  [9150, 150, 9250, 4050],
  [150, 3950, 2850, 4050],
  [3700, 3950, 3950, 4050],
  [4700, 3950, 6550, 4050],
  [7400, 3950, 9350, 4050],
  [10200, 3950, 11850, 4050],
  [3800, 5150, 9000, 5250],
  [9850, 5150, 11850, 5250],
  [8350, 5250, 8450, 8850],
  [5250, 8250, 7650, 8850],
].map((box) => rect(...box))

// Distance to a union of oriented rectangles. Only the first metre matters.
export function buildGrid(items) {
  const grid = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    const [x, y] = point(i)
    grid[i] = Math.max(0, Math.min(x - 150, 11850 - x, y - 150, 8850 - y, 1000))
  }
  for (const poly of [...architecture, ...items.flatMap(footprint)]) {
    const [l, t, r, b] = envelope([poly]),
      [p, q, , s] = poly
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]),
      h = Math.hypot(s[0] - p[0], s[1] - p[1])
    const c = (q[0] - p[0]) / w,
      sn = (q[1] - p[1]) / w
    const x0 = Math.max(0, Math.floor((l - 1000) / STEP)),
      x1 = Math.min(COLS - 1, Math.ceil((r + 1000) / STEP))
    const y0 = Math.max(0, Math.floor((t - 1000) / STEP)),
      y1 = Math.min(ROWS - 1, Math.ceil((b + 1000) / STEP))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x * STEP - p[0],
          dy = y * STEP - p[1],
          u = c * dx + sn * dy,
          v = -sn * dx + c * dy
        const du = Math.max(0, -u, u - w),
          dv = Math.max(0, -v, v - h),
          i = at(x, y)
        grid[i] = Math.min(grid[i], Math.sqrt(du * du + dv * dv))
      }
  }
  return grid
}

const directions = [1, -1, COLS, -COLS, COLS + 1, COLS - 1, 1 - COLS, -1 - COLS]
function allowed(grid, i, dir, radius) {
  if (grid[i + dir] < radius) return false
  if (Math.abs(dir) === 1 || Math.abs(dir) === COLS) return true
  const y = Math.sign(dir) * COLS
  return grid[i + y] >= radius && grid[i + dir - y] >= radius
}

// Binary min-heap for A*. Each edge cost includes a small preference for open space.
// Distances in the report use only physical length, never the search penalty.
function push(heap, node) {
  let i = heap.length
  while (i) {
    const parent = (i - 1) >> 1
    if (heap[parent].f <= node.f) break
    heap[i] = heap[parent]
    i = parent
  }
  heap[i] = node
}
function pop(heap) {
  const head = heap[0],
    last = heap.pop()
  if (heap.length) {
    let i = 0
    while (i * 2 + 1 < heap.length) {
      let child = i * 2 + 1
      if (child + 1 < heap.length && heap[child + 1].f < heap[child].f) child++
      if (heap[child].f >= last.f) break
      heap[i] = heap[child]
      i = child
    }
    heap[i] = last
  }
  return head.i
}
export function findPath(grid, start, end, width) {
  const radius = width / 2
  if (start < 0 || end < 0 || grid[start] < radius || grid[end] < radius) return []
  const queue = [],
    cost = new Float64Array(size).fill(Infinity),
    prev = new Int32Array(size).fill(-1),
    seen = new Uint8Array(size)
  const [tx, ty] = point(end)
  cost[start] = 0
  push(queue, { i: start, f: 0 })
  while (queue.length) {
    const i = pop(queue)
    if (seen[i]) continue
    if (i === end) {
      const path = []
      for (let n = i; n !== -1; n = prev[n]) path.push(n)
      return path.reverse()
    }
    seen[i] = 1
    for (const dir of directions) {
      const j = i + dir
      if (seen[j] || !allowed(grid, i, dir, radius)) continue
      const distance = Math.abs(dir) === 1 || Math.abs(dir) === COLS ? STEP : STEP * Math.SQRT2
      const g = cost[i] + distance * (1 + 0.65 * Math.max(0, 1 - (grid[j] - radius) / 300) ** 2)
      if (g >= cost[j]) continue
      cost[j] = g
      prev[j] = i
      const [x, y] = point(j)
      push(queue, { i: j, f: g + Math.hypot(x - tx, y - ty) })
    }
  }
  return []
}

// Preferred standing positions relative to each object's centre, rotated with it.
const stops = {
  master: ['bed', 0, 1450],
  child: ['single', 0, 1400],
  guest: ['smallBed', 0, 1450],
  bath: ['toilet', 0, 800],
  sofa: ['sofa', 300, 550],
  table: ['dining', -1350, 0],
  study: ['largeDesk', 700, 850],
}
function anchor(items, key) {
  if (key === 'entry') return [11400, 4600, '走廊']
  if (key === 'kitchen') return [6650, 7800, '客餐厅']
  const [kind, u, v] = stops[key]
  let obj = items.find((i) => i.key === kind)
  if (!obj && key === 'sofa') obj = items.find((i) => i.key === 'couch')
  if (!obj) return null
  const a = (obj.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const dy = obj.key === 'couch' ? 875 : v
  return [obj.x + c * u - s * dy, obj.y + s * u + c * dy, describe(obj).room]
}
function stand(grid, position, width) {
  if (!position) return -1
  const [x, y, room] = position,
    zone = rooms.find(([name]) => name === room)
  let best = -1,
    dist = 651
  for (let v = Math.max(1, Math.ceil((y - 650) / STEP)); v <= Math.min(ROWS - 2, (y + 650) / STEP); v++)
    for (let u = Math.max(1, Math.ceil((x - 650) / STEP)); u <= Math.min(COLS - 2, (x + 650) / STEP); u++) {
      const i = at(u, v),
        px = u * STEP,
        py = v * STEP
      if (grid[i] < width / 2) continue
      if (zone && (px < zone[1] || py < zone[2] || px > zone[3] || py > zone[4])) continue
      const d = Math.hypot(x - px, y - py)
      if (d < dist) {
        best = i
        dist = d
      }
    }
  return best
}

function areaAt([x, y]) {
  return rooms.find(([, l, t, r, b]) => x >= l && x <= r && y >= t && y <= b)?.[0] || '走廊'
}

// Mark a low-clearance sample on the 50 cm reference path. It is a clue,
// not proof that widening a single point will reconnect the route.
function pinch(route, grid, width) {
  if (!route.cells.length) return null
  const i = route.cells.reduce((a, b) => (grid[a] < grid[b] ? a : b))
  if (grid[i] >= width / 2) return null
  const [x, y] = point(i)
  const nearDoor = Math.abs(y - 4000) <= 125
  const doors = [
    [2850, 3700, '主卧门'],
    [3950, 4700, '卫生间门'],
    [6550, 7400, '儿童房门'],
    [9350, 10200, '次卧门'],
  ]
  const door = nearDoor ? doors.find(([a, b]) => x >= a && x <= b) : null
  const area = door?.[2] || (Math.abs(y - 5200) <= 125 && x >= 9000 && x <= 9850 ? '书房门' : areaAt([x, y]))
  return { area, x, y }
}

export function options(input = {}) {
  const { scene = 'daily', width = 500, from = 'master', to = 'bath', view = 'routes' } = input
  if (
    ![scene, view, from, to].every((v) => typeof v === 'string') ||
    !Object.hasOwn(scenarios, scene) ||
    !widths.includes(width) ||
    !Object.hasOwn(modes, view)
  )
    throw Error('请选择有效场景、宽度和视图')
  if (!Object.hasOwn(places, from) || !Object.hasOwn(places, to) || from === to)
    throw Error('请选择不同的起点和终点')
  const count = scene === 'custom' ? 1 : scenarios[scene].trips.length
  const frequencies = input.frequencies ?? null
  if (
    frequencies !== null &&
    (!Array.isArray(frequencies) ||
      frequencies.length !== count ||
      !frequencies.every((n) => Number.isInteger(n) && n >= 1 && n <= 99))
  )
    throw Error('每条路线的通行次数须为1到99之间的整数')
  return { scene, width, from, to, view, frequencies }
}
export function simulate(items, input = {}, grid = buildGrid(items)) {
  const config = options(input)
  const { scene, width, from, to } = config
  const trips = (scene === 'custom' ? [[from, to, 1]] : scenarios[scene].trips).map(([a, b, n], i) => [
    a,
    b,
    config.frequencies?.[i] ?? n,
  ])
  const anchors = Object.fromEntries(Object.keys(places).map((k) => [k, anchor(items, k)]))
  const profiles = widths.map((w) => {
    const stops = Object.fromEntries(Object.entries(anchors).map(([k, a]) => [k, stand(grid, a, w)]))
    const routes = trips.map(([a, b, count], index) => {
      const start = stops[a],
        end = stops[b]
      const cells = findPath(grid, start, end, w)
      const name = places[a] + ' → ' + places[b]
      const missing = [a, b].find((k) => !anchors[k]),
        invalid = [a, b].find((k) => stops[k] < 0)
      const reason = missing
        ? places[missing] + '缺少设施'
        : invalid
          ? places[invalid] + '附近无落脚点'
          : !cells.length
            ? '通道受阻'
            : ''
      const points = cells.map(point)
      let mm = 0
      for (let i = 1; i < points.length; i++)
        mm += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
      return {
        name,
        count,
        color: colors[index],
        cells,
        points,
        reason,
        meters: reason ? null : Math.round(mm / 10) / 100,
        ends: [start, end].filter((i) => i >= 0).map(point),
      }
    })
    return { width: w, routes, passed: routes.filter((r) => !r.reason).length }
  })
  for (const profile of profiles) {
    profile.routes.forEach((route, i) => {
      if (route.reason) route.pinch = pinch(profiles[0].routes[i], grid, profile.width)
    })
  }
  const active = profiles.find((p) => p.width === width)
  const tripsOk = active.routes.reduce((n, r) => n + (r.reason ? 0 : r.count), 0)
  const meters = active.routes.reduce((n, r) => n + (r.meters || 0) * r.count, 0)
  return {
    ...config,
    ...active,
    profiles,
    grid,
    tripsOk,
    total: trips.reduce((n, t) => n + t[2], 0),
    meters: Math.round(meters * 10) / 10,
    issues: inspect(items).map((i) => i.message),
  }
}

// Each trip contributes at most its frequency per cell, with a soft lateral falloff.
// Never propagate through a wall or object. Radius 500 mm, orthogonal flood on free cells.
export function traffic({ grid, routes }) {
  const field = new Float32Array(size)
  let max = 0,
    peak = -1
  for (const route of routes) {
    if (route.reason) continue
    const steps = new Int16Array(size).fill(-1),
      queue = route.cells.slice()
    for (const i of queue) steps[i] = 0
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k]
      field[i] += route.count * Math.exp(-(steps[i] ** 2) / 22)
      if (field[i] > max) {
        max = field[i]
        peak = i
      }
      if (steps[i] === 10) continue
      for (let dir = 0; dir < 4; dir++) {
        const j = i + directions[dir]
        if (grid[j] <= 1 || steps[j] >= 0) continue
        steps[j] = steps[i] + 1
        queue.push(j)
      }
    }
  }
  const [x, y] = peak < 0 ? [0, 0] : point(peak)
  const area = areaAt([x, y])
  return { field, max, peak: peak < 0 ? null : { area, x, y } }
}

export function reachable(grid, width) {
  const seen = new Uint8Array(size),
    start = stand(grid, anchor([], 'entry'), width)
  if (start < 0) return seen
  const queue = [start]
  seen[start] = 1
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]
    for (const d of directions) {
      if (seen[i + d] || !allowed(grid, i, d, width / 2)) continue
      seen[i + d] = 1
      queue.push(i + d)
    }
  }
  return seen
}

export function summary(result) {
  const { scene, width, passed, routes, tripsOk, total, meters, issues, profiles } = result
  return {
    scene: scenarios[scene].name,
    width,
    passed,
    tripsOk,
    total,
    meters,
    issues,
    routes: routes.map(({ name, count, meters, reason, pinch }) => ({
      name,
      count,
      meters,
      reason,
      pinch: pinch ?? null,
    })),
    pressure: profiles.map((p) => ({
      width: p.width,
      passed: p.passed,
      blocked: p.routes.filter((r) => r.reason).map((r) => r.name),
    })),
    hotspot: traffic(result).peak,
    assumptions:
      'pinch 是50厘米参考动线上的疑似窄点，不是已确认的唯一原因。50mm栅格，门按开启处理，开门冲突单独提示。频次为场景假设，热度为通过频率估计。总里程只统计可达行程。宽度为圆形通行体直径，非安全认证。',
  }
}
