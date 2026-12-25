import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fromHouse, nodeFor, bathroom, catalog, inspect } from '../../shared/layouts/layout.js'
export const house = JSON.parse(readFileSync(new URL('../../data/house.opencalque', import.meta.url)))
export const initial = fromHouse(house)
export const fixed = fromHouse(house, bathroom).map((item) => ({ ...item, fixed: true }))
export const selectable = (list) => [...list, ...fixed]
export function cli(doc, ops) {
  const dir = mkdtempSync(join(tmpdir(), 'zhijv-'))
  try {
    const file = join(dir, 'plan.opencalque'),
      edits = join(dir, 'ops.json')
    writeFileSync(file, JSON.stringify(doc))
    const run = (...args) =>
      execFileSync(process.execPath, ['node_modules/opencalque/dist/cli.js', ...args], { encoding: 'utf8' })
    if (!ops) return run('svg', file).split('fill="white"/>').at(-1).split('</svg>')[0]
    writeFileSync(edits, JSON.stringify(ops))
    run('apply', file, edits)
    return readFileSync(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
export function exportPlan(list) {
  const ops = initial
    .filter((i) => !list.some((j) => i.id === j.id))
    .map(({ id }) => ({ op: 'remove_node', id }))
  for (const item of list) {
    const node = nodeFor(item),
      { id, x, y, rotation } = node
    ops.push(
      house.nodes[id] ? { op: 'update_node', id, patch: { x, y, rotation } } : { op: 'add_node', node },
    )
  }
  return cli(house, ops)
}

// Local snapshots are untrusted. Reconstruct only editable catalogue objects,
// preserve original node identities and tolerate only the original desk conflict.
export function restorePlan(snapshot) {
  const invalid = () => {
    throw Error('无效的家具方案')
  }
  if (!Array.isArray(snapshot) || snapshot.length > 40) invalid()
  const seen = new Set()
  const list = snapshot.map((entry) => {
    if (!entry || typeof entry !== 'object') invalid()
    const { id, key, x, y, angle } = entry
    const original = initial.find((i) => i.id === id)
    if (
      typeof id !== 'string' ||
      seen.has(id) ||
      typeof key !== 'string' ||
      !Object.hasOwn(catalog, key) ||
      (original ? original.key !== key : !/^j_[0-9a-f]{8}$/.test(id) || Object.hasOwn(house.nodes, id)) ||
      ![x, y, angle].every(Number.isInteger) ||
      angle < 0 ||
      angle >= 360 ||
      entry.fixed
    )
      invalid()
    seen.add(id)
    return { id, key, x, y, angle }
  })
  for (const issue of inspect(list)) {
    const item = list.find((i) => i.id === issue.id)
    if (
      issue.target !== '儿童房门' ||
      !initial.some(
        (i) =>
          i.id === item.id && i.key === 'desk' && i.x === item.x && i.y === item.y && i.angle === item.angle,
      )
    )
      throw Error(issue.message)
  }
  return list
}
