import { externalGrid, analyzePath } from '../layouts/external.js'
import { floorTrips } from './floorSimulation.js'
import { widths, simulate, scenarios } from './simulation.js'

function sampleProfiles(plan, settings, scene) {
  return simulate(plan, { ...settings, scene, priority: null, frequencies: null }).profiles
}

export function protectedRoutes(plan, settings) {
  if (Array.isArray(plan)) {
    return Object.keys(scenarios)
      .filter((scene) => scene !== 'custom' || settings.scene === 'custom')
      .flatMap((scene) => {
        const profiles = sampleProfiles(plan, settings, scene)
        return profiles[0].routes.flatMap((_, index) => {
          const width = Math.max(0, ...profiles.filter((p) => !p.routes[index].reason).map((p) => p.width))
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
    const width = [...widths].reverse().find((w) => !analyzePath(grid, from, to, w).reason)
    return width ? [{ from, to, width }] : []
  })
}

export function lostRoutes(plan, paths, settings) {
  if (!Array.isArray(plan)) {
    const grid = externalGrid(plan)
    return paths.filter(({ from, to, width }) => analyzePath(grid, from, to, width).reason)
  }
  const cache = new Map()
  return paths.filter(({ scene, index, width }) => {
    if (!cache.has(scene)) cache.set(scene, sampleProfiles(plan, settings, scene))
    return !cache.get(scene).some((p) => p.width >= width && p.routes[index] && !p.routes[index].reason)
  })
}
