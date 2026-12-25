// All geometry is in mm. Shared by the Vue overlays and the server's AI tool.
import { crowd } from './crowd.js'
import { footprint, inspect, rooms, describe, objects } from '../layouts/layout.js'
import { envelope } from '../layouts/geometry.js'

import {
  structure,
  doorStates,
  doorSpecs,
  defaults,
  usageZones,
  gates,
  bottleneck,
  blockedDoor,
} from './spatial.js'
export const STEP = 25,
  COLS = 12000 / STEP + 1,
  ROWS = 9000 / STEP + 1
export const HEAT_LIMIT = 50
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
export const modes = {
  routes: '动线分析',
  heat: '人流热力图',
  stress: '压力测试',
  quality: '空间质量',
  crowd: '多人避让',
}
export const routeColors = ['#345ee8', '#138ca5', '#1384c8', '#4c70da', '#346cd3', '#167dab', '#5264bd', '#117f98']
export const colors = ['#5847db', '#008673', '#d85825', '#007bbf', '#ba3683', '#b27408', '#58688c', '#32842f']
export const point = (i) => [(i % COLS) * STEP, Math.floor(i / COLS) * STEP]
const at = (x, y) => y * COLS + x

// Distance to a union of oriented rectangles. Only the first metre matters.
const doorKey = (doors) => doors.map((d) => d.angle).join('/')
export function buildGrid(items, doors = doorStates(items)) {
  const grid = gridForPlan(
    12000,
    9000,
    [...[...structure, ...doors].flatMap((o) => o.parts), ...items.flatMap(footprint)],
    150,
  )
  grid.doorKey = doorKey(doors)
  return grid
}

export function gridForPlan(width, height, parts, inset = 0) {
  const cols = Math.ceil(width / STEP) + 1,
    rows = Math.ceil(height / STEP) + 1
  if (cols * rows > 800000) throw Error('图纸超出网格范围')
  const grid = new Float64Array(cols * rows)
  grid.cols = cols
  for (let i = 0; i < grid.length; i++) {
    const x = (i % cols) * STEP,
      y = Math.floor(i / cols) * STEP
    grid[i] = Math.max(0, Math.min(x - inset, width - inset - x, y - inset, height - inset - y, 1000))
  }
  for (const poly of parts) {
    const [l, t, r, b] = envelope([poly]),
      [p, q, , s] = poly
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]),
      h = Math.hypot(s[0] - p[0], s[1] - p[1])
    const c = (q[0] - p[0]) / w,
      sn = (q[1] - p[1]) / w
    const x0 = Math.max(0, Math.floor((l - 1000) / STEP)),
      x1 = Math.min(cols - 1, Math.ceil((r + 1000) / STEP))
    const y0 = Math.max(0, Math.floor((t - 1000) / STEP)),
      y1 = Math.min(rows - 1, Math.ceil((b + 1000) / STEP))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x * STEP - p[0],
          dy = y * STEP - p[1],
          u = c * dx + sn * dy,
          v = -sn * dx + c * dy
        const du = Math.max(0, -u, u - w),
          dv = Math.max(0, -v, v - h),
          i = y * cols + x
        grid[i] = Math.min(grid[i], Math.sqrt(du * du + dv * dv))
      }
  }
  return grid
}

