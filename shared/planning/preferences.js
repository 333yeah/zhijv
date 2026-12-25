// Only keep explicit choices for this drawing. A reference contains positions of
// major furniture, never a chat transcript, household names or daily events.
export const priorities = { balanced: '综合推荐', access: '通行优先', space: '客厅宽敞', effort: '少添少搬' }

export function preferences(raw) {
  const out = {}
  if (Number.isInteger(raw?.people) && raw.people >= 1 && raw.people <= 9) out.people = raw.people
  if (raw?.elder === true) out.elder = true
  if (['far', 'near'].includes(raw?.window)) out.window = raw.window
  if (typeof raw?.mode === 'string' && Object.hasOwn(priorities, raw.mode) && raw.mode !== 'balanced')
    out.mode = raw.mode
  if (
    Array.isArray(raw?.reference) &&
    raw.reference.length &&
    raw.reference.length <= 80 &&
    raw.reference.every(
      (r) =>
        Array.isArray(r) &&
        r.length === 3 &&
        typeof r[0] === 'string' &&
        r[0].length <= 24 &&
        r.slice(1).every((n) => Number.isFinite(n) && Math.abs(n) <= 24000),
    )
  )
    out.reference = raw.reference
  return out
}

export function labels(p) {
  return Object.entries({
    people: p.people && p.people + ' 人住',
    elder: p.elder && '照顾老人通行',
    window: p.window && (p.window === 'far' ? '床远离窗' : '床靠近窗'),
    mode: p.mode && priorities[p.mode],
    reference: p.reference && '沿用喜欢的摆位',
  }).filter(([, value]) => value)
}

const number = (s) => (s === '两' ? 2 : Number(s) || '零一二三四五六七八九'.indexOf(s))

// Process clauses in order so "原来想靠窗，现在床离窗远些" replaces a preference.
export function learn(previous, text, rows = []) {
  const p = preferences(previous)
  for (const part of text.replace(/\s/g, '').split(/[，,。；;！!]/)) {
    if (!part || /[?？]|要不要|是不是|能否|如果|假如|假设|怎么样|好不好|是否/.test(part)) continue
    if (/清空偏好|忘掉所有偏好|重置偏好/.test(part)) {
      for (const key of Object.keys(p)) delete p[key]
      continue
    }
    const count = part.match(
      /(?<![0-9十])(?:一家|我们|家里|共)?([1-9一二两三四五六七八九])(?:口(?:人|之家)?|个?人(?:住|居住|入住|生活))/,
    )
    if (count && !/不是|并非/.test(part)) p.people = number(count[1])
    if (/老人|老年人|长辈|爷爷|奶奶|适老/.test(part)) {
      if (/没有|不来|搬走|不住|不用|不再|无需|别考虑/.test(part)) delete p.elder
      else if (/家里|我家|来住|同住|一起住|入住|照顾|适老|起夜|有老人/.test(part)) p.elder = true
    }
    if (/床.{0,12}窗|窗.{0,10}床/.test(part)) {
      if (/无所谓|都行|不限|不在意|不用考虑|不介意|不要求/.test(part)) delete p.window
      else if (/(?:不要|不想|别|不喜欢).{0,6}(?:远离窗|离窗.{0,4}远)/.test(part)) p.window = 'near'
      else if (/不喜欢|不想|不要|别|不靠|避免|远离|离窗.{0,4}远|不挨|不贴/.test(part)) p.window = 'far'
      else if (/靠窗|临窗|贴窗|窗边|窗旁|离窗.{0,4}近|靠近窗/.test(part)) p.window = 'near'
    }
    if (/综合推荐|恢复默认|均衡|取消优先|不再优先/.test(part)) delete p.mode
    else if (!/不需要|不想要|无需|不用|不在乎|不喜欢|不要优先|不想省|不必省|不用省/.test(part)) {
      if (
        /(客厅|客餐厅|起居室).{0,10}(宽敞|开阔|大点|大一|空旷|留白|活动空间|空地)|舒适优先|空间优先|留出.{0,4}客厅/.test(
          part,
        )
      )
        p.mode = 'space'
      if (/省钱|省预算|少花钱|预算有限|预算优先|少搬|少改动|少添|少挪|尽量不搬|节省预算/.test(part))
        p.mode = 'effort'
      if (/(通行|动线|走路).{0,4}优先|优先.{0,4}(通行|动线|走路)/.test(part)) p.mode = 'access'
    }
    const choice = part.match(
      /(?:喜欢|偏向|倾向|沿用|参考|更中意|看中|选)(?:的是|于)?(?:方案)?(?:第?([123一二两三])(?:套|版|号)|([ABC])(?:方案|$))/i,
    )
    if (choice && !/不喜欢|别选|不要选|不选|不参考/.test(part)) {
      const row = choice[1]
        ? rows[number(choice[1]) - 1]
        : rows.find((r, i) => 'ABC'[r.order ?? i] === choice[2].toUpperCase())
      if (!row) throw Error('当前没有这套候选，请按列表中的顺序选择。')
      if (!row.metrics?.anchors?.length) throw Error('这套方案没有可记录的主要家具摆位。')
      p.reference = row.metrics.anchors
    }
  }
  return p
}
