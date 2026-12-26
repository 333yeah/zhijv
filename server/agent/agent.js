import { clauses } from '../../shared/planning/clauses.js'
import { spatialScene } from '../../shared/layouts/relations.js'
import { checkConflicts, planSpatialTask } from '../../shared/planning/spatialTask.js'
import { spatialTurn, spatialPrompt, relationPrompt, requestActions, relationTool } from './spatialTools.js'
import { planInstructions, planSteps } from '../../shared/layouts/planSchema.js'
import { runAgentPlan, repairLimit } from '../../shared/planning/planner.js'
import { findFreeSpace } from '../../shared/layouts/placement.js'
import { startTrial } from './trial.js'
import { rememberChanges } from '../../shared/planning/spatialMemory.js'
import { verificationText, verifyRequirements } from '../../shared/layouts/validator.js'
import { goals, goalFor, simpleGoal, routeFacts, kitchenTarget, movableFocus } from '../../shared/planning/guidance.js'
import { research } from './research.js'
import { draftDay } from '../../shared/simulation/dayDraft.js'
import { scheduleTool, dayPrompt } from '../../shared/simulation/daySchedule.js'
import { preferences, labels } from '../../shared/planning/preferences.js'
import { floorTool, floorSystem } from '../../shared/planning/floorIntent.js'
import { compareRoutes, walkLabel } from '../../shared/planning/comparison.js'
import { constraints, recommendation } from './optimizer.js'
import { runSearch } from './search-worker.js'
import { doorSpecs } from '../../shared/simulation/spatial.js'
import { options, simulate, summary, modes, places, scenarios } from '../../shared/simulation/simulation.js'
import { selectable } from '../api/drawing.js'
import { catalog, change, describe, rooms, blocked, inspect, measure } from '../../shared/layouts/layout.js'

const tools = [
  {
    name: 'get_layout',
    description: '读取当前房间、家具坐标、禁放区和可添加的家具。每轮先调用。',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'optimize_layout',
    description:
      '自主优化通行体验或动线。自动诊断、试摆多个方案、复测各档并评分推荐。仅平移原房间内的家具，用户确认才生效。未明确指定的参数一律省略。仅当明确限定可移动家具时填 onlyIds，明确禁止移动时填 lockedIds。',
    parameters: {
      type: 'object',
      properties: {
        priorityRoute: {
          type: 'string',
          description:
            '仅用户明确要求重点保护某条路线时填起点编码/终点编码，例如 table/kitchen。必须属于所选场景，预设路线为 ' +
            JSON.stringify(
              Object.fromEntries(
                Object.entries(scenarios).map(([k, s]) => [k, s.trips.map(([a, b]) => a + '/' + b)]),
              ),
            ),
        },
        maxDetour: {
          type: 'integer',
          minimum: 0,
          maximum: 50,
          description: '重点路线最多允许增加的百分比，0 表示不能增加。未指定请省略。',
        },
        lockedIds: { type: 'array', items: { type: 'string' } },
        onlyIds: { type: 'array', items: { type: 'string' } },
        maxMoveMm: {
          type: 'integer',
          minimum: 0,
          maximum: 2000,
          description: '用户指定的单件位移上限，默认800毫米',
        },
        maxItems: { type: 'integer', minimum: 1, maximum: 3, description: '单套可移动件数上限，默认3' },
      },
    },
  },
  {
    name: 'simulate_life',
    description:
      '只读模拟生活动线。scene: daily 日常起居，night 夜间如厕，party 多人聚餐，custom 单条路线（指定 from,to）。view: routes 动线，heat 人流热力图，stress 空间压力测试，quality 空间评分与家具使用区，crowd 多人避让与错峰模拟。width是通行直径毫米，范围500到1200。speed为步速米/秒。起终点编码 ' +
      JSON.stringify(places),
    parameters: {
      type: 'object',
      properties: {
        scene: { type: 'string', enum: Object.keys(scenarios) },
        heatMode: { type: 'string', enum: ['absolute', 'relative'] },
        doorAngles: {
          type: 'object',
          description: '模拟门扇开度，单位度，关闭为0，全开为90',
          properties: Object.fromEntries(
            doorSpecs.map(([name]) => [name, { type: 'integer', minimum: 0, maximum: 90 }]),
          ),
        },
        view: { type: 'string', enum: Object.keys(modes) },
        width: { type: 'integer', minimum: 500, maximum: 1200 },
        speed: { type: 'number', minimum: 0.3, maximum: 2.5 },
        heatLimit: { type: 'integer', minimum: 1, maximum: 500 },
        from: { type: 'string', description: '地点编码，或 item: 后接具体家具 id' },
        to: { type: 'string', description: '地点编码，或 item: 后接具体家具 id' },
        people: { type: 'integer', minimum: 2, maximum: 8 },
        interval: { type: 'integer', minimum: 0, maximum: 60, description: '相邻两人出发间隔秒数' },
      },
      required: ['scene', 'view'],
    },
  },
  {
    name: 'measure_distance',
    description:
      '量取家具到另一家具、所在房间墙面、门开启区或橱柜的最短直线净距（mm）。id为起点家具id。target为另一家具id，或 wall 最近墙面、left 左墙、right 右墙、top 上墙、bottom 下墙、主卧门、儿童房门、次卧门、书房门、橱柜。',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' }, target: { type: 'string' } },
      required: ['id', 'target'],
    },
  },
  {
    name: 'check_collisions',
    description:
      '生成候选布局或检查碰撞。传 actions 试摆。move的dx,dy为相对位移，x,y为绝对中心；rotate的angle为顺时针增量；add用key和坐标或near,side,gap；remove用id。自动对原图和候选进行完整生活模拟，可同时指定场景与宽度。每次基于最新试摆叠加操作，失败不前进。绝不修改正式图纸。',
    parameters: { type: 'object', properties: {} },
  },
  {
    name:'execute_plan',
    description:'完整执行多步任务，自动模拟、核验和有限纠错。'+planInstructions,
    parameters:{type:'object',properties:{steps:planSteps},required:['steps'],additionalProperties:false},
  },
  {
    name:'find_free_space',
    description:'只读搜索指定房间或参照物周围最多五个可用位置。提供家具 key 或已有 id，以及 room 或 near。',
    parameters:{type:'object', properties:Object.fromEntries(['key','id','room','near','side','gap','angle'].map(k=>[k,planSteps.items.properties[k]]))},
  },
  {
    name: 'edit_layout',
    description:
      '一次提交本轮全部改动，失败则全部未生效。move 用 dx,dy 相对移动或 x,y 指定绝对中心；rotate 用 angle 表示顺时针增量；remove 用 id；add 优先用 key,near(参照家具id),side(front前方,below下,above上,left左,right右),gap(间距默认300)，先移动参照物再添加；或用 key,x,y,angle。',
    parameters: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              near: { type: 'string' },
              side: { type: 'string', enum: ['front', 'below', 'above', 'left', 'right'] },
              gap: { type: 'integer' },
              op: { type: 'string', enum: ['add', 'remove', 'move', 'rotate'] },
              id: { type: 'string' },
              key: { type: 'string', enum: Object.keys(catalog) },
              ...Object.fromEntries(['x', 'y', 'dx', 'dy', 'angle'].map((k) => [k, { type: 'integer' }])),
            },
            required: ['op'],
          },
        },
      },
      required: ['actions'],
    },
  },
].map((fn) => ({ type: 'function', function: fn }))

