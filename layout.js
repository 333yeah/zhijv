import { rect, transform, envelope, overlap, clearance } from './geometry.js'
// OpenCalque stores the rotated local origin. Tools use the centre in world mm.
export const catalog = {
  sofa: ['转角沙发', 'arch.sofa.corner', 2600, 1800],
  dining: ['六人餐桌', 'furn.table', 1800, 1910, { length: 1800, width: 900, seats: 6 }],
  coffee: ['茶几', null, 1050, 550],
  chair: ['餐椅', 'arch.chair', 450, 480],
  armchair: ['单人沙发', 'arch.armchair', 850, 850],
  couch: ['双人沙发', 'arch.sofa', 1600, 850],
  bed: ['双人床', 'furn.bed', 1600, 2000, { width: 1600, length: 2000 }],
  smallBed: ['次卧双人床', 'furn.bed', 1400, 2000, { width: 1400, length: 2000 }],
  single: ['单人床', 'furn.bed.single', 900, 1900, { width: 900, length: 1900 }],
  night: ['床头柜', 'arch.bedside', 450, 400],
  wardrobe: ['衣柜', 'arch.wardrobe', 1500, 600, { width: 1500, depth: 600 }],
  closet: ['小衣柜', 'arch.wardrobe', 1200, 600, { width: 1200, depth: 600 }],
  desk: ['书桌', 'arch.desk', 1200, 600, { width: 1200, depth: 600 }],
  largeDesk: ['办公桌', 'arch.desk', 1600, 700, { width: 1600, depth: 700 }],
  office: ['办公椅', 'arch.officechair', 660, 700],
  shelf: ['书架', 'furn.shelf', 1600, 350, { length: 1600, depth: 350 }],
  fridge: ['冰箱', 'arch.fridge', 600, 650, { width: 600, depth: 650, doors: 1 }],
}
// Plumbing fixtures can be inspected but must never enter the editable catalog.
export const bathroom = {
  bathtub: ['浴缸', 'arch.bathtub', 1700, 750],
  washbasin: ['洗手台', 'arch.washbasin', 600, 450],
  toilet: ['马桶', 'arch.toilet', 380, 700],
}
export const objects = { ...catalog, ...bathroom }
// Inner faces and door clearances for the bundled house only.
export const rooms = [
  ['主卧', 150, 150, 3750, 3950],
  ['卫生间', 3850, 150, 6350, 3950],
  ['儿童房', 6450, 150, 9150, 3950],
  ['次卧', 9250, 150, 11850, 3950],
  ['客餐厅', 150, 5250, 8350, 8850],
  ['书房', 8450, 5250, 11850, 8850],
]
export const blocked = [
  ['主卧门', 2850, 3100, 3700, 3950],
  ['儿童房门', 6550, 3100, 7400, 3950],
  ['次卧门', 9350, 3100, 10200, 3950],
  ['书房门', 9000, 5250, 9850, 6100],
  ['橱柜', 5250, 8250, 7650, 8850],
]
export function offset(key, angle) {
  const [, , w, h] = objects[key],
    a = (angle * Math.PI) / 180
  const x = w / 2,
    y = key === 'dining' ? 450 : h / 2
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)].map(Math.round)
}
export function nodeFor({ key, id, x, y, angle }) {
  const [name, kind, width, height, props = {}] = catalog[key],
    [dx, dy] = offset(key, angle)
  return {
    id,
    name,
    x: x - dx,
    y: y - dy,
    rotation: angle,
    layer: 'furniture',
    parent: 'page_1',
    ...(kind ? { type: 'parametric', kind, props } : { type: 'rect', width, height }),
  }
}
export function fromHouse(doc, types = catalog) {
  const list = []
  for (const n of Object.values(doc.nodes)) {
    if (n.layer !== 'furniture') continue
    const key = Object.keys(types).find((k) => {
      const [, kind, , , props = {}] = types[k]
      return kind === n.kind && Object.entries(props).every(([p, v]) => n.props[p] === v)
    })
    if (!key) continue
    const angle = n.rotation || 0,
      [dx, dy] = offset(key, angle)
    list.push({ id: n.id, key, x: n.x + dx, y: n.y + dy, angle })
  }
  return list
}
// Footprints are specified in local coordinates relative to the editor centre.
export function localParts(key) {
  const [, , w, h] = objects[key]
  if (key === 'sofa') return [rect(-1300, -900, 1300, 0), rect(-1300, 0, -400, 900)]
  if (key === 'dining')
    return [
      rect(-900, -450, 900, 450),
      ...[-600, 0, 600].flatMap((x) => [
        rect(x - 225, -955, x + 225, -500),
        rect(x - 225, 500, x + 225, 955),
      ]),
    ]
  return [rect(-w / 2, -h / 2, w / 2, h / 2)]
}
export const footprint = (item) => transform(localParts(item.key), item)
export function bounds(item) {
  const [l, t, r, b] = envelope(footprint(item))
  return [Math.floor(l + 1e-7), Math.floor(t + 1e-7), Math.ceil(r - 1e-7), Math.ceil(b - 1e-7)]
}

