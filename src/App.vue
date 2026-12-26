<script setup>
import { apiFetch, logout } from './utils/login.js'
import TaskProgress from './components/TaskProgress.vue'
import HabitPanel from './components/HabitPanel.vue'
import { effectivePreferences, rememberChoice } from './utils/habitStore.js'
import { recommendation as describeRun } from '../shared/planning/optimizationReport.js'
import PreferenceTags from './components/PreferenceTags.vue'
import { preferences, learn } from '../shared/planning/preferences.js'
import { ordered } from '../shared/planning/decision.js'
import FamilyDay from './components/FamilyDay.vue'
import Guidance from './components/Guidance.vue'
const routine = shallowRef(null)
const family = ref(false), frame = shallowRef({dots:[]})
import { ref, shallowRef, watch, computed, nextTick, onMounted } from 'vue'
import {
  LogOut,
  Send,
  ChartNoAxesColumn,
  Columns2,
  FolderOpen,
  Plus,
  Save,
  LayoutTemplate,
  ArrowUpRight, ArrowLeft, ChevronRight, FileUp,
  Download,
  Undo2,
  RotateCcw,
  MessageSquare,
  Sofa,
  Activity,
  PencilRuler,
  Ruler,
  Route,
  Check,
  LoaderCircle,
  X,
  Box,
} from '@lucide/vue'
import ProjectSwitch from './components/ProjectSwitch.vue'
import {newTab,readTabs,writeTabs,snapshot} from './layouts/floorProjects.js'
import ImportedPlan from './components/ImportedPlan.vue'
import { presets } from './layouts/floorPresets.js'
import { customSource } from '../shared/layouts/customPlan.js'
import CustomImport from './components/CustomImport.vue'
import Furniture from './components/Furniture.vue'
import { conversationBase, recoveryKey, changedIds, previewKey, readPreview, recordVersions } from '../shared/layouts/projects.js'
import Library from './components/Library.vue'
import Plan from './components/Plan.vue'
import SimulationPanel from './components/SimulationPanel.vue'
import { buildGrid, options, simulate, scenarios } from '../shared/simulation/simulation.js'
import { doorStates } from '../shared/simulation/spatial.js'
import { describe, objects } from '../shared/layouts/layout.js'
const sample3d = ref(false)
const newProject = ref(null)
const entry = ref('')
const storageWarning = ref('')
let restored
try { restored = readTabs(sessionStorage) }
catch { storageWarning.value = '未能恢复本页草稿，请从方案库打开。' }
const floors = shallowRef(restored?.tabs || [])
const sampleOpen = ref(restored?.sample ?? true)
const current = ref(restored?.current ?? 0)
const workspace = ref(null)
const floor = computed(() => floors.value[current.value - 1])
const floorSimulation = ref(false)
const pendingClose = ref(null)
const closingSave = ref(null)
const savingFloor = computed(() => closingSave.value ? floors.value[closingSave.value.value - 1] : floor.value)
function saveAndClose() {
  closingSave.value = pendingClose.value
  pendingClose.value = null
  openLibrary(false, true, true)
}
const projectOptions = computed(() => [
  ...(sampleOpen.value ? [{ value: 0, label: '三居室 · 示例' }] : []),
  ...floors.value.map((tab, i) => ({value:i+1,label:tab.label})),
])
function persist() {
  try {
    writeTabs(sessionStorage, floors.value, current.value, sampleOpen.value)
    storageWarning.value = ''
  } catch { storageWarning.value = '草稿写入失败，请导出图纸。' }
}
watch([current, floors, sampleOpen],persist)
function openFloor(source,title,prefs) {
  library.value = false
  newProject.value.close()
  const name=title || source.plan.name
  let label=name, n=1
  while(projectOptions.value.some(o=>o.label===label))label=name+' · '+(++n)
  floors.value = [...floors.value, newTab(source,label,prefs)]
  current.value = floors.value.length
  floorSimulation.value = false
}
function openSample() {
  sampleOpen.value = true
  current.value = 0
  library.value = false
}
function closeTab(row) {
  const i=row.value
  if(i===0)sampleOpen.value=false
  else floors.value=floors.value.filter((_,k)=>k!==i-1)
  if(current.value===i) current.value=floors.value.length?Math.min(Math.max(1,i),floors.value.length):sampleOpen.value?0:-1
  else if(i>0 && current.value>i)current.value--
  pendingClose.value=null
}
function requestClose(row) {
  if(row.value===0)closeTab(row)
  else pendingClose.value=row
}
const activeMode = computed(() => floor.value ? floorSimulation.value : simActive.value)
function changeMode(value) {
  if (floor.value) floorSimulation.value = value
  else showSimulation(value)
}
const importOpen = ref(false)
const start = new URLSearchParams(location.search).get('new')
if (start === 'empty' || start === 'sample') {
  if (!sessionStorage.zhijv && start === 'empty') sessionStorage.zhijvDrawing = '[]'
  history.replaceState(null, '', location.pathname)
}
const session = (sessionStorage.zhijv ||= crypto.randomUUID())
const prefs = shallowRef({})
try { prefs.value = preferences(JSON.parse(sessionStorage.getItem('zhijv.sample.prefs'))) } catch {}
watch(prefs, (value) => {
  try { sessionStorage.setItem('zhijv.sample.prefs',JSON.stringify(value)) }
  catch { storageWarning.value = '本图偏好未能保存。' }
})
function updatePrefs(next) {
  prefs.value = next
  const run = preview.value?.optimization
  if (!run?.alternatives[0]?.metrics) return
  const rows = run.alternatives.map((r,i)=>({...r,order:r.order ?? i})).sort((a,b)=>a.order-b.order)
  const alternatives = ordered(rows,effectivePreferences(next)).map((r,i)=>({...r,name:i?'备选 '+i:'推荐方案'}))
  const {candidateId,items,verification} = alternatives[0]
  setPreview({...preview.value,candidateId,items,verification,optimization:{...run,alternatives}})
}
const layout = ref({ items: [], history: [] }),
  selected = ref(''),
  changed = ref([]),
  busy = ref(false)