tools.push(relationTool)
const schema = (name) => tools.find((t) => t.function.name === name).function.parameters
Object.assign(schema('execute_plan').properties,schema('simulate_life').properties)
for (const key of ['scene', 'width', 'from', 'to'])
  schema('optimize_layout').properties[key] = schema('simulate_life').properties[key]
schema('check_collisions').properties = {
  ...schema('simulate_life').properties,
  actions: schema('edit_layout').properties.actions,
}

const prompt = `你是智居，中文住宅家具布局助手。每轮先用get_layout了解当前真实状态。问距离必须调用measure_distance，不要用box估算，mm是边缘净距，centerMm为中心距。回答测距问题时同时给出净距、水平距离horizontalMm和竖直距离verticalMm，后二者为净距线段在两轴的绝对分量。fixed为true的浴缸、洗手台和马桶只能选中和测距，禁止编辑。墙面用wall或方向。问碰撞、是否挡门、能否移动必须调用check_collisions，门的blocked矩形是开门扇区的外包框，不可仅凭框判断碰撞，假设操作只预检。检查或测量后用简短中文回答，不要声称能保证安全。只调整可编辑家具，墙门窗厨卫固定。坐标单位毫米，向右和向下为正，1厘米=10毫米，角度单位度。box和房间为[左,上,右,下]，x,y是含旋转后家具中心，0°朝下。通道和卫生间不可放置。尽量留出通道，避开门、橱柜和其他家具。沙发前加茶几务必用 {"op":"add","key":"coffee","near":"沙发实际id","side":"front","gap":300}，用户指定间距时用指定值代替300，系统按沙发移动后坐标自动算位置。用户给目标但没给坐标时，自主计算并提交可行方案，不要只给建议。未经要求不增删，不改其他家具。明确指定距离或方向时严格遵守，若无法执行说明原因并询问；自由选位冲突时换位置重试。独立改动可批量提交。后续工具读取最新成功试摆，新增对象用返回的真实id。未满足的要求见verification，勿重复已完成的位移，不能擅自放宽限制。对象歧义时优先使用当前选中家具或最近对话，否则询问。仅在不需修改或无法完成时用短句回答，不得虚构操作成功。`

