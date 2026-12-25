import { activities, checkDay } from './daySchedule.js'

const pad = (n) => String(n).padStart(2, '0')
const clock = (n) => pad(Math.floor(n / 60)) + ':' + pad(n % 60)
const child = /孩子|小孩|儿子|女儿|学生|小朋友/
const elder = /奶奶|爷爷|外公|外婆|老人|退休/
const atHome = /在家|居家|全职|退休/
const evening = /下午|晚上|傍晚|晚间/
const defaultMinutes = {
  洗漱: 10,
  做饭: 30,
  用餐: 20,
  出门: 0,
  回家: 0,
  休闲: 30,
  学习: 45,
  办公: 90,
  午休: 30,
  睡觉: 0,
}

function minutes(time) {
  const m = typeof time === 'string' && time.trim().match(/^(\d{1,2})[:：](\d{1,2})$/)
  if (m && +m[1] < 24 && +m[2] < 60) return +m[1] * 60 + +m[2]
}
function clean(s, max) {
  return typeof s === 'string' ? s.trim().slice(0, max) : ''
}

// Best effort for offline use. Keep only cues that can be confirmed in the editor.
const digits = '零一二三四五六七八九'
function number(s) {
  if (!s) return 0
  if (/^\d+$/.test(s)) return Number(s)
  if (s === '两') return 2
  if (!s.includes('十')) return digits.indexOf(s)
  const [a, b] = s.split('十')
  return (a ? digits.indexOf(a) : 1) * 10 + (b ? digits.indexOf(b) : 0)
}
const names = [
  ['我', /我(?!们|的?(?:老婆|老公|对象|爱人|妻子|丈夫|孩子|女儿|儿子|奶奶|爷爷|爸|妈|家))/],
  ['爱人', /老婆|老公|对象|爱人|妻子|丈夫|伴侣|媳妇/],
  ['孩子', /孩子|小孩|儿子|女儿|小朋友/],
  ...['奶奶', '爷爷', '外婆', '外公', '爸爸', '妈妈'].map((n) => [n, new RegExp(n)]),
]
function localProfiles(text) {
  const group = /夫妻|两口子|夫妇/.test(text)
  const people = []
  for (const [name, re] of names) {
    if (!re.test(text) && !(group && ['我', '爱人'].includes(name))) continue
    const count = child.test(name) && /[两二2]个(?:孩子|小孩|儿子|女儿)/.test(text) ? 2 : 1
    for (let i = 0; i < count; i++)
      people.push({
        name: count === 1 ? name : name + (i + 1),
        role: child.test(name)
          ? '孩子'
          : elder.test(name)
            ? '长辈'
            : /上班|下班/.test(text)
              ? '上班族'
              : '家庭成员',
        events: [],
      })
  }
  const size = number(text.match(/([一二两三四五六1-6])(?:口人?|人住|个人住)/)?.[1])
  while (people.length < Math.max(1, size))
    people.push({ name: '成员' + (people.length + 1), role: '待确认', events: [] })
  const commute = text.match(
    /(?:通勤|车程|路上)(?:大概|约|需要|要)?(半小时|[0-9一二两三四五六七八九十]+分钟)/,
  )
  if (commute)
    for (const p of people) p.commute = commute[1] === '半小时' ? 30 : number(commute[1].slice(0, -2))
  let active = [],
    pm = false
  for (const part of text.replace(/[ \t]+/g, '').split(/[，,。；;！!？?\n]/)) {
    const mentioned = names.filter(([, re]) => re.test(part))
    if (mentioned.length) active = people.filter((p) => mentioned.some(([n]) => p.name.startsWith(n)))
    if (/早上|上午|早晨|清晨/.test(part)) pm = false
    if (evening.test(part)) pm = true
    const targets = active.length ? active : people
    if (/全天在家|一天都在家|整天在家|不出门|居家办公|在家办公/.test(part))
      for (const p of targets) {
        p.home = true
        p.role = /办公/.test(part) ? '居家办公' : '全天在家'
      }
    if (/做饭|煮饭|做午饭|做午餐/.test(part))
      for (const p of targets)
        p.events.push((/晚/.test(part) ? '17:30' : /早/.test(part) ? '06:30' : '11:30') + ' 做饭 30')
    for (const m of part.matchAll(
      /([\d零一二两三四五六七八九十]{1,3})(?:[:：点时])(半|[\d零一二三四五六七八九十]{1,3})?分?(?:钟)?(?:就|一起|都|才|左右|先)*(走|出门|出发|起床|回家|到家|回来|下班|上班|睡觉)/g,
    )) {
      let h = number(m[1]),
        min = m[2] === '半' ? 30 : number(m[2])
      const action = m[3]
      if (h < 0 || h > 23 || min < 0 || min > 59) continue
      if (h < 12 && (pm || /下班|睡觉/.test(action) || (/回|到家/.test(action) && h <= 8))) h += 12
      const key =
        {
          起床: 'wake',
          上班: 'work',
          下班: 'offWork',
          睡觉: 'sleep',
          回家: 'back',
          回来: 'back',
          到家: 'back',
        }[action] || 'leave'
      const together = /一起|我们都|都是|全家/.test(part)
      const who = together || !active.length ? people.filter((p) => !elder.test(p.name) && !p.home) : targets
      for (const p of who) p[key] = clock(h * 60 + min)
    }
  }
  return people
}

