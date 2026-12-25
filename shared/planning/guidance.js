// Widths are stress-test settings in the existing simulator, never regulatory thresholds.
export const goals = {
  elder: { title: '适老通行', scene: 'daily', width: 650 },
  night: { title: '夜间起居', scene: 'night', width: 650 },
  wheelchair: { title: '轮椅通行初筛', scene: 'daily', width: 800 },
  dining: { title: '聚餐动线', scene: 'party', width: 650 },
}

export function goalFor(text) {
  if (
    !/优化|改善|改进|调整|改造|重新设计|重新布置|方便|更顺|畅通|顺畅|腾出/.test(text) ||
    /无需|先别|不要优化|不用优化|不优化|不调整|别调整|只看|只分析|仅分析|只模拟|如何|怎么|能否|测量|量一下|添加|删除|移除|旋转|摆放|新添|[左右上下]移/.test(
      text,
    )
  )
    return
  if (/轮椅|无障碍/.test(text)) return 'wheelchair'
  if (/起夜|夜间|半夜|晚上.{0,6}(如厕|厕所|卫生间)/.test(text)) return 'night'
  if (/聚餐|会餐|上菜|端菜|多人用餐|餐厨|厨房.{0,8}餐桌/.test(text)) return 'dining'
  if (/老人|老年|长辈|高龄|适老|爷爷|奶奶|外公|外婆|爸妈|父母/.test(text)) return 'elder'
}

// Complex or constrained requests still go through the normal intent parser.
export function simpleGoal(text) {
  return (
    goalFor(text) &&
    !/别|不[要许动能可改移碰]|只|仅|固定|锁|保留|保持|限制|最多|至少|不得|禁止|除了|移动|搬|挪|[米厘]|\d|cm|mm|指定|重点|优先|这个|这件|它|换|房间|卧室|主卧|次卧|儿童房|书房|不想|不能|不准|原位|不变|不超过|避免|别动|不动/i.test(
      text,
    )
  )
}

export function routeFacts(r) {
  return r.routes.map((t) => ({
    name: t.name,
    blocked: !!t.reason,
    count: t.count,
    meters: t.meters ?? null,
    gapMm: t.gap?.mm,
    pair: t.gap?.pair,
  }))
}

export function publicLink(raw) {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:' && !u.username && !u.password && !u.port && u.hostname.endsWith('.gov.cn'))
      return u.href
  } catch {}
}

// Measure the same endpoints on the same test widths. Ignore unrelated score gains.
export function focusGain(before, after, i) {
  const a = before.routes[i],
    b = after.routes[i]
  if (!a || !b || b.reason) return 0
  if (a.reason) return 10000
  if (b.meters > a.meters + 0.01) return 0
  const wider = before.profiles.some((p, k) => p.routes[i].reason && !after.profiles[k].routes[i].reason)
  const clearance = a.gap?.mm && b.gap?.mm ? Math.max(0, b.gap.mm - a.gap.mm) : 0
  return (wider ? 1000 : 0) + clearance + Math.max(0, Math.round((a.meters - b.meters) * 100))
}

// A soft tie-break only for a quoted kitchen passage and a matching measured pinch.
// No conversion from door dimensions or wheelchair turning circles to aisle widths.
export function kitchenTarget(quote, route) {
  if (
    !quote ||
    !route?.pinch?.pair?.some((s) => s.includes('餐桌')) ||
    !route.pinch.pair.some((s) => s.includes('橱柜')) ||
    !/厨房/.test(quote)
  )
    return
  const clean = quote.replace(/\\mathrm|[\\(){}\s]/g, '')
  const m = clean.match(/(?:不小于|至少|不低于)(\d+(?:\.\d+)?)(mm|cm|毫米|厘米|米|m)/i)
  if (!m || /回转|门洞|门扇|门框/.test(clean)) return
  const n = Math.round(
    Number(m[1]) * { mm: 1, 毫米: 1, cm: 10, 厘米: 10, m: 1000, 米: 1000 }[m[2].toLowerCase()],
  )
  if (n >= 600 && n <= 1500) return n
}

// For an open-ended request, try a movable bottleneck before a fixed boundary.
export function movableFocus(baseline, limits) {
  if (baseline.priority != null) return baseline.priority
  const routes = baseline.routes
  return (
    routes
      .map((r, i) => i)
      .filter((i) =>
        routes[i].pinch?.ids.some(
          (id) => !limits.lockedIds?.includes(id) && (!limits.onlyIds || limits.onlyIds.includes(id)),
        ),
      )
      .sort((i, j) => routes[j].count - routes[i].count)[0] ?? null
  )
}
