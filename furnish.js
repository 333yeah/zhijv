import { envelope, overlap, rect } from './geometry.js'
import { placeRectangle } from './customPlan.js'
import { externalGrid } from './external.js'
import { simulateFloor, floorStats, floorTrips } from './floorSimulation.js'
import { validateIntent } from './floorIntent.js'

export function standardItems(plan) {
  const items = []
  plan.rooms.forEach(({ name }, room) => {
    const add = (name, width, depth) => items.push({ name, room, width, depth, wall: 'any' })
    if (/卧|儿童房|老人房|bedroom/i.test(name)) {
      add('床', /次卧|儿童/.test(name) ? 1200 : 1500, 2000)
      add('衣柜', 1200, 600)
    } else if (/客厅|客餐|起居|living/i.test(name)) {
      add('沙发', 2000, 850)
      add('餐桌', 1200, 750)
      const [l, , r] = roomBounds(plan, plan.rooms[room])
      for (let i = 0; i < (r - l < 4000 ? 2 : 4); i++) add('餐椅', 450, 450)
    } else if (/书房|study/i.test(name)) {
      add('书桌', 1200, 600)
      add('书椅', 500, 500)
    }
  })
  return items
}

// Stop at door thresholds as well as solid walls so a room cannot spill
// into the adjacent room even when the label lines up with a doorway.
export function roomBounds(plan, { x, y }) {
  let l = 0,
    t = 0,
    r = plan.width,
    b = plan.height
  for (const poly of [...plan.walls, ...plan.doors.map((d) => d.parts)]) {
    const [a, c, u, v] = envelope([poly])
    if (y >= c && y <= v) {
      if (u <= x) l = Math.max(l, u)
      if (a >= x) r = Math.min(r, a)
    }
    if (x >= a && x <= u) {
      if (v <= y) t = Math.max(t, v)
      if (c >= y) b = Math.min(b, c)
    }
  }
  return [Math.ceil(l), Math.ceil(t), Math.floor(r), Math.floor(b)]
}

// Lay out each group in local coordinates facing down, then rotate the entire
// arrangement. Chair backs are drawn at the top of the bundled CAD symbol.
function groupsFor(items) {
  const groups = items.map((item) => ({ item, seats: [], night: [], coffee: [], tv: [] }))
  return groups.filter(({ item }) => {
    const match = /床头柜|nightstand/i.test(item.name)
      ? ['night', /床(?!头)|bed(?!side)/i]
      : /茶几|coffee table/i.test(item.name)
        ? ['coffee', /沙发|sofa|couch/i]
        : /电视柜|电视机柜|tv stand/i.test(item.name)
          ? ['tv', item.bedroomTV ? /床(?!头)|bed(?!side)/i : /沙发|sofa|couch/i]
          : /椅|凳|chair/i.test(item.name)
            ? [
                'seats',
                /餐/.test(item.name)
                  ? /餐桌|dining table/i
                  : /书|办公|电脑/.test(item.name)
                    ? /书桌|办公桌|电脑桌|desk/i
                    : /桌|desk|table/i,
              ]
            : null
    if (!match) return true
    const [role, pattern] = match
    const parent = groups
      .filter(
        (g) =>
          g.item !== item &&
          g.item.room === item.room &&
          pattern.test(g.item.name) &&
          !/椅|凳|chair|茶几|coffee table/i.test(g.item.name),
      )
      .sort((a, b) => a[role].length - b[role].length)[0]
    if (!parent) return true
    parent[role].push(item)
    return false
  })
}

function assemblies({ item, seats, night, coffee, tv }) {
  const w = item.width,
    d = item.depth
  const dining = /餐桌|饭桌|dining table/i.test(item.name)
  const variants = []
  if (night.length > 2 || tv.length > 1 || coffee.length > 1) return variants
  for (const side of night.length === 1 ? [-1, 1] : [1]) {
    for (const gap of tv.length ? [1000, 1500, 2000, 2500, 3000, 3450] : [0]) {
      const parts = [{ item, x: 0, y: 0, a: 0 }]
      night.forEach((n, i) =>
        parts.push({
          item: n,
          x: (i ? -1 : 1) * side * ((w + n.width) / 2 + 35),
          y: (n.depth - d) / 2,
          a: 0,
        }),
      )
      if (coffee.length) parts.push({ item: coffee[0], x: 0, y: (d + coffee[0].depth) / 2 + 350, a: 0 })
      if (tv.length) parts.push({ item: tv[0], x: 0, y: (d + tv[0].depth) / 2 + gap, a: 180 })
      const front = dining && seats.length > 2 ? Math.ceil(seats.length / 2) : seats.length
      seats.forEach((s, i) => {
        const below = i < front,
          n = below ? front : seats.length - front
        const col = below ? i : i - front
        parts.push({
          item: s,
          x: w * ((col + 0.5) / n - 0.5),
          y: (below ? 1 : -1) * ((d + s.depth) / 2 + 100),
          a: below ? 180 : 0,
        })
      })
      variants.push(parts)
    }
  }
  return variants
}