const neighbors = (n) => [1, -1, n, -n, n + 1, n - 1, 1 - n, -1 - n]
const directions = neighbors(COLS)
function allowed(grid, i, dir, radius) {
  if (grid[i + dir] < radius) return false
  const cols = grid.cols ?? COLS
  if (Math.abs(dir) === 1 || Math.abs(dir) === cols) return true
  const y = Math.sign(dir) * cols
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
  const size = grid.length,
    cols = grid.cols ?? COLS
  const dirs = cols === COLS ? directions : neighbors(cols)
  const xy = (i) => [(i % cols) * STEP, Math.floor(i / cols) * STEP]
  const radius = width / 2
  if (start < 0 || end < 0 || start >= size || end >= size || grid[start] < radius || grid[end] < radius)
    return []
  const queue = [],
    cost = new Float64Array(size).fill(Infinity),
    prev = new Int32Array(size).fill(-1),
    seen = new Uint8Array(size)
  const [tx, ty] = xy(end)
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
    for (const dir of dirs) {
      const j = i + dir
      if (seen[j] || !allowed(grid, i, dir, radius)) continue
      const distance = Math.abs(dir) === 1 || Math.abs(dir) === cols ? STEP : STEP * Math.SQRT2
      const g = cost[i] + distance * (1 + 0.65 * Math.max(0, 1 - (grid[j] - radius) / 300) ** 2)
      if (g >= cost[j]) continue
      cost[j] = g
      prev[j] = i
      const [x, y] = xy(j)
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
const validPlace = (k) => Object.hasOwn(places, k) || /^item:(?:n_[a-zA-Z0-9_-]{1,64}|j_[0-9a-f]{8})$/.test(k)
export function placeName(items, key) {
  if (Object.hasOwn(places, key)) return places[key]
  const item = items.find((i) => 'item:' + i.id === key)
  return (item ? objects[item.key][0] : '已移除的家具') + ' · ' + key.slice(-4)
}
export function anchor(items, key) {
  if (key === 'entry') return [11400, 4600, '走廊']
  if (key === 'kitchen') return [6650, 7800, '客餐厅']
  const explicit = key.startsWith('item:')
  let obj = explicit ? items.find((i) => 'item:' + i.id === key) : items.find((i) => i.key === stops[key][0])
  if (!obj && key === 'sofa') obj = items.find((i) => i.key === 'couch')
  if (!obj) return null
  const [, u, v] = Object.values(stops).find(([kind]) => kind === obj.key) || [
    obj.key,
    0,
    objects[obj.key][3] / 2 + 425,
  ]
  const a = (obj.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const dy = obj.key === 'couch' ? 875 : v
  return [obj.x + c * u - s * dy, obj.y + s * u + c * dy, describe(obj).room]
}
export function stand(grid, position, width) {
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

export function areaAt([x, y]) {
  return rooms.find(([, l, t, r, b]) => x >= l && x <= r && y >= t && y <= b)?.[0] || '走廊'
}

export function options(input = {}) {
  const { scene = 'daily', width = 500, from = 'master', to = 'bath', view = 'routes' } = input
  if (
    ![scene, view, from, to].every((v) => typeof v === 'string') ||
    !Object.hasOwn(scenarios, scene) ||
    !Number.isInteger(width) ||
    width < 500 ||
    width > 1200 ||
    !Object.hasOwn(modes, view)
  )
    throw Error('请选择有效场景、宽度和视图')
  if (!validPlace(from) || !validPlace(to) || from === to) throw Error('请选择不同的起点和终点')
  const count = scene === 'custom' ? 1 : scenarios[scene].trips.length
  const priority = input.priority ?? null,
    maxDetour = input.maxDetour ?? 0
  const people = input.people ?? 4,
    interval = input.interval ?? 0
  if (priority !== null && (!Number.isInteger(priority) || priority < 0 || priority >= count))
    throw Error('重点路线无效')
  if (!Number.isInteger(maxDetour) || maxDetour < 0 || maxDetour > 50) throw Error('绕行上限须为 0–50%')
  if (
    !Number.isInteger(people) ||
    people < 2 ||
    people > 8 ||
    !Number.isInteger(interval) ||
    interval < 0 ||
    interval > 60
  )
    throw Error('请设置 2–8 人，出发间隔为 0–60 秒')
  const frequencies = input.frequencies ?? null
  if (
    frequencies !== null &&
    (!Array.isArray(frequencies) ||
      frequencies.length !== count ||
      !frequencies.every((n) => Number.isInteger(n) && n >= 1 && n <= 99))
  )
    throw Error('每条路线的通行次数须为1到99之间的整数')
  const heatMode = input.heatMode ?? 'relative'
  if (!['absolute', 'relative'].includes(heatMode)) throw Error('热力图模式无效')
  function bounded(source, keys, min, max) {
    if (source === undefined) return {}
    if (
      !source ||
      Array.isArray(source) ||
      typeof source !== 'object' ||
      Object.entries(source).some(([k, v]) => !keys.includes(k) || !Number.isInteger(v) || v < min || v > max)
    )
      throw Error('模拟参数超出范围')
    return { ...source }
  }
  const doorAngles = bounded(
    input.doorAngles,
    doorSpecs.map((d) => d[0]),
    0,
    90,
  )
  const rules = { ...defaults, ...bounded(input.rules, Object.keys(defaults), 100, 2000) }
  const speed = input.speed ?? 1,
    heatLimit = input.heatLimit ?? HEAT_LIMIT
  if (
    !Number.isFinite(speed) ||
    speed < 0.3 ||
    speed > 2.5 ||
    !Number.isInteger(heatLimit) ||
    heatLimit < 1 ||
    heatLimit > 500
  )
    throw Error('行走速度或热度上限超出范围')
  return {
    scene,
    width,
    from,
    to,
    view,
    priority,
    maxDetour,
    people,
    interval,
    frequencies,
    heatMode,
    doorAngles,
    rules,
    speed,
    heatLimit,
  }
}
// Each grid is immutable for its lifetime. Switching display mode, width or
// frequency can reuse every previously solved route on that same grid.
const pathCache = new WeakMap()
function cachedPath(grid, start, end, width) {
  if (!pathCache.has(grid)) pathCache.set(grid, new Map())
  const cache = pathCache.get(grid),
    key = [start, end, width].join('/')
  if (!cache.has(key)) cache.set(key, findPath(grid, start, end, width))
  return cache.get(key)
}
// Cross-check the same grid and A* solver without repeating the cost of
// door geometry, quality scoring and bottleneck diagnostics for each scene.
export function solveRoutes(items, { scene, width, from, to, frequencies }, grid) {
  const trips = (scene === 'custom' ? [[from, to, 1]] : scenarios[scene].trips).map(([a, b, n], i) => [
    a,
    b,
    frequencies?.[i] ?? n,
  ])
  const anchors = Object.fromEntries(
    [...new Set(trips.flatMap(([a, b]) => [a, b]))].map((k) => [k, anchor(items, k)]),
  )
  const profiles = [...new Set([...widths, width])]
    .sort((a, b) => a - b)
    .map((w) => {
      const stops = Object.fromEntries(Object.entries(anchors).map(([k, a]) => [k, stand(grid, a, w)]))
      const routes = trips.map(([a, b, count], index) => {
        const start = stops[a],
          end = stops[b]
        const cells = cachedPath(grid, start, end, w)
        const name = placeName(items, a) + ' → ' + placeName(items, b)
        const missing = [a, b].find((k) => !anchors[k]),
          invalid = [a, b].find((k) => stops[k] < 0)
        const reason = missing
          ? placeName(items, missing) + '缺少设施'
          : invalid
            ? placeName(items, invalid) + '附近无落脚点'
            : !cells.length
              ? '通道受阻'
              : ''
        const points = cells.map(point)
        let mm = 0
        for (let i = 1; i < points.length; i++)
          mm += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
        return {
          id: a + '/' + b,
          name,
          count,
          color: routeColors[index],
          cells,
          points,
          reason,
          meters: reason ? null : Math.round(mm / 10) / 100,
          ends: [start, end].filter((i) => i >= 0).map(point),
        }
      })
      return { width: w, routes, passed: routes.filter((r) => !r.reason).length }
    })
  return { anchors, trips, profiles }
}

export function simulate(items, input = {}, grid) {
  const config = options(input)
  const { width } = config
  const doors = doorStates(items, config.doorAngles)
  if (!grid || grid.doorKey !== doorKey(doors)) grid = buildGrid(items, doors)
  const zones = usageZones(items, doors, config.rules)
  const candidates = gates(items, doors)
  const { anchors, trips, profiles } = solveRoutes(items, config, grid)
  for (const profile of profiles) {
    profile.routes.forEach((route, i) => {
      const [a, b] = trips[i]
      const blocked = route.reason && blockedDoor([anchors[a], anchors[b]], doors, profile.width)
      let points = route.points.length ? route.points : profiles[0].routes[i].points
      if (!points.length && !blocked && anchors[a] && anchors[b]) {
        points = cachedPath(grid, stand(grid, anchors[a], 100), stand(grid, anchors[b], 100), 100).map(point)
      }
      route.gap = blocked || bottleneck(points, candidates, profile.width, STEP)
      if (route.reason && route.gap?.deficit) route.pinch = route.gap
    })
  }
  const active = profiles.find((p) => p.width === width)
  const tripsOk = active.routes.reduce((n, r) => n + (r.reason ? 0 : r.count), 0)
  const meters = active.routes.reduce((n, r) => n + (r.meters || 0) * r.count, 0)
  const result = {
    ...config,
    doors,
    zones,
    ...active,
    profiles,
    grid,
    tripsOk,
    total: trips.reduce((n, t) => n + t[2], 0),
    meters: Math.round(meters * 10) / 10,
    seconds: Math.round(meters / config.speed),
    issues: inspect(items).map((i) => i.message),
  }
  result.quality = quality(result)
  return result
}

function quality(result) {
  const { grid, width, routes, tripsOk, total, zones, issues, doors } = result
  const access = reachable(grid, width)
  let free = 0,
    connected = 0
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] >= 250) free++
    connected += access[i]
  }
  let efficiency = 0,
    reserve = 0
  for (const route of routes) {
    if (route.reason) continue
    const [[x, y], [u, v]] = route.ends
    efficiency +=
      route.count * (route.meters ? Math.min(1, Math.hypot(u - x, v - y) / (route.meters * 1000)) : 1)
    reserve += route.count * Math.min(1, (route.gap?.mm ?? width + 200) / (width + 200))
  }
  const warnings = zones.filter((z) => z.hits.length).length
  const factors = [
    ['行程可达', 30, tripsOk / total, '按通行次数加权'],
    [
      '通行余量',
      25,
      (reserve / total) * Math.max(0, 1 - 0.2 * issues.length),
      '以额外 20 cm 为目标，每处碰撞扣本项得分的 20%',
    ],
    ['步行效率', 20, efficiency / total, '直线距离占步行距离的比例，受阻行程计零'],
    ['家具使用', 15, zones.length ? 1 - warnings / zones.length : 0, '未被占用的操作区占比'],
    ['空间利用', 10, free ? connected / free : 0, '入口可达面积占 50 cm 可站立面积的比例'],
  ].map(([label, max, value, detail]) => ({ label, max, points: Math.round(value * max * 10) / 10, detail }))
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0))
  return {
    score,
    factors,
    warnings,
    blocked: total - tripsOk,
    limitedDoors: doors.filter((d) => d.obstacle).length,
  }
}

