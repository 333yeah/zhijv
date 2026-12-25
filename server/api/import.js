import { readFloor } from '../../shared/layouts/openplan.js'
import { isDeepStrictEqual } from 'node:util'
import { house, initial, restorePlan, selectable } from './drawing.js'
import { catalog, offset } from '../../shared/layouts/layout.js'
import { options } from '../../shared/simulation/simulation.js'

// Never render or run the uploaded document. Only import supported furniture
// transforms after verifying the fixed nodes belong to the bundled floor plan.
function fromExport(doc) {
  const unsupported = () => {
    throw Error('仅支持智居导出的三居室图纸，不能更改墙体、门窗或固定设施')
  }
  if (
    doc.format !== house.format ||
    doc.id !== house.id ||
    doc.unit !== house.unit ||
    !doc.nodes ||
    Array.isArray(doc.nodes)
  )
    unsupported()
  const fixed = Object.keys(house.nodes).filter((id) => !initial.some((item) => item.id === id))
  for (const id of fixed) if (!isDeepStrictEqual(house.nodes[id], doc.nodes[id])) unsupported()
  const items = []
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (fixed.includes(id)) continue
    if (
      !n ||
      id !== n.id ||
      n.parent !== 'page_1' ||
      n.layer !== 'furniture' ||
      !Number.isInteger(n.x) ||
      !Number.isInteger(n.y)
    )
      unsupported()
    const key = Object.keys(catalog).find((k) => {
      const [, kind, w, h, props = {}] = catalog[k]
      if (!kind) return n.type === 'rect' && n.width === w && n.height === h
      return n.type === 'parametric' && n.kind === kind && isDeepStrictEqual(n.props ?? {}, props)
    })
    const angle = n.rotation ?? 0
    if (!key || !Number.isInteger(angle)) unsupported()
    const [dx, dy] = offset(key, angle)
    items.push({ id, key, x: n.x + dx, y: n.y + dy, angle })
  }
  return items
}

export function readProject(doc) {
  if (!doc || typeof doc !== 'object') throw Error('无效的户型文件')
  if (doc.format === 'opencalque' && doc.id !== house.id) return { external: readFloor(doc) }
  if (doc.format === 'zhijv' && doc.version === 1 && doc.house === 'house-108') {
    return { items: selectable(restorePlan(doc.items)), settings: options(doc.settings) }
  }
  return { items: selectable(restorePlan(fromExport(doc))) }
}