function readEvent(line) {
  if (typeof line === 'string') {
    const [time, action, n] = line.trim().split(/\s+/)
    line = { time, action, minutes: n }
  }
  const t = minutes(line?.time),
    action = line?.action
  if (t === undefined || !activities.includes(action)) return
  const n = ['string', 'number'].includes(typeof line.minutes) ? Number(line.minutes) : NaN
  return { t, action, minutes: Number.isInteger(n) && n >= 0 && n <= 720 ? n : defaultMinutes[action] }
}

// Build each person's schedule independently. Reserve departures and arrivals
// before adding suggested activities, so pruning can never split a trip.
function buildPerson(raw, index, notes) {
  const name = clean(raw.name, 16) || '成员' + (index + 1),
    role = clean(raw.role, 32) || '待确认'
  const label = name + role
  const source = Array.isArray(raw.events) ? raw.events : []
  const valid = source
    .map(readEvent)
    .filter(Boolean)
    .sort((a, b) => a.t - b.t)
  let repaired = valid.length !== source.length
  const byTime = new Map()
  const put = (t, action, duration = defaultMinutes[action]) => {
    if (t < 0 || t >= 1440 || byTime.has(t)) return false
    byTime.set(t, { time: clock(t), action, minutes: duration })
    return true
  }
  const trips = []
  let pending
  if (raw.home !== true) {
    const travel = valid.filter((e) => ['出门', '回家'].includes(e.action))
    const work = minutes(raw.work),
      off = minutes(raw.offWork)
    const commute = Number.isInteger(raw.commute) && raw.commute >= 0 && raw.commute <= 240 ? raw.commute : 30
    let leave = minutes(raw.leave),
      back = minutes(raw.back)
    if (leave === undefined && travel.length === 0 && work !== undefined) leave = Math.max(0, work - commute)
    if (off !== undefined && back === undefined && travel.length < 3) {
      back = Math.min(1439, off + commute)
      notes.push(
        name + ' ' + clock(off) + ' 下班，按通勤 ' + commute + ' 分钟暂估 ' + clock(back) + ' 到家。',
      )
    }
    if (leave !== undefined || back !== undefined) {
      // A profile and model-generated travel events can describe the same trip.
      if (leave === undefined) leave = travel.find((e) => e.action === '出门')?.t
      if (back === undefined) back = travel.find((e) => e.action === '回家')?.t
      if (leave === undefined || back === undefined) repaired = true
      travel.splice(
        0,
        travel.length,
        { t: leave ?? Math.max(0, Math.min(480, back - 60)), action: '出门' },
        { t: back ?? Math.min(1439, Math.max(1080, leave + 60)), action: '回家' },
      )
    } else if (!travel.length && !atHome.test(label) && /上班族|学生/.test(role) && !valid.length) {
      travel.push({ t: 480, action: '出门' }, { t: 1080, action: '回家' })
      repaired = true
    }
    for (const e of travel) {
      if (e.action === '出门') {
        if (pending === undefined) pending = e.t
        else repaired = true
      } else {
        if (pending === undefined) {
          pending = Math.max(0, Math.min(480, e.t - 60))
          repaired = true
        }
        if (e.t > pending && pending > (trips.at(-1)?.[1] ?? -1) && trips.length < 6)
          trips.push([pending, e.t])
        else repaired = true
        pending = undefined
      }
    }
    if (pending !== undefined) {
      if (pending < 1439 && trips.length < 6)
        trips.push([pending, Math.min(1439, Math.max(1080, pending + 60))])
      repaired = true
    }
  }
  for (const [a, b] of trips) {
    put(a, '出门')
    put(b, '回家')
  }
  const away = (t) => trips.some(([a, b]) => a <= t && t <= b)
  for (const { t, action, minutes: n } of valid) {
    if (action === '出门' || action === '回家' || away(t)) continue
    if (byTime.size >= 14 || !put(t, action, n)) repaired = true
  }
  if (!valid.length || raw.suggest === true || byTime.size < 3) {
    const start = trips[0]?.[0] ?? 480
    const wake = minutes(raw.wake) ?? Math.max(0, start - 60)
    const sleep = minutes(raw.sleep) ?? (child.test(label) ? 1290 : 1350)
    const home = trips.at(-1)?.[1] ?? 1050
    const targets = [
      [wake, '洗漱'],
      [wake + 25, '用餐'],
      [720, '用餐'],
      [Math.max(1110, home + 10), '用餐'],
      [sleep - 25, '洗漱'],
      [sleep, '睡觉'],
    ]
    if (/办公/.test(label)) targets.push([540, '办公'], [840, '办公'])
    else targets.push([780, '午休'], [Math.max(1150, home + 40), child.test(label) ? '学习' : '休闲'])
    for (const [t, action] of targets) {
      if (byTime.size >= 14 || t < wake || t > sleep || away(t)) continue
      if ([...byTime].some(([s, e]) => Math.abs(s - t) < 10 || (e.action === action && Math.abs(s - t) < 90)))
        continue
      put(t, action)
    }
  }
  if (!byTime.size) {
    put(420, '洗漱')
    repaired = true
  }
  if (repaired) notes.push(name + '的部分活动有缺失或冲突，已整理，请核对。')
  const events = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time))
  return { name, role, events }
}