// Each trip contributes at most its frequency per cell, with a soft lateral falloff.
// Never propagate through a wall or object. Radius 500 mm, orthogonal flood on free cells.
// All routes start together. The final tenth lets heat diffuse at the endpoints.
export const HEAT_TRAVEL = 0.9
const heatCache = new WeakMap()
export function traffic(result) {
  if (heatCache.has(result)) return heatCache.get(result)
  const heat = buildTraffic(result)
  heatCache.set(result, heat)
  return heat
}

// Track the source path cell of each contribution only for animated playback.
export function buildTraffic(result, visit) {
  const { grid, routes } = result
  const size = grid.length, cols = grid.cols ?? COLS
  const directions = neighbors(cols)
  const field = new Float32Array(size)
  let max = 0,
    peak = -1
  for (const route of routes) {
    if (route.reason) continue
    const steps = new Int16Array(size).fill(-1),
      queue = route.cells.slice()
    const origin = visit && new Uint32Array(size)
    for (let k = 0; k < queue.length; k++) {
      steps[queue[k]] = 0
      if (origin) origin[queue[k]] = k
    }
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k]
      const weight = route.count * Math.exp(-(((steps[i] * STEP) / 50) ** 2) / 22)
      field[i] += weight
      if (visit) {
        const along = origin[i] / Math.max(1, route.cells.length - 1)
        const progress = along * HEAT_TRAVEL + (steps[i] * STEP / 500) * (1 - HEAT_TRAVEL)
        visit(i, weight, progress)
      }
      if (field[i] > max) {
        max = field[i]
        peak = i
      }
      if (steps[i] * STEP >= 500) continue
      for (let dir = 0; dir < 4; dir++) {
        const j = i + directions[dir]
        if (grid[j] <= 1 || steps[j] >= 0) continue
        steps[j] = steps[i] + 1
        if (origin) origin[j] = origin[i]
        queue.push(j)
      }
    }
  }
  const [x, y] = peak < 0 ? [0, 0] : [(peak % cols) * STEP, Math.floor(peak / cols) * STEP]
  const area = result.floor ? '户型内' : areaAt([x, y])
  return {
    field,
    max,
    peak: peak < 0 ? null : { area, x, y },
    limit: result.heatMode === 'absolute' ? result.heatLimit : max,
  }
}

