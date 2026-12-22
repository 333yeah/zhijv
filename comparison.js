// Both panels use the same scene and settings. Count only trips which exist
// and are reachable on both sides. Sum in centimetres to avoid rounding bias.
export function compareRoutes(before, after) {
  if (before.routes.length !== after.routes.length || before.width !== after.width)
    throw Error('比较路线时需要相同的场景和宽度')
  const previous = new Map(before.routes.map((r) => [r.id ?? r.name, r]))
  let common = 0,
    left = 0,
    right = 0
  const gained = [],
    lost = []
  for (const route of after.routes) {
    const old = previous.get(route.id ?? route.name)
    if (!old || old.count !== route.count) throw Error('比较路线时需要相同的场景、宽度和频次')
    if (old.reason && !route.reason) gained.push(route.name)
    if (!old.reason && route.reason) lost.push(route.name)
    if (old.reason || route.reason) continue
    common += route.count
    left += Math.round(old.meters * 100) * route.count
    right += Math.round(route.meters * 100) * route.count
  }
  return { common, gained, lost, left: left / 100, right: right / 100 }
}

export function walkLabel(row) {
  if (!row.common) return '没有共同可达行程，无法比较步行距离'
  const meters = (m) => Math.round(m * 10) / 10
  return '共同可达 ' + row.common + ' 次，累计步行 ' + meters(row.left) + ' → ' + meters(row.right) + ' m'
}
