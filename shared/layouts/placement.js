// Both adapters use world-space centres in mm. Only the sample uses non-rectangular catalog footprints.
import { adjacent, bounds, catalog, change, rooms } from './layout.js'
import { roomBounds } from '../planning/decision.js'
import { envelope } from './geometry.js'
import { placeRectangle } from './customPlan.js'
import { floorMove } from '../simulation/floorSimulation.js'
import { entities } from '../planning/spatialMemory.js'

export function getItem(plan, id) {
  const item = entities(plan).find((i) => i.id === id)
  if (!item) throw Error('找不到指定家具，请核对对象。')
  return item
}
function roomBox(plan, room) {
  const sample = Array.isArray(plan)
  const list = sample ? rooms : plan.rooms
  const r = list[room]
  if (
    !Number.isInteger(room) ||
    !r ||
    /卫生间|厕所|洗手间|过道|走廊|浴室|bathroom|corridor|toilet/i.test(sample ? r[0] : r.name)
  )
    throw Error('请选择可摆放家具的房间。')
  return sample ? r.slice(1) : roomBounds(plan, r)
}
function contains(box, shape) {
  return shape[0] >= box[0] && shape[1] >= box[1] && shape[2] <= box[2] && shape[3] <= box[3]
}
const shape = (item) => (item.parts ? envelope(item.parts) : bounds(item))

export function editPlan(plan, action, custom = false) {
  const sample = Array.isArray(plan)
  if (sample) {
    const { next, log } = change(plan, [action])
    return { plan: next, item: log[0] }
  }
  const { op, id, x, y, dx, dy, key, angle = 0 } = action
  const item = op === 'add' ? null : getItem(plan, id)
  if (item?.fixed) throw Error('固定设施不能调整。')
  if (!custom && op !== 'move') throw Error('原生 OpenCalque 户型仅支持平移现有家具。')
  let next
  if (op === 'move')
    next = floorMove(
      plan,
      id,
      x == null ? dx : Math.round(x - item.x),
      y == null ? dy : Math.round(y - item.y),
    )
  else if (op === 'remove') next = { ...plan, furniture: plan.furniture.filter((i) => i.id !== id) }
  else if (op === 'rotate' || op === 'add') {
    if (!Number.isInteger(angle) || angle % 90 !== 0) throw Error('自定义家具仅支持 90 度的整数倍旋转。')
    const [l, t, r, b] = item ? shape(item) : [0, 0, catalog[key][2], catalog[key][3]]
    const swap = angle % 180 !== 0
    next = placeRectangle(plan, {
      id,
      name: item?.name || catalog[key][0],
      x: item?.x ?? x,
      y: item?.y ?? y,
      width: swap ? b - t : r - l,
      depth: swap ? r - l : b - t,
      angle: ((((item?.angle || 0) + angle) % 360) + 360) % 360,
    })
  } else throw Error('不支持该家具操作。')
  return { plan: next, item: op === 'remove' ? item : getItem(next, id || next.furniture.at(-1).id) }
}

function relative(plan, anchor, object, side, gap) {
  if (Array.isArray(plan)) return adjacent(object, anchor, side, gap)
  if (side === 'front') side = ['below', 'left', 'above', 'right'][Math.round((anchor.angle || 0) / 90) % 4]
  const [l, t, r, b] = shape(anchor)
  const [w, h] = size(object)
  const point = {
    left: [l - gap - w / 2, anchor.y],
    right: [r + gap + w / 2, anchor.y],
    above: [anchor.x, t - gap - h / 2],
    below: [anchor.x, b + gap + h / 2],
  }[side]
  if (!point) throw Error('请指定相对方向。')
  return { x: Math.round(point[0]), y: Math.round(point[1]) }
}
function size(item) {
  if (item.parts || item.x != null) {
    const [l, t, r, b] = shape(item)
    return [r - l, b - t]
  }
  const [, , w, h] = catalog[item.key]
  return item.angle % 180 ? [h, w] : [w, h]
}

// Search a bounded grid plus flush wall positions. A returned coordinate has
// already passed the same geometry check as the eventual edit.
export function findFreeSpace(plan, input, custom = false, signal) {
  const { key, id, room, near, side, gap = 300, angle = 0 } = input
  if (!!id === !!key || (key && !Object.hasOwn(catalog, key))) throw Error('请指定一种素材或一件已有家具。')
  if (!Number.isInteger(gap) || gap < 0 || gap > 5000) throw Error('间距应为 0–5000 mm。')
  if (!Array.isArray(plan) && !custom && !id) throw Error('原生 OpenCalque 户型不能添加家具。')
  const existing = id && getItem(plan, id)
  if (existing?.fixed) throw Error('固定设施不能调整。')
  const object = existing || { key, angle }
  const anchor = near && getItem(plan, near)
  if (near && near === id) throw Error('家具不能以自身为参照。')
  const box = room != null ? roomBox(plan, room) : null
  const points = []
  if (anchor) {
    for (const direction of side ? [side] : ['front', 'right', 'left', 'below', 'above']) {
      const point = relative(plan, anchor, object, direction, gap)
      points.push({ ...point, side: direction })
    }
  } else {
    if (!box) throw Error('搜索空位需要房间编号或参照家具。')
    const [l, t, r, b] = box
    const [w, h] = Array.isArray(plan) ? size({ ...object, x: 0, y: 0 }) : size(object)
    const pitch = Math.max(150, Math.ceil(Math.max(r - l, b - t) / 32))
    const positions = (min, max, extent) => {
      const low = Math.ceil(min + extent / 2),
        high = Math.floor(max - extent / 2)
      if (low > high) return []
      const margin = Math.min(100, Math.floor((high - low) / 2))
      const result = new Set([low + margin, high - margin, Math.round((min + max) / 2), low, high])
      for (let a = low + pitch; a < high; a += pitch) result.add(a)
      return [...result]
    }
    for (const x of positions(l, r, w)) for (const y of positions(t, b, h)) points.push({ x, y })
    if (existing)
      points.sort(
        (a, b) =>
          Math.hypot(a.x - existing.x, a.y - existing.y) - Math.hypot(b.x - existing.x, b.y - existing.y),
      )
  }
  const found = []
  for (const point of points) {
    signal?.throwIfAborted()
    const { x, y } = point
    if (existing && x === existing.x && y === existing.y) continue
    if (found.some((p) => Math.hypot(p.x - x, p.y - y) < 180)) continue
    const action = existing ? { op: 'move', id, x, y } : { op: 'add', key, x, y, angle }
    try {
      const { item, plan: placed } = editPlan(plan, action, custom)
      if (input.nextRotation && !existing) {
        const rotated = editPlan(placed, { op: 'rotate', id: item.id, angle: input.nextRotation }, custom)
        if (box && !contains(box, shape(rotated.item))) continue
      }
      if (box && !contains(box, shape(item))) continue
      if (
        !Array.isArray(plan) &&
        !box &&
        !plan.rooms.some((r, i) => {
          try {
            return contains(roomBox(plan, i), shape(item))
          } catch {
            return false
          }
        })
      )
        continue
      if (Array.isArray(plan) && anchor && anchor.room !== item.room) continue
      found.push({ ...point, action })
      if (found.length === 5) break
    } catch {
      /* skip infeasible locations */
    }
  }
  return found
}