export function reachable(grid, width, visit, start = stand(grid, anchor([], 'entry'), width)) {
  const seen = new Uint8Array(grid.length)
  const directions = neighbors(grid.cols ?? COLS)
  if (start < 0 || start >= grid.length || grid[start] < width / 2) return seen
  const queue = [start]
  seen[start] = 1
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]
    visit?.(i, k)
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
  const heat = traffic(result)
  return {
    scene: scenarios[scene].name,
    ...(result.view === 'crowd'
      ? {
          crowd: {
            people: crowd(result).walkers.length,
            interval: result.interval,
            wait: crowd(result).wait,
            seconds: crowd(result).seconds,
            delayed: crowd(result).delayed,
          },
        }
      : {}),
    speed: result.speed,
    seconds: result.seconds,
    heatLimit: result.heatLimit,
    width,
    passed,
    tripsOk,
    total,
    meters,
    issues,
    routes: routes.map(({ id, name, count, meters, reason, pinch, gap }) => ({
      id,
      name,
      count,
      meters,
      reason,
      gap: gap ? { pair: gap.pair, mm: gap.mm, deficit: gap.deficit, hint: gap.hint } : null,
    })),
    pressure: profiles.map((p) => ({
      width: p.width,
      passed: p.passed,
      blocked: p.routes.filter((r) => r.reason).map((r) => r.name),
    })),
    hotspot: heat.peak,
    peakCount: Math.round(heat.max * 10) / 10,
    quality: result.quality,
    doors: result.doors.map(({ name, angle, requested, mm, obstacle }) => ({
      name,
      angle,
      requested,
      mm,
      obstacle,
    })),
    usage: result.zones.filter((z) => z.hits.length).map(({ poly, ...z }) => z),
    assumptions:
      '25mm网格，门按受阻后实际模拟角度。gap为路径或参考路线附近两边界净距毫米，不能保证移动后可达。热度为频次估计。仅统计可达里程。评分与使用区为经验参考。',
  }
}