// Door geometry follows the hinges and swing direction in house.opencalque.
// 64 chords approximate a quarter circle to within 0.07 mm at radius 850.
export const fixtures = blocked.map(([name, l, t, r, b]) => {
  if (name === '橱柜') return { name, parts: [rect(l, t, r, b)] }
  const down = name === '书房门',
    y = down ? t : b
  const arc = Array.from({ length: 65 }, (_, i) => {
    const a = (i * Math.PI) / 128
    return [l + (r - l) * Math.cos(a), y + (down ? 1 : -1) * (r - l) * Math.sin(a)]
  })
  return { name, parts: [[[l, y], ...arc]] }
})
export function describe(item) {
  const [l, t, r, b] = bounds(item)
  const room = rooms.find(([, x, y, u, v]) => l >= x && t >= y && r <= u && b <= v)?.[0]
  return { ...item, name: objects[item.key][0], room, box: [l, t, r, b] }
}
function issuesFor(item, others) {
  const { room, name, id } = describe(item),
    shape = footprint(item)
  const issues = []
  const report = (target, message) => issues.push({ id, name, room, target, message })
  if (!room || room === '卫生间') report('boundary', name + '越过房间边界或进入禁放区')
  for (const f of fixtures) {
    if (overlap(shape, f.parts))
      report(f.name, name + '与' + f.name + (f.name.endsWith('门') ? '开启范围' : '') + '重叠')
  }
  for (const other of others) {
    if (overlap(shape, footprint(other))) report(other.id, name + '与' + objects[other.key][0] + '重叠')
  }
  return issues
}
export function inspect(list) {
  const editable = list.filter((i) => !i.fixed)
  return editable.flatMap((item, i) => issuesFor(item, editable.slice(i + 1)))
}
function validate(item, list) {
  const hit = issuesFor(
    item,
    list.filter((i) => i.id !== item.id),
  )[0]
  if (hit) throw Error(hit.message + '，请重新选位')
}

