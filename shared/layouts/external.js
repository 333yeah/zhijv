import { envelope, overlap, transform } from './geometry.js'
import { findPath, gridForPlan, STEP } from '../simulation/simulation.js'

export function externalGrid(plan) {
  return gridForPlan(plan.width, plan.height, [...plan.walls, ...plan.furniture.flatMap((f) => f.parts)])
}

export function analyzePath(grid, from, to, width) {
  if (!from || !to) return { reason: '请在图中选取起点与终点' }
  const cell = ([x, y]) => Math.round(y / STEP) * grid.cols + Math.round(x / STEP)
  const a = cell(from),
    b = cell(to)
  if (a === b) return { reason: '请选择两个不同位置' }
  if (grid[a] < width / 2 || grid[b] < width / 2) return { reason: '端点净空不足，请重新点选' }
  const cells = findPath(grid, a, b, width)
  if (!cells.length) return { reason: '通道受阻' }
  const points = cells.map((i) => [(i % grid.cols) * STEP, Math.floor(i / grid.cols) * STEP])
  let mm = 0
  for (let i = 1; i < points.length; i++)
    mm += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return { cells, points, meters: Math.round(mm / 10) / 100 }
}

export function moveInPlan(plan, id, x, y) {
  const item = plan.furniture.find((f) => f.id === id)
  if (!item || item.fixed) throw Error('无法移动固定设施')
  const [l, t, r, b] = envelope(item.parts)
  const dx = Math.round(x - (l + r) / 2),
    dy = Math.round(y - (t + b) / 2)
  const parts = transform(item.parts, { x: dx, y: dy, angle: 0 })
  const bounds = envelope(parts)
  if (
    ![x, y].every(Number.isFinite) ||
    bounds[0] < 0 ||
    bounds[1] < 0 ||
    bounds[2] > plan.width ||
    bounds[3] > plan.height ||
    overlap(parts, plan.walls) ||
    plan.doors.some((d) => overlap(parts, [d.zone])) ||
    plan.furniture.some((f) => f.id !== id && overlap(parts, f.parts))
  )
    throw Error('位置与墙、门洞或家具冲突，请另选位置')
  return {
    ...plan,
    furniture: plan.furniture.map((f) =>
      f.id !== id ? f : { ...f, parts, dx: (f.dx || 0) + dx, dy: (f.dy || 0) + dy },
    ),
  }
}
