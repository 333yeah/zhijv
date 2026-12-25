import { customSource, updatedDocument } from '../../shared/layouts/customPlan.js'
import { preferences } from '../../shared/planning/preferences.js'
import { readFloor } from '../../shared/layouts/openplan.js'

export const tabsKey = 'zhijv.tabs.v1'
export const savedFloorsKey = 'zhijv.floors.v1'
export function restoreFloor(doc) {
  return doc.format === 'zhijv-floor'
    ? customSource(doc)
    : { plan: readFloor(doc), text: JSON.stringify(doc) }
}
export function snapshot(tab) {
  return updatedDocument(tab.source, tab.state.plan || tab.source.plan)
}
export function newTab(source, label = source.plan.name, prefs) {
  return { id: crypto.randomUUID(), source, label, state: { prefs: preferences(prefs) } }
}
export function readTabs(storage) {
  const raw = storage.getItem(tabsKey)
  if (!raw) return { tabs: [], current: 0, sample: true }
  const { docs, current, sample } = JSON.parse(raw)
  const tabs = docs.map(({ doc, label, prefs }) => newTab(restoreFloor(doc), label, prefs))
  if (!Number.isInteger(current) || current > tabs.length || current < -1) throw Error('无效的方案编号')
  return { tabs, current, sample }
}
export function writeTabs(storage, tabs, current, sample) {
  const docs = tabs.map((tab) => ({
    label: tab.label,
    doc: snapshot(tab),
    prefs: preferences(tab.state.prefs),
  }))
  storage.setItem(tabsKey, JSON.stringify({ docs, current, sample }))
}
export function savedFloors(storage) {
  const rows = JSON.parse(storage.getItem(savedFloorsKey) || '[]')
  if (
    !Array.isArray(rows) ||
    !rows.every((row) => typeof row?.name === 'string' && typeof row.id === 'string' && row.doc)
  )
    throw Error('无法读取本机户型')
  return rows
}
