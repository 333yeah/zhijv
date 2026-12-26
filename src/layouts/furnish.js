import { envelope, overlap, rect, clearance } from '../../shared/layouts/geometry.js'
import { placeRectangle } from '../../shared/layouts/customPlan.js'
import { externalGrid } from '../../shared/layouts/external.js'
import { focusGain } from '../../shared/planning/guidance.js'
import { diningIssues, diningSeat, diningTable, pullZone, pullDepth } from '../../shared/layouts/dining.js'
import {
  simulateFloor,
  floorStats,
  floorTrips,
  optimizeFloor,
  preserves,
  associations,
} from '../../shared/simulation/floorSimulation.js'
import { validateIntent } from '../../shared/planning/floorIntent.js'
import { roomBounds, assess, compareChoices, windowGap } from '../../shared/planning/decision.js'
export { roomBounds } from '../../shared/planning/decision.js'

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
                diningSeat.test(item.name)
                  ? diningTable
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
  const dining = diningTable.test(item.name)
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
      // Try end seats when two rows would crowd the long sides.
      const ends = dining && seats.length === 4 ? [0, 2, 1] : dining && seats.length >= 5 ? [0, 2] : [0]
      for (const count of ends) {
        const rows = seats.slice(0, seats.length - count)
        const front = dining && rows.length > 2 ? Math.ceil(rows.length / 2) : rows.length
        const layout = parts.slice()
        rows.forEach((s, i) => {
          const below = i < front
          const n = below ? front : rows.length - front
          const col = below ? i : i - front
          layout.push({
            item: s,
            x: w * ((col + 0.5) / n - 0.5),
            y: (below ? 1 : -1) * ((d + s.depth) / 2 + 100),
            a: below ? 180 : 0,
          })
        })
        seats.slice(rows.length).forEach((s, i) =>
          layout.push({
            item: s,
            x: (i ? 1 : -1) * ((w + s.depth) / 2 + 100),
            y: 0,
            a: i ? 90 : 270,
          }),
        )
        if (count === 1) {
          // Leave a corner free at the doorway. The single seat on the
          // opposite long side slides towards the occupied end.
          const single = layout.at(-2)
          single.x = (w - single.item.width) / 2
          layout.at(-1).x *= -1
          layout.at(-1).a = 90
          layout.at(-1).y = (d - layout.at(-1).item.width) / 2
        }
        variants.push(layout)
      }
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
  // A newly added dining chair needs a table anchor, not a wall slot.
  if (diningSeat.test(item.name) && item.wall === 'any' && plan.furniture.some(f=>diningTable.test(f.name))) {
    for (const table of plan.furniture.filter(f=>diningTable.test(f.name))) {
      const [left,top,right,bottom]=envelope(table.parts)
      if(left<l || right>r || top<t || bottom>b) continue
      for (let side=0;side<4;side++) {
        const width=side%2 ? item.depth : item.width
        const depth=side%2 ? item.width : item.depth
        for (const fraction of [0.5,0.2,0.8]) {
          const x=Math.round(side%2 ? (side===1 ? right+50+width/2 : left-50-width/2) : left+(right-left)*fraction)
          const y=Math.round(side%2 ? top+(bottom-top)*fraction : (side===0 ? top-50-depth/2 : bottom+50+depth/2))
          const piece={name:item.name,x,y,width,depth,angle:side*90}
          let next
          try { next=placeRectangle(plan,piece) } catch { continue }
          if (diningIssues(next).length) continue
          const polygons=next.furniture.at(-1).parts
          const [a,c,u,v]=envelope(polygons)
          if(a<l || c<t || u>r || v>b) continue
          options.push({wall:walls[side],pieces:[piece],polygons,pulls:[pullZone([a,c,u,v],side)],
            bound:polygons[0],x,y,room:item.room,name:item.name,tightSeats:0,cost:0})
        }
      }
    }
    return options
  }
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
          sourceId: p.sourceId,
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
      const dining = diningTable.test(item.name) && group.seats.length
      // A dining set needs space behind the seats. Include island positions.
      const depths =
        group.seats.length > 1 && item.wall === 'any' ? [0, 300, 500, Math.round(deep / 2), deep] : [0]
      if (dining > 2 && item.wall === 'any') depths.push(deep - 300, deep - 500)
      for (const inset of new Set(depths)) {
        if (inset < 0 || inset > deep) continue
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
            plan.doors.some((d) => overlap(dining > 2 ? polygons : [bound], [d.zone])) ||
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
          const pulls = dining
            ? placed
                .slice(1, 1 + group.seats.length)
                .map((p) => pullZone([p.x, p.y, p.x + p.width, p.y + p.depth], p.angle / 90))
            : []
          if (
            dining &&
            (clearances.some((n) => n < pullDepth) ||
              overlap(pulls, plan.walls) ||
              plan.doors.some((d) => overlap(pulls, [d.zone])) ||
              plan.furniture.some((f) => overlap(pulls, f.parts)))
          )
            continue
          const chairPenalty = clearances.reduce((s, n) => s + Math.max(0, 350 - n) * 3, 0)
          // Prefer access from both long sides of a double bed over a corner.
          const sideGap = turn % 2 ? Math.min(y - t, b - y) : Math.min(x - l, r - x)
          const bedPenalty =
            bed.test(item.name) && item.width >= 1500 ? Math.max(0, 500 + item.width / 2 - sideGap) : 0
          options.push({
            wall,
            pieces,
            polygons,
            pulls,
            bound,
            x,
            y,
            room: item.room,
            name: item.name,
            tightSeats: clearances.filter((n) => n < 300).length,
            cost:
              chairPenalty +
              bedPenalty +
              Math.min(along, span - along) * 0.07 +
              (group.tv.length ? deep * 0.7 : 0),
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

class NoPlacement extends Error {}

const familyOfThree = /一家[三3]口|[三3]个?人住|[三3]口之家/
const wholeHome = /全屋|全房|整套|整个家|整屋|所有房间/
const bed = /^(?!.*沙发).*床(?!头|边)|\bbed\b/i

// Only substitute a local inventory when every part of the brief is understood.
// Sizes, named rooms, extra items, negations and other constraints stay with the model.
export function basicHomeItems(plan, request) {
  const family = familyOfThree.test(request)
  if (plan.furniture.length || (!wholeHome.test(request) && !family)) return
  const rest = request
    .replace(/[，。,.！!、\s]/g, '')
    .replace(/一家[三3]口人?|[三3]个?人住|[三3]口之家/g, '')
    .replace(/(?:一|两|二|[12])个?人(?:居住|住)?|情侣|夫妻|两口之家/g, '')
    .replace(/全屋|整屋|整个家|整套|全房|所有房间|布置|设计|摆放|安排|布局|规划|家具|一下|帮我|请/g, '')
    .replace(/(?:需要|想要|希望有|要有|要|带|有|放)?(?:一张)?(?:双人|大)?床/, '')
  if (rest || !/布置|设计|摆放|安排|布局|规划/.test(request)) return
  const items = standardItems(plan)
  const main = items.find((i) => bed.test(i.name) && i.width >= 1500)
  if (!main || !items.some((i) => i.name === '沙发') || items.length > 12) return
  if (
    family &&
    (items.filter((i) => bed.test(i.name)).length < 2 || items.filter((i) => /餐椅/.test(i.name)).length < 3)
  )
    return
  main.name = '双人床'
  return items
}

// AI suggestions are not all hard requirements. Never relax a directly supplied
// item list, a named accessory, an explicit wall, or an existing furnishing.
function* inventories(plan, items, request) {
  const basic = basicHomeItems(plan, request)
  const family = basic && familyOfThree.test(request)
  const complete =
    !basic ||
    (items.some((i) => bed.test(i.name) && i.width >= 1500 && i.depth >= 1900) &&
      items.some((i) => /衣柜|衣橱|wardrobe/i.test(i.name)) &&
      items.some((i) => /沙发|sofa/i.test(i.name)) &&
      items.some((i) => /餐桌|饭桌|dining table/i.test(i.name)) &&
      items.filter((i) => /餐椅|dining chair/i.test(i.name)).length >= (family ? 3 : 2) &&
      (!family || items.filter((i) => bed.test(i.name)).length >= 2))
  if (complete) yield { items }
  if ((!wholeHome.test(request) && !basic) || /不得省|不能少|必须全部|全部保留|一件不|一件也不/.test(request))
    return
  if (complete) {
    const optional = [
      [/电视|影音|观影|TV/i, /^(?:电视柜|电视机柜|TV stand)$/i],
      [/茶几|咖啡桌|coffee table/i, /^(?:茶几|咖啡桌|coffee table)$/i],
      [/餐边|收纳|sideboard/i, /^(?:餐边柜|sideboard)$/i],
      [/床头|床边柜|nightstand/i, /^(?:床头柜|nightstand)$/i],
    ].filter(([mentioned]) => !mentioned.test(request))
    const removed = new Set()
    for (const [, pattern] of optional) {
      const extras = items.filter((i) => pattern.test(i.name) && i.wall === 'any')
      if (!extras.length) continue
      for (const i of extras) removed.add(i)
      const next = items.filter((i) => !removed.has(i))
      if (!next.length) break
      const names = [...new Set([...removed].map((i) => i.name))].join('、')
      yield { items: next, tradeoff: '为留出活动空间，暂未摆放 AI 选配的' + names + '。' }
    }
  }
  if (family && !complete) {
    yield { items: basic, fallback: true, tradeoff: '已用本地组合补齐三人所需的床位和餐椅。' }
    return
  }
  if (basic && JSON.stringify(basic) !== JSON.stringify(items))
    yield { items: basic, fallback: true, tradeoff: '已改用基础家具组合，保留双人床、衣柜、沙发和餐桌椅。' }
}

export function furnish(plan, settings, intent, report = () => {}, ranking, request = '', prefs = {}) {
  const { items } = validateIntent(intent, plan)
  let tested = 0,
    failure,
    rejected,
    best
  for (const proposal of inventories(plan, items, request)) {
    // A basic kit replaces many pieces. Use it only when no layout worked.
    if (proposal.fallback && best) break
    try {
      const run = searchGroups(
        plan,
        settings,
        proposal.items,
        () => report(++tested, proposal.tradeoff),
        ranking,
        prefs,
      )
      if (!run.alternatives.length) {
        rejected = run
        continue
      }
      if (proposal.tradeoff) run.tradeoff = proposal.tradeoff
      const candidate = run.alternatives[0]
      const previous = best?.alternatives[0]
      // Keep the fuller set on ties, and never trade worse daily results for fewer warnings.
      if (
        !previous ||
        (compareChoices(candidate, previous, prefs) || candidate.stats.warnings - previous.stats.warnings) < 0
      )
        best = run
      if (!best.alternatives[0].stats.warnings && prefs.mode !== 'effort') break
    } catch (error) {
      if (!(error instanceof NoPlacement)) throw error
      failure = error
    }
  }
  if (best || rejected) return { ...(best || rejected), tested }
  throw failure
}
// Keep identities and order across a rearrangement, even for identical chairs.
function arrange(plan, chosen, source) {
  const pieces = chosen.flatMap((o) => o.pieces)
  const next = pieces.reduce((p, o) => placeRectangle(p, o), plan)
  if (!source) return { next }
  const replacements = new Map(
    pieces.map((piece, i) => {
      const id = piece.sourceId
      return [id, { ...next.furniture[plan.furniture.length + i], id }]
    }),
  )
  const changed = []
  next.furniture = source.furniture.map((f) => {
    const placed = replacements.get(f.id)
    if (!placed) return f
    const [x, y, u, v] = envelope(placed.parts)
    const [a, b, c, d] = envelope(f.parts)
    if (x !== a || y !== b || u !== c || v !== d || (f.angle != null && f.angle !== placed.angle))
      changed.push(f.id)
    return f.angle==null || f.frontUnknown ? {...placed,frontUnknown:true} : placed
  })
  // Swapping identical seats or shifting an item by a few mm is not a new layout.
  const matches = source.furniture.slice()
  const same = next.furniture.every((f) => {
    const bounds = envelope(f.parts)
    const i = matches.findIndex(
      (old) =>
        old.name === f.name &&
        (old.angle == null || f.angle === old.angle) &&
        envelope(old.parts).every((n, k) => Math.abs(n - bounds[k]) < 100),
    )
    if (i < 0) return false
    matches.splice(i, 1)
    return true
  })
  return { next, changed, same }
}

function searchGroups(plan, settings, items, report, ranking, prefs = {}, source, accept) {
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
        if (bed.test(o.name)) {
          const gap = windowGap([o.polygons[0]], plan.windows)
          if (gap != null) {
            o.nearWindow = Math.max(0, 800 - gap)
            if (prefs.window) o.cost += prefs.window === 'far' ? o.nearWindow * 2 : gap
          }
        }
        const preferred = prefs.reference?.filter(([name]) => name === o.name)
        if (preferred?.length)
          o.cost += Math.min(...preferred.map(([, x, y]) => Math.hypot(x - o.x, y - o.y))) / 4
        o.cost += o.polygons.reduce((sum, poly) => {
          const [x, y, u, v] = envelope([poly])
          return (
            sum +
            paths.filter(([a, b]) => a > x - 400 && a < u + 400 && b > y - 400 && b < v + 400).length * 60
          )
        }, 0)
      }
      if (!options.length)
        throw new NoPlacement(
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
  let tested = 0,
    unchanged = false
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
        // Reserve search rounds for an option away from the window, so
        // feedback can change the ranking without another expensive simulation.
        const away = !prefs.window && round % 4 === 2 ? (o.nearWindow || 0) * 2 : 0
        scores.set(
          o,
          away + o.cost + (o.failed || 0) + (round && o.wall !== preference ? 800 : 0) + repeat * 450,
        )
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
        if (
          chosen.some(
            (c) =>
              overlap([o.bound], [c.bound]) ||
              (o.pulls.length && overlap(o.pulls, c.polygons)) ||
              (c.pulls.length && overlap(c.pulls, o.polygons)),
          )
        )
          continue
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
    const { next, changed, same } = arrange(plan, chosen, source)
    if (diningIssues(next).length) continue
    if (same) {
      unchanged = true
      continue
    }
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
    const metrics = assess({ plan: next, stats }, source || plan)
    if (accept && !accept(measured, stats, metrics)) continue
    const cost =
      measured.reduce(
        (n, s, i) => n + (i === 0 ? 2 : 1) * (s.quality.warnings * 50 - s.quality.score + s.meters / 10),
        0,
      ) +
      chosen.reduce((n, o) => n + o.cost, 0) / 100
    const row = {
      plan: next,
      stats,
      cost,
      moves: [],
      changed,
      chosen,
      tightSeats: chosen.reduce((n, o) => n + o.tightSeats, 0),
      summary: describe(chosen, plan),
    }
    if (!ranking || ranking.accept(row, measured[0].grid)) {
      row.metrics = metrics
      results.push(row)
    }
  }
  if (!results.length && (accept || ranking?.summary.rejected))
    return { original, tested, items, scenes, alternatives: [] }
  if (!results.length) {
    if (unchanged) throw new NoPlacement('未找到与当前摆法明显不同、又能保持通行的方案。已保留原图。')
    const reason = tested ? '试摆后有原本能走通的路线受阻' : '家具之间或与门洞发生冲突'
    throw new NoPlacement(reason + '，未找到保留全部指定家具的摆法。原图未改动。')
  }
  const compare = (a, b) => compareChoices(a, b, prefs) || a.cost - b.cost
  const unique = [results.sort(compare)[0]]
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
    // Keep a genuinely different use of the living room. Prefer a candidate
    // that wins on a second objective over a cosmetic variation of the winner.
    const benefit = ({ metrics: m, stats }) =>
      Math.max(0, m.square - Math.max(...unique.map((r) => r.metrics.square))) +
      Math.max(0, Math.min(800, m.window) - Math.max(...unique.map((r) => r.metrics.window))) / 1000 +
      Math.max(0, Math.min(...unique.map((r) => r.stats.meters)) - stats.meters) / 10 +
      Math.max(0, Math.min(...unique.map((r) => r.metrics.moved)) - m.moved) / 2
    unique.push(
      eligible.sort(
        (a, b) =>
          ranking?.compare(a, b) || benefit(b) - benefit(a) || diversity(b) - diversity(a) || compare(a, b),
      )[0],
    )
  }
  return {
    original,
    tested,
    items,
    scenes,
    alternatives: unique.sort(compare).map(({ chosen, ...row }) => row),
  }
}

// Reconstruct dimensions in local coordinates for old rectangular drawings.
function movableItems(plan) {
  const items = []
  for (const f of plan.furniture) {
    if (f.fixed) continue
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
      continue
    }
    let width = u - x,
      depth = v - y
    const portrait = /床(?!头)|bed(?!side)/i.test(f.name)
    if (f.angle != null ? f.angle % 180 : width > depth === portrait) [width, depth] = [depth, width]
    items.push({ name: f.name, width, depth, wall: 'any', room: rooms[0].i, sourceId: f.id })
  }
  return items
}

