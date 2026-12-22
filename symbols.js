// Generate trusted CAD paths at build time. The browser never renders model-supplied HTML.
import { mkdirSync, writeFileSync } from 'node:fs'
import { house, initial, cli } from './drawing.js'
import { catalog, nodeFor, offset } from './layout.js'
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
  base: render(backdrop).replaceAll('fill="#ffffff" stroke="#ffffff"', 'fill="#394554" stroke="#394554"'),
}
for (const key of Object.keys(catalog)) {
  const [x, y] = offset(key, 0)
  paths[key] = render([{ ...nodeFor({ id: 'symbol', key, x, y, angle: 0 }), order: 'a1' }])
}
mkdirSync('public', { recursive: true })
writeFileSync('public/plan.json', JSON.stringify(paths))
console.log(initial.length, 'editable objects')
