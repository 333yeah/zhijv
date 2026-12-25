// Prioritized time reservations on fixed A* paths. Each tick represents 0.1 s.
// Both disks travel throughout a tick, so test closest relative approach,
// not just the positions at the beginning and end.
function intersects(a, b, c, d, diameter) {
  const x = a[0] - c[0],
    y = a[1] - c[1]
  const u = b[0] - d[0] - x,
    v = b[1] - d[1] - y
  const t = Math.min(1, Math.max(0, -(x * u + y * v) / (u * u + v * v || 1)))
  return (x + t * u) ** 2 + (y + t * v) ** 2 < diameter ** 2
}
export function sample(points, step) {
  const frames = [points[0]]
  let remaining = step
  for (let j = 1; j < points.length; j++) {
    const [x, y] = points[j - 1],
      dx = points[j][0] - x,
      dy = points[j][1] - y
    const distance = Math.hypot(dx, dy)
    while (remaining <= distance) {
      frames.push([x + (dx * remaining) / distance, y + (dy * remaining) / distance])
      remaining += step
    }
    remaining -= distance
  }
  if (remaining < step - 1e-6) frames.push(points.at(-1))
  return frames
}
export function reserve(path, scheduled, others, width) {
  const end = Math.max(0, ...others.map((o) => o.start + o.frames.length))
  const blocked = (a, b, time) =>
    others.some((o) => {
      const i = time - o.start
      const c = o.frames[i],
        d = o.frames[i + 1]
      return (c || d) && intersects(a, b, c || d, d || c, width)
    })
  // A walker yields in place. If an oncoming walker will occupy that
  // position too, retry from outside the path after the conflict.
  let start = scheduled
  while (start <= end) {
    const frames = [path[0]]
    let i = 1
    while (i < path.length) {
      const t = start + frames.length - 1,
        here = frames.at(-1)
      if (!blocked(here, path[i], t)) frames.push(path[i++])
      else if (!blocked(here, here, t)) frames.push(here)
      else {
        start = t + 1
        break
      }
    }
    if (i === path.length) return { start, frames }
  }
  return { start, frames: path }
}
export function runCrowd({ routes, people, interval, speed, width, priority }) {
  const usable = routes.filter((r) => !r.reason && r.points.length > 1)
  if (usable.includes(routes[priority])) usable.unshift(...usable.splice(usable.indexOf(routes[priority]), 1))
  const walkers = []
  for (let i = 0; usable.length && i < people; i++) {
    const r = usable[i % usable.length]
    const reverse = Math.floor(i / usable.length) % 2 === 1
    const path = sample(reverse ? [...r.points].reverse() : r.points, speed * 100)
    const scheduled = i * interval * 10
    const { start, frames } = reserve(path, scheduled, walkers, width)
    walkers.push({
      name: reverse ? r.name.split(' → ').reverse().join(' → ') : r.name,
      start,
      frames,
      scheduled,
      wait: (start - scheduled + frames.length - path.length) / 10,
    })
  }
  return {
    walkers,
    seconds: Math.max(0, ...walkers.map((w) => w.start + w.frames.length - 1)) / 10,
    wait: Math.round(walkers.reduce((n, w) => n + w.wait, 0) * 10) / 10,
    delayed: walkers.filter((w) => w.wait > 0).length,
  }
}
const cache = new WeakMap()
export function crowd(result) {
  if (!cache.has(result)) cache.set(result, runCrowd(result))
  return cache.get(result)
}
