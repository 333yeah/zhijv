// IDs are scoped to one drawing (or one uncommitted branch of that drawing).
import { describe, objects } from '../layouts/layout.js'
import { envelope } from '../layouts/geometry.js'

export function entities(plan) {
  if (Array.isArray(plan)) return plan.map(describe)
  return plan.furniture.map((f) => {
    const [l, t, r, b] = envelope(f.parts)
    return { ...f, x: (l + r) / 2, y: (t + b) / 2, angle: f.angle ?? 0 }
  })
}

export function differences(before, after) {
  const old = new Map(before.map((i) => [i.id, i]))
  const changes = []
  for (const i of after) {
    const a = old.get(i.id)
    old.delete(i.id)
    if (!a) changes.push({ id: i.id, op: 'add' })
    else if (
      i.x !== a.x ||
      i.y !== a.y ||
      i.angle !== a.angle ||
      i.key !== a.key ||
      (i.parts && JSON.stringify(i.parts) !== JSON.stringify(a.parts))
    )
      changes.push({ id: i.id, op: 'change', dx: i.x - a.x, dy: i.y - a.y, angle: i.angle - a.angle })
  }
  for (const id of old.keys()) changes.push({ id, op: 'remove' })
  return changes
}

export function rememberChanges(memory, before, after) {
  const a = entities(before),
    b = entities(after)
  const changes = differences(a, b)
  const ids = new Set(b.map((i) => i.id))
  const pair = memory?.pair
  const added = changes.filter((c) => c.op === 'add').map((c) => c.id)
  return {
    last: changes.length ? changes.filter((c) => ids.has(c.id)) : memory?.last || [],
    added: added.length ? added : (memory?.added || []).filter((id) => ids.has(id)),
    pair:
      pair && ids.has(pair[0]) && (ids.has(pair[1]) || !a.some((i) => i.id === pair[1])) ? pair : undefined,
  }
}

// Match full names before short forms. Never resolve duplicate names by array order.
const aliases = [
  ...Object.values(objects).map(([name]) => name),
  '床头柜',
  '沙发',
  '茶几',
  '衣柜',
  '餐桌',
  '书桌',
  '办公桌',
  '书架',
  '椅子',
  '椅',
  '床',
  '桌子',
  '桌',
]
export function mentions(text, items, preferred) {
  const names = [...new Set([...items.map((i) => i.name), ...aliases])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  const matches = []
  for (let i = 0; i < text.length; i++) {
    const word = names.find((n) => text.startsWith(n, i))
    if (!word) continue
    const key = word.replace(/子$/, '')
    let found = items.filter((o) => o.name === word)
    if (!found.length) found = items.filter((o) => o.name.endsWith(key) || o.name.endsWith(key + '子'))
    const room = found.filter((o) => o.room && text.slice(0, i).replace(/的$/, '').endsWith(o.room))
    if (room.length) found = room
    const match = found.length === 1 ? found[0] : found.find((o) => o.id === preferred)
    matches.push({ word, id: match?.id, ambiguous: found.length > 1 && !match, index: i })
    i += word.length - 1
  }
  return matches
}

export function resolveReference(text, items, selected, memory = {}) {
  const exists = (id) => items.some((i) => i.id === id)
  const last = memory.last?.length === 1 && memory.last[0]
  const recent =
    last && exists(last.id)
      ? last.id
      : !memory.last?.length && exists(memory.pair?.[0])
        ? memory.pair[0]
        : undefined
  const picked = exists(selected) ? selected : undefined
  const added = memory.added?.filter(exists) || []
  const newItem = /(?:刚才|刚刚|刚|上次|最近)(?:新)?(?:增|添加|加|放)/.test(text)
  const pair = /它们|这两个|这两件|两者|再量一下|再测一次/.test(text) ? memory.pair : undefined
  const preferred = newItem ? (added.length === 1 ? added[0] : undefined) : picked || recent
  const named = mentions(text, items, preferred)
  const pronounAt = text.search(/它(?!们)|这个(?!家|户型|方案|房)|这件|上一个(?!方案)|刚才那个/)
  const pronoun = pronounAt >= 0
  const sameDirection = /同(?:一)?个?方向|原方向|刚才的方向/.test(text)
  const implicit =
    sameDirection ||
    /(?:继续|再).{0,6}(?:往|向|[上下左右]移|移|挪|转|调一点)|^(?:往|向)?[上下左右](?:挪|移)|^(?:旋转|转动|移除|删除)(?:\d|一下|所选)/.test(
      text,
    )
  const subject = named.find((n) => n.id || n.ambiguous)
  const needsId = newItem || pronoun || (!subject && implicit)
  const antecedent = pronoun && named.find((n) => n.id && n.index < pronounAt)
  const id = antecedent?.id || (needsId ? preferred : subject?.id || picked)
  const unclear = (needsId && !id) || (subject?.ambiguous && !pronoun && /移|转|挪|删|距离|测/.test(text))
  return {
    id,
    pair,
    needsId,
    sameDirection,
    selected: picked,
    last: memory.last,
    added,
    error:
      sameDirection && (!last || last.id !== id || !(last.dx || last.dy))
        ? '请明确移动方向和家具。'
        : unclear || (/它们|这两个|两者/.test(text) && !pair && !subject)
          ? '请在图上选中家具，或说清房间和家具名称，再继续操作。'
          : undefined,
  }
}
