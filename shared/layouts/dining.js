import { envelope, overlap, rect } from './geometry.js'

export const diningTable = /餐桌|饭桌|dining table/i
export const diningSeat = /餐椅|餐凳|dining (?:chair|stool)/i
// Existing UI threshold for a chair to slide back. This is a design heuristic.
export const pullDepth = 300

// Side of table as viewed on plan, clockwise from top.
export function pullZone([l, t, r, b], side) {
  return [
    rect(l, t - pullDepth, r, t),
    rect(r, t, r + pullDepth, b),
    rect(l, b, r, b + pullDepth),
    rect(l - pullDepth, t, l, b),
  ][side]
}

export function diningIssues(plan, access) {
  const tables = plan.furniture.filter((f) => diningTable.test(f.name) && !diningSeat.test(f.name))
  if (!tables.length) return []
  const issues = []
  for (const seat of plan.furniture.filter((f) => diningSeat.test(f.name))) {
    const box = envelope(seat.parts)
    const [l, t, r, b] = box
    const x = (l + r) / 2,
      y = (t + b) / 2
    let reason = '没有直接靠桌的座位'
    const usable = tables.some((table) => {
      const [a, c, u, v] = envelope(table.parts)
      const side =
        x >= a && x <= u
          ? b <= c
            ? 0
            : t >= v
              ? 2
              : -1
          : y >= c && y <= v
            ? l >= u
              ? 1
              : r <= a
                ? 3
                : -1
            : -1
      if (side < 0 || [c - b, l - u, t - v, a - r][side] > 350) return false
      const gap = [rect(l, b, r, c), rect(u, t, l, b), rect(l, v, r, t), rect(r, t, a, b)][side]
      const pull = pullZone(box, side)
      const blocked = (zone) =>
        overlap([zone], plan.walls) ||
        plan.doors.some((d) => overlap([zone], [d.zone])) ||
        plan.furniture.some((f) => f !== seat && f !== table && overlap([zone], f.parts))
      if (blocked(gap)) return false
      if (pull.some(([p, q]) => p < 0 || q < 0 || p > plan.width || q > plan.height) || blocked(pull)) {
        reason = '椅背没有 30 cm 拉出空间'
        return false
      }
      access?.set(seat.id, pull)
      access?.set(table.id, gap)
      return true
    })
    if (!usable) issues.push({ id: seat.id, detail: seat.name + '（' + x + ', ' + y + ' mm）' + reason })
  }
  return issues
}

// A physical layout check cannot certify comfort beyond the named capacity.
export function diningCapacityNote(plan) {
  const tables = plan.furniture.filter((f) => diningTable.test(f.name))
  if (tables.length !== 1) return ''
  const name = tables[0].name
  const label = name.match(/(\d+|[一二两三四五六七八九十])人(?:位|座)?(?:餐桌|饭桌)/)?.[1]
  if (!label) return ''
  const capacity = Number(label) || '零一二三四五六七八九十'.indexOf(label.replace('两', '二'))
  const seats = plan.furniture.filter((f) => diningSeat.test(f.name)).length
  return seats > capacity
    ? `「${name}」配有 ${seats} 把餐椅，超过标称 ${capacity} 人。已保留全部椅子，拉椅空间通过不代表能舒适地同时就餐。`
    : ''
}
