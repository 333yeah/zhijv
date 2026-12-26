<script setup>
import { checkConflicts, planSpatialTask,doorSearch } from '../../shared/planning/spatialTask.js'
import { frontAngle } from '../../shared/layouts/relations.js'
import { openings, alignmentRules, measureAlignment, alignmentText } from '../../shared/layouts/alignment.js'
import { apiFetch } from '../utils/login.js'
import { diningCapacityNote, diningIssues, diningTable, diningSeat } from '../../shared/layouts/dining.js'
import HabitPanel from './HabitPanel.vue'
import { effectivePreferences, rememberChoice } from '../utils/habitStore.js'
import { runAgentPlan } from '../../shared/planning/planner.js'
import { differences } from '../../shared/planning/spatialMemory.js'
import TaskProgress from './TaskProgress.vue'
import Verification from './Verification.vue'
import { bindCreated, groupTranslation, requirements, verifyRequirements, verificationText } from '../../shared/layouts/validator.js'
import { entities, rememberChanges, resolveReference } from '../../shared/planning/spatialMemory.js'
import SceneView from './SceneView.vue'
import { layoutModel } from '../scene/model.js'
import DecisionPanel from './DecisionPanel.vue'
import PreferenceTags from './PreferenceTags.vue'
import { learn, labels, preferences } from '../../shared/planning/preferences.js'
import { ordered } from '../../shared/planning/decision.js'
import SimulationPanel from './SimulationPanel.vue'
import DayResult from './DayResult.vue'
import FamilyDay from './FamilyDay.vue'
import Guidance from './Guidance.vue'
import { goals, goalFor, routeFacts } from '../../shared/planning/guidance.js'
const family = ref(false), dayFrame = shallowRef({dots:[]})
import { useFloorDrag } from '../layouts/floorDrag.js'
import Furniture from './Furniture.vue'
import { catalog } from '../../shared/layouts/layout.js'
import { floorSymbol } from '../layouts/floorSymbols.js'
import ChoiceMenu from './ChoiceMenu.vue'
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, toRaw } from 'vue'
import { Route, Send, RotateCcw, X, Sofa, MessageSquare, LayoutGrid, ArrowLeft, ArrowRight } from '@lucide/vue'
import { externalGrid, moveInPlan } from '../../shared/layouts/external.js'
import { envelope } from '../../shared/layouts/geometry.js'
import { updatedDocument, placeRectangle } from '../../shared/layouts/customPlan.js'
import { modes, scenarios, traffic } from '../../shared/simulation/simulation.js'
import { crowd } from '../../shared/simulation/crowd.js'
import { centerOf, floorTrips, simulateFloor, floorStats } from '../../shared/simulation/floorSimulation.js'
import { basicHomeItems, standardItems, roomBounds } from '../layouts/furnish.js'
import { validateIntent } from '../../shared/planning/floorIntent.js'
import FamilyLayer from './FamilyLayer.vue'
import FlowLayer from './FlowLayer.vue'
const props = defineProps(['source', 'state'])
const simulating = defineModel('simulating')
const { state } = props
const guidance = shallowRef(state.guidance || null)
const routine = shallowRef(state.routine || null)
const baseline = computed(() => guidance.value && simulateFloor(original.value, {
  ...settings.value,scene:guidance.value.scene,width:guidance.value.width
}))
const committed = shallowRef(state.plan || toRaw(props.source.plan))
const history = shallowRef(state.history || [])
const previous = computed(() => history.value.at(-1))
const appliedMemory = shallowRef(state.memory || {})
const memory = computed(()=>previous.value?.memory || appliedMemory.value)
const original = computed(() => previous.value?.plan || committed.value)
const assets = ref(false)
const controls = ref()
const lastIndex = ref(state.lastIndex ?? 0)
function nextMemory(next) {
  const m = rememberChanges(memory.value,original.value,next)
  const pair = candidate.value?.pair
  if(pair?.every(id=>next.furniture.some(i=>i.id===id))) m.pair=pair
  return m
}
function continueTrial() {
  history.value = [...history.value, {
    memory:nextMemory(candidate.value.plan),
    rules:bindCreated(trial.value.rules,original.value,candidate.value.plan),
    plan: candidate.value.plan, trial: trial.value, index: index.value,
    settings: JSON.parse(JSON.stringify(settings.value)), guidance: guidance.value, simulating: simulating.value,
  }]
  discard()
  simulating.value = false
  assets.value = false
  query.value = ''
}
function backTrial() {
  const prior = previous.value
  history.value = history.value.slice(0, -1)
  discard()
  trial.value = prior.trial
  index.value = prior.index
  settings.value = prior.settings
  guidance.value = prior.guidance
  simulating.value = prior.simulating
  query.value = ''
}
function switchPanel(value) {
  select('')
  assets.value = value
}
function improveTrip(event) {
  family.value = false
  configureFloor({scene:'custom', view:'routes', from:[...event.from.xy], to:[...event.to.xy]})
  mode.value = ''
  optimize({focus:0}, null, '', false, event.from.name + ' → ' + event.to.name)
}
function improveRoute() {
  const i = focus.value
  if (!result.value.routes[i]) return optimize()
  optimize({ focus: i })
}
const emit = defineEmits(['changed'])
const prefs = shallowRef(preferences(state.prefs))
function updatePrefs(next) {
  state.prefs = prefs.value = next
  if (trial.value) index.value = recommendedIndex.value
  emit('changed')
}
watch(
  committed,
  (plan) => {
    state.plan = plan
    emit('changed')
  },
  { flush: 'sync' },
)
const blank = computed(() => props.source.custom && !original.value.furniture.some((f) => !f.fixed))
function localDesign() {
  const items = standardItems(original.value)
  if (!items.length || items.length > 12) {
    error.value = '请在上方描述希望布置的房间和家具，每次最多 12 件。'
    return
  }
  optimize({ action: 'furnish', items })
}
const stack = shallowRef(state.stack || [])
const selected = ref('')
const asset = ref('')
const paths = shallowRef({})
const angle = ref(0)
const symbols = computed(() =>
  plan.value.furniture.map((f) => ({ f, symbol: floorSymbol(f, plan.value.walls) })),
)
onMounted(async () => {
  paths.value = await (await apiFetch('/plan.json')).json()
})
function dropAsset(e,x,y) {
  const key = e.dataTransfer.getData('text/plain')
  if (previous.value || !props.source.custom || simulating.value || busy.value || trial.value || !Object.hasOwn(catalog, key))
    return
  if (asset.value !== key) setAsset(key)
  if(three.value)pickAt(x,y)
  else pick(e)
}
function clickPiece(e, f) {
  if (simulating.value || busy.value || trial.value || asset.value || f.fixed) return
  e.stopPropagation()
  select(selected.value === f.id ? '' : f.id)
}
const picked = computed(() => original.value.furniture.find((f) => f.id === selected.value && !f.fixed))
function confirmFront(event) {
  const angle = Number(event.target.value)
  if (!picked.value || !event.target.value || ![0,90,180,270].includes(angle)) return
  const current = original.value
  commit({...current,furniture:current.furniture.map(f=>f===picked.value ? {...f,angle,frontUnknown:false} : f)})
}
function editPicked(rotate) {
  const f = picked.value
  if (!f) return
  if (!rotate) {
    commit({ ...original.value, furniture: original.value.furniture.filter((g) => g.id !== f.id) })
    return
  }
  const [l, t, r, b] = envelope(f.parts)
  try {
    commit(
      placeRectangle(original.value, {
        id: f.id,
        angle: ((floorSymbol(f, plan.value.walls)?.angle || 0) + 90) % 360,
        name: f.name,
        width: b - t,
        depth: r - l,
        x: (r + l) / 2,
        y: (b + t) / 2,
      }),
    )
  } catch (e) {
    error.value = e.message
  }
}
const error = ref('')
const note = ref('')
const entranceRetry = shallowRef(null)
const checkedDoor = ref(null)
const busy = ref(false)
const query = ref(state.query || '')
const retryText = ref('')
function submitOnEnter(event) {
  if (event.isComposing) return
  event.preventDefault()
  ask()
}
const taskEvents = ref([])
const trial = shallowRef(state.trial || null)
const index = ref(state.index || 0)
const recommendedIndex = computed(() => {
  const rows = trial.value?.alternatives
  return rows ? rows.indexOf(ordered(rows, effectivePreferences(prefs.value))[0]) : 0
})
const candidate = computed(() => trial.value?.alternatives[index.value])
watch([trial, busy, assets, simulating, history], () => controls.value?.scrollTo(0, 0), { flush: 'post' })
watch(index, i => { if (i >= 0) lastIndex.value = i })
const plan = computed(() => candidate.value?.plan || original.value)
const movedIds = computed(() => candidate.value?.changed || [])
const movedNames = computed(() => [...new Set(plan.value.furniture
  .filter(f => movedIds.value.includes(f.id)).map(f => f.name))].join('、'))