const walls = ['top', 'right', 'bottom', 'left']
function slots(plan, group, anchors) {
  const { item } = group
  const room = plan.rooms[item.room]
  const [l, t, r, b] = roomBounds(plan, room)
  const options = []
  for (const parts of assemblies(group)) {
    for (let turn = 0; turn < 4; turn++) {
      const wall = walls[turn]
      if (item.wall !== 'any' && wall !== item.wall) continue
      const rotated = parts.map(({ item: p, x, y, a }) => {
        const angle = (a + turn * 90) % 360
        const [cx, cy] = [
          [x, y],
          [-y, x],
          [-x, -y],
          [y, -x],
        ][turn]
        const [width, depth] = angle % 180 ? [p.depth, p.width] : [p.width, p.depth]
        return {
          name: p.name,
          wall: p.wall,
          angle,
          width,
          depth,
          x: Math.round(cx - width / 2),
          y: Math.round(cy - depth / 2),
        }
      })
      const box = (o) => rect(o.x, o.y, o.x + o.width, o.y + o.depth)
      if (rotated.some((p, i) => rotated.slice(0, i).some((q) => overlap([box(p)], [box(q)])))) continue
      const [a, c, u, v] = envelope(rotated.map(box))
      const maxX = r - l - u + a,
        maxY = b - t - v + c
      if (maxX < 0 || maxY < 0) continue
      const span = turn % 2 ? maxY : maxX,
        deep = turn % 2 ? maxX : maxY
      const steps = Math.max(1, Math.ceil(span / 100))
      // A dining set needs space behind the seats. Include island positions.
      const depths =
        group.seats.length > 1 && item.wall === 'any' ? [0, 300, 500, Math.round(deep / 2), deep] : [0]
      for (const inset of new Set(depths)) {
        if (inset > deep) continue
        for (let i = 0; i <= steps; i++) {
          const along = Math.round((span * i) / steps)
          const dx = l - a + [along, maxX - inset, along, inset][turn]
          const dy = t - c + [inset, along, maxY - inset, along][turn]
          const placed = rotated.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }))
          const polygons = placed.map(box)
          if (
            placed.some(({ x, y, width, depth, wall: required }, j) => {
              if (
                j &&
                required !== 'any' &&
                { left: x - l, right: r - x - width, top: y - t, bottom: b - y - depth }[required] !== 0
              )
                return true
              return anchors.some(
                ([a, c]) => a > x - 410 && a < x + width + 410 && c > y - 410 && c < y + depth + 410,
              )
            })
          )
            continue
          const bound = rect(a + dx, c + dy, u + dx, v + dy)
          if (
            overlap([bound], plan.walls) ||
            plan.doors.some((d) => overlap([bound], [d.zone])) ||
            plan.furniture.some((f) => overlap([bound], f.parts))
          )
            continue
          const pieces = placed.map((p) => ({ ...p, x: p.x + p.width / 2, y: p.y + p.depth / 2 }))
          const { x, y } = pieces[0]
          const sight = rect(
            Math.min(x, room.x),
            Math.min(y, room.y),
            Math.max(x, room.x) + 1,
            Math.max(y, room.y) + 1,
          )
          if (overlap([sight], plan.walls) || plan.doors.some((d) => overlap([sight], [d.parts]))) continue
          const clearances = placed
            .slice(1, 1 + group.seats.length)
            .map((p) => [p.y - t, r - p.x - p.width, b - p.y - p.depth, p.x - l][p.angle / 90])
          const chairPenalty = clearances.reduce((s, n) => s + Math.max(0, 350 - n) * 3, 0)
          options.push({
            wall,
            pieces,
            polygons,
            bound,
            x,
            y,
            room: item.room,
            name: item.name,
            tightSeats: clearances.filter((n) => n < 300).length,
            cost: chairPenalty + Math.min(along, span - along) * 0.07 + (group.tv.length ? deep * 0.7 : 0),
          })
        }
      }
    }
  }
  return options
}

function distinct(a, b) {
  const changes = a.filter(
    (o, i) =>
      Math.hypot(o.x - b[i].x, o.y - b[i].y) >= 850 ||
      (o.wall !== b[i].wall && Math.hypot(o.x - b[i].x, o.y - b[i].y) > 450),
  )
  return (
    changes.some((o) => /床(?!头)|沙发|餐桌|书桌|desk|bed|sofa/i.test(o.name)) ||
    changes.length >= Math.min(2, a.length)
  )
}