function withoutItems(plan, items) {
  const ids = new Set(items.map((i) => i.sourceId))
  return { ...plan, furniture: plan.furniture.filter((f) => !ids.has(f.id)) }
}

export function regroup(plan, settings, limits = {}, report = () => {}, ranking) {
  const items = movableItems(plan)
  if (!items.length || items.length > 24) throw Error('请确认房间标注，重排支持 1–24 件活动家具。')
  const empty = withoutItems(plan, items)
  let run
  try {
    run = searchGroups(empty, settings, items, report, ranking, limits.prefs, plan)
  } catch (e) {
    if (!(e instanceof NoPlacement)) throw e
    const tv = items.find((o) => /电视柜|电视机柜|tv stand/i.test(o.name))
    const bed = items.find((o) => /床(?!头)|bed(?!side)/i.test(o.name))
    if (!tv || !bed || bed.room === tv.room) throw e
    tv.room = bed.room
    tv.bedroomTV = true
    run = searchGroups(empty, settings, items, report, ranking, limits.prefs, plan)
    run.tradeoff =
      '客餐厅未找到可通行的整套摆法。此预览将' +
      tv.name +
      '移到' +
      plan.rooms[bed.room].name +
      '，其余家具留在原房间。'
  }
  return { ...run, regroup: true, original: floorStats(simulateFloor(plan, settings)) }
}