export function draftDay(text, rows) {
  const notes = []
  let usable = Array.isArray(rows)
    ? rows.filter((p) => p && typeof p === 'object' && (clean(p.name, 16) || Array.isArray(p.events)))
    : []
  const local = !usable.length
  const hints = localProfiles(text)
  if (local) usable = hints
  else {
    // Trust a quoted arrival over a predicted one. Finishing work is not arriving home.
    usable = usable.map((p) => {
      const name = clean(p.name, 16)
      const hint = hints.find(
        (h) => h.name === name || names.some(([key, re]) => key === h.name && re.test(name)),
      )
      const fields = { ...p }
      if (hint?.offWork && !hint.home) {
        fields.offWork = hint.offWork
        const quote = clean(p.backQuote, 80)
        if (!hint.back && (!quote || !text.includes(quote))) fields.back = undefined
      }
      if (hint?.back && hint.offWork) fields.back = hint.back
      if (
        hint &&
        !hint.home &&
        minutes(fields.leave) === undefined &&
        hint.leave &&
        !(Array.isArray(p.events) && p.events.some((e) => typeof e === 'string' && e.includes('出门')))
      )
        fields.leave = hint.leave
      if (!/通勤|路上|车程|坐车|地铁|分钟到家/.test(text)) fields.commute = undefined
      return fields
    })
  }
  if (!local && hints.length > usable.length) notes.push('描述中可能还有其他成员，请核对人数。')
  if (usable.length > 6) notes.push('最多模拟 6 人，仅保留前 6 位，请核对。')
  if (!local && rows.length !== usable.length) notes.push('有成员未能识别，可在下方手动添加。')
  const people = usable.slice(0, 6).map((p, i) => buildPerson(local ? { ...p, suggest: true } : p, i, notes))
  return { people: checkDay(people), notes, local }
}