function scheduleRows(msg) {
  const payloads = (msg?.tool_calls || []).filter(c => c.function?.name === 'schedule_day')
    .map(c => c.function.arguments)
  if (typeof msg?.content === 'string') payloads.push(msg.content.trim().replace(/^```(?:json)?|```$/gi, ''))
  const rows = []
  for (const payload of payloads) {
    try {
      const value = typeof payload === 'string' ? JSON.parse(payload) : payload
      const people = Array.isArray(value) ? value : value?.people
      if (Array.isArray(people)) rows.push(...people)
    } catch {
      // A malformed call should not erase the other family members.
    }
  }
  return rows
}

export async function planDay(text, signal, ask = deepseek) {
  const messages = [{ role: 'system', content: dayPrompt }, { role: 'user', content: text }]
  const deadline = AbortSignal.timeout(20000)
  const abort = signal ? AbortSignal.any([signal, deadline]) : deadline
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const msg = await ask(messages, true, abort, [scheduleTool])
      signal?.throwIfAborted()
      const draft = draftDay(text, scheduleRows(msg))
      if (!draft.local) return draft
      messages.push({role:'user',content:'上次未读到成员。请只用 schedule_day 返回成员、明确的时间和简短活动列表。'})
    } catch {
      signal?.throwIfAborted()
      break
    }
  }
  return draftDay(text)
}

export async function floorIntent(text, context, signal, ask = deepseek) {
  const key = goalFor(text)
  const review = context?.review
  const guided = key && review && Array.isArray(review.routes) && review.routes.length && review.routes.length <= 8
  const spatial = Array.isArray(context?.openings) && context.furniture?.length
  const simple = !spatial && guided && simpleGoal(text) && !review.blank && !context.repair
  if (simple) return {
    intent: { action:'optimize', scene:goals[key].scene, width:goals[key].width },
    guidance: await research(key, review.routes, ask, signal, undefined, text),
  }
  const messages = [
    { role: 'system', content: floorSystem + (spatial ? spatialPrompt + relationPrompt : '') + (guided ? '。通行优化优先采用review里的场景和宽度，保留用户指定条件。' : '') },
    { role: 'user', content: JSON.stringify({ context, request: text, ...(spatial?{clauses:clauses(text)}:{}) }) },
  ]
  const turn = spatial ? await spatialTurn(messages,context,text,signal,ask,floorTool) : null
  if (turn && !turn.response) return turn
  const response = turn?.response ?? await ask(messages,true,signal,[floorTool])
  const calls = response.tool_calls || []
  if (!calls.length) return { notice: response.content || '请补充具体需求。' }
  if (calls.length !== 1 || calls[0].function.name !== 'floor_task') throw Error('模型未返回单个可验证操作')
  const {preferences: hints, ...intent} = JSON.parse(calls[0].function.arguments)
  const prefs = {}
  if (Array.isArray(hints)) {
    for (const hint of hints.slice(0,3)) {
      if (typeof hint?.quote !== 'string' || hint.quote.trim().length < 2 || !text.includes(hint.quote)) continue
      if (['space','effort','access'].includes(hint.value)) prefs.mode = hint.value
      if (['far','near'].includes(hint.value) && /窗/.test(hint.quote)) prefs.window = hint.value
    }
  }
  const inferred = Object.keys(prefs).length ? {prefs} : {}
  if (guided && ['optimize','furnish'].includes(intent.action) && intent.fromRoom == null &&
      (!intent.scene || intent.scene === goals[key].scene) && (!intent.width || intent.width === goals[key].width)) {
    intent.scene = goals[key].scene
    intent.width = goals[key].width
    return { intent, ...inferred, guidance:await research(key, review.routes, ask, signal, undefined, text) }
  }
  return { intent, ...inferred }
}

export function floorActions(job,feedback,signal,ask=deepseek){
  return requestActions(job.context,job.task,feedback,signal,ask)
}

async function deepseek(messages, readOnly, signal, available = tools) {
  if (!process.env.DEEPSEEK_API_KEY) throw Error('请在服务端配置 DEEPSEEK_API_KEY')
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    signal: AbortSignal.any([AbortSignal.timeout(35000), ...(signal ? [signal] : [])]),
    headers: { Authorization: 'Bearer ' + process.env.DEEPSEEK_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
      messages,
      tools: readOnly ? available.filter((t) => t.function.name !== 'edit_layout') : available,
      temperature: 0.1,
      max_tokens: available[0] === scheduleTool ? 3500 : 1800,
      thinking: { type: 'disabled' },
    }),
  })
  if (response.status === 401)
    throw Error('DeepSeek 身份验证失败（401）。请检查服务端 DEEPSEEK_API_KEY 并重启服务。')
  if (!response.ok)
    throw Error('DeepSeek 请求失败（' + response.status + '），请检查服务端密钥、额度和模型配置')
  const msg = (await response.json()).choices?.[0]?.message
  if (!msg) throw Error('模型未返回消息，请重试')
  return msg
}

