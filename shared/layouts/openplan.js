// Parse data only. Never render uploaded SVG/HTML or pass uploads to a CLI.
import { rect, transform, envelope } from './geometry.js'
import { objects, localParts, offset } from './layout.js'
const number = (n) => Number.isFinite(n) && Math.abs(n) <= 1e6
const point = (p) => p && number(p.x) && number(p.y)
const dimension = (n) => number(n) && n >= 1 && n <= 24000
function shape(node) {
  if (node.type === 'rect' && dimension(node.width) && dimension(node.height))
    return { name: '矩形家具', parts: [rect(0, 0, node.width, node.height)] }
  const props = node.props || {}
  const key = Object.keys(objects).find((k) => {
    const [, kind, , , params = {}] = objects[k]
    return kind && kind === node.kind && Object.entries(params).every(([k, v]) => props[k] === v)
  })
  if (key) {
    const [x, y] = offset(key, 0)
    return { key, name: objects[key][0], parts: transform(localParts(key), { x, y, angle: 0 }) }
  }
  const depth = props.depth ?? props.length ?? props.height
  if (dimension(props.width) && dimension(depth))
    return { name: '家具外框', approx: true, parts: [rect(0, 0, props.width, depth)] }
}

export function readFloor(doc) {
  const fail = (msg) => {
    throw Error(msg)
  }
  if (doc?.format !== 'opencalque' || doc.unit !== 'mm' || !doc.nodes || Array.isArray(doc.nodes))
    fail('需要毫米制 OpenCalque 图纸')
  const nodes = Object.values(doc.nodes)
  if (nodes.length > 500 || nodes.some((n) => !n || typeof n.id !== 'string' || doc.nodes[n.id] !== n))
    fail('图元无效或超过 500 个')
  const pages = nodes.filter((n) => n.type === 'page')
  if (pages.length !== 1) fail('请选择单页图纸')
  const lines = nodes.filter((n) => n.type === 'wall')
  if (
    lines.length < 4 ||
    lines.length > 100 ||
    lines.some(
      (n) =>
        !point(n.a) ||
        !point(n.b) ||
        (n.a.x === n.b.x) === (n.a.y === n.b.y) ||
        !dimension(n.thickness) ||
        n.thickness > 1000,
    )
  )
    fail('仅支持 4–100 段水平或竖直墙体')
  const [left, top, right, bottom] = envelope(
    lines.map((n) => [
      [n.a.x, n.a.y],
      [n.b.x, n.b.y],
    ]),
  )
  const width = right - left,
    height = bottom - top
  if (
    width < 1000 ||
    height < 1000 ||
    width > 24000 ||
    height > 24000 ||
    (Math.ceil(width / 25) + 1) * (Math.ceil(height / 25) + 1) > 800000
  )
    fail('图纸需在 1–24 米范围内，外框面积不超过约 490 平方米')
  const walls = [],
    doors = [],
    windows = [],
    rooms = [],
    furniture = []
  const openings = nodes.filter((n) => n.kind === 'arch.door' || n.kind === 'arch.window')
  if (openings.filter(n => n.kind === 'arch.door').length > 60) fail('门洞数量超过限制')
  const used = new Set()
  const segments = lines.map((n) => {
    const horizontal = n.a.y === n.b.y
    const axis = horizontal ? 'x' : 'y',
      cross = horizontal ? 'y' : 'x'
    const start = Math.min(n.a[axis], n.b[axis]),
      end = Math.max(n.a[axis], n.b[axis])
    const mid = n.a[cross],
      half = n.thickness / 2
    const strip = (u, v, d = half) =>
      horizontal
        ? rect(u - left, mid - top - d, v - left, mid - top + d)
        : rect(mid - left - d, u - top, mid - left + d, v - top)
    const cuts = []
    for (const o of openings) {
      const angle = o.rotation ?? 0,
        w = o.props?.width
      const window = o.kind === 'arch.window'
      if (window && (!point(o) || !dimension(w) || !number(angle) || angle % 90)) continue
      if (!point(o) || !dimension(w) || !number(angle) || angle % 90) fail('门洞的宽度或角度无效')
      if ((angle % 180 === 0) !== horizontal || Math.abs(o[cross] - mid) > 1) continue
      const other = o[axis] + ([180, 270].includes(((angle % 360) + 360) % 360) ? -w : w)
      const u = Math.min(o[axis], other),
        v = Math.max(o[axis], other)
      if (u < start || v > end) continue
      // Windows are wall surfaces, never openings in the walking grid.
      if (window) {
        windows.push(strip(u, v))
        continue
      }
      if (used.has(o.id)) fail('门洞与多段墙重合')
      used.add(o.id)
      cuts.push([u, v])
      doors.push({ id: o.id, horizontal, width: w, parts: strip(u, v), zone: strip(u, v, Math.max(half, 300)) })
    }
    let cursor = start
    for (const [u, v] of cuts.sort((a, b) => a[0] - b[0])) {
      if (u < cursor) fail('门洞重叠')
      if (u > cursor) walls.push(strip(cursor, u))
      cursor = v
    }
    if (cursor < end) walls.push(strip(cursor, end))
    return { start, end, mid, horizontal }
  })
  if (used.size !== openings.filter(n => n.kind === 'arch.door').length) fail('无法将所有门洞匹配到完整墙段')
  // Require a continuous rectangular perimeter to prevent routing outdoors.
  for (const [horizontal, mid] of [
    [true, top],
    [true, bottom],
    [false, left],
    [false, right],
  ]) {
    let edge = horizontal ? left : top
    for (const s of segments
      .filter((s) => s.horizontal === horizontal && s.mid === mid)
      .sort((a, b) => a.start - b.start)) {
      if (s.start > edge) break
      edge = Math.max(s.end, edge)
    }
    if (edge !== (horizontal ? right : bottom)) fail('目前需使用闭合矩形外墙，门洞用 arch.door 标记')
  }
  const ignored = [],
    approx = []
  for (const n of nodes) {
    if (n.type === 'page') continue
    if (n.parent !== pages[0].id) fail('暂不支持嵌套图层组或跨页图元')
    if (n.type === 'room') {
      if (!point(n)) fail('房间标注坐标无效')
      if (n.x > left && n.x < right && n.y > top && n.y < bottom)
        rooms.push({ name: String(n.name || '房间').slice(0, 24), x: n.x - left, y: n.y - top })
      continue
    }
    if (
      ['wall', 'paper', 'text', 'dimension', 'divider'].includes(n.type) ||
      ['arch.door', 'arch.window'].includes(n.kind)
    )
      continue
    if (n.type !== 'rect' && n.type !== 'parametric') {
      ignored.push(String(n.type).slice(0, 40))
      continue
    }
    if (!point(n) || !number(n.rotation ?? 0)) fail('家具参数无效')
    if (n.x < left || n.y < top || n.x > right || n.y > bottom) continue
    const symbol = shape(n)
    if (!symbol) {
      ignored.push(String(n.kind || n.type).slice(0, 40))
      continue
    }
    if (symbol.approx) approx.push(String(n.kind).slice(0, 40))
    const parts = transform(symbol.parts, { x: n.x - left, y: n.y - top, angle: n.rotation ?? 0 })
    furniture.push({
      id: n.id,
      name: String(n.name || symbol.name).slice(0, 24),
      parts,
      ...(symbol.key && Number.isFinite(n.rotation) ? {angle:n.rotation} : {}),
      fixed: n.locked === true || /bath|toilet|basin|kitchen/.test(n.kind),
    })
  }
  if (furniture.length > 80 || rooms.length > 60) fail('单页最多 80 件家具、60 个房间标注')
  return {
    name: String(doc.name || '导入户型').slice(0, 48),
    walls,
    doors,
    windows,
    rooms,
    width,
    height,
    furniture,
    ignored,
    approx,
  }
}
