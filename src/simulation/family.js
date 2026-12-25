import { sample, reserve } from '../../shared/simulation/crowd.js'
import { point, places, anchor, stand } from '../../shared/simulation/simulation.js'
import { analyzePath } from '../../shared/layouts/external.js'
import { floorTrips } from '../../shared/simulation/floorSimulation.js'
import { checkDay, seconds } from '../../shared/simulation/daySchedule.js'

export function locations({ plan, items, grid, width }) {
  if (plan) {
    const list = plan.rooms.map(({ name, x, y }) => ({ name, xy: [x, y] }))
    const { entry } = floorTrips(plan)
    if (entry && !list.some((r) => String(r.xy) === String(entry))) list.push({ name: '入户门', xy: entry })
    return list
  }
  return Object.entries(places).map(([key, name]) => {
    const i = stand(grid, anchor(items, key), width)
    return { name, xy: i < 0 ? null : point(i) }
  })
}
export function assignRooms(people, rooms) {
  const find = (re) => rooms.findIndex((r) => re.test(r.name))
  const living = find(/客厅|客餐|起居|沙发|living/i)
  const dining = find(/餐桌|餐厅|dining/i)
  const entry = find(/门厅|玄关|入户|入口|entry/i)
  const study = find(/书房|study|office/i)
  return people.map((p) => {
    const child = /儿子|女儿|孩子|学生|儿童|小孩/.test(p.name + p.role)
    const preferred = find(child ? /儿童|child/i : /老人房/i)
    const other = preferred < 0 ? find(/次卧|guest/i) : preferred
    const main = find(/主卧|master/i)
    const bed =
      (child || /老人|爷爷|奶奶|外婆|外公/.test(p.name + p.role)) && other >= 0
        ? other
        : main >= 0
          ? main
          : find(/卧|睡房|bedroom/i)
    const work = study < 0 ? bed : study
    const keys = {
      洗漱: find(/卫|浴|洗手|厕所|bath|toilet/i),
      做饭: find(/厨|kitchen/i),
      用餐: dining < 0 ? living : dining,
      出门: entry,
      回家: entry,
      休闲: living,
      学习: work,
      办公: work,
      午休: bed,
      睡觉: bed,
    }
    return { ...p, bed, events: p.events.map((e) => ({ ...e, room: keys[e.action] })) }
  })
}

// All reservations use the same 100 ms clock as the crowd simulator.
export function simulateDay(people, rooms, grid, width, speed) {
  checkDay(people)
  const walkers = [],
    free = new Map(),
    paths = new Map(),
    issues = []
  const tracks = people.map((p, i) => ({
    name: p.name,
    color: ['#285fde','#07826e','#aa5422','#8544b0','#b73169','#47556b'][i],
    home: rooms[p.bed],
    events: [],
  }))
  const queue = people.map((p, i) => ({ i, j: 0, at: p.bed, t: seconds(p.events[0].time) * 10 }))
  while (queue.length) {
    queue.sort((a, b) => a.t - b.t || a.i - b.i)
    const { i, j, at, t } = queue.shift()
    const track = tracks[i],
      e = people[i].events[j],
      from = rooms[at],
      to = rooms[e.room]
    const trip = { t, action: e.action, from, to, name: track.name, wait: 0, delay: 0, start: t, end: t }
    const key = at + '-' + e.room
    if (!paths.has(key))
      paths.set(
        key,
        !from || !to
          ? { reason: '未匹配房间' }
          : !from.xy || !to.xy
            ? { reason: '缺少可站立位置' }
            : at === e.room
              ? { points: [from.xy] }
              : analyzePath(grid, from.xy, to.xy, width),
      )
    const path = paths.get(key)
    let ready = t
    if (t >= 864000) trip.reason = '已超出当天'
    else if (path.reason) trip.reason = path.reason
    else {
      const frames = sample(path.points, speed * 100)
      const bath = e.action === '洗漱'
      const scheduled = bath ? Math.max(t, (free.get(e.room) || 0) - frames.length + 1) : t
      const walk = reserve(frames, scheduled, walkers, width)
      if (frames.length > 1) walkers.push(walk)
      trip.cells = path.cells
      trip.frames = walk.frames
      trip.start = walk.start
      trip.end = walk.start + walk.frames.length - 1
      trip.wait = scheduled - t
      trip.delay = trip.end - scheduled - frames.length + 1
      ready = trip.end + e.minutes * 600
      trip.ready = ready
      if (bath) free.set(e.room, ready)
      // A final bedtime is reached on arrival. Sleep normally continues past midnight.
      const bedtime = e.action === '睡觉' && j === people[i].events.length - 1
      if ((bedtime ? trip.end : ready) > 864000) {
        trip.reason = '跨日未完成'
        trip.wait = Math.min(trip.wait, 864000 - t)
        trip.delay = Math.min(trip.delay, 864000 - t - trip.wait)
      }
    }
    if (trip.reason || trip.wait || trip.delay) issues.push(trip)
    track.events.push(trip)
    const next = people[i].events[j + 1]
    if (next)
      queue.push({ i, j: j + 1, at: trip.reason ? at : e.room, t: Math.max(ready, seconds(next.time) * 10) })
  }
  return { tracks, issues }
}
export function frameAt(track, t) {
  const e = track.events.findLast((e) => e.t <= t)
  if (!e) return { xy: track.home?.xy, label: '休息' }
  if (e.reason && !e.frames) return { xy: e.from?.xy, label: e.reason }
  if (t < e.start) return { xy: e.from.xy, label: e.wait ? '等待洗漱' : '等待通行' }
  if (t < e.end) {
    const i = Math.floor(t - e.start),
      f = t - e.start - i
    const xy = e.frames[i].map((n, k) => n + (e.frames[i + 1][k] - n) * f)
    return { xy, label: '前往' + e.to.name, path: e.frames }
  }
  if (e.action === '出门') return { label: '外出' }
  return { xy: e.to.xy, label: t >= e.ready && e.action !== '睡觉' ? e.to.name : e.action + ' · ' + e.to.name }
}

// Re-test the last confirmed routine locally. Never put names or schedules in a search query.
export function dayCheck(routine, grid, items, plan) {
  const { people, width, speed } = routine
  const rooms = locations({ plan, items, grid, width })
  const { tracks, issues } = simulateDay(people, rooms, grid, width, speed)
  const failed = tracks.flatMap((t, i) => t.events.flatMap((e, j) => e.reason ? [i + '/' + j] : []))
  return {
    failed,
    blocked: failed.length,
    seconds: issues.reduce((sum, e) => sum + e.wait + e.delay, 0) / 10,
  }
}