function describeEdit(i, a) {
  if (i.op === 'remove') return '已移除' + i.name
  if (i.op === 'rotate')
    return i.name + '已' + (a.angle < 0 ? '逆' : '顺') + '时针旋转 ' + Math.abs(a.angle) + '°'
  if (i.op === 'add') return '已在' + i.room + '添加' + i.name
  if (a.x !== undefined || a.y !== undefined)
    return i.name + '已移至' + i.room + ' (' + i.x + ', ' + i.y + ') mm'
  const delta = (n, left, right) =>
    n ? '向' + (n < 0 ? left : right) + '移动 ' + Math.abs(n) / 10 + ' 厘米' : ''
  return i.name + '已' + [delta(a.dx, '左', '右'), delta(a.dy, '上', '下')].filter(Boolean).join('、')
}

// Use the same numerical comparison in chat and the library. A narrative model
// response can confuse old and new warnings, or compare unequal trip totals.
function trialReport(log, actions, before, after) {
  const lines = [
    '仅预检 · 图纸未更改。',
    log.map((item, i) => describeEdit(item, actions[i]).replace('已', '')).join('，') + '。',
  ]
  lines.push(
    after.scene +
      ' · ' +
      after.width / 10 +
      ' cm，评分 ' +
      before.quality.score +
      ' → ' +
      after.quality.score +
      ' 分，可达行程 ' +
      before.tripsOk +
      ' → ' +
      after.tripsOk +
      ' 次（共 ' +
      after.total +
      ' 次）。',
  )
  lines.push(walkLabel(compareRoutes(before, after)) + '。')
  const changed = after.routes.filter((r, i) => !!r.reason !== !!before.routes[i].reason)
  for (const r of changed.slice(0, 3)) {
    const old = before.routes[after.routes.indexOf(r)]
    const gap =
      old.gap && r.gap && old.gap.pair.join() === r.gap.pair.join()
        ? '，' + r.gap.pair.join('与') + '之间的参考净宽 ' + old.gap.mm + ' → ' + r.gap.mm + ' mm'
        : ''
    lines.push(r.name + (r.reason ? '变为不可达' : '恢复通行') + gap + '。')
  }
  lines.push(
    '使用受限 ' +
      before.quality.warnings +
      ' → ' +
      after.quality.warnings +
      ' 处。' +
      (after.issues.length ? '仍有冲突，' + after.issues.join('、') + '。' : '') +
      '请在候选方案中确认应用。',
  )
  return lines.join('\n')
}
async function guidedSearch(list, settings, args, emit, signal, key, ask, text, workspace) {
  const baseline = simulate(selectable(list), settings)
  emit({tool:'web_search', step:'正在检索' + goals[key].title + '资料，核对网页原文'})
  const priority = simpleGoal(text) ? movableFocus(baseline, args) : settings.priority
  const guidance = await research(key, routeFacts(baseline), ask, signal, undefined, text, priority)
  guidance.route = baseline.routes[guidance.focus]?.name
  emit({tool:'web_search', step:guidance.source ? '已核对来源 · ' + guidance.route : '未取得可靠依据，继续本地复测'})
  const target = options({ ...settings, priority:guidance.focus, maxDetour: settings.priority == null ? 5 : settings.maxDetour })
  guidance.target = kitchenTarget(guidance.source?.quote, baseline.routes[guidance.focus])
  guidance.width = target.width
  guidance.scene = target.scene
  return search(list, target, { ...args, guided:true, target:guidance.target }, emit, signal, workspace, false, guidance)
}

