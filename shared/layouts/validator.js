import { clauses as splitClauses } from '../planning/clauses.js'
import { observe, spatialScene } from './relations.js'
import { lostRoutes } from '../simulation/protectedRoutes.js'
import { measureAlignment, alignmentText } from './alignment.js'
import { entities, differences, mentions } from '../planning/spatialMemory.js'
import { diningIssues } from './dining.js'
import { inspect, measure, blocked, wallNames } from './layout.js'
import { clearance, overlap } from './geometry.js'
import { places, simulate } from '../simulation/simulation.js'
import { floorTrips } from '../simulation/floorSimulation.js'
import { externalGrid, analyzePath } from './external.js'

const unit = { mm: 1, 毫米: 1, cm: 10, 厘米: 10, 公分: 10, m: 1000, 米: 1000 }
const lengthPattern = /(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(毫米|厘米|公分|米|mm|cm|m)/gi
const fixtures = [
  ...blocked.map(([name]) => [name, name]),
  ...Object.entries(wallNames).map(([id, n]) => [n, id]),
  ['墙面', 'wall'],
  ['墙', 'wall'],
]
const direction = { 左: ['x', -1], 右: ['x', 1], 上: ['y', -1], 下: ['y', 1] }
function count(value) {
  const digit = (v) => '零一二三四五六七八九'.indexOf(v.replace('两', '二'))
  if (/^\d+$/.test(value)) return Number(value)
  const [a, b] = value.split('十')
  return b == null ? digit(a) : (a ? digit(a) : 1) * 10 + (b ? digit(b) : 0)
}
const comparator = (text) =>
  /最多|不超过|不能超过|至多|以内|上限|不大于|≤/.test(text)
    ? '≤'
    : /至少|不少于|不能少于|不低于|不小于|以上|最少|≥/.test(text)
      ? '≥'
      : /大于|超过|>/.test(text)
        ? '>'
        : /小于|</.test(text)
          ? '<'
          : '='

// An explicit group translation has no free coordinates for the model to choose.
// Resolve only fully named groups, leaving complex requests to the normal planner.
export function groupTranslation(text, plan) {
  const match = text.replace(/\s/g, '').match(
    /^(?:请)?(?:把|将)?(.+?)(?:整体|一起|统一)(?:向|往|朝)?([上下左右])(?:平移|移动?|挪动?)(\d+(?:\.\d+)?)(毫米|厘米|公分|米|mm|cm|m)[。！!]?$/i,
  )
  if (!match) return
  const [, subject, side, amount, suffix] = match
  const items = entities(plan)
  const ids = new Set()
  for (const word of subject.split(/和|与|及|、/)) {
    const name = word.replace(/^(?:所有|全部)的?/, '')
    const found = items.filter(i => i.name === name || (name === '餐桌' && i.name.endsWith('餐桌')))
    if (!found.length || (found.length > 1 && word === name)) return
    for (const i of found) ids.add(i.id)
  }
  const mm = Math.round(Number(amount) * unit[suffix.toLowerCase()] * 1000) / 1000
  if (ids.size < 2 || !Number.isSafeInteger(mm) || mm <= 0) return
  const [axis, sign] = direction[side]
  return [...ids].map(id => ({ op: 'move', id, dx: 0, dy: 0, ['d' + axis]: mm * sign }))
}

// Extract constraints independently of tool arguments. The model may omit a
// restriction, convert units incorrectly, or choose a different object.
export function requirements(text, plan, ref, inherited = []) {
  const items = entities(plan)
  const rules = inherited.filter((r) => r.persist)
  let focus = ref.id
  const clauses = splitClauses(text.replace(/\s+/g, ''))
  if (ref.sameDirection && ref.last?.length === 1) {
    const { id, dx, dy } = ref.last[0]
    rules.push({ type: 'direction', id, dx, dy, quote: '沿用上次移动方向' })
  }
  for (const quote of clauses.filter(Boolean)) {
    const soft = /尽量|最好|优先|希望能|尽可能/.test(quote)
    const names = mentions(quote, items, focus)
    const ids = names.map((m) => m.id).filter(Boolean)
    const id = /它(?!们)|这件/.test(quote)
      ? ref.id
      : names.some((n) => n.ambiguous)
        ? undefined
        : ids[0] || focus
    const add = (type, fields = {}, persist = false) => {
      const rule = { type, quote, soft, persist, ...fields }
      if (type === 'move' && fields.op === '=') {
        const first = rules.find(
          (r) =>
            r.type === type && r.id === fields.id && r.key === fields.key && r.op === '=' && r.soft === soft,
        )
        if (first) {
          first.value += first.sign * fields.sign * fields.value
          first.quote += '，' + quote
          return
        }
      }
      if (!rules.some((r) => JSON.stringify(r) === JSON.stringify(rule))) rules.push(rule)
    }
    const start = rules.length
    if (
      /保留|锁定|不能动|别动|不动|不挪|不许动|保持.{0,12}(?:原位|不变)|(?:不能|不要|不许|不可|别|禁止)(?:再)?(?:移动|挪|调整|转动|旋转|动|改动|删除)/.test(
        quote,
      )
    ) {
      if (!/座位/.test(quote))
        for (const target of names.length ? names.map((n) => n.id) : [id]) add('lock', { id: target }, true)
    }
    if (/只(?:能|允许|可)?(?:移动|动|挪|调整)/.test(quote))
      add('only', { ids: ids.length ? ids : [id] }, true)
    if (/不减少座位|保留.*座位|不要减少座位/.test(quote)) add('seats', { value: 0 }, true)
    const extraSeats = quote.match(/(?:新增|添加|增加|加)([一二两三四五六七八九十\d]+)个?座位/)
    if (extraSeats) add('seats', { value: count(extraSeats[1]) })
    const moveCount = quote.match(/最多(?:移动|调整|挪)?([一二两三四五六七八九十\d]+)件/)
    if (moveCount) add('maxItems', { value: count(moveCount[1]) })
    if (/无碰撞|不能重叠|不要有碰撞|没有碰撞/.test(quote)) add('collision', {}, true)
    const rotation = quote.match(/(?:旋转|转动|转)(?:一下)?(\d+)(?:度|°)/)
    if (rotation) {
      const created = rules.findLast((r) => r.type === 'add' && r.value === 1)
      const ref =
        created && (!names.length || names.some((n) => n.word.includes(created.word)))
          ? { newWord: created.word }
          : { id }
      add('rotate', { ...ref, value: Number(rotation[1]) * (/逆时针/.test(quote) ? -1 : 1) })
    }
    if (/(?:删除|移除|去掉|删掉)/.test(quote) && !/不|别/.test(quote)) {
      for (const target of ids.length ? ids : [id]) add('remove', { id: target })
    }
    const addition = quote.match(
      /(?:添加|新增|增加|加|添|放入)([一二两三四五六七八九十\d]+)?[个张把件套]?([^，]*)/,
    )
    if (addition && !/刚|上次|最近|不要|不再|别|距离|绕行|最多增加/.test(quote)) {
      const word = mentions(addition[2], items)[0]?.word
      if (word) add('add', { word: word.replace(/子$/, ''), value: addition[1] ? count(addition[1]) : 1 })
    }
    for (const match of quote.matchAll(lengthPattern)) {
      const value =
        Math.round((Number(match[1]) || count(match[1])) * unit[match[2].toLowerCase()] * 1000) / 1000
      const prefix = quote
        .slice(0, match.index)
        .split(/并|且|再|之后|然后/)
        .at(-1)
      const op = comparator(
        prefix + quote.slice(match.index + match[0].length, match.index + match[0].length + 2),
      )
      const axis = prefix.match(
        /(?:往|向|朝)?([上下左右])(?:移动?|挪动?|平移|调整)?(?:了|至少|最多|不超过)?$/,
      )
      if (axis) {
        const [key, sign] = direction[axis[1]]
        const target = names.filter((n) => n.index < match.index && n.id).at(-1)?.id || id
        add('move', { id: target, key, sign, value, op })
      } else if (ref.sameDirection && /方向/.test(prefix)) {
        add('travel', { id, value, op })
      } else if (
        /通道|通行|走廊|过道|动线|路径|走道|通路/.test(prefix) ||
        /(?:米|cm|mm)(?:的)?(?:通道|过道)/i.test(quote)
      ) {
        const ends = Object.entries(places)
          .filter(([, name]) => quote.includes(name))
          .sort((a, b) => quote.indexOf(a[1]) - quote.indexOf(b[1]))
          .map(([key]) => key)
        add('route', { value, ends, op: op === '=' ? '≥' : op }, true)
      } else if (/距离|净距|间距|相距|间隔|离|距|留出|之间/.test(prefix) || /净距|间距/.test(quote)) {
        const fixture = fixtures.find(([n]) => quote.includes(n))?.[1]
        const pair =
          ids.length >= 2
            ? ids
            : fixture
              ? [id, fixture]
              : ids.length && focus && ids[0] !== focus
                ? [focus, ids[0]]
                : ref.pair || []
        const created = rules.findLast((r) => r.type === 'add' && r.value === 1)
        if (created && !fixture && pair.length < 2) {
          add('distance', { id: ids[0] || focus, newWord: created.word, value, op }, true)
        } else add('distance', { id: pair[0], target: pair[1], value, op }, true)
      } else if (op === '≤' && /位移|挪|移|最多|不超过/.test(prefix)) {
        add('maxMove', { value, id: ids[0] })
      } else if (/必须|至少|保证|不超过|最多|不低于/.test(prefix)) add('unknown')
    }
    const vagueMove = quote.match(/(?:向|往|朝)([上下左右])(?:移|挪|一点)|([上下左右])(?:移|挪)/)
    if (
      vagueMove &&
      !/不|别|禁止/.test(quote) &&
      !rules.some((r) => r.type === 'move' && r.quote.includes(quote))
    ) {
      const [key, sign] = direction[vagueMove[1] || vagueMove[2]]
      add('move', { id, key, sign, value: 0, op: '>' })
    }
    if (rules.length === start && /更开阔|更舒服|更舒适|更温馨|更美观|更宽敞|采光更好/.test(quote))
      add('unknown', { soft: true })
    else if (
      rules.length === start &&
      /必须|务必|确保|至少|保证|不得|不能|不许|绝对|不低于/.test(quote) &&
      !/只能移动/.test(quote)
    )
      add('unknown')
    if (ids.length && !/距离|净距|间距/.test(quote)) focus = ids[0]
  }
  return rules
}

const compare = (n, op, m) => ({ '≥': n >= m, '≤': n <= m, '=': n === m, '>': n > m, '<': n < m })[op]
function routesAt(plan, settings, rule) {
  const { value: width, ends, op } = rule
  if (width < 500 || width > 1200 || !Number.isInteger(width) || op !== '≥') return
  if (Array.isArray(plan)) {
    const scope =
      ends.length === 2
        ? { scene: 'custom', from: ends[0], to: ends[1], frequencies: null, priority: null }
        : {}
    return simulate(plan, { ...settings, ...scope, width }).routes
  }
  const grid = externalGrid(plan)
  let paths = floorTrips(plan, settings.from, settings.to).sets[settings.scene]
  if (ends.length === 2) {
    const [from, to] = ends.map((key) => plan.rooms.find((r) => r.name === places[key]))
    if (!from || !to) return
    paths = [{ from: [from.x, from.y], to: [to.x, to.y] }]
  }
  return paths.map((t) => analyzePath(grid, t.from, t.to, width))
}

// A relation to a new item can only be bound once the placement has an ID.
// Keep that exact ID when the user continues with the same candidate.
export function bindCreated(rules, before, after) {
  if (!rules.some((r) => r.newWord)) return rules
  const ids = new Set(entities(before).map((i) => i.id))
  const fresh = entities(after).filter((i) => !ids.has(i.id))
  return rules.map((r) => {
    if (!r.newWord) return r
    const matches = fresh.filter((i) => i.name.includes(r.newWord))
    if (matches.length !== 1) return r
    const { newWord, ...rest } = r
    return r.type === 'rotate' ? { ...rest, createdId: matches[0].id } : { ...rest, target: matches[0].id }
  })
}
export function verifyRequirements(before, after, rules, settings = {}) {
  const base = entities(before),
    next = entities(after)
  const changes = differences(base, next)
  const find = (id) => next.find((i) => i.id === id)
  const original = (id) => base.find((i) => i.id === id)
  const checks = []
  const sample = Array.isArray(after)
  if (sample) {
    const existing = inspect(before)
    const fresh = inspect(after).filter((i) => !existing.some((j) => j.id === i.id && j.target === i.target))
    checks.push({
      quote: '无新增碰撞或越界',
      status: fresh.length ? 'fail' : 'pass',
      detail: fresh.map((i) => i.message).join('、'),
    })
  } else {
    const overlaps = next.filter(
      (i) =>
        changes.some((c) => c.id === i.id) &&
        (i.parts.flat().some(([x, y]) => x < 0 || y < 0 || x > after.width || y > after.height) ||
          overlap(i.parts, after.walls) ||
          after.doors.some((d) => overlap(i.parts, [d.zone])) ||
          next.some((j) => i.id !== j.id && overlap(i.parts, j.parts))),
    )
    checks.push({
      quote: '调整家具无碰撞或越界',
      status: overlaps.length ? 'fail' : 'pass',
      detail: overlaps.map((i) => i.name).join('、'),
    })
  }
  for (const r of bindCreated(rules, before, after)) {
    const a = original(r.id),
      b = find(r.id)
    let pass, detail
    try {
      switch (r.type) {
        case 'preserveAccess': {
          if (!Array.isArray(r.paths)) break
          const lost=lostRoutes(after,r.paths,settings)
          pass=lost.length===0
          detail=r.wide ? '80 cm 模拟档可达 '+(r.paths.length-lost.length)+'/'+r.paths.length+' 条路线' : lost.length ? lost.length+' 条原有路线受阻' : '日常、夜间、聚餐和已选路线无新增受阻'
          break
        }
        case 'relation': {
          const fact=observe(spatialScene(after),r)
          if(typeof fact.actual==='boolean') pass=fact.actual===r.expected
          detail=fact.detail
          break
        }
        case 'spatialScope': {
          pass=changes.every(c=>c.op==='change' && !original(c.id)?.fixed &&
            ((!c.dx && !c.dy) || r.move.includes(c.id)) &&
            (!c.angle || r.rotate.includes(c.id)) &&
            (r.move.includes(c.id) || r.rotate.includes(c.id)))
          detail='仅调整 '+[...new Set([...r.move,...r.rotate])].map(id=>original(id)?.name).join('、')
          break
        }
        case 'alignment': {
          const rows = measureAlignment(after,r.id,r.door)
          pass = rows.some(row=>row.aligned) === r.expected
          detail = b.name + ' · ' + alignmentText(rows)
          break
        }
        case 'lock':
          if (a) pass = !!b && !changes.some((c) => c.id === r.id)
          detail = a?.name
          break
        case 'only':
          if (r.ids.every(original)) pass = changes.every((c) => r.ids.includes(c.id) && c.op === 'change')
          break
        case 'maxItems':
          pass = changes.length <= r.value
          detail = changes.length + ' 件'
          break
        case 'maxMove': {
          const moved = changes.filter((c) => c.op === 'change' && (!r.id || r.id === c.id))
          const max = Math.max(0, ...moved.map((c) => Math.hypot(c.dx, c.dy)))
          pass = max <= r.value && (!r.id || !!b)
          detail = Math.round(max * 10) / 10 + ' mm'
          break
        }
        case 'direction':
          if (a && b)
            pass = Math.sign(b.x - a.x) === Math.sign(r.dx) && Math.sign(b.y - a.y) === Math.sign(r.dy)
          break
        case 'travel':
          if (a && b) pass = compare(Math.hypot(b.x - a.x, b.y - a.y), r.op, r.value)
          break
        case 'move':
          if (a && b) {
            const n = (b[r.key] - a[r.key]) * r.sign
            pass = compare(n, r.op, r.value)
            detail = a.name + ' ' + n + ' mm（目标 ' + r.op + ' ' + r.value + ' mm）'
          }
          break
        case 'rotate':
          if (r.createdId && find(r.createdId)) pass = (find(r.createdId).angle - r.value) % 360 === 0
          else if (a && b) pass = (b.angle - a.angle - r.value) % 360 === 0
          break
        case 'remove':
          if (a) pass = !b
          break
        case 'add': {
          const n = next.filter((i) => !original(i.id) && i.name.includes(r.word)).length
          pass = n === r.value
          detail = '新增 ' + n + ' 件'
          break
        }
        case 'distance': {
          if (!b || !r.target) break
          const n = sample ? measure(after, r.id, r.target).mm : clearance(b.parts, find(r.target).parts).mm
          pass = compare(n, r.op, r.value)
          detail =
            b.name +
            '到' +
            (find(r.target)?.name || wallNames[r.target] || r.target) +
            ' ' +
            Math.round(n * 10) / 10 +
            ' mm（目标 ' +
            r.op +
            ' ' +
            r.value +
            ' mm）'
          break
        }
        case 'route': {
          const routes = routesAt(after, settings, r)
          if (!routes?.length) break
          const ok = routes.filter((t) => !t.reason).length
          pass = ok === routes.length
          detail = r.value + ' mm 通行模拟，' + ok + '/' + routes.length + ' 条路线可达'
          break
        }
        case 'diningAccess': {
          const issues = diningIssues(after)
          pass = !issues.length
          detail = pass ? '餐椅可直接靠桌，椅背留有至少 30 cm 空间' : issues.map(i=>i.detail).join('、')
          break
        }
        case 'collision':
          if (sample) pass = !inspect(after).length
          break
        case 'seats': {
          const seats = (items) =>
            items.reduce(
              (n, i) => n + ({ dining: 6, chair: 1, office: 1, armchair: 1, couch: 2 }[i.key] || 0),
              0,
            )
          if (sample && !changes.some((c) => c.op === 'remove' && original(c.id)?.key === 'sofa'))
            pass = seats(next) >= seats(base) + r.value
          break
        }
      }
    } catch {
      // Missing landmarks or an unsupported metric cannot establish compliance.
      pass = undefined
    }
    checks.push({
      quote: r.quote,
      soft: r.soft,
      status: pass == null ? 'unknown' : pass ? 'pass' : 'fail',
      detail,
    })
  }
  return { passed: checks.every((c) => c.soft || c.status === 'pass'), checks }
}

export function verificationText(result) {
  return result.checks
    .map(
      (c) =>
        (c.soft ? '偏好 · ' : '') +
        { pass: '已满足', fail: '未满足', unknown: '无法验证' }[c.status] +
        '「' +
        c.quote +
        '」' +
        (c.detail ? ' · ' + c.detail : ''),
    )
    .join('\n')
}