const draft = ref(''),
  retryText = ref(''),
  pending = ref(''),
  error = ref(''),
  steps = ref([]),
  thread = ref(),
  confirmReset = ref(false)
const analysis = ref(null),
  assets = ref(false),
  placing = ref(''),
  angle = ref(0),
  compare = ref(false)
function choose(key = '') {
  picking.value = ''
  placing.value = key
  angle.value = 0
  if (key) selected.value = ''
  retryText.value = error.value = ''
}
function showAssets(value) {
  assets.value = value
  choose()
  if (!value) scroll()
}
const picking = ref('')
function pickEndpoint(id) {
  const key = picking.value
  if (!key || !id) return
  const value = 'item:' + id
  const other = key === 'from' ? 'to' : 'from'
  configure({ [key]: value, ...(settings.value[other] === value ? { [other]: settings.value[key] } : {}) })
  picking.value = ''
}
const archiveOnly = ref(false)
const saveMode = ref(false)
const savedTitle = ref('')
let saveTimer
function savedPlan(title) {
  library.value = false
  if (closingSave.value) {
    closeTab(closingSave.value)
    closingSave.value = null
  }
  savedTitle.value = title
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { savedTitle.value = '' }, 2400)
}
function openLibrary(before = false, archive = false, save = false) {
  saveMode.value = save
  archiveOnly.value = archive
  compare.value = before
  retryText.value = error.value = ''
  library.value = true
}
function score() {
  configure({ view: 'quality' })
  showSimulation(true)
}
function remember(entries) {
  try {
    recordVersions(localStorage, entries)
  } catch {
    error.value = '无法写入历史版本，请检查浏览器存储空间。'
  }
}
function backup() {
  try {
    localStorage.setItem(
      recoveryKey,
      JSON.stringify({
        id: 'auto',
        name: '最近自动备份',
        prefs:prefs.value,
        items: layout.value.items,
        settings: settings.value,
      }),
    )
  } catch {
    error.value = '浏览器存储不可用，请下载项目备份。'
  }
}
async function edit(actionData) {
  if (busy.value) return
  const ok = await action('edit', { actions: [actionData] })
  if (ok) {
    selected.value = actionData.op === 'remove' ? '' : changed.value[0] || ''
    placing.value = ''
  }
}
async function parseProject(document) {
  const r = await request('import', { document })
  return r.json()
}

function restoreSettings() {
  try {
    return options(JSON.parse(sessionStorage.simulationSettings))
  } catch {
    return options()
  }
}
const settings = ref(restoreSettings()),
  simActive = ref(false),
  panel = ref(false),
  focus = ref(-1),
  motion = ref(!matchMedia('(prefers-reduced-motion: reduce)').matches)
const library = ref(false),
  preview = ref(null)