function describe(chosen, plan) {
  return chosen
    .filter((o) => /床(?!头)|沙发|餐桌|书桌|desk|bed|sofa/i.test(o.name))
    .sort((a, b) => Number(/沙发|餐桌/.test(b.name)) - Number(/沙发|餐桌/.test(a.name)))
    .slice(0, 5)
    .map((o) => {
      const [l, t, r, b] = roomBounds(plan, plan.rooms[o.room])
      const [x, y] = [(o.x - l) / (r - l), (o.y - t) / (b - t)]
      const loc = (x < 0.36 ? '左' : x > 0.64 ? '右' : '') + (y < 0.36 ? '上' : y > 0.64 ? '下' : '')
      if (/床|bed/i.test(o.name))
        return (
          plan.rooms[o.room].name +
          '床头靠' +
          { top: '上', right: '右', bottom: '下', left: '左' }[o.wall] +
          '墙'
        )
      return o.name + '在' + (loc ? loc + (loc.length === 2 ? '方' : '侧') : '中央')
    })
    .join(' · ')
}

export function furnish(plan, settings, intent, report = () => {}) {
  const { items } = validateIntent(intent, plan)
  return searchGroups(plan, settings, items, report)
}
function searchGroups(plan, settings, items, report) {
  const trips = floorTrips(plan, settings.from, settings.to)
  if (!trips.sets[settings.scene]?.length) throw Error('请先选择有可用路线的场景，或指定两个通行点。')
  const scenes = [...new Set([settings.scene, 'daily', 'night', 'party'])].filter((k) => trips.sets[k].length)
  function measure(p) {
    const grid = externalGrid(p)
    return scenes.map((scene) => simulateFloor(p, { ...settings, scene }, grid, trips))
  }
  const baseline = measure(plan)
  const original = floorStats(baseline[0])
  const anchors = [
    ...plan.rooms.map((r) => [r.x, r.y]),
    trips.entry,
    ...(settings.scene === 'custom' ? [settings.from, settings.to] : []),
  ].filter(Boolean)
  const paths = baseline.flatMap((s) => s.routes.flatMap((r) => r.points.filter((_, i) => i % 12 === 0)))
  const jobs = groupsFor(items)
    .map((group) => {
      const options = slots(plan, group, anchors)
      for (const o of options) {
        o.cost += o.polygons.reduce((sum, poly) => {
          const [x, y, u, v] = envelope([poly])
          return (
            sum +
            paths.filter(([a, b]) => a > x - 400 && a < u + 400 && b > y - 400 && b < v + 400).length * 60
          )
        }, 0)
      }
      if (!options.length)
        throw Error(
          plan.rooms[group.item.room].name +
            '的「' +
            group.item.name +
            '」组合没有足够空间，请调整尺寸或件数。',
        )
      return options
    })
    .sort((a, b) => a.length - b.length)
  const results = [],
    seen = new Set()
  let tested = 0
  // Bounded backtracking avoids committing to a corner that blocks a later group.
  for (let round = 0; round < 24 && tested < 14; round++) {
    const chosen = []
    const ordered = jobs.map((options, i) => {
      const preference = walls[(round * (i % 2 ? 3 : 1) + i + Math.floor(round / 4) * i) % 4]
      // Vary the living and dining zones independently of the bedroom.
      const scores = new Map()
      for (const o of options) {
        const repeat =
          round > 1 && /沙发|餐桌|书桌|sofa|desk|dining/i.test(o.name)
            ? results.filter((r) => Math.hypot(r.chosen[i].x - o.x, r.chosen[i].y - o.y) < 950).length
            : 0
        scores.set(o, o.cost + (o.failed || 0) + (round && o.wall !== preference ? 800 : 0) + repeat * 450)
      }
      const rank = (o) => scores.get(o)
      return options.slice().sort((a, b) => rank(a) - rank(b) || (round % 3 ? a.x - b.x : b.y - a.y))
    })
    if (round % 2) ordered.reverse()
    let budget = 6000
    function pack(i) {
      if (i === ordered.length) return true
      for (const o of ordered[i]) {
        if (--budget < 0) return false
        if (chosen.some((c) => overlap([o.bound], [c.bound]))) continue
        chosen.push(o)
        if (pack(i + 1)) return true
        chosen.pop()
      }
      return false
    }
    if (!pack(0)) continue
    if (round % 2) chosen.reverse()
    const key = JSON.stringify(chosen.map((o) => o.polygons))
    if (seen.has(key)) continue
    seen.add(key)
    const next = chosen.flatMap((o) => o.pieces).reduce((p, o) => placeRectangle(p, o), plan)
    report(++tested)
    const measured = measure(next)
    const lost = []
    measured.forEach((s, i) =>
      s.profiles.forEach((p, j) =>
        p.routes.forEach((r, k) => {
          const before = baseline[i].profiles[j].routes[k]
          if (r.reason && !before.reason) lost.push(...before.points)
        }),
      ),
    )
    if (lost.length) {
      for (const o of chosen)
        if (
          o.polygons.some((poly) => {
            const [x, y, u, v] = envelope([poly])
            return lost.some(([a, b]) => a > x - 425 && a < u + 425 && b > y - 425 && b < v + 425)
          })
        )
          o.failed = 1e6
      continue
    }
    const stats = floorStats(measured[0])
    const cost =
      measured.reduce(
        (n, s, i) => n + (i === 0 ? 2 : 1) * (s.quality.warnings * 50 - s.quality.score + s.meters / 10),
        0,
      ) +
      chosen.reduce((n, o) => n + o.cost, 0) / 100
    results.push({
      plan: next,
      stats,
      cost,
      moves: [],
      chosen,
      tightSeats: chosen.reduce((n, o) => n + o.tightSeats, 0),
      summary: describe(chosen, plan),
    })
  }
  if (!results.length) throw Error('未找到能放下全部组合又不阻断路线的方案。请减少家具或调整尺寸。')
  const unique = [results.sort((a, b) => a.cost - b.cost)[0]]
  // Prefer a different use of the living area over another small tweak to a bedroom.
  function separation(a, b) {
    return a.chosen.reduce((value, o, i) => {
      const other = b.chosen[i]
      const distance = Math.hypot(o.x - other.x, o.y - other.y)
      const weight = /沙发|餐桌|sofa|dining/i.test(o.name) ? 3 : /床|书桌|bed|desk/i.test(o.name) ? 1 : 0.15
      return value + weight * (Math.min(1, distance / 1800) + (o.wall !== other.wall ? 0.25 : 0))
    }, 0)
  }
  while (unique.length < 3) {
    const eligible = results.filter(
      (row) =>
        row.stats.warnings <= unique[0].stats.warnings &&
        unique.every((other) => row.summary !== other.summary && distinct(row.chosen, other.chosen)),
    )
    if (!eligible.length) break
    const diversity = (row) => Math.min(...unique.map((other) => separation(row, other)))
    unique.push(eligible.sort((a, b) => diversity(b) - diversity(a) || a.cost - b.cost)[0])
  }
  return { original, tested, items, scenes, alternatives: unique.map(({ chosen, ...row }) => row) }
}