const first = plan.value.rooms[0],
  second = plan.value.rooms[1]
const point = (r) => [r.x, r.y]
const settings = ref(
  state.settings || {
    scene: floorTrips(plan.value).sets.daily.length ? 'daily' : 'custom',
    width: 650,
    view: 'routes',
    speed: 1,
    people: 4,
    interval: 0,
    heatMode: 'relative',
    heatLimit: 50,
    from: first ? point(first) : null,
    to: second ? point(second) : null,
  },
)
const mode = ref('')
const focus = ref(-1)
const grid = computed(() => externalGrid(plan.value))
const trips = computed(() => floorTrips(plan.value, settings.value.from, settings.value.to))
const result = computed(() => simulateFloor(plan.value, settings.value, grid.value, trips.value))
const group = computed(() => crowd(result.value))
const heat = computed(() => traffic(result.value))
const font = computed(() => Math.max(plan.value.width, plan.value.height) / 48)
const viewBox = computed(() => {
  const { width: w, height: h } = plan.value,
    pad = font.value
  return [-pad, -pad, w + pad * 2, h + pad * 2].join(' ')
})
const center = (f) => centerOf(f.parts)
const empty = computed(
  () =>
    ({
      night: '需要卧室和卫生间标注，可改用自选路线。',
      party: '请标注客厅或餐厅，以及厨房、入口或卫生间。',
      daily: '请标注房间或在图上自选两个不同的点。',
      custom: '请在图上选取两个不同的点。',
    })[settings.value.scene],
)
const three=ref(false)
const showReview = ref(true)
watch(() => settings.value.view, () => { showReview.value = false })
watch(candidate, () => { showReview.value = true })
const review=computed(()=>{
  if(!three.value||!showReview.value||!candidate.value||family.value)return null
  return {before:layoutModel(original.value),oldResult:simulateFloor(original.value,settings.value),result:result.value}
})
function validateMove(id,x,y){
  try{
    moveInPlan(original.value,id,x,y)
    return ''
  }catch(e){return e.message}
}
function move3d(id,x,y){
  if(previous.value||busy.value||trial.value||simulating.value)return
  try{commit(moveInPlan(original.value,id,x,y))}
  catch(e){error.value=e.message}
}
function click3d(id,x,y){
  if(mode.value)pickAt(x,y)
  else if(!busy.value&&!trial.value&&!simulating.value){
    if(original.value.furniture.find(f=>f.id===id)?.fixed)return
    select(id===selected.value?'':id)
  }
}
const progress = ref(1)
const replayId = ref(0)
const motion = ref(!matchMedia('(prefers-reduced-motion: reduce)').matches)
let frame, worker, controller
function skip() {
  cancelAnimationFrame(frame)
  progress.value = 1
}
function replay() {
  skip()
  replayId.value++
  const r = result.value
  if (r.view === 'crowd') {
    motion.value = true
    return
  }
  if (!r.passed && ['routes', 'heat'].includes(r.view)) return
  const duration = { heat: 5800, routes: 2400, stress: 2200, quality: 1800 }[r.view]
  progress.value = 0
  let start
  function advance(now) {
    start ??= now
    progress.value = Math.min(1, (now - start) / duration)
    if (progress.value < 1) frame = requestAnimationFrame(advance)
  }
  frame = requestAnimationFrame(advance)
}
watch(
  () => (simulating.value ? result.value : null),
  () => {
    focus.value = -1
    if (simulating.value && motion.value && settings.value.view !== 'crowd') replay()
    else skip()
  },
  { immediate: true },
)
function discard() {
  entranceRetry.value = null
  checkedDoor.value = null
  taskEvents.value = []
  guidance.value = null
  trial.value = null
  index.value = 0
  retryText.value = error.value = note.value = ''
}
function commit(next) {
  if (trial.value) {
    const result = verifyRequirements(original.value,next,trial.value.rules,trial.value.settings)
    if (!result.passed) {
      error.value = verificationText(result)
      return
    }
  }
  if (trial.value) rememberChoice(prefs.value,candidate.value,trial.value.alternatives)
  stack.value = [...stack.value.slice(-29), {plan:committed.value,memory:appliedMemory.value}]
  appliedMemory.value = nextMemory(next)
  history.value = []
  committed.value = next
  discard()
  select('')
}
function undo() {
  select('')
  committed.value = stack.value.at(-1).plan
  appliedMemory.value = stack.value.at(-1).memory
  stack.value = stack.value.slice(0, -1)
  discard()
}
function setScene(key) {
  select('')
  settings.value.scene = key
  if (key === 'custom') aim('from')
}
function configureFloor(patch) {
  if (patch.scene) setScene(patch.scene)
  Object.assign(settings.value, patch)
}
function setAsset(name) {
  angle.value = 0
  select('')
  asset.value = name
  mode.value = name ? 'add' : ''
}
function toggleMotion() {
  motion.value = !motion.value
  skip()
}
function aim(value) {
  asset.value = ''
  settings.value.scene = 'custom'
  mode.value = value
  selected.value = ''
  error.value = ''
}
function select(id) {
  asset.value = ''
  if (id) assets.value = false
  selected.value = id
  mode.value = ''
  error.value = ''
}
function pick(e) {
  if (busy.value || trial.value || !mode.value) return
  const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    e.currentTarget.getScreenCTM().inverse(),
  )
  pickAt(x,y)
}
function pickAt(x,y) {
  if (busy.value || trial.value || !mode.value) return
  if (x < 0 || x > plan.value.width || y < 0 || y > plan.value.height) {
    error.value = '请在外墙范围内选点'
    return
  }
  error.value = ''
  if (mode.value === 'add') {
    const [name, , w, h] = catalog[asset.value]
    const [width, depth] = angle.value % 180 ? [h, w] : [w, h]
    try {
      commit(placeRectangle(original.value, { name, angle: angle.value, width, depth, x, y }))
    } catch (e) {
      error.value = e.message
    }
  } else {
    settings.value[mode.value] = [Math.round(x), Math.round(y)]
    mode.value = mode.value === 'from' ? 'to' : ''
  }
}
const canvas = ref(null),
  preview = ref(null)