const recommendation = computed(() => {
  const run = preview.value?.optimization
  const best = run?.alternatives[0]
  if (!best || !run.original) return null
  const moves = best.actions.map(({ id, dx, dy }) => {
    const item = best.items.find((i) => i.id === id)
    const distance = [
      dx && (dx > 0 ? '右移' : '左移') + ' ' + Math.abs(dx) + ' mm',
      dy && (dy > 0 ? '下移' : '上移') + ' ' + Math.abs(dy) + ' mm',
    ].filter(Boolean).join(' · ')
    const { room, name } = item ? describe(item) : { name: '家具' }
    return { id, name: (room || '') + name, distance }
  })
  return { moves, before: run.original.score, after: best.stats.score, facts: best.facts?.slice(0, 2) }
})
function setPreview(trial) {
  preview.value = trial
  try {
    sessionStorage.removeItem(previewKey)
    if (trial) {
      sessionStorage.setItem(
        previewKey,
        JSON.stringify({ session, base: layout.value.items, preview: trial }),
      )
    }
  } catch {
    error.value = '浏览器无法保存候选，请在刷新前保存所选方案。'
  }
}
const trialStack = ref([])
const trialLabel = computed(() => {
  const rows = preview.value?.optimization?.alternatives
  const index = rows?.findIndex(row=>row.candidateId===preview.value.candidateId)
  return index >= 0 ? '方案 ' + 'ABC'[rows[index].order ?? index] : '当前试摆'
})
function continueWith(row) {
  const {candidateId,items,verification} = row
  setPreview({...preview.value,candidateId,items,verification})
  library.value = false
  showSimulation(false)
}
function discard() {
  trialStack.value = []
  setPreview(null)
  library.value = false
}
async function apply(items, savedSettings, savedPrefs, candidateId) {
  const rows=preview.value?.optimization?.alternatives
  const chosen=rows?.find(r=>r.candidateId===candidateId)
  const ok = await action('apply', { candidateId, items: items.filter((i) => !i.fixed) }, savedSettings)
  if (ok) {
    if(candidateId) rememberChoice(prefs.value,chosen,rows)
    if (savedPrefs !== undefined) prefs.value = preferences(savedPrefs)
    library.value = false
    openSample()
    showSimulation(true)
    backup()
  }
}
const doorKey = computed(() => JSON.stringify(settings.value.doorAngles))
const grid = computed(() =>
  buildGrid(layout.value.items, doorStates(layout.value.items, JSON.parse(doorKey.value))),
)
const metrics = computed(() =>
  layout.value.items.length ? simulate(layout.value.items, settings.value, grid.value) : null,
)
watch([simActive,current],()=>{family.value=false})
const simulation = computed(() => (simActive.value ? metrics.value : null))
function configure(patch) {
  picking.value = ''
  const switched = patch.scene && patch.scene !== settings.value.scene
  settings.value = options({
    ...settings.value,
    ...(switched ? { frequencies: null, priority: null } : {}),
    ...patch,
  })
  sessionStorage.simulationSettings = JSON.stringify(settings.value)
  focus.value = -1
}
function showSimulation(active) {
  showAssets(false)
  picking.value = ''
  simActive.value = active
  panel.value = active
  selected.value = ''
  focus.value = -1
  if (!active) scroll()
}
const samples = [
  [Route, '帮我改善这个家的通行体验'],
  [Activity, '模拟日常起居，生成人流热力图'],
  [Ruler, '家里有老人，帮我优化一下'],
  [Sofa, '沙发右移 50 厘米，再在它前面加一张茶几，间距 30 厘米，最后测距'],
]
const target = computed(() => layout.value.items.find((i) => i.id === selected.value))
const simSidebar = ref()
function openSettings() {
  panel.value = true
  nextTick(() => simSidebar.value?.openSettings())
}
function showChat() {
  picking.value = ''
  panel.value = false
  scroll()
}
async function scroll() {
  await nextTick()
  thread.value.scrollTop = thread.value.scrollHeight
}
async function request(path, data = {}, signal) {
  // The server restores an expired session or checks for a stale tab.
  const resume = layout.value.items.length
    ? layout.value.items.filter((i) => !i.fixed)
    : JSON.parse(sessionStorage.zhijvDrawing || 'null')
  const r = await apiFetch('/' + path, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, resume, ...data }),
  })
  if (!r.ok) throw Error((await r.json()).error)
  return r
}
// Preserve browser-only reports across later server history refreshes without
// ever sending private simulation results back as conversation context.
const localReports = new Map()
function withReports(snapshot) {
  for (const m of snapshot.history) if (localReports.has(m.reportId)) m.content = localReports.get(m.reportId)
  return snapshot
}
async function action(path, data = {}, savedSettings) {
  if (busy.value) return
  busy.value = true
  retryText.value = error.value = ''
  confirmReset.value = false

  try {
    const r = await request(path, data)
    if (path === 'export') {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download = '智居-三居室.opencalque'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } else {
      const before = layout.value.items,
        oldSettings = settings.value
      layout.value = withReports(await r.json())
      sessionStorage.zhijvDrawing = JSON.stringify(layout.value.items.filter((i) => !i.fixed))
      if (path === 'reset') { configure(options()); prefs.value = {} }
      if (savedSettings) configure(savedSettings)
      if (path !== 'state' && before.length) {
        const label = { edit: '手动编辑', apply: '应用方案', reset: '重置户型', undo: '撤销修改' }[path]
        remember([
          { name: label, items: layout.value.items, settings: settings.value },
          { name: label + '前', items: before, settings: oldSettings },
        ])
      }
      placing.value = ''
      trialStack.value = []
      setPreview(
        path === 'state'
          ? readPreview(sessionStorage.getItem(previewKey), session, layout.value.items)
          : null,
      )
      analysis.value = null
      focus.value = -1
      selected.value = ''
      changed.value = path === 'state' ? [] : changedIds(before, layout.value.items)
      if (['edit', 'undo'].includes(path)) backup()
      steps.value = []
      await scroll()
    }
    return true
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
let job
const cancelling = ref(false)
const progress = computed(() => steps.value.findLast((s) => s.tested))
async function stop() {
  if (!job || cancelling.value) return
  cancelling.value = true
  const current = job
  current.controller.abort()
  try {
    await request('cancel', { requestId: current.id }, AbortSignal.timeout(2000))
  } catch {
    // The stream disconnect also cancels work on the server.
  } finally {
    cancelling.value = false
  }
}
// Evaluate the whole spatially valid pool before reducing it to three proposals.
// The server only receives a flag. The confirmed household stays in this tab.
function evaluateDay(pool, items, schedule, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./layouts/floorWorker.js', import.meta.url), { type: 'module' })
    const end = (error, result) => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (error) reject(error)
      else resolve(result)
    }
    const abort = () => end(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => end(Error('全天复测中断，图纸未更改。'))
    worker.onmessage = ({data}) => {
      if (data.checked) {
        steps.value.push({tool:'optimize_layout', tested:data.checked, budget:pool.alternatives.length,
          step:'家庭全天复测 · ' + data.checked + ' / ' + pool.alternatives.length + ' 套'})
      } else end(data.error ? Error(data.error) : null, data.result)
    }
    try {
      worker.postMessage({pool, items, routine:schedule})
    } catch (e) { end(e) }
  })
}