// Diagnose against the original route endpoints, before temporarily lifting a group.
// The bedside table can be far from its bed after a drag, so group by room and role.
function affectedGroups(plan, items, base) {
  const points = base.routes.filter((r) => r.reason).flatMap((r) => r.ends)
  const furniture = new Map(plan.furniture.map((f) => [f.id, f]))
  const parts = (i) => furniture.get(i.sourceId).parts
  const unusable = new Set(diningIssues(plan).map((i) => i.id))
  const affected = []
  let detached = false
  for (const group of groupsFor(items)) {
    const { item, seats, night, coffee, tv } = group
    const members = [item, ...seats, ...night, ...coffee, ...tv]
    const blocks = members.some((i) => {
      const [l, t, r, b] = envelope(parts(i))
      return points.some(
        ([x, y]) => Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b)) < base.width / 2,
      )
    })
    // These are conservative layout preferences, not clearance requirements.
    const apart = (list, distance) => list.some((i) => clearance(parts(i), parts(item)).mm > distance)
    const separated =
      seats.some((s) => unusable.has(s.sourceId)) ||
      apart(night, 350) ||
      apart(seats, 500) ||
      apart(coffee, 900)
    if (separated) detached = true
    if (separated || (blocks && members.length > 1)) affected.push(...members)
  }
  return { affected, detached }
}