// Reconstruct dimensions in local coordinates for old rectangular drawings.
export function regroup(plan, settings, limits, report = () => {}) {
  const items = []
  const keep = []
  for (const f of plan.furniture) {
    if (f.fixed) {
      keep.push(f)
      continue
    }
    const [x, y, u, v] = envelope(f.parts)
    const cx = (x + u) / 2,
      cy = (y + v) / 2
    const rooms = plan.rooms
      .map((r, i) => ({ i, bounds: roomBounds(plan, r), dist: Math.hypot(r.x - cx, r.y - cy) }))
      .filter(({ bounds: [l, t, r, b] }) => cx >= l && cx <= r && cy >= t && cy <= b)
      .sort((a, b) => a.dist - b.dist)
    if (
      !rooms.length ||
      /卫生间|洗手间|厕所|走廊|过道|卫浴|bathroom|toilet|corridor/i.test(plan.rooms[rooms[0].i].name)
    ) {
      keep.push(f)
      continue
    }
    let width = u - x,
      depth = v - y
    const portrait = /床(?!头)|bed(?!side)/i.test(f.name)
    if (f.angle != null ? f.angle % 180 : width > depth === portrait) [width, depth] = [depth, width]
    items.push({ name: f.name, width, depth, wall: 'any', room: rooms[0].i })
  }
  if (!items.length || items.length > 24) throw Error('请确认房间标注，重排支持 1–24 件活动家具。')
  const empty = { ...plan, furniture: keep }
  let run
  try {
    run = searchGroups(empty, settings, items, report)
  } catch (e) {
    const tv = items.find((o) => /电视柜|电视机柜|tv stand/i.test(o.name))
    const bed = items.find((o) => /床(?!头)|bed(?!side)/i.test(o.name))
    if (!tv || !bed || bed.room === tv.room) throw e
    tv.room = bed.room
    tv.bedroomTV = true
    run = searchGroups(empty, settings, items, report)
    run.tradeoff =
      '客餐厅未找到可通行的整套摆法。此预览将' +
      tv.name +
      '移到' +
      plan.rooms[bed.room].name +
      '，其余家具留在原房间。'
  }
  return { ...run, regroup: true, original: floorStats(simulateFloor(plan, settings)) }
}