async function send(text, fromComposer = false, priority = settings.value.priority) {
  if (!text.trim() || busy.value) return
  busy.value = true
  job = { id: crypto.randomUUID(), controller: new AbortController() }
  const signal = job.controller.signal
  const schedule = routine.value
  let dayResponse
  pending.value = text
  if (fromComposer) draft.value = ''
  steps.value = []
  retryText.value = error.value = ''
  changed.value = []
  scroll()
  try {
    const rows = preview.value?.optimization?.alternatives
    const nextPrefs = learn(prefs.value,text,rows)
    if (rows?.[0]?.metrics && nextPrefs.reference !== prefs.value.reference &&
        !/移动|调整|增加|删除|添加|旋转|模拟|优化|重新|测量|分析|应用/.test(text)) {
      updatePrefs(nextPrefs)
      pending.value = ''
      openLibrary()
      return
    }
    if (/^(?:撤销|恢复到?|返回)(?:上一次|上一步|上一轮|上次)(?:的)?(?:试摆|调整|操作|位置)?[。！!]?$/.test(text.trim()) && preview.value) {
      setPreview(trialStack.value.pop() || null)
      pending.value = ''
      return
    }
    const base = conversationBase(preview.value,text)
    if (base && !base.candidateId) throw Error('旧版试摆无法续调，请先应用或放弃试摆。')
    if (base && base !== preview.value) {
      const {candidateId,items,verification} = base
      setPreview({...preview.value,candidateId,items,verification})
    }
    const r = await request(
      'chat',
      {
        text,
        candidateId:base?.candidateId,
        selected: selected.value,
        simulation: { ...settings.value, priority, ...(base && preview.value.settings), dayRank: !!schedule, prefs:effectivePreferences(nextPrefs,text) },
        requestId: job.id,
      },
      signal,
    )
    let buffer = ''
    for await (const part of r.body.pipeThrough(new TextDecoderStream())) {
      signal.throwIfAborted()
      const lines = (buffer + part).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.error) throw Error(event.error)
        if (event.pool) {
          const {pool, local, step, tool} = event
          steps.value.push({step, tool})
          const run = await evaluateDay(pool, event.baseItems, schedule, signal)
          signal.throwIfAborted()
          const best = run.alternatives[0]
          dayResponse = (local ? '本次使用本地模拟搜索。\n' : '') + describeRun(run)
          steps.value.push({
            tool, step: best ? '已按全天作息排序' : run.blocked,
            preview: best && { settings:run.settings, items:best.items, candidateId:best.candidateId, verification:best.verification, optimization:run },
            actions:best?.actions, clearPreview: !best && !base,
          })
        } else if (event.items) {
          if (dayResponse) {
            const message = event.history.at(-1)
            message.content = dayResponse
            if (message.reportId) localReports.set(message.reportId, dayResponse)
            if (localReports.size > 45) localReports.delete(localReports.keys().next().value)
          }
          const invalid = steps.value.some(s=>s.invalidateTrial)
          const proposal = !invalid && steps.value.findLast((s) => s.preview || s.clearPreview)
          const trial = proposal?.preview
          const last = steps.value.findLast(s=>s.analysis)?.analysis
          // Never draw candidate dimensions or routes over the committed drawing.
          const output = trial || invalid || (last?.version && last.version !== 'applied') ? null : last
          if (!invalid && !trial && last?.version === base?.candidateId && base && last?.mode==='simulation') {
            setPreview({...preview.value,analysisSettings:last.settings})
            openLibrary()
          }
          if (output?.mode === 'simulation') {
            configure(output.settings)
            showSimulation(true)
          } else if (output) showSimulation(false)
          analysis.value = output?.mode === 'simulation' ? null : output || null
          layout.value = withReports(event)
          if (trial) prefs.value = nextPrefs
          if (trial && base) {
            trialStack.value = [...trialStack.value.slice(-4),preview.value]
          } else if (proposal) trialStack.value = []
          if (proposal) setPreview(trial || null)
          // A later rejected layout must not mark the selected draft as rolled back.
          if (trial?.optimization?.spatial) steps.value = trial.trace
          if (trial) {
            if (sample3d.value) showSimulation(false)
            else openLibrary()
            const rows = trial.optimization?.alternatives || [{ name: 'AI 试摆', items: trial.items }]
            remember([
              ...rows.map((row) => ({
                name: 'AI · ' + row.name,
                items: row.items,
                settings: trial.settings,
              })),
              { name: '试摆前', items: layout.value.items, settings: settings.value },
            ])
          }

          pending.value = ''
          if (trial) selected.value = ''
        } else steps.value.push(event)
        scroll()
      }
    }
    if (pending.value) throw Error('连接中断，请刷新查看结果')
  } catch (e) {
    retryText.value = text
    error.value = signal.aborted ? '已停止，图纸未更改。' : e.message
    pending.value = ''
    steps.value = []
  } finally {
    job = null
    busy.value = false
    scroll()
  }
}
onMounted(() => action('state'))
</script>
<template>
  <header :class="{ multi: projectOptions.length }">
    <div class="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M2 14 16 3l14 11v14H2Z M12 28V18H22" fill="none" stroke="currentColor"
          stroke-width="1.9" stroke-linejoin="round" />
      </svg>智居
    </div>
    <i />
    <ProjectSwitch v-if="projectOptions.length" @close="requestClose" v-model="current"
      :options="projectOptions" :disabled="workspace?.busy || busy" />

    <button class="new-project" :disabled="workspace?.busy" @click="newProject.showModal()" title="新建方案"><Plus />新建</button>
    <nav v-if="current>=0" class="workspace-tabs">
      <button title="布局设计" :aria-pressed="!activeMode" @click="changeMode(false)"><PencilRuler />布局设计</button>
      <button title="生活模拟" :aria-pressed="activeMode" @click="changeMode(true)"><Activity />生活模拟</button>
    </nav>
    <div v-if="floor" class="actions">
      <button :disabled="workspace?.busy || busy" @click="openLibrary(false, true)" aria-label="打开方案库" title="打开方案库或导入户型"><FolderOpen /><b>打开</b></button>
      <button :disabled="!workspace?.canExport || workspace?.busy" @click="openLibrary(false,true,true)" title="保存方案"><Save/><b>保存</b></button>
      <button :disabled="!workspace?.canUndo" @click="workspace.undo()" title="撤销上一轮"><Undo2 /></button>
      <button class="export-file" :disabled="!workspace?.canExport || workspace?.busy" @click="workspace.download()" title="导出图纸"><Download />导出<span>图纸</span></button>
    </div>
    <div v-else-if="current===0" class="actions">
      <button
        :disabled="busy || !layout.items.length"
        @click="openLibrary(false, true)"
        title="打开方案库或导入户型"
        aria-label="打开方案库"
      >
        <FolderOpen /><b>打开</b>
      </button>
      <button :disabled="busy || !layout.items.length" @click="openLibrary(false, true, true)" title="保存方案">
        <Save /><b>保存</b>
      </button>
      <button :disabled="busy || !layout.canUndo" @click="action('undo')" title="撤销上一轮">
        <Undo2 />
      </button>
      <button :disabled="busy" @click="confirmReset = true" title="重置户型"><RotateCcw /></button>
      <button class="export-file" :disabled="busy" @click="action('export')" title="导出 OpenCalque 图纸">
        <Download />导出<span>图纸</span>
      </button>
    </div>
    <button class="logout" title="退出登录" aria-label="退出登录" @click="logout"><LogOut /></button>
  </header>
  <ImportedPlan v-if="floor" ref="workspace" :key="floor.id" @changed="persist" :source="floor.source" :state="floor.state"
    v-model:simulating="floorSimulation" />
  <section class="empty-workspace" v-else-if="current<0">
    <h2>选择一张图纸开始设计</h2>
    <button class="primary" @click="newProject.showModal()"><Plus/>新建方案</button>
    <button @click="openLibrary(false,true)"><FolderOpen/>打开方案库</button>
    <button @click="openSample">返回三居室样板房</button>
  </section>
  <main v-else>
    <Plan v-model:three="sample3d"
      :items="layout.items"
      :proposal="preview"
      :busy="busy"
      :placing="placing"
      :angle="angle"
      @edit="edit"
      :picking="picking"
      @endpoint="pickEndpoint"
      @cancel="choose()"
      :analysis="analysis"
      :simulation="simulation" :family="family" :frame="frame"
      :focus="focus"
      :motion="motion"
      @configure="panel = true; configure($event)"
      @panel="openSettings"
      @play="motion = true"
      :selected="selected"
      :changed="changed"
      @select="selected = $event"
      @error="error = $event"
    />
    <aside>
      <nav v-if="!simulation" class="side-tabs">
        <button :aria-pressed="!assets" @click="showAssets(false)"><MessageSquare />布局助手</button>
        <button :aria-pressed="assets" @click="showAssets(true)"><Sofa />添加家具</button>
      </nav>
      <div class="summary-bar" v-if="metrics && !simulation">
        <button @click="score" title="查看空间质量评分">
          <ChartNoAxesColumn />空间质量 <strong>{{ metrics.quality.score }}</strong><small>/ 100</small>
        </button>
        <button v-if="layout.previous" :disabled="busy" @click="openLibrary(true)">
          <Columns2 />修改前后对比
        </button>
        <small v-else>{{ metrics.quality.warnings }} 处使用受限</small>
      </div>
      <div class="error" v-if="error && !library">
        <span>{{ error }}</span>
        <button v-if="retryText && !draft" class="retry-edit" @click="draft = retryText; error = retryText = ''; showChat()">重新编辑</button>
        <button aria-label="关闭提示" @click="error = retryText = ''"><X /></button>
      </div>
      <Furniture
        v-if="assets && !simulation"
        :placing="placing"
        :angle="angle"
        :busy="busy"
        @choose="choose"
        @rotate="angle = (angle + 90) % 360"
      />

      <KeepAlive>
        <FamilyDay v-if="family && simulation" :items="layout.items" :grid="grid" :width="settings.width" :speed="settings.speed" @frame="frame=$event" @routine="routine=$event" @close="family=false" />
      </KeepAlive>
      <div v-if="simulation && !family && !panel" class="heading">
        <button aria-label="返回模拟概览" @click="panel = true"><ArrowLeft /></button>布局助手
      </div>
      <SimulationPanel
        ref="simSidebar"
        v-if="simulation && panel && !family"
        :routine="routine"
        :busy="busy"
        @family="family = true; picking = ''"
        @optimize="showChat(); send(samples[0][1], false, focus >= 0 ? focus : settings.priority)"
        :result="simulation"
        :compare="!!layout.previous && !busy"
        @compare="openLibrary(true)"
        :items="layout.items"
        :picking="picking"
        @pick="picking = picking === $event ? '' : $event"
        :focus="focus"
        :motion="motion"
        @update="configure"
        @focus="focus = $event"
        @motion="motion = !motion"
        @chat="showChat"
      />
      <div v-show="!family && !assets && (!panel || !simulation)" class="chat-area">
        <div class="thread" ref="thread">
          <div v-if="!layout.history.length && !pending" class="welcome">
            <h2>想调整哪里？</h2>
            <p>在图上选一件家具，或直接描述需求。你可以先预览，再决定是否应用。</p>
            <h4 v-if="!draft.trim()">常用操作</h4>
            <button v-for="[icon, label] in (draft.trim() ? [] : samples)" :key="label" :disabled="busy" @click="send(label)">
              <component :is="icon" />{{ label }}<ArrowUpRight />
            </button>
          </div>
          <template v-for="(m, j) in layout.history" :key="j">
            <TaskProgress v-if="!pending && j===layout.history.length-1" :events="preview?.optimization?.spatial ? preview.optimization.alternatives.find(r=>r.candidateId===preview.candidateId)?.trace : steps"/>
            <details v-if="!pending && j === layout.history.length - 1 && steps.length > 1 && !steps.some(s=>s.phase==='plan')">
              <summary><Check />查看工具调用</summary>
              <div v-for="(s,n) in steps.slice(1).filter((s) => !s.tested)" :key="n">
                {{ s.tool }} · {{ s.step }}
                <pre v-if="s.actions">{{ JSON.stringify(s.actions, null, 2) }}</pre>
              </div>
            </details>
            <template v-if="j === layout.history.length - 1 && m.role === 'assistant' && recommendation && !busy && steps.some(s => s.preview?.optimization)">
              <p class="proposal-intro">
                {{ m.content.startsWith('本次使用本地模拟搜索') ? '本地模拟' : '已对比' }} {{ preview.optimization.tested }} 套布局，建议移动 {{ recommendation.moves.length }} 件家具。
              </p>
              <details class="proposal-details">
                <summary>查看完整分析</summary>
                <div>{{ describeRun(preview.optimization) }}</div>
              </details>
            </template>
            <div v-else :class="m.role">
              <template v-if="m.role === 'assistant'">
                <MessageSquare />
                <span
                  ><template v-for="(part, k) in m.content.split(/\*\*([^*]+)\*\*/g)" :key="k"
                    ><strong v-if="k % 2">{{ part }}</strong
                    ><template v-else>{{ part }}</template></template
                  ></span
                >
              </template>
              <span v-else>{{ m.content }}</span>
            </div>
            <Guidance v-if="m.guidance" :info="m.guidance" />
          </template>
          <template v-if="pending">
            <div class="user">
              <span>{{ pending }}</span>
            </div>
            <TaskProgress :events="steps" busy />
            <div class="search-log" v-if="steps.some((s) => s.tool === 'optimize_layout')" aria-live="polite">
              <b><Route />正在优化通行</b>
              <div v-for="step in steps.filter((s) => s.round || s.notes)"><Check />{{ step.step }}</div>
            </div>
            <progress
              v-if="progress"
              class="search-progress"
              :value="progress.tested"
              :max="progress.budget"
              aria-label="已模拟方案数"
            ></progress>
            <div class="thinking"><LoaderCircle class="spin" />{{ steps.at(-1)?.step || '连接中' }}</div>
          </template>
          <section v-if="recommendation && !busy" class="suggestion" aria-label="推荐方案">
            <strong>推荐方案</strong> <small>{{preview.optimization.day ? '已按全天作息排序 · ' : ''}}尚未应用</small>
            <div v-for="move in recommendation.moves" :key="move.id">
              <span>{{ move.name }}</span><b>{{ move.distance }}</b>
            </div>
            <div v-for="fact in recommendation.facts" :key="fact">{{ fact }}</div>
            <div><span>空间评分</span><b>{{ recommendation.before }} → {{ recommendation.after }}</b></div>
          </section>
        </div>
        <div class="compose">
          <button class="primary show-preview" v-if="preview && !busy" @click="openLibrary()">
            {{
              preview.optimization
                ? '查看 ' + preview.optimization.alternatives.length + (preview.optimization.spatial ? ' 套空间试摆方案' : ' 套通行优化方案')
                : '查看 AI 试摆'
            }}
            · {{ scenarios[preview.settings.scene].name }} {{ preview.settings.width / 10 }} cm
            <ArrowUpRight />
          </button>
          <div v-if="preview && !busy" class="draft-tools">
            <span>{{steps.some(s=>s.invalidateTrial) ? '保留上一轮' : '继续调整'}} · {{trialLabel}}</span>
            <button v-if="trialStack.length" @click="setPreview(trialStack.pop())">上一步</button>
            <button @click="discard">放弃试摆</button>
          </div>
          <HabitPanel :prefs="prefs" :disabled="busy"/>
          <PreferenceTags :prefs="prefs" :disabled="busy" @change="updatePrefs"/>
          <div class="field">
            <button class="target" v-if="target" @click="selected = ''">
              <Box />{{ objects[target.key][0] }}{{ target.fixed ? ' · 固定' : '' }}<X />
            </button>
            <textarea
              v-model="draft"
              rows="2"
              maxlength="500"
              :placeholder="routine ? '描述需求，优化时将按全天作息排序…' : '描述你的想法…'"
              aria-label="输入布局需求"
              @keydown.enter.exact="
                (e) => {
                  if (!e.isComposing) {
                    e.preventDefault()
                    send(draft, true)
                  }
                }
              "
            />
            <div>
              <button
                v-if="layout.history.length && !draft.trim()"
                class="quick-search"
                :disabled="busy"
                @click="send(samples[0][1])"
                title="自主优化当前场景"
              >
                <Route />优化通行
              </button>
              <span v-else class="preflight"><Check />确认后应用</span
              ><small>{{ layout.configured ? 'DeepSeek' : '等待配置' }}</small>
              <button v-if="pending" type="button" class="stop-job" :disabled="cancelling" @click="stop">
                <X />停止
              </button>
              <button
                v-else
                class="primary"
                :disabled="busy || !draft.trim()"
                title="发送"
                @click="send(draft, true)"
              >
                <Send />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  </main>
  <div role="status" v-if="savedTitle" class="saved-toast">已保存「{{ savedTitle }}」</div>
  <Library
    v-if="library"
    :items="layout.items"
    :busy="busy"
    :error="error"
    :preview="archiveOnly ? null : preview"
    :previous="layout.previous"
    :compare="compare"
    :saveMode="saveMode"
    :parseProject="parseProject"
    :settings="settings"
    :floorDoc="saveMode && savingFloor ? snapshot(savingFloor) : null"
    :floorName="savingFloor?.label"
    :sampleActive="current===0"
    :prefs="saveMode && savingFloor ? savingFloor.state.prefs : prefs"
    @preferences="updatePrefs"
    @sample="openSample"
    @open="openFloor"
    @saved="savedPlan"
    @apply="apply"
    @continue="continueWith"
    @close="library = false; closingSave = null"
    @discard="discard"
  />
  <dialog ref="newProject" class="project-dialog" aria-labelledby="new-title"
    :class="{ custom: entry === '自定义户型' }"
    @close="entry = ''; importOpen = false">
    <div>
      <button v-if="entry" aria-label="返回新建方案" @click="entry = ''"><ArrowLeft /></button>
      <h2 id="new-title">{{ entry || '新建方案' }}</h2>
      <button aria-label="关闭" @click="newProject.close()"><X /></button>
    </div>
    <CustomImport v-if="importOpen" v-show="entry === '自定义户型'" @open="openFloor" />
    <nav class="project-options" v-if="entry === '预设户型'">
      <button v-for="doc in presets" :key="doc.name" @click="openFloor(customSource(doc))">
        <svg :viewBox="[-160,-160,doc.width+320,doc.height+320].join(' ')" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="260">
          <rect :width="doc.width" :height="doc.height"/>
          <path v-for="[x,y,u,v] in doc.walls" :d="'M'+x+' '+y+'L'+u+' '+v"/>
          <path v-for="[x,y,u,v] in doc.doors" :d="'M'+x+' '+y+'L'+u+' '+v" stroke="white" stroke-width="300"/>
        </svg>
        <span>{{ doc.name }}<small>{{ doc.width * doc.height / 1e6 }} m² · 空房</small></span><ChevronRight />
      </button>
    </nav>
    <nav class="project-options" v-else-if="!entry">
      <button @click="importOpen = true; entry = '自定义户型'">
        <FileUp /><span>用自己的户型<small>已有 JSON，或用外部 AI 转换户型图片</small></span><ChevronRight />
      </button>
      <button @click="entry = '预设户型'">
        <LayoutTemplate /><span>选一个相似户型<small>从一居室、两居室或三居室空房开始</small></span><ChevronRight />
      </button>
      <button @click="newProject.close(); openLibrary(false,true)"><FolderOpen /><span>打开已有方案<small>本机保存的版本或 OpenCalque 图纸</small></span></button>
    </nav>
  </dialog>
  <div v-if="storageWarning" role="alert" class="saved-toast">{{ storageWarning }}</div>
  <div class="modal" v-if="pendingClose" @click.self="pendingClose=null">
    <section role="dialog" aria-label="关闭方案">
      <h3>关闭「{{ pendingClose.label }}」？</h3>
      <p>保存会将当前已应用的布局留在此浏览器。尚未应用的试摆不会保留。</p>
      <button @click="pendingClose=null">取消</button>
      <button @click="closeTab(pendingClose)">不保存关闭</button>
      <button class="primary" @click="saveAndClose">保存并关闭</button>
    </section>
  </div>
  <div class="modal" v-if="confirmReset" @click.self="confirmReset = false">
    <section role="dialog">
      <h3>恢复原始布局？</h3>
      <p>当前会话的修改和聊天记录将清空。方案库中的备份会保留。</p>
      <button @click="confirmReset = false">取消</button
      ><button class="primary" @click="action('reset')">确认重置</button>
    </section>
  </div>
</template>