const drag = useFloorDrag({ canvas, preview, original, angle, asset, busy, trial: computed(() => trial.value || previous.value), simulating, commit, error })
function stop() {
  worker?.terminate()
  controller?.abort()
  worker = controller = null
  busy.value = false
  note.value = ''
}
watch(simulating, () => { select(''); assets.value=false; family.value=false })
onUnmounted(() => {
  Object.assign(state, {
    plan: committed.value, history: history.value, lastIndex: lastIndex.value,
    stack: stack.value, memory:appliedMemory.value,
    query: query.value,
    settings: settings.value,
    trial: trial.value,
    routine: routine.value, guidance: guidance.value,
    index: index.value,
  })
  skip()
  stop()
})
function show(run, rules) {
  stop()
  run.rules = rules
  run.settings = JSON.parse(JSON.stringify(settings.value))
  const rejected = []
  run.alternatives = run.alternatives.filter(row=>{
    row.verification = verifyRequirements(original.value,row.plan,rules,run.settings)
    if (!row.verification.passed) rejected.push(row.verification)
    return row.verification.passed
  })
  if (!run.alternatives.length && rejected.length) {
    error.value = '没有候选通过本轮需求核验。'+verificationText(rejected[0])
    return
  }
  if (!run.alternatives.length) {
    if (guidance.value && run.original && !run.day?.rejected && run.tested) {
      const { passed, total, warnings } = run.original
      note.value = '原图在 ' + settings.value.width / 10 + ' cm 下有 ' + passed + '/' + total +
        ' 条路线可达，' + warnings + ' 处使用受限。复测 ' + run.tested +
        ' 套，未找到兼顾通行限制且能改善重点路线的摆法，建议保留原图。'
      return
    }
    if (guidance.value || run.blocked) {
      note.value = run.blocked || '已复测 ' + run.tested + ' 套，未找到能改善重点路线的摆法，已保留原图。'
      return
    }
    note.value =
      '已复测 ' +
      run.tested +
      ' 套，未找到满足限制且更好的摆法。' +
      (props.source.custom ? '可尝试「全屋换个摆法」。' : '')
    return
  }
  if (!run.items) simulating.value = true
  run.request = retryText.value
  retryText.value = ''
  run.alternatives.forEach((row,i) => { row.order = i })
  lastIndex.value = 0
  trial.value = run
  index.value = 0
}
function optimize(limits = {}, info = null, request = '', local = false, routeLabel = '', rules = requirements('',original.value,{},previous.value?.rules)) {
  const pieces = [...original.value.furniture, ...(limits.items || [])]
  if (pieces.some(f=>diningTable.test(f.name)) && pieces.some(f=>diningSeat.test(f.name)))
    rules = [...rules, {type:'diningAccess',quote:'餐椅可入座和拉出'}]
  const locks = rules.filter(r=>r.type==='lock' && !r.soft && r.id).map(r=>r.id)
  if (locks.length && limits.action!=='furnish') limits = {...limits,lockedIds:[...new Set([...(limits.lockedIds || []),...locks])]}
  discard()
  checkedDoor.value = limits.goal?.door
  retryText.value = request
  guidance.value = info
  if (info && limits.action === 'optimize') limits = {...limits,focus:info.focus}
  select('')
  busy.value = true
  note.value = local ? '正在用本地基础家具试摆…' : '正在复测各档通行宽度…'
  const job = new Worker(new URL('../layouts/floorWorker.js', import.meta.url), { type: 'module' })
  worker = job
  const route = result.value.routes[limits.focus]
  job.onmessage = ({ data }) => {
    if (job !== worker) return
    if (data.error) {
      stop()
      error.value = data.error
    } else if (data.result) {
      if (route) {
        data.result.route = { index: limits.focus, name: routeLabel || route.name, before: route.reason ? '受阻' : route.meters + ' m' }
        if (!data.result.alternatives.length)
          data.result.blocked = '「' + (routeLabel || route.name) + '」' + (data.result.blocked || '未找到更好的摆法，已保留当前布局。')
      }
      if (data.result.spatial && !limits.compound && data.result.alternatives.length) {
        rules=[...rules,{type:'preserveAccess',paths:data.result.routesToKeep,quote:'保留原来可达的各场景路线',persist:true}]
      }
      show(data.result,rules)
      const goal = limits.goal
      if (!data.result.alternatives.length && goal?.door === 'any' && !goal.expected && data.result.offerEntrance) {
        const entries = openings(original.value).filter(d => d.exterior)
        if (entries.length === 1) {
          const base = original.value
          entranceRetry.value = () => {
            if (busy.value || original.value !== base) return
            const narrowed = { ...goal, door: entries[0].id, quote: goal.quote + '（只避开入户门）' }
            optimize({action:'solve_layout', goal:narrowed}, null, narrowed.quote, false, '',
              rules.filter(r=>r.type!=='diningAccess').map(r=>r===goal ? narrowed : r))
          }
        }
      }
    }
    else if (data.checked) note.value = '正在按家庭作息复测第 ' + data.checked + ' 套…'
    else note.value = (data.retry ? '正在调整选配家具，复测第 ' : '正在试摆第 ') + data.tested + ' 套…'
  }
  job.onerror = () => {
    if (worker === job) {
      stop()
      error.value = '优化中断，请重试。'
    }
  }
  job.postMessage({
    rules: JSON.parse(JSON.stringify(rules)), plan: original.value, routine: routine.value, custom: !!props.source.custom, prefs: effectivePreferences(prefs.value,request),
    settings: JSON.parse(JSON.stringify(settings.value)), limits, request, local,
  })
}
async function ask() {
  const text = query.value.trim()
  if (!text || busy.value) return
  const reference = resolveReference(text,entities(original.value),selected.value,memory.value)
  const spatial = original.value.furniture.length
  const group = groupTranslation(text, original.value)
  if (!spatial && reference.error && !group) {
    error.value = reference.error
    return
  }
  const rules = group
    ? [...(previous.value?.rules || []).filter(r=>r.persist), ...group.map(({id,dx,dy})=>({
        type:'move', id, key:dx?'x':'y', sign:Math.sign(dx||dy), op:'=', value:Math.abs(dx||dy), quote:text,
      }))]
    : requirements(text,original.value,reference,previous.value?.rules)
  query.value = ''
  discard()
  retryText.value = text
  select('')
  busy.value = true
  note.value = '正在理解需求…'
  const job = new AbortController()
  controller = job
  const { rooms, furniture } = original.value
  const basic = blank.value && basicHomeItems(original.value, text)
  function fallback() {
    updatePrefs(learn(prefs.value,text))
    optimize({ action: 'furnish', items: basic }, null, text, true, '', rules)
  }
  try {
    checkConflicts(rules)
    const nextPrefs = learn(prefs.value,text)
    const context = {
      reference, requirements:rules, diningIssues:diningIssues(original.value),
      openings: openings(original.value),
      doorZones: original.value.doors.map(d => envelope([d.zone])),
      catalog: props.source.custom ? Object.entries(catalog).map(([k,[name,,w,h]])=>[k,name,w,h]) : undefined,
      recentTrials: history.value.slice(-3).map(({ trial, index }) => ({
        request: trial.request,
        chosen: 'ABC'[index],
        moves: trial.alternatives[index].moves?.slice(0, 3),
      })),
      preferences: labels(effectivePreferences(nextPrefs,text)).map(([,label])=>label),
      scene: settings.value.scene,
      width: settings.value.width,
      canFurnish: !!props.source.custom,
      rooms: rooms.map((r, i) => {
        const [l, t, u, v] = roomBounds(original.value, r)
        return [i, r.name, { box:[l,t,u,v], widthMm: u - l, depthMm: v - t }]
      }),
      furniture: furniture.map((f) => ({ id: f.id, name: f.name, fixed: f.fixed, front:frontAngle(f), center: center(f),box:envelope(f.parts) })),
    }
    const key = goalFor(text)
    if (key) {
      const { scene, width } = goals[key]
      const measured = simulateFloor(original.value, {...settings.value,scene,width}, grid.value, trips.value)
      if (!measured.routes.length) throw Error('缺少' + scenarios[scene].name + '路线，请先核对房间标注。')
      context.review = {scene, width, blank:blank.value, routes:routeFacts(measured)}
      note.value = '正在核对' + goals[key].title + '资料与本户型路线…'
    }
    async function requestPlan(repair,continuation) {
      const response = await apiFetch('/floor-chat', {
        method:'POST', headers:{'Content-Type':'application/json'},signal:job.signal,
        body:JSON.stringify({session:sessionStorage.zhijv,text,...(continuation || {context:{...context,repair}})}),
      })
      const data = await response.json()
      job.signal.throwIfAborted()
      if(response.status===404) throw Error('当前服务尚未加载自定义户型助手，请切换至新版服务。')
      if(data.error) throw Error(data.error)
      return data
    }
    const data = group ? { intent: { action: 'plan', steps: group } } : await requestPlan()
    if (job !== controller) return
    controller = null
    busy.value = false
    note.value = ''
    if (basic && !data.notice && !['furnish','plan'].includes(data.intent?.action)) return fallback()
    if (data.notice) {
      note.value = data.notice
      return
    }
    if(data.task){
      const {task,taskId}=data
      const base=original.value
      const snapshot=JSON.parse(JSON.stringify(settings.value))
      controller=job
      busy.value=true
      note.value='正在测量空间关系…'
      try{
        if(reference.error) throw Error(reference.error)
        const search=doorSearch(base,task,text,rules,snapshot)
        if(search){
          controller=null
          optimize(search.limits,null,text,false,'',search.rules)
          return
        }
        const run=await planSpatialTask({
          base,text,task,previous:rules,custom:!!props.source.custom,settings:snapshot,signal:job.signal,
          emit:event=>taskEvents.value.push(event),
          act:async feedback=>{
            if(!taskId) throw Error('空间试摆已过期，请重新提交。')
            note.value='正在规划第 '+feedback.round+' 次试摆…'
            const answer=await requestPlan(null,{task,taskId,feedback})
            if(answer.taskId!==taskId || base!==original.value) throw Error('图纸或任务已改变，请重新提交。')
            return answer.steps
          }
        })
        if(job!==controller || base!==original.value)return
        controller=null
        busy.value=false
        if(!run.plan){
          note.value=run.notes.join('。')
          retryText.value=''
          return
        }
        const alternatives=run.alternatives.map(row=>{
          const moves=differences(entities(base),entities(row.plan)).map(m=>({...m,name:furniture.find(f=>f.id===m.id)?.name}))
          return {plan:row.plan,stats:floorStats(row.simulation),moves,changed:moves.map(m=>m.id),facts:task.explore?row.facts:[],trace:task.explore?row.trace:undefined}
        })
        show({trace:run.trace,notes:run.notes,spatial:true,relations:true,tested:run.tested,elapsed:run.elapsed,original:floorStats(simulateFloor(base,snapshot)),alternatives},run.rules)
      }finally{
        if(taskId) void apiFetch('/cancel',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({session:sessionStorage.zhijv,taskId})}).catch(()=>{})
      }
      return
    }
    if (data.spatial) {
      const {goal,query}=data.spatial
      const plan=original.value
      for(const lock of data.spatial.locks||[]) rules.push({type:'lock',id:lock.id,quote:lock.quote,persist:true})
      const constraints=alignmentRules(plan,text,goal,rules)
      checkedDoor.value=goal.door
      const rows=measureAlignment(plan,goal.subject,goal.door)
      const label=furniture.find(f=>f.id===goal.subject).name
      if (query || (rows.some(r=>r.aligned)===goal.expected && verifyRequirements(plan,plan,constraints,settings.value).passed)) {
        note.value=label+' · '+alignmentText(rows)+(query?'':'，已满足门洞要求，未移动或执行其他优化。')
        retryText.value=''
        return
      }
      const target=constraints.at(-1)
      optimize({action:'solve_layout',goal:target},null,text,false,'',constraints)
      return
    }
    if (reference.error && spatial && !group) throw Error(reference.error)
    const intent = validateIntent(data.intent, original.value, text, memory.value.last, reference)
    if (['optimize','furnish','plan','move'].includes(intent.action)) updatePrefs(learn({...prefs.value,...data.prefs},text))
    const next = JSON.parse(JSON.stringify(settings.value))
    for (const k of ['scene', 'view', 'width', 'people', 'speed', 'interval'])
      if (intent[k] != null) next[k] = intent[k]
    if (intent.fromRoom != null && (!intent.scene || intent.scene==='custom'))
      Object.assign(next, {
        scene: 'custom',
        from: point(rooms[intent.fromRoom]),
        to: point(rooms[intent.toRoom]),
      })
    settings.value = next
    if (intent.action === 'simulate') {
      retryText.value = ''
      simulating.value = true
    }
    if (intent.action === 'furnish' && !props.source.custom)
      throw Error('新增家具仅支持预设户型或智居 JSON。')
    if (['optimize', 'furnish'].includes(intent.action)) {
      const info = data.guidance
      if (info) {
        info.scene = next.scene
        info.width = next.width
        info.route = context.review.routes[info.focus]?.name
      }
      optimize(intent, info, text, false, '', rules)
    }
    else if (intent.action === 'plan' || intent.action === 'move') {
      controller = job
      busy.value = true
      if (!group && /优化|改善|重排|更合理|更顺畅|重新布置|自动调整/.test(text) &&
        furniture.some(f=>diningTable.test(f.name)) && furniture.some(f=>diningSeat.test(f.name)))
        rules.push({type:'diningAccess',quote:'餐椅可入座和拉出'})
      const steps = intent.steps || [{op:'move',id:intent.id,dx:intent.dx,dy:intent.dy}]
      const run = await runAgentPlan({
        base:original.value,steps,rules,reference,settings:next,custom:!!props.source.custom,
        text,signal:job.signal,emit:event=>{taskEvents.value.push(event)},
        replan: group ? undefined : async feedback=>{
          const retry=await requestPlan(feedback)
          if(retry.intent?.action==='plan') return retry.intent.steps
        },
      })
      if(job!==controller)return
      controller=null
      busy.value=false
      const pair=run.measurements.at(-1)
      if(!run.actions.length){
        if(pair){
          const updated={...memory.value,pair:[pair.id,pair.target]}
          if(previous.value) previous.value.memory=updated
          else appliedMemory.value=updated
        }
        note.value=run.notes.join('。') || verificationText(run.verification)
        retryText.value=''
        if(run.simulation) simulating.value=true
        return
      }
      const changed=differences(entities(original.value),entities(run.plan))
      const moves=changed.filter(m=>m.op==='change').map(m=>({...m,name:furniture.find(f=>f.id===m.id)?.name}))
      show({
        trace:run.trace,notes:run.notes, tested:run.attempt+1, original:floorStats(result.value),
        alternatives:[{plan:run.plan,stats:floorStats(run.simulation),moves,changed:changed.map(i=>i.id),
          pair:pair&&[pair.id,pair.target]}],
      },rules)
    }
  } catch (e) {
    if (job.signal.aborted) return
    if (e.name === 'AbortError') return
    stop()
    error.value = e.message
  }
}
function download() {
  const doc = updatedDocument(props.source, original.value)
  const a = document.createElement('a')
  a.download = props.source.custom ? '智居-自定义户型.json' : '智居-调整后.opencalque'
  a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
defineExpose({
  undo,
  download,
  busy,
  canUndo: computed(() => !busy.value && !trial.value && !previous.value && stack.value.length > 0),
  canExport: computed(() => !trial.value && !previous.value),
})
</script>
<template>
  <main class="external-grid" @click.capture="drag.guard">
    <div class="paper" :class="{spatial:three}">
      <SceneView v-model="three" :plan="plan" :result="simulating ? result : null" :review="review"
        :frame="family ? dayFrame : null" :progress="progress" :replay="replayId" :focus="focus"
        :motion="motion" :selected="selected" :editable="!busy&&!trial&&!previous" :placing="mode"
        :validate="validateMove" @place="move3d" @pick="click3d" @drop="dropAsset" />
      <nav v-if="simulating && !family" class="choices layers">
        <button v-for="(label, k) in modes" :aria-pressed="settings.view === k" @click="settings.view = k">
          {{ label }}
        </button>
      </nav>
      <svg
        :class="{ editable: !previous && !trial && !busy && !simulating }"
        v-if="!three" ref="canvas"
        :viewBox="viewBox"
        @click="pick"
        @drop.prevent="dropAsset"
        @dragover.prevent
        aria-label="导入户型图"
      >
        <rect :width="plan.width" :height="plan.height" fill="#fbf7ef" />
        <polygon v-for="wall in plan.walls" :points="wall.join(' ')" fill="#364155" />
        <polygon v-for="win in plan.windows" :points="win.join(' ')" fill="#dbeaf4" stroke="#526579" stroke-width="18" />
        <polygon v-for="(d,i) in plan.doors" :points="d.parts.join(' ')" :fill="checkedDoor==='any' || checkedDoor===(d.id ?? 'opening-'+i) ? '#ffac42' : '#b3e5db'" />
        <g
          v-for="{ f, symbol } in symbols"
          :key="f.id"
          :class="[
            'piece',
            symbol?.key === 'table' ? 'dining' : symbol?.key,
            { chosen: selected === f.id, locked: f.fixed, recent: movedIds.includes(f.id) },
          ]"
          @pointerdown="drag.start($event, f)"
          @click="clickPiece($event, f)"
        >
          <title>{{ f.name }}</title>
          <g v-if="symbol && paths[symbol.key]" :transform="symbol.transform" v-html="paths[symbol.key]" />
          <template v-else>
            <polygon
              v-for="poly in f.parts"
              :points="poly.join(' ')"
              :fill="f.fixed ? '#c6d0db' : 'white'"
              stroke="#748094"
              :stroke-width="font * 0.1"
            />
            <text
              :x="center(f)[0]"
              :y="center(f)[1]"
              :font-size="font * 0.84"
              fill="#4c526b"
              text-anchor="middle"
            >
              {{ f.name.slice(0, 6) }}
            </text>
          </template>
          <polygon v-for="poly in f.parts" :points="poly.join(' ')" class="outline" />
        </g>
        <FamilyLayer v-if="family" :frame="dayFrame"/>
        <text
          pointer-events="none"
          v-for="room in plan.rooms"
          :x="room.x"
          :y="room.y - font * 1.45"
          :font-size="font"
          text-anchor="middle"
          fill="#5d5a55"
        >
          {{ room.name }}
        </text>
        <g ref="preview" class="drag-preview" pointer-events="none" />
        <FlowLayer
          v-if="simulating && !family"
          :key="replayId"
          :result="result"
          :focus="focus"
          :motion="motion"
          :progress="progress"
        />
        <template v-if="!family && simulating && settings.scene === 'custom'">
          <g v-for="(pt, i) in [settings.from, settings.to]" :key="i">
            <g v-if="pt" :transform="'translate(' + pt.join(' ') + ')'">
              <circle :r="font" :fill="i ? '#008575' : '#285fde'" />
              <text fill="white" text-anchor="middle" :font-size="font" dy=".35em">
                {{ i ? '终' : '起' }}
              </text>
            </g>
          </g>
        </template>
      </svg>
      <div v-if="!family && (simulating || mode)" class="play">
        <span v-if="mode">{{
          mode === 'add' ? '点击放置' + catalog[asset][0] : mode === 'from' ? '点击选择起点' : '点击选择终点'
        }}</span>
        <span v-else-if="!result.routes.length">{{ empty }}</span>
        <span v-else-if="result.view === 'heat'">蓝 → 红 · 峰值 {{ heat.max.toFixed(1) }} 次</span>
        <span v-else-if="result.view === 'stress'"
          >从{{ settings.scene === 'custom' || !result.hasEntry ? '起点' : '入口' }}扩散 · 绿 可达 / 橙 偏窄 /
          红 隔断</span
        >
        <span v-else-if="result.view === 'quality'"
          >家具及门洞 · {{ result.quality.warnings }} 处使用受限</span
        >
        <span v-else-if="result.view === 'crowd'"
          >{{ group.delayed }} 人等待 · 合计 {{ group.wait }} 秒 · 最后到达 {{ group.seconds }} 秒</span
        >
        <span v-else
          >{{ result.passed }} / {{ result.routes.length }} 条可达 · 累计 {{ result.meters }} m</span
        >
        <template v-if="simulating">
          <button v-if="progress < 1" @click="skip">跳过</button>
          <button v-else @click="replay"><RotateCcw />重播</button>
          <button v-if="['routes', 'crowd'].includes(settings.view)" @click="toggleMotion()">
            {{ motion ? '暂停' : '播放' }}
          </button>
        </template>
      </div>
    </div>
    <KeepAlive>
      <FamilyDay v-if="family && simulating" :plan="plan" :grid="grid" :width="settings.width" :speed="settings.speed" @improve="improveTrip" @frame="dayFrame=$event" @routine="routine=$event" @close="family=false"/>
    </KeepAlive>
    <aside v-if="!family && simulating && !trial && !busy">
      <div v-if="error || note" :class="error ? 'error' : 'notice'" role="status">
        {{ error || note }}
        <button aria-label="关闭提示" @click="error = note = ''"><X /></button>
      </div>
      <button v-if="previous" class="back-round" @click="backTrial"><ArrowLeft />试摆中 · 返回上一轮</button>
      <SimulationPanel
        :result="result" :plan="plan" :routine="routine" :empty="empty" :focus="focus" :motion="motion" :picking="mode"
        :blank="blank" @update="configureFloor" @focus="focus = $event" @motion="toggleMotion"
        @pick="!$event || mode === $event ? select('') : aim($event)"
        @family="mode = ''; family = true" @chat="simulating = false" @optimize="improveRoute"
      />
    </aside>
    <div v-else-if="!family" ref="controls" class="controls">
      <button v-if="previous && !busy" class="back-round" @click="backTrial"><ArrowLeft />返回上一轮 · 方案 {{ 'ABC'[previous.index] }}</button>
      <nav v-if="!trial && !busy && source.custom && !previous" class="panel-switch">
        <button :aria-pressed="!assets" @click="switchPanel(false)"><MessageSquare />布局助手</button>
        <button :aria-pressed="assets" @click="switchPanel(true)"><Sofa />添加家具</button>
      </nav>
      <button v-if="simulating && !busy && !trial" class="day-entry" @click="mode='';family=true">家庭的一天 <span>24 小时模拟 →</span></button>
      <template v-if="!trial && !busy && !assets">
        <h3>{{ previous ? '基于方案 ' + 'ABC'[previous.index] + ' 继续调整' : blank ? '想怎么布置这个家？' : '哪里住起来不方便？' }}</h3>
        <p v-if="previous">正在试摆，应用后才会改动原图。已保留本方案的操作对象和持续约束。</p>
        <HabitPanel :prefs="prefs" :disabled="busy"/>
        <details v-if="labels(prefs).length" class="prefs">
          <summary>本图偏好 · {{ labels(prefs).length }} 项</summary>
          <PreferenceTags :prefs="prefs" @change="updatePrefs"/>
        </details>
      </template>
      <p v-if="busy && retryText">{{ retryText }}</p>
      <h3 v-if="trial">{{ index < 0 ? (previous ? '上一轮布局' : '原图') : '方案 ' + 'ABC'[index] + ' · 尚未应用' }}</h3>
      <p v-if="trial?.request">{{ trial.request }}</p>
      <TaskProgress :events="candidate?.trace || trial?.trace || taskEvents" :busy="busy" />
      <p v-for="line in trial?.notes">{{line}}</p>
      <template v-if="trial?.relations && candidate">
        <p v-for="(rule,i) in trial.rules.filter(r=>r.type==='relation')" :key="i">
          调整后 · {{candidate.verification.checks[trial.rules.indexOf(rule)+1]?.detail}}
        </p>
      </template>
      <p v-else-if="trial?.spatial && !trial.relations">本轮只调整门洞正对关系并复核通行，未执行其他专项优化。</p>
      <p v-if="candidate && trial?.rules.some(r=>r.wide)">按 80 cm 模拟档复核，所测路线均可达。</p>
      <p v-for="fact in candidate?.facts"  :key="fact">{{fact}}</p>
      <Verification :result="candidate?.verification" />
      <p v-if="candidate && diningCapacityNote(candidate.plan)" role="alert">{{ diningCapacityNote(candidate.plan) }}</p>
      <p v-if="trial?.route && candidate">重点路线 · {{ trial.route.name }}　{{ trial.route.before }} → {{ result.routes[trial.route.index]?.meters }} m</p>
      <p role="alert" v-if="error">{{ error }}</p>
      <p role="status" v-if="note">{{ note }}</p>
      <button v-if="note && entranceRetry && !busy" @click="entranceRetry()">只避开入户门，重新试摆</button>
      <Guidance v-if="guidance && !busy" :info="guidance" :before="baseline" :after="candidate && result" />
      <DayResult v-if="trial" :run="trial" :row="candidate" />
      <div v-if="trial" class="candidates">
        <template v-if="trial.alternatives[0].metrics">
          <DecisionPanel :rows="trial.alternatives" :current="index" :prefs="prefs"
            @pick="index=$event" @change="updatePrefs" />
          <div class="trial-info">
            <span>{{trial.regroup?'现有家具重排':trial.items?'家具试摆':'通行优化'}} · 已复测 {{trial.tested}} 套</span>
            <button :aria-pressed="index===-1" @click="index = index === -1 ? lastIndex : -1">{{index===-1?'返回方案':previous?'查看上轮':'查看原图'}}</button>
          </div>
        </template>
        <template v-else>
          <strong>{{ trial.trace ? "调整预览" : "移动预览" }}</strong>
          <div class="choices">
            <button :aria-pressed="index === -1" @click="index = -1">{{ previous ? '上轮' : '原图' }}</button>
            <button v-for="(_,i) in trial.alternatives" :key="i" :aria-pressed="index === i" @click="index = i">
              {{ trial.alternatives.length === 1 ? '移动后' : '方案 ' + 'ABC'[i] }}
            </button>
          </div>
        </template>
        <template v-if="candidate">
          <template v-if="trial.items">
            <p v-if="trial.tradeoff">{{ trial.tradeoff }}</p>
            <p v-if="candidate.tightSeats" role="alert">
              {{ candidate.tightSeats }} 把椅背到墙不足 30 cm，拉椅空间有限。
            </p>
            <template v-if="trial.regroup">
              <p><strong>调整 {{ movedIds.length }} 件 · {{ movedNames }}</strong></p>
              <p v-if="candidate.summary">{{ candidate.summary }}</p>
            </template>
            <template v-else>
              <p><strong>{{ candidate.summary }}</strong></p>
            </template>
            <details>
              <summary>{{ trial.regroup ? '参与重排的家具' : '家具清单' }} · {{trial.items.length}} 件</summary>
              <p v-for="item in trial.items">
                {{ plan.rooms[item.room].name }} · {{ item.name }} {{ item.width }} × {{ item.depth }} mm
              </p>
            </details>
          </template>
          <p v-for="m in candidate.moves">
            {{ m.name }} {{ m.angle ? '旋转 ' + m.angle + '°' : '' }} {{ m.dx ? (m.dx > 0 ? '右移' : '左移') + Math.abs(m.dx) + ' mm' : '' }}
            {{ m.dy ? (m.dy > 0 ? '下移' : '上移') + Math.abs(m.dy) + ' mm' : '' }}
          </p>
          <p v-if="trial.regroup">
            {{ scenarios[settings.scene].name }}可达路线
            <strong>{{ trial.original.passed }}/{{ trial.original.total }} → {{ candidate.stats.passed }}/{{ candidate.stats.total }}</strong>
            · {{ candidate.stats.warnings }} 处使用受限
          </p>
          <p v-else-if="trial.items">
            {{ scenarios[settings.scene].name }} · {{ candidate.stats.passed }}/{{
              candidate.stats.total
            }}
            条可达，{{ candidate.stats.warnings }} 处使用受限
          </p>
          <p v-else>
            评分 {{ trial.original.score ?? '—' }} → {{ candidate.stats.score ?? '—' }} · 可达
            {{ trial.original.passed }} → {{ candidate.stats.passed }} 条
          </p>
          <p v-if="trial.spatial">累计动线 {{ trial.original.meters.toFixed(2) }} → {{ candidate.stats.meters.toFixed(2) }} m<span v-if="candidate.stats.meters !== trial.original.meters">（{{candidate.stats.meters > trial.original.meters ? '多走' : '少走'}} {{Math.abs(candidate.stats.meters-trial.original.meters).toFixed(2)}} m）</span></p>
          <p v-if="!trial.items">三档合计 {{ trial.original.all }} → {{ candidate.stats.all }} 条可达</p>
        </template>
        <div class="choices">
          <button @click="history = []; discard()">放弃全部</button>
          <button v-if="candidate" @click="continueTrial">继续调整</button
          ><button class="primary" :disabled="!candidate" @click="commit(candidate.plan)">应用方案</button>
        </div>
      </div>
      <button class="primary full" v-else-if="busy" @click="stop">停止</button>
      <template v-else-if="!simulating && !assets">
        <button v-if="retryText && !query" class="retry-edit" @click="query = retryText; discard()">重新编辑</button>
        <form @submit.prevent="ask">
          <textarea v-model="query" @keydown.enter.exact="submitOnEnter" rows="3" maxlength="500"
            aria-label="自定义户型需求"
            :placeholder="blank ? '例如：两人住，布置全屋，主卧要有书桌' : previous ? '例如：餐桌再往左移 20 厘米' : '例如：客厅有点挤，沙发别动'" />
          <div class="submit-row">
            <span>{{ query.trim() ? '发送给 DeepSeek' : '先预览，再应用' }}</span>
            <button type="submit" class="primary" :disabled="!query.trim()"><Send />{{ blank ? '按需求试摆' : '发送' }}</button>
          </div>
        </form>
        <details class="privacy"><summary>发送哪些信息？</summary><p>发送时将需求、本图偏好、户型摘要与相关路线交给 DeepSeek。</p></details>
        <p v-if="routine">已启用全天作息排序</p>
        <div v-if="!query.trim()" class="local-actions">
          <small>本地试摆 · 无需发送</small>
          <button v-if="blank" @click="localDesign"><Sofa /><span>先看默认布置<small>按房间搭配基础家具</small></span><ArrowRight /></button>
          <template v-else>
            <button @click="optimize()"><Route /><span>让走动更顺畅<small>{{ source.custom ? '优先少搬家具，必要时成组调整' : '小范围移动现有家具' }}</small></span><ArrowRight /></button>
            <button v-if="source.custom" @click="optimize({ action: 'regroup' })"><LayoutGrid /><span>全屋换个摆法<small>保留现有家具，可能跨房间移动</small></span><ArrowRight /></button>
          </template>
        </div>
      </template>
      <template v-if="!simulating && !trial && !busy">
        <details v-if="!assets && !blank" class="object-list" :open="!!picked">
          <summary>{{ picked ? picked.name : '选择图上已有家具' }}</summary>
        <ChoiceMenu
          label="导入户型家具"
          :disabled="busy || !!trial"
          :modelValue="selected"
          @update:modelValue="select"
          :options="[
            { value: '', label: '选择家具或在图上拖动' },
            ...plan.furniture.map((f, i) => ({
              value: f.id,
              label: i + 1 + ' · ' + f.name + (f.fixed ? '（固定）' : ''),
              disabled: f.fixed,
            })),
          ]"
        />
        <div v-if="source.custom && !previous" class="choices">
          <template v-if="picked">
            <label v-if="frontAngle({...picked,angle:0,frontUnknown:false})!=null">确认正面
              <select :value="frontAngle(picked) ?? ''" @change="confirmFront">
                <option value="" disabled>未知</option>
                <option v-for="(label,i) in ['下','左','上','右']" :value="i*90">{{label}}</option>
              </select>
            </label>
            <button @click="editPicked(true)">旋转 90°</button>
            <button @click="editPicked(false)">移除所选</button>
          </template>
        </div>
        </details>
        <Furniture
          v-if="source.custom && assets && !previous"
          :direct="!three"
          @grab="drag.start"
          :placing="asset"
          :angle="angle"
          :busy="busy"
          @choose="setAsset"
          @rotate="angle = (angle + 90) % 360"
        />
      </template>
      <details v-if="!trial && !busy" class="info"><summary>户型与保存说明</summary><p>
        {{ plan.width / 1000 }} × {{ plan.height / 1000 }} m · {{ plan.rooms.length }} 个房间标注 ·
        {{ plan.doors.length }} 个门洞。刷新可恢复图纸，关闭前请保存到本机或导出。
      </p>
      </details>
      <p v-if="plan.approx.length || plan.ignored.length">
        估算外框 {{ plan.approx.length }} 件，未识别 {{ plan.ignored.length }} 件，请核对障碍物。
      </p>

    </div>
  </main>
