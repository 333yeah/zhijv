import { externalGrid, analyzePath } from '../layouts/external.js'
import { floorTrips } from './floorSimulation.js'
import { doorStates } from './spatial.js'
import { widths, simulate, scenarios, buildGrid, solveRoutes, options } from './simulation.js'

function sampleProfiles(plan, settings, scene, grid) {
  if (grid)
    return solveRoutes(plan, options({ ...settings, scene, priority: null, frequencies: null }), grid)
      .profiles
  return simulate(plan, { ...settings, scene, priority: null, frequencies: null }, grid).profiles
}

export function protectedRoutes(plan, settings, wide = false) {
  if (Array.isArray(plan)) {
    return Object.keys(scenarios)
      .filter((scene) => scene !== 'custom' || settings.scene === 'custom')
      .flatMap((scene) => {
        const profiles = sampleProfiles(plan, settings, scene)
        return profiles[0].routes.flatMap((_, index) => {
          const width = wide
            ? Math.max(...widths)
            : Math.max(0, ...profiles.filter((p) => !p.routes[index].reason).map((p) => p.width))
          return width ? [{ scene, index, width }] : []
        })
      })
  }
  const sets = floorTrips(plan, settings.from, settings.to).sets
  const paths = [
    ...new Map(
      Object.values(sets)
        .flat()
        .map((t) => [t.key, t]),
    ).values(),
  ]
  const grid = externalGrid(plan)
  return paths.flatMap(({ from, to }) => {
    const width = wide
      ? Math.max(...widths)
      : [...widths].reverse().find((w) => !analyzePath(grid, from, to, w).reason)
    return width ? [{ from, to, width }] : []
  })
}

export function lostRoutes(plan, paths, settings, gridOverride) {
  if (!Array.isArray(plan)) {
    const grid = gridOverride || externalGrid(plan)
    return paths.filter(({ from, to, width }) => analyzePath(grid, from, to, width).reason)
  }
  const cache = new Map()
  return paths.filter(({ scene, index, width }) => {
    if (!cache.has(scene)) cache.set(scene, sampleProfiles(plan, settings, scene, gridOverride))
    return !cache.get(scene).some((p) => p.width >= width && p.routes[index] && !p.routes[index].reason)
  })
}

export function requireWideRoutes(base, settings, ids) {
  const paths = protectedRoutes(base, settings, true)
  if (!paths.length) throw Error('缺少可核验行程，无法检查 80 cm 通行。')
  const keep = (f) => !ids.includes(f.id)
  const grid = Array.isArray(base)
    ? buildGrid(base.filter(keep), doorStates(base.filter(keep), settings.doorAngles))
    : externalGrid({ ...base, furniture: base.furniture.filter(keep) })
  const lost = lostRoutes(base, paths, settings, grid)
  if (lost.length)
    throw Error(
      '按最宽模拟档 80 cm 预检，暂时移开允许调整的家具仍有 ' +
        lost.length +
        ' 条路线受阻。已保留原图，可改为仅保持原有通行。',
    )
  return paths
}