async function search(list, settings, args, emit, signal, workspace, local = false, guidance) {
  const tool = 'optimize_layout'
  emit({ tool, step: (local ? '本地搜索' : '自主优化') + ' · 正在检测门扇、动线与使用区' })
  const run = await runSearch(list, settings, workspace.limits(args), emit, signal)
  const rejected = []
  const accepted = []
  run.alternatives = run.alternatives.filter(row => {
    const proposal = workspace.evaluate(row.items,settings)
    if (!proposal.verification.passed) {
      rejected.push(proposal.verification)
      return false
    }
    accepted.push(proposal)
    row.candidateId = proposal.candidateId
    row.verification = proposal.verification
    row.name = accepted.length === 1 ? '推荐方案' : '备选 ' + (accepted.length-1)
    return true
  })
  workspace.retain(accepted)
  if (rejected.length && !accepted.length) run.blocked = '候选未通过需求核验，未应用。\n' + verificationText(rejected[0])
  if (guidance) {
    run.guidance = guidance
    if (!run.alternatives.length && !run.blocked) run.blocked = '没有找到能改善「' + guidance.route + '」且不影响其他路线的摆法，已保留原图。'
  }
  const best = run.alternatives[0]
  if (best && args.dayRank) {
    emit({ tool, step:'正在按家庭作息复测候选', pool:run, baseItems:selectable(list), local })
    return { next:list, log:[], guidance, reply:'已将通过空间检查的候选交给当前浏览器按家庭作息复测，图纸未更改。' }
  }
  const preview = best ? { ...accepted[0], optimization: run } : undefined
  emit({
    tool,
    step: best ? '已筛选 ' + run.alternatives.length + ' 套方案，等待确认' : '保留原布局',
    preview,
    clearPreview: !best && workspace.version === 'applied',
    actions: best?.actions,
    analysis: best || workspace.version !== 'applied' ? undefined : { mode: 'simulation', settings: { ...settings, view: 'stress' } },
  })
  return { next: list, log: [], guidance, reply: (local ? '本次使用本地模拟搜索。\n' : '') + recommendation(run) }
}
export async function chat(
  list,
  history,
  text,
  selected,
  emit,
  ask = deepseek,
  readOnly = false,
  context,
  signal,
  workspace = startTrial(list,text,selected),
) {
  const {ref, rules, base} = workspace
  try { checkConflicts(rules) } catch(e) { return {next:list,log:[],reply:e.message} }
  if (ref.error) return {next:list,log:[],reply:ref.error}
  let working = list, all = base, version = workspace.version
  let memory = workspace.memory, proposal, lastAnalysis, report = '', measurement = ''
  const operations = [], editsLog = []
  // A successful read cannot repair a failed edit. A retry must cover the
  // same objects and operation types before the turn may be finalized.
  const failures = new Map()
  let retryCount = 0
  function retryKey(call) {
    const { name, arguments:raw } = call.function
    if (!['check_collisions','edit_layout'].includes(name)) return name
    try {
      const {actions} = JSON.parse(raw)
      if (actions?.length) return 'actions:' + actions.map(a=>a.op+'/' + (a.id || a.key)).sort().join(',')
    } catch { /* malformed calls carry no reusable edit identity */ }
    return name
  }
  function finish(content) {
    if (failures.size || (proposal && !proposal.verification.passed)) {
      const reason = failures.size ? [...failures.values()].join('\n') : verificationText(proposal.verification)
      emit({step:'本轮未完成 · '+reason, failed:true, invalidateTrial:true})
      return {next:list,log:[],reply:'本轮未完成，未应用任何改动。'+
        (operations.length ? '已试摆 '+operations.length+' 项，未生成可应用方案。' : '')+'\n'+reason}
    }
    if (proposal) {
      workspace.retain([{...proposal,memory}])
      emit({tool:'check_collisions', step:'候选已核验，等待确认', preview:proposal, analysis:lastAnalysis})
    } else {
      workspace.memory = memory
      if (readOnly && /全部完成|已经?(?:完成|成功|移动|调整|应用|旋转|添加|删除|修改|生成方案)/.test(content || '') &&
          !measurement && !lastAnalysis) content = '未收到可核验的试摆结果，图纸未更改。请明确家具和调整要求。'
    }
    const checks = !proposal && rules.length && /是否|达标|满足|够吗/.test(text)
      ? verificationText(verifyRequirements(base,all,rules,current)) : ''
    return {next:list,log:[],reply:[report || measurement || content || '请补充家具和希望调整的位置。',
      report && measurement, checks].filter(Boolean).join('\n')}
  }
  const runGoal = (settings,limits,goal) =>
    guidedSearch(working,settings,limits,emit,signal,goal,ask,text,workspace)
  // Fallback only for a simple unconstrained goal. Never discard a user's
  // room, distance or furniture constraints if the language model is offline.
  const genericGoal =
    /^(?:请|帮我|请帮我)?(?:自动|自主)?(?:改善|优化|提升)(?:这个家|家里|全屋)?的?(?:通行体验|动线|通行|通行效率)[。！!？?]?$/.test(
      text.trim(),
    )
  const dayRank = context?.dayRank === true
  const prefs = preferences(context?.prefs)
  let current = options(context)
  const config = (args) =>
    options({
      ...current,
      ...args,
      doorAngles: { ...current.doorAngles, ...args.doorAngles },
      priority: args.scene && args.scene !== current.scene ? null : current.priority,
      maxDetour: current.maxDetour,
      frequencies: args.scene && args.scene !== current.scene ? null : current.frequencies,
    })
  const goal = goalFor(text)
  const scene=spatialScene(base)
  const spatialContext={
    openings:scene.doors, rooms, clauses:clauses(text),
    furniture:scene.items.map(({parts,point,...item})=>({...item,center:point})),
  }
  const simulationPrompt =
    '当用户提出改善通行、自动优化家具布局、优化动线、推荐多套方案等目标且未给具体摆法，先 get_layout 再立即调用 optimize_layout，一次即可，系统自动循环复测。不得自行替用户指定范围或改变模拟参数，未提到参数时传空对象，不要先做单一试摆。保留指定的锁定家具、位移和场景限制。仅问分析或已给出具体移动指令时不调用自主优化。单一试摆时用check_collisions的actions及场景参数，before和after分别是原方案和候选模拟，用不超过150字的纯文本简述评分与可达变化，禁止Markdown表格。gap仅为路线附近局部边界间距，不是两家具整体净距，不能据此判断使用区达标，提醒点击方案对比后才应用。用户问步行、路线、生活模拟、人流热力图、拥堵、通行、空间压力、空间质量评分、开门角度、家具使用空间时，先get_layout，再调用simulate_life，不能用直线测距代替。指定两地点用custom，起夜用night。优先保留面板的重点路线和具体家具端点，用户具体指定某件家具时用 item: 后接真实 id 作为自选路线端点。多人避让时调用 simulate_life 的 crowd，结果为固定路径依次让行的估计。每条路线meters是单次距离，总meters是可达行程按预设次数累计距离。输出简短中文结论，区分热度和真实拥堵、开门冲突与开门后可达性，不要臆测卡点、尺寸或安全性。除非明确要求改图，只做分析。界面会自动切换到所选视图。当前场景参数：' +
    JSON.stringify(current)
  const messages = [
    {
      role: 'system',
      content:
        prompt +
        simulationPrompt + relationPrompt +
        '当前布局摘要已提供，涉及空间关系时直接调用 spatial_task，无需 get_layout，不可改用猜测位移。门洞正对用 aligned，target 为门 ID 或 any。其他操作仍按原流程。'+
        '多件操作、相对摆放、寻找位置后添置、编辑再测距或模拟等复合需求，读取布局后优先一次调用 execute_plan 提交完整计划。房间编号按 rooms 从0开始。明确只有一个移动、旋转可用 check_collisions。单问空位可用 find_free_space。不允许擅自更改操作对象，或为消除冲突而删除家具。'+
        '本轮基准、指代与约束如下。id为解析后的对象，last为最近变动，pair为上次测距。以当前图纸与本轮明确要求为准，不使用历史中已失效的对象。'+
        JSON.stringify({version,ref,rules,spatialContext}) +
        '本图当前偏好仅供优化排序，用户明确的指令优先，未列出的旧偏好不再使用。' + labels(prefs).map(([,value])=>value).join('、') +
        (readOnly
          ? '当前为候选方案模式。自主优化用 optimize_layout，具体的增删、移动或旋转用 check_collisions 的 actions 参数生成试摆。禁止直接修改，确认由用户在界面操作。回答纯分析问题时无需强调预检。'
          : ''),
    },
    ...history.slice(-10).map(({role,content})=>({role,content})),
    { role: 'user', content: text + '\n当前选中 id：' + (all.find((i) => i.id === selected)?.id || '无') },
  ]
  let read = false
  for (let round = 0; round < 8; round++) {
    let msg
    try {
      signal?.throwIfAborted()
      msg = await ask(messages, readOnly, signal)
      signal?.throwIfAborted()
    } catch (error) {
      signal?.throwIfAborted()
      if (failures.size || proposal || measurement) return finish()
      if (genericGoal) return search(list, options(context), {dayRank,prefs}, emit, signal, workspace, true)
      throw error
    }
    if (!msg.tool_calls?.length) return finish(msg.content)
    if (msg.tool_calls.some(call=>call.function.name==='spatial_task')) {
      try {
        if(round>=4 || msg.tool_calls.length!==1 || operations.length || failures.size || proposal)
          throw Error('请单独提交空间目标。')
        const task=JSON.parse(msg.tool_calls[0].function.arguments)
        const run=await planSpatialTask({
          base,text,settings:current,task,signal,previous:rules,budget:3-round,
          emit:event=>emit({...event,tool:'spatial_task'}),
          act:feedback=>requestActions(spatialContext,task,feedback,signal,ask),
        })
        signal?.throwIfAborted()
        if(!run.plan) return finish(run.notes.join('。'))
        rules.splice(0,rules.length,...run.rules)
        if(task.explore){
          const alternatives=run.alternatives.map((row,i)=>({
            ...workspace.evaluate(row.plan,current),actions:row.actions,name:'方案 '+'ABC'[i],
            facts:row.facts,trace:row.trace
          })).filter(row=>row.verification.passed)
          if(!alternatives.length)throw Error('没有候选通过需求复核。')
          workspace.retain(alternatives)
          const preview={...alternatives[0],optimization:{spatial:true,alternatives,tested:run.tested,elapsed:run.elapsed}}
          emit({tool:'spatial_task',step:'已核验 '+alternatives.length+' 套方案，等待确认',preview})
          return {next:list,log:[],reply:[...run.notes,'试摆 '+run.tested+' 套，保留 '+alternatives.length+' 套，尚未应用。',
            ...alternatives.map(r=>r.name+' · '+r.facts.join('，'))].join('\n')}
        }
        proposal={...workspace.evaluate(run.plan,current),trace:run.trace}
        memory=rememberChanges(memory,base,run.plan)
        operations.push(...run.actions)
        report=[...run.notes,trialReport(run.log,run.actions,summary(simulate(base,current)),summary(run.simulation)),
          verificationText(proposal.verification)].join('\n')
        return finish()
      } catch(e) {
        signal?.throwIfAborted()
        failures.set('spatial_task',e.message)
        return finish()
      }
    }
    if (failures.size || proposal && !proposal.verification.passed) {
      if (retryCount>=repairLimit) return finish()
      emit({tool:'repair',phase:'retry',step:'修正未通过的操作 · 第 '+(++retryCount)+' 次'})
    }
    messages.push(msg)
    const edits = []
    let error
    for (const call of msg.tool_calls) {
      let result
      try {
        if (call.function.name === 'get_layout') {
          read = true
          result = {
            version, memory, requirements:rules, rooms,
            blocked,
            items: all.map(describe),
            catalog: Object.entries(catalog).map(([key, [name, , width, height]]) => ({
              key,
              name,
              width,
              height,
            })),
          }
          emit({ step: '已读取户型 · ' + all.length + ' 件家具及设施', tool: 'get_layout' })
        } else if (call.function.name === 'find_free_space' && read) {
          const input=JSON.parse(call.function.arguments)
          const choices=findFreeSpace(all,input,false,signal)
          result={version,choices}
          emit({tool:'find_free_space',step:'空位搜索 · '+choices.length+' 处可用'})
        } else if (call.function.name === 'execute_plan' && read) {
          if(failures.size || operations.length || msg.tool_calls.length!==1)
            throw Error('请单独提交一份完整计划，不要叠加其他试摆。')
          const {steps,...parameters}=JSON.parse(call.function.arguments)
          const settings=config(parameters)
          const replan = async feedback=>{
            if (round + feedback.attempt >= 8) return
            const response=await ask([
              ...messages.slice(0,-1),
              {role:'user',content:'本轮计划已回滚。依据失败反馈修正并重新提交完整 execute_plan，保持对象、硬约束与目标。若无解请停止。'+JSON.stringify(feedback)}
            ],true,signal,tools.filter(t=>t.function.name==='execute_plan'))
            const [replacement]=response.tool_calls||[]
            if(replacement?.function.name==='execute_plan')return JSON.parse(replacement.function.arguments).steps
          }
          try {
            const run=await runAgentPlan({base,text,steps,settings,rules,reference:ref,signal,replan,
              emit:event=>emit({...event,tool:'execute_plan'})})
            signal?.throwIfAborted()
            if(run.actions.length) {
              const before=summary(simulate(base,settings)),after=summary(run.simulation)
              proposal={...workspace.evaluate(run.plan,settings),trace:run.trace}
              memory=rememberChanges(memory,base,run.plan)
              operations.push(...run.actions)
              report=trialReport(run.log,run.actions,before,after)+'\n'+verificationText(run.verification)
            } else if (run.simulation) {
              emit({tool:'simulate_life',step:'已完成动线模拟',analysis:{mode:'simulation',settings,version}})
            }
            const pair=run.measurements.at(-1)
            if(pair && run.plan.some(i=>i.id===pair.id))
              memory={...memory,pair:[pair.id,pair.target]}
            measurement=run.notes.join('\n')
            return finish(verificationText(run.verification))
          } catch(e) {
            signal?.throwIfAborted()
            failures.set('plan',e.message)
            return finish()
          }
        } else if (call.function.name === 'optimize_layout' && read) {
          if (failures.size) return finish()
          const args = JSON.parse(call.function.arguments)
          const { scene, width, from, to } = args
          let settings = genericGoal
            ? options(context)
            : config(
                Object.fromEntries(
                  Object.entries({ scene, width, from, to }).filter(([, v]) => v !== undefined),
                ),
              )
          if (!genericGoal && (args.priorityRoute !== undefined || args.maxDetour !== undefined)) {
            const routes =
              settings.scene === 'custom' ? [[settings.from, settings.to]] : scenarios[settings.scene].trips
            const priority =
              args.priorityRoute === undefined
                ? settings.priority
                : routes.findIndex(([a, b]) => a + '/' + b === args.priorityRoute)
            if (priority == null || priority < 0)
              throw Error('请选择当前场景内的一条重点路线，或先设置自选路线')
            settings = options({ ...settings, priority, maxDetour: args.maxDetour ?? settings.maxDetour })
          }
          const limits = { ...constraints(working, genericGoal ? {} : args), dayRank, prefs }
          if (goal) {
            const { scene, width } = goals[goal]
            if (!args.scene && args.priorityRoute === undefined) settings = config({scene, width:args.width ?? width})
            else if (!args.width) settings = options({...settings,width})
            return runGoal(settings,limits,goal)
          }
          return search(working, settings, limits, emit, signal, workspace)
        } else if (call.function.name === 'simulate_life' && read) {
          const settings = config(JSON.parse(call.function.arguments))
          current = settings
          result = summary(simulate(all, settings))
          lastAnalysis = {mode:'simulation',settings,version}
          emit({
            tool: 'simulate_life',
            step:
              result.scene +
              ' · ' +
              modes[settings.view] +
              ' · ' +
              result.passed +
              '/' +
              result.routes.length +
              ' 条可达',
            analysis:lastAnalysis,
          })
        } else if (call.function.name === 'measure_distance' && read) {
          const { id, target } = JSON.parse(call.function.arguments)
          if (ref.needsId && ![id,target].includes(ref.id)) throw Error('测距对象与指代不一致，请重新选择。')
          if (ref.pair && !ref.pair.every(v=>[id,target].includes(v))) throw Error('请沿用上次测距对象。')
          result = measure(all, id, target)
          memory = {...memory,pair:[id,target]}
          lastAnalysis = {mode:'distance',id,target,version}
          measurement = (version==='applied'?'原图':'试摆')+' · '+result.name+'到'+result.label+
            '净距 '+result.mm+' mm，水平 '+result.horizontalMm+' mm，竖直 '+result.verticalMm+' mm。'
          emit({
            tool: 'measure_distance',
            step: result.name + ' → ' + result.label + ' · ' + result.mm + ' mm',
            analysis:lastAnalysis,
          })
        } else if (call.function.name === 'check_collisions' && read) {
          const { actions, ...parameters } = JSON.parse(call.function.arguments)
          const settings = config(parameters)
          if (actions?.length) {
            if (ref.needsId && !operations.length && !actions.some(a=>a.id===ref.id || a.near===ref.id))
              throw Error('操作对象与指代不一致，请核对选中或刚调整的家具。')
            const trial = change(working, actions)
            const items = selectable(trial.next)
            const before = summary(simulate(base,settings))
            const after = summary(simulate(items,settings))
            const next = workspace.evaluate(items,settings)
            operations.push(...actions)
            editsLog.push(...trial.log)
            memory = rememberChanges(memory,all,items)
            working = trial.next
            all = items
            current = settings
            proposal = next
            version = next.candidateId
            lastAnalysis = undefined
            measurement = ''
            const {verification} = next
            report = trialReport(editsLog,operations,before,after) + '\n' + verificationText(verification)
            result = {preview:true,accepted:verification.passed,staged:true,version,verification,
              changes:trial.log,issues:inspect(working),before,after}
            emit({tool:'check_collisions',actions,
              step:verification.passed ? '试摆模拟 · '+before.quality.score+' → '+after.quality.score+' 分'
                : '试摆待核验 · '+verificationText(verification)})
          } else {
            result = {preview:false,accepted:true,issues:inspect(working),version}
            emit({tool:'check_collisions',step:'全屋 · '+result.issues.length+' 处冲突',analysis:{mode:'check',version}})
          }
        } else if (call.function.name === 'edit_layout' && read) {
          if (readOnly) throw Error('仅预检模式不能修改图纸，请用 check_collisions 预检')
          const { actions } = JSON.parse(call.function.arguments)
          edits.push(...actions)
        } else throw Error('请先调用 get_layout')
        failures.delete(retryKey(call))
      } catch (e) {
        error = e.message
        failures.set(retryKey(call), error)
        result = {accepted:false,error,version}
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result || { error }) })
    }
    if (edits.length && !error && !failures.size) {
      try {
        const { next, log } = change(working, edits)
        const verified = verifyRequirements(base,selectable(next),rules,current)
        if (!verified.passed) throw Error(verificationText(verified))
        emit({ step: '已通过本轮家具边界与重叠检查', tool: 'edit_layout', actions: edits })
        const reply = log.map((item, index) => describeEdit(item, edits[index])).join('，') + '。'
        return { next, log, reply }
      } catch (e) {
        error = e.message
      }
    }
    if (error) {
      emit({ step: '未应用 · ' + error, tool: '校验', failed: true })
      if (edits.length) messages.at(-1).content = JSON.stringify({error})
    }
  }
  if (proposal || failures.size || measurement) return finish()
  throw Error('未找到可行方案，布局未改变。请换一个位置或缩短距离。')
}