</template>
<style scoped>
.paper .piece {
  transition: none;
  cursor: default;
}
.paper .editable .piece:not(.locked) {
  cursor: grab;
}
.paper .origin {
  opacity: 0.18;
}
.paper .moving,
.paper .moving .piece {
  cursor: grabbing;
}
.drag-preview {
  opacity: 0.92;
}
.drag-preview.invalid {
  filter: drop-shadow(0 0 30px #da351c);
  opacity: 0.65;
}
.drag-preview.invalid :deep(.outline) {
  fill: #ff331e55;
  stroke: #d23924;
}
.paper .play:has(span:only-child) {
  position: absolute;
  bottom: 12px;
  background: white;
  border-radius: 8px;
  pointer-events: none;
}
.paper {
  position: relative;
}
.controls .day-entry {width:100%;justify-content:space-between;background:var(--tint);color:var(--accent);padding:12px;font-weight:600;font-size:14px}
.controls .assets {
  padding: 12px 0;
  overflow: visible;
}
.paper {
  background: #f3f5f9;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.paper .layers {z-index:1}
.spatial .layers{position:absolute;top:12px}
.spatial .play{position:absolute;bottom:16px;background:white;border-radius:10px;padding:4px 10px;z-index:1}
@media(max-width:800px){.spatial .layers{top:0}.spatial .play{bottom:2px}}
.paper > svg {
  width: 100%;
  flex: 1;
  min-height: 0;
  padding: 2%;
  cursor: default;
  touch-action: none;
  user-select: none;
}
p {
  font-size: 12px;
  color: #606783;
  line-height: 1.65;
}
h3,
h4 {
  margin: 8px 0;
}
.controls > .choice,
.controls > .choices > .choice {
  width: 100%;
}

.controls {
  min-height: 0;
  border-left: 1px solid var(--line);
  overflow: auto;
  padding: 22px;
  scrollbar-width: thin;
}
.controls h3 {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 16px;
  font-size: 15px;
}
.controls h3:first-child {
  margin-top: 0;
}
.controls p,
.paper p {
  margin: 6px 0 10px;
  font-size: 12px;
  line-height: 1.6;
}
.controls small {
  color: var(--accent);
  font-size: 12px;
}
.paper {
  min-width: 0;
  gap: 12px;
  padding: 12px 0;
}
.choices,
.play,
form {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.play {
  justify-content: center;
  font-size: 12px;
  padding: 0 8px;
}
.choices {
  margin: 6px 0;
}
.layers {
  background: white;
  padding: 5px;
  border-radius: 11px;
  box-shadow: 0 2px 9px #1922310d;
  max-width: 98%;
  justify-content: center;
}
.controls button,
.paper button {
  font-size: 12px;
  padding: 7px 6px;
}
.choices button {
  flex: 1;
  white-space: nowrap;
  background: var(--surface);
}
.choices [aria-pressed='true'],
.choices .primary {
  background: var(--ink);
  color: white;
}
.layers button {
  background: white;
  padding: 8px 10px;
}
.layers button[aria-pressed='true'],
.choices button[aria-pressed='true']:hover,
.choices .primary:hover {
  background: var(--accent);
  color: white;
}
.full {
  width: 100%;
  min-height: 36px;
}
form {
  border: 1px solid #cbd2db;
  border-radius: 10px;
  padding: 7px;
}
form:focus-within {
  border-color: var(--accent);
}
form textarea { flex: 1 0 100%; height: 72px; font: inherit; font-size: 14px; line-height: 1.6; padding: 5px; }
.submit-row, .panel-switch, .local-actions button { display:flex; align-items:center; width:100%; }
.submit-row { justify-content:space-between; font-size:11px; color:var(--muted); padding-left:5px }
.submit-row button.primary { padding:8px 12px; gap:6px }
.submit-row svg { width:15px }
.panel-switch { gap:4px; padding:4px; background:var(--surface); border-radius:11px; margin-bottom:24px }
.panel-switch button { flex:1; color:var(--muted); padding:9px; font-size:13px }
.panel-switch button[aria-pressed=true] { background:white; color:var(--ink); box-shadow:0 1px 4px #17284914; font-weight:600 }
.controls h3 { font-size:18px; margin-bottom:14px }
.controls summary { cursor:pointer; font-size:12px; color:var(--muted); padding:9px 0 }
.prefs { margin:-8px 0 5px }
.local-actions { margin:16px 0; display:grid; gap:8px }
.local-actions small { display:block; color:var(--muted); font-weight:400; line-height:1.6 }
.local-actions button { text-align:left; padding:13px; font-weight:600; font-size:14px; border:1px solid var(--line); gap:12px; border-radius:12px }
.local-actions span { flex:1 }
.local-actions span small { margin-top:4px }
.local-actions button svg:first-child { color:var(--accent); width:20px; height:20px }
.local-actions button svg:last-child { color:var(--muted) }
.object-list, .info { border-top:1px solid var(--line); padding:6px 0 }
.object-list :deep(.choice) { width:100%; margin-bottom:8px }
.notice { padding:12px 18px; font-size:13px; color:var(--muted); background:var(--surface); display:flex; align-items:center; line-height:1.6 }
.back-round { color:var(--accent); font-size:13px }
.candidates > .choices:last-child { position:sticky; bottom:0; background:white; padding:10px 0 }
.trial-info {
  border-top: 1px solid var(--line);
  padding-top: 10px;
  margin-top: 12px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  color:var(--muted);
  font-size:12px;
}
.trial-info button { color:var(--accent) }
.candidates details { font-size:12px; color:var(--muted) }
.candidates > .choices:last-child { margin-top:16px }
.candidates > .choices:last-child button { padding:10px }
[role='alert'] {
  color: #ae4629;
}
@media (max-width: 800px) {
  .external-grid {
    display: grid;
    height: calc(100dvh - 56px);
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 55% 45%;
  }
  .controls {
    border-top: 1px solid var(--line);
    padding: 14px;
  }
  .panel-switch { margin-bottom:10px; padding:2px }
  .panel-switch button { padding:6px }
  .controls h3 { font-size:16px; margin:10px 0 }
  form textarea { height:48px }
  .local-actions { margin:4px 0 10px; gap:5px }
  .local-actions button { padding:8px 10px }
  .local-actions span small { margin-top:1px }
  .layers button {
    font-size: 11px;
    padding: 5px 3px;
  }
  .paper {
    gap: 4px;
    padding: 5px 0;
  }
}
</style>
