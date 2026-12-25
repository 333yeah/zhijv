// Generate trusted CAD paths at build time. The browser never renders model-supplied HTML.
import { mkdirSync, writeFileSync } from 'node:fs'
import { house, initial, cli } from '../server/api/drawing.js'
import { catalog, nodeFor, offset } from '../shared/layouts/layout.js'
import { readFloor } from '../shared/layouts/openplan.js'
import { doorSpecs } from '../shared/simulation/spatial.js'
const backdrop = Object.values(house.nodes).filter(
  (n) =>
    n.type === 'wall' ||
    ['arch.window', 'arch.door', 'arch.bathtub', 'arch.washbasin', 'arch.toilet', 'arch.baseunit'].includes(
      n.kind,
    ),
)
const render = (nodes) =>
  cli({ ...house, nodes: Object.fromEntries([house.nodes.page_1, ...nodes].map((n) => [n.id, n])) })
const paths = {
  shell: { ...readFloor(house), furniture: [] },
  base: render(backdrop).replaceAll('fill="#ffffff" stroke="#ffffff"', 'fill="#394554" stroke="#394554"'),
}
// The simulation draws the movable leaves. Keep the CAD opening and swing arcs.
paths.open = paths.base
for (const [, x, y, length, sign] of doorSpecs) {
  const segment = 'M' + x + ' ' + y + ' L' + x + ' ' + (y + sign * length)
  paths.open = paths.open.replace(new RegExp('<path d="' + segment + '" [^>]+/>'), '')
}
for (const key of Object.keys(catalog)) {
  const [x, y] = offset(key, 0)
  paths[key] = render([{ ...nodeFor({ id: 'symbol', key, x, y, angle: 0 }), order: 'a1' }])
}
// A standalone table must not draw six extra chairs over independently placed seats.
paths.table = paths.dining
  .split('\n')
  .filter((line) => line.startsWith('<path d="M0 0 L1800 0 L1800 900 L0 900 Z"'))
  .join('\n')
mkdirSync('public', { recursive: true })
writeFileSync('public/plan.json', JSON.stringify(paths))
console.log(initial.length, 'editable objects')