// Rectangular custom plans support rebuilding groups. OpenCalque and commands
// with movement limits only use translations, which preserve the original shapes.
export function optimizeLayout(plan, settings, limits = {}, report = () => {}, ranking) {
  const issues = diningIssues(plan)
  const blocked =
    '有 ' + issues.length + ' 把餐椅无法直接靠桌或拉出。未找到兼顾座位、通行和移动限制的布局，已保留原图。'
  const local = () => {
    if (issues.length)
      return { tested: 0, original: floorStats(simulateFloor(plan, settings)), alternatives: [], blocked }
    return optimizeFloor(plan, settings, limits, report, ranking)
  }
  if (
    (!issues.length && (limits.lockedIds?.length || limits.onlyIds?.length)) ||
    limits.maxMoveMm != null ||
    limits.maxItems != null
  )
    return local()
  const items = movableItems(plan)
  if (!items.length) return local()
  const grid = externalGrid(plan)
  const base = simulateFloor(plan, settings, grid)
  if (!base.routes.length) return local()
  const original = floorStats(base)
  const preferSpace = limits.focus == null && (limits.prefs?.window || limits.prefs?.mode === 'space')
  const current = { plan, stats: original }
  if (preferSpace) current.metrics = assess(current, plan)
  const { affected, detached } = affectedGroups(plan, items, base)
  const checks = new Map([[settings.scene, base]])
  function better(measured, stats, metrics) {
    if (stats.score < original.score || stats.warnings > original.warnings) return false
    if (limits.focus != null && !focusGain(base, measured[0], limits.focus)) return false
    const preferenceGain = preferSpace && compareChoices({ stats, metrics }, current, limits.prefs) < 0
    if (
      !detached &&
      stats.all <= original.all &&
      stats.warnings >= original.warnings &&
      stats.score <= original.score &&
      stats.meters >= original.meters &&
      limits.focus == null &&
      !preferenceGain
    )
      return false
    return measured.every((after) => {
      if (!checks.has(after.scene))
        checks.set(after.scene, simulateFloor(plan, { ...settings, scene: after.scene }, grid))
      return preserves(checks.get(after.scene), after)
    })
  }
  let tested = 0
  function tryGroup(target) {
    if (!target.length || target.length > 24) return
    if (
      target.some(
        (i) =>
          limits.lockedIds?.includes(i.sourceId) ||
          (limits.onlyIds?.length && !limits.onlyIds.includes(i.sourceId)),
      )
    )
      return
    try {
      const run = searchGroups(
        withoutItems(plan, target),
        settings,
        target,
        () => report(++tested),
        ranking,
        limits.prefs,
        plan,
        better,
      )
      if (run.alternatives.length) return { ...run, tested, original, regroup: true, automatic: true }
    } catch (e) {
      if (!(e instanceof NoPlacement)) throw e
    }
  }
  const repair = tryGroup(affected)
  if (repair) return repair
  if (preferSpace && items.length !== affected.length) {
    const preferred = tryGroup(items)
    if (preferred) return preferred
  }
  const linked = new Set(associations(plan).flat())
  const canSlide = plan.furniture.some((f) => !f.fixed && !linked.has(f))
  const small =
    canSlide && !issues.length
      ? optimizeFloor(plan, settings, limits, () => report(++tested), ranking)
      : { original, alternatives: [] }
  if (small.alternatives.length) return { ...small, tested }
  if (
    !preferSpace &&
    items.length !== affected.length &&
    (detached || original.warnings || base.profiles.some((p) => p.passed < p.routes.length))
  ) {
    const wider = tryGroup(items)
    if (wider) return wider
  }
  return {
    ...small,
    tested,
    blocked: issues.length
      ? blocked
      : '已复测 ' + tested + ' 套，未找到能改善通行且不增加使用限制的摆法。已保留原图。',
  }
}