// Split the room faces at door openings. The living area is open to the hallway.
function walls(room) {
  const [, l, t, r, b] = rooms.find(([name]) => name === room)
  const sides = {
    left: [
      [
        [l, t],
        [l, b],
      ],
    ],
    right: [
      [
        [r, t],
        [r, b],
      ],
    ],
    top: [
      [
        [l, t],
        [r, t],
      ],
    ],
    bottom: [
      [
        [l, b],
        [r, b],
      ],
    ],
  }
  const door =
    room === '卫生间' ? ['卫生间门', 3950, 3200, 4700, 3950] : blocked.find(([name]) => name === room + '门')
  if (door) {
    const y = room === '书房' ? t : b
    sides[y === t ? 'top' : 'bottom'] = [
      [
        [l, y],
        [door[1], y],
      ],
      [
        [door[3], y],
        [r, y],
      ],
    ]
  }
  if (room === '客餐厅')
    sides.top = [
      [
        [3800, t],
        [r, t],
      ],
    ]
  return sides
}
export const wallNames = { left: '左墙', right: '右墙', top: '上墙', bottom: '下墙', wall: '最近墙面' }
export function measure(list, id, target) {
  const a = list.find((i) => i.id === id),
    b = list.find((i) => i.id === target)
  if (!a || a === b) throw Error('请选择两个不同的对象')
  const first = describe(a),
    fixture = fixtures.find((f) => f.name === target)
  let parts, label
  if (b) {
    parts = footprint(b)
    label = objects[b.key][0]
  } else if (fixture) {
    parts = fixture.parts
    label = fixture.name + (fixture.name.endsWith('门') ? '开启范围' : '')
  } else if (Object.hasOwn(wallNames, target) && first.room) {
    const sides = walls(first.room)
    parts = target === 'wall' ? Object.values(sides).flat() : sides[target]
    label = wallNames[target]
  } else throw Error('请选择有效家具、墙面或固定设施')
  const result = clearance(footprint(a), parts)
  // Both legs are projections of the same shortest segment, before rounding.
  const component = (axis) =>
    result.collision ? 0 : Math.round(Math.abs(result.to[axis] - result.from[axis]) * 10) / 10
  return {
    ...result,
    id,
    target,
    name: first.name,
    label,
    mm: Math.round(result.mm * 10) / 10,
    horizontalMm: component(0),
    verticalMm: component(1),
    ...(b ? { centerMm: Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 10) / 10 } : {}),
  }
}
// Place against the bounding box of the reference after its earlier moves.
export function adjacent(item, anchor, side, gap = 300) {
  if (!anchor || !Number.isInteger(gap) || gap < 0 || gap > 5000) throw Error('参照物或间距无效')
  const [l, t, r, b] = bounds(anchor),
    [u, v, w, h] = bounds({ ...item, x: 0, y: 0 })
  if (side === 'front') side = ['below', 'left', 'above', 'right'][Math.round(anchor.angle / 90) % 4]
  const options = {
    below: [anchor.x, b + gap - v],
    above: [anchor.x, t - gap - h],
    left: [l - gap - w, anchor.y],
    right: [r + gap - u, anchor.y],
  }
  if (!Object.hasOwn(options, side)) throw Error('请选择相对方向')
  const [x, y] = options[side]
  return { x, y }
}

export function change(list, actions) {
  if (!Array.isArray(actions) || !actions.length || actions.length > 12)
    throw Error('每次提交 1 至 12 项操作')
  const next = structuredClone(list),
    log = []
  const number = (v) => {
    if (!Number.isInteger(v) || Math.abs(v) > 20000) throw Error('参数须为合理范围内的整数')
    return v
  }
  for (const a of actions) {
    let item = next.find((i) => i.id === a.id)
    if (a.op === 'add') {
      if (typeof a.key !== 'string' || !Object.hasOwn(catalog, a.key) || next.length >= 40)
        throw Error('家具类型无效或数量超限')
      item = { id: 'j_' + crypto.randomUUID().slice(0, 8), key: a.key, angle: number(a.angle ?? 0) }
      Object.assign(
        item,
        a.near
          ? adjacent(
              item,
              next.find((i) => i.id === a.near),
              a.side,
              a.gap,
            )
          : { x: number(a.x), y: number(a.y) },
      )
      next.push(item)
    } else {
      if (!item) throw Error('找不到家具，请核对 id')
      if (item.fixed) throw Error('固定设施仅支持测量')
      if (a.op === 'remove') next.splice(next.indexOf(item), 1)
      else if (a.op === 'move') {
        if (a.x !== undefined || a.y !== undefined) {
          item.x = number(a.x)
          item.y = number(a.y)
        } else {
          item.x += number(a.dx)
          item.y += number(a.dy)
        }
      } else if (a.op === 'rotate') item.angle += number(a.angle)
      else throw Error('仅允许增删、移动和旋转家具')
    }
    item.angle = ((item.angle % 360) + 360) % 360
    log.push({ op: a.op, ...describe(item) })
  }
  // Validate final positions together so two pieces may swap places.
  try {
    next.filter((i) => log.some((entry) => entry.id === i.id)).forEach((i) => validate(i, next))
  } catch (e) {
    const added = next.find((i) => !list.some((j) => j.id === i.id) && i.key === 'coffee')
    const anchor = next.find((i) => ['sofa', 'couch'].includes(i.key))
    if (added && anchor) {
      const hint = { ...added, ...adjacent(added, anchor, 'front') }
      let valid = true
      try {
        validate(hint, next)
      } catch {
        valid = false
      }
      if (valid)
        throw Error(
          e.message + '。茶几可放沙发前方，中心 x=' + hint.x + ' y=' + hint.y + '，请保留其他操作重新提交',
        )
    }
    throw e
  }
  return { next, log }
}
