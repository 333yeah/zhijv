import { objects } from './layout.js'
import { options } from '../simulation/simulation.js'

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

// Furniture order matters where multiple objects share the same route anchor.
export function sameLayout(list, snapshot) {
  return (
    Array.isArray(snapshot) &&
    list.length === snapshot.length &&
    list.every(({ id, key, x, y, angle }, i) => {
      const item = snapshot[i]
      return item?.id === id && item.key === key && item.x === x && item.y === y && item.angle === angle
    })
  )
}

export const previewKey = 'zhijv.preview.v1'

// A preview belongs to a particular tab and drawing. It never participates
// in resuming the applied drawing. The server validates every apply again.
export function readPreview(raw, session, items) {
  try {
    const cache = JSON.parse(raw)
    if (cache?.session !== session || !sameLayout(items, cache.base)) return null
    const { preview } = cache
    const validItems = (list) =>
      Array.isArray(list) &&
      list.length <= 43 &&
      list.every(
        (i) =>
          i &&
          typeof i.id === 'string' &&
          Object.hasOwn(objects, i.key) &&
          [i.x, i.y, i.angle].every(Number.isInteger),
      )
    if (!validItems(preview.items)) return null
    preview.settings = options(preview.settings)
    if (preview.analysisSettings) preview.analysisSettings = options(preview.analysisSettings)
    const run = preview.optimization
    if (run) {
      if (
        !Array.isArray(run.alternatives) ||
        !run.alternatives.length ||
        !Array.isArray(run.rounds) ||
        !Array.isArray(run.notes) ||
        !Array.isArray(run.limits.lockedIds) ||
        ![...run.limits.lockedIds, ...(run.limits.onlyIds || [])].every((id) =>
          items.some((i) => i.id === id),
        ) ||
        !run.alternatives.every(
          (p) => p.stats && Array.isArray(p.actions) && Array.isArray(p.checks) && validItems(p.items),
        )
      )
        return null
    }
    return preview
  } catch {
    return null
  }
}

export const versionsKey = 'zhijv.versions.v1'
export function readVersions(storage) {
  const rows = JSON.parse(storage.getItem(versionsKey) || '[]')
  if (!Array.isArray(rows)) throw Error('无法读取历史版本')
  return rows.map((row) => {
    if (
      !/^v-[a-f0-9-]{36}$/.test(row.id) ||
      typeof row.name !== 'string' ||
      !Array.isArray(row.items) ||
      !row.items.every(
        (i) =>
          i &&
          typeof i.id === 'string' &&
          Object.hasOwn(objects, i.key) &&
          [i.x, i.y, i.angle].every(Number.isInteger),
      )
    )
      throw Error('历史版本格式错误')
    return { ...row, settings: options(row.settings) }
  })
}
export function recordVersions(storage, entries) {
  const prior = readVersions(storage)
  const created = Date.now()
  const rows = entries.map(({ name, items, settings }) => ({
    id: 'v-' + crypto.randomUUID(),
    name,
    items,
    settings: options(settings),
    created,
  }))
  const last = rows.at(-1)
  if (
    prior.length &&
    sameLayout(last.items, prior[0].items) &&
    JSON.stringify(last.settings) === JSON.stringify(prior[0].settings)
  )
    rows.pop()
  if (rows.length) storage.setItem(versionsKey, JSON.stringify([...rows, ...prior].slice(0, 40)))
}

// Letter labels survive preference re-ranking. Ordinals follow the visible order.
export function conversationBase(preview, text) {
  if (!preview || /(?:基于|从|查看|量|测|分析|用|回到|改回)?原图|已应用的?布局/.test(text)) return
  const rows = preview.optimization?.alternatives || [preview]
  const letter = text.match(/方案\s*([ABC])|([ABC])\s*方案/i)
  const ordinal = text.match(/第([一二两三123])(?:套|个|版|号)(?:方案|候选|布局|$)/)
  if (!letter && !ordinal) return preview
  const index = ordinal && ({一:0,二:1,两:1,三:2}[ordinal[1]] ?? Number(ordinal[1])-1)
  const row = ordinal ? rows[index] : rows.find((r,i)=>'ABC'[r.order ?? i]===(letter[1]||letter[2]).toUpperCase())
  if (!row) throw Error('没有这套试摆，请先选择现有候选。')
  return row
}
