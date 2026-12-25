import test from 'node:test'
import assert from 'node:assert/strict'
import { newTab, readTabs, writeTabs, savedFloors, savedFloorsKey } from '../src/layouts/floorProjects.js'
import { customSource, examplePlan, placeRectangle } from '../shared/layouts/customPlan.js'
import { floorSymbol } from '../src/layouts/floorSymbols.js'
import { catalog } from '../shared/layouts/layout.js'
import { rect } from '../shared/layouts/geometry.js'

test('refresh restores the applied floor, selection and rotations independently of saved copies', () => {
  const map = new Map()
  const storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  const tab = newTab(customSource(examplePlan))
  tab.state.plan = placeRectangle(tab.source.plan, {
    name: '书桌',
    width: 600,
    depth: 1200,
    angle: 270,
    x: 450,
    y: 3200,
  })
  storage.setItem(savedFloorsKey, JSON.stringify([{ id: 'copy', name: '原始', doc: examplePlan }]))
  writeTabs(storage, [tab], 1, false)
  const restored = readTabs(storage)
  assert.equal(restored.sample, false)
  assert.equal(restored.current, 1)
  assert.equal(floorSymbol(restored.tabs[0].source.plan.furniture.at(-1)).angle, 270)
  writeTabs(storage, [], -1, false)
  assert.equal(readTabs(storage).tabs.length, 0)
  assert.equal(savedFloors(storage)[0].doc.furniture.length, 3)
})
test('catalog mapping only uses trusted assets and distinguishes a standalone table', () => {
  for (const [key, [name, , w, h]] of Object.entries(catalog)) {
    assert.equal(floorSymbol({ name, parts: [rect(0, 0, w, h)] }).key, key)
  }
  const parts = [rect(0, 0, 2000, 1500)]
  assert.equal(floorSymbol({ name: '餐桌', parts }).key, 'table')
  assert.equal(floorSymbol({ name: '床', parts }, [rect(-150, 0, 0, 3000)]).angle, 270)
  assert.equal(floorSymbol({ name: '__proto__', parts }), null)
})
