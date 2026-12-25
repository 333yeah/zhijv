export const activities = ['洗漱', '做饭', '用餐', '出门', '回家', '休闲', '学习', '办公', '午休', '睡觉']
export const example = '我和爱人都是上班族，有一个上小学的孩子。早上七点一起起床，八点出门。'
export function demo() {
  return ['我', '爱人', '孩子'].map((name, i) => ({
    name,
    role: i === 2 ? '小学生' : '上班族',
    events: [
      '07:00 洗漱 10',
      ...(i === 0 ? ['07:12 做饭 15'] : []),
      '07:32 用餐 20',
      '08:00 出门 0',
      i === 2 ? '17:00 回家 0' : '18:00 回家 0',
      i === 2 ? '17:05 学习 60' : i ? '18:05 做饭 35' : '18:05 休闲 30',
      '18:45 用餐 30',
      '19:20 休闲 60',
      i === 2 ? '20:45 洗漱 10' : '22:00 洗漱 10',
      i === 2 ? '21:00 睡觉 0' : '22:30 睡觉 0',
    ],
  }))
}
export const scheduleTool = {
  type: 'function',
  function: {
    name: 'schedule_day',
    description: '生成一天的家庭作息草稿',
    parameters: {
      type: 'object',
      required: ['people'],
      properties: {
        people: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            required: ['name', 'role', 'home', 'events'],
            properties: {
              name: { type: 'string' },
              role: { type: 'string' },
              home: { type: 'boolean', description: '当天是否一直在家' },
              leave: { type: 'string', description: '从家出发时间' },
              back: { type: 'string', description: '实际到家时间，未提及则省略' },
              work: { type: 'string', description: '开始上班时间' },
              backQuote: { type: 'string', description: '明确到家时间对应的原文片段' },
              offWork: { type: 'string', description: '下班时间' },
              commute: { type: 'integer', description: '单程通勤分钟，仅填明确给出的值' },
              events: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
}
export const dayPrompt = `调用 schedule_day 一次，按描述逐人拟定一天的居家作息。1 至 6 人，保留称呼、年龄、职业，同一个人的不同称谓合并。不要添加用户未提到的人。
所有时间用 24 小时 HH:MM。明确区分出门 leave、上班 work、下班 offWork、回家 back。只填明确给出的时间，禁止将下班时间当到家时间。没有明确到家时间时只填 offWork，不要推算 back，也不要估算通勤。一起出门的每位成员都填 leave。全天在家者 home 为 true。根据上下文理解口语中的早晚。
events 按时间列出每人的居家活动，包括早晚洗漱、用餐、做饭分工和睡觉。严格保留明确时间、习惯及共同起床等要求，不要预先错峰。其余按身份适量补全。每人最多12项，每项格式为 "07:05 洗漱 10"（时间，活动，持续整分钟）。活动只能是 ${activities.join('、')}。单次外出用上方字段表示，不重复写入 events。多次往返则仅在 events 按顺序列出成对的出门、回家，时长0。外出期间不列活动。不要输出解释。`
export function seconds(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('请填写有效的时间')
  return Number(time.slice(0, 2)) * 3600 + Number(time.slice(3)) * 60
}
export function checkDay(people) {
  if (!Array.isArray(people) || !people.length || people.length > 6) throw Error('请设置 1 至 6 位成员')
  for (const p of people) {
    if (
      !p?.name?.trim() ||
      p.name.length > 16 ||
      typeof p.role !== 'string' ||
      p.role.length > 32 ||
      !Array.isArray(p.events) ||
      !p.events.length ||
      p.events.length > 14
    )
      throw Error('请核对成员信息，每人安排 1 至 14 项活动')
    let last = -1,
      away = false
    for (const e of p.events) {
      const t = seconds(e.time)
      if (
        t <= last ||
        !activities.includes(e.action) ||
        !Number.isInteger(e.minutes) ||
        e.minutes < 0 ||
        e.minutes > 720
      )
        throw Error(p.name + ' 的活动须按时间递增，时长为 0 至 720 分钟')
      if (away !== (e.action === '回家')) throw Error(p.name + ' 的出门和回家顺序有误')
      away = e.action === '出门'
      last = t
    }
    if (away) throw Error(p.name + ' 缺少回家时间')
  }
  return people
}
export function parseDay(rows) {
  if (!Array.isArray(rows)) throw Error('缺少成员')
  return checkDay(
    rows.map(({ name, role, events }) => {
      // A model may include school and workplace events. Never simulate those inside the home.
      let outside = false
      return {
        name,
        role,
        events: events
          .map((line) => {
            const [time, action, n] = line.trim().split(/\s+/)
            return { time, action, minutes: Number(n) }
          })
          .filter((e) => {
            if (outside && e.action !== '回家') return false
            outside = e.action === '出门'
            return true
          }),
      }
    }),
  )
}
