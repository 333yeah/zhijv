import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fromHouse, nodeFor, bathroom } from './layout.js'
export const house = JSON.parse(readFileSync('house.opencalque'))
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
