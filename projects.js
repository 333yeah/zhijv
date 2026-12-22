import { options } from './simulation.js'

export const archiveKey = 'zhijv.plans.v1'
export const recoveryKey = 'zhijv.autosave.v1'

export function project(items, settings) {
  return {
    format: 'zhijv',
    version: 1,
    house: 'house-108',
    items: items.filter((i) => !i.fixed).map(({ id, key, x, y, angle }) => ({ id, key, x, y, angle })),
    settings: options(settings),
  }
}

export function changedIds(left, right) {
  const different = (i, others) =>
    !others.some((j) => i.id === j.id && i.key === j.key && i.x === j.x && i.y === j.y && i.angle === j.angle)
  return [
    ...new Set(
      [...left.filter((i) => different(i, right)), ...right.filter((i) => different(i, left))].map(
        (i) => i.id,
      ),
    ),
  ]
}
