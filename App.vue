<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import {
  Send,
  ChartNoAxesColumn,
  Columns2,
  FolderOpen,
  Plus,
  Save,
  LayoutTemplate,
  ArrowUpRight,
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
import Furniture from './Furniture.vue'
import { recoveryKey, changedIds, previewKey, readPreview, recordVersions } from './projects'
import Library from './Library.vue'
import Plan from './Plan.vue'
import SimulationPanel from './SimulationPanel.vue'
import { buildGrid, options, simulate, scenarios } from './simulation'
import { doorStates } from './spatial'
import { describe, objects } from './layout'
// New projects open with noopener so the current drawing and chat stay in their own tab.
const newProject = ref(null)
const start = new URLSearchParams(location.search).get('new')
if (start === 'empty' || start === 'sample') {
  if (!sessionStorage.zhijv && start === 'empty') sessionStorage.zhijvDrawing = '[]'
  history.replaceState(null, '', location.pathname)
}
const session = (sessionStorage.zhijv ||= crypto.randomUUID())
const layout = ref({ items: [], history: [] }),
  selected = ref(''),
  changed = ref([]),
  busy = ref(false)
const draft = ref(''),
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
  error.value = ''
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
function openLibrary(before = false, archive = false, save = false) {
  saveMode.value = save
  archiveOnly.value = archive
  compare.value = before
  error.value = ''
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
function discard() {
  setPreview(null)
  library.value = false
}
async function apply(items, savedSettings) {
  const ok = await action('apply', { items: items.filter((i) => !i.fixed) }, savedSettings)
  if (ok) {
    library.value = false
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
function showSimulation(active, details = active) {
  showAssets(false)
  picking.value = ''
  simActive.value = active
  panel.value = details
  selected.value = ''
  focus.value = -1
  if (!details) scroll()
}
const samples = [
  [Route, '帮我改善这个家的通行体验'],
  [Activity, '模拟日常起居，生成人流热力图'],
  [Ruler, '量一下沙发和餐桌的净距'],
  [Sofa, '把客厅沙发向右移动 50 厘米'],
]
const target = computed(() => layout.value.items.find((i) => i.id === selected.value))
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
  const r = await fetch('/' + path, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, resume, ...data }),
  })
  if (!r.ok) throw Error((await r.json()).error)
  return r
}
async function action(path, data = {}, savedSettings) {
  if (busy.value) return
  busy.value = true
  error.value = ''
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
      layout.value = await r.json()
      sessionStorage.zhijvDrawing = JSON.stringify(layout.value.items.filter((i) => !i.fixed))
      if (path === 'reset') configure(options())
      if (savedSettings) configure(savedSettings)
      if (path !== 'state' && before.length) {
        const label = { edit: '手动编辑', apply: '应用方案', reset: '重置户型', undo: '撤销修改' }[path]
        remember([
          { name: label, items: layout.value.items, settings: settings.value },
          { name: label + '前', items: before, settings: oldSettings },
        ])
      }
      placing.value = ''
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
async function send(text) {
  if (!text.trim() || busy.value) return
  busy.value = true
  job = { id: crypto.randomUUID(), controller: new AbortController() }
  const signal = job.controller.signal
  pending.value = text
  draft.value = ''
  steps.value = []
  error.value = ''
  changed.value = []
  scroll()
  try {
    const r = await request(
      'chat',
      {
        text,
        selected: selected.value,
        simulation: settings.value,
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
        if (event.items) {
          const proposal = steps.value.findLast((s) => s.preview || s.clearPreview)
          const trial = proposal?.preview
          const output = trial ? null : steps.value.findLast((s) => s.analysis)?.analysis
          if (output?.mode === 'simulation') {
            configure(output.settings)
            showSimulation(true, false)
          } else if (output) showSimulation(false)
          analysis.value = output?.mode === 'simulation' ? null : output || null
          layout.value = event
          if (proposal) setPreview(trial || null)
          if (trial) {
            openLibrary()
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
          selected.value = ''
        } else steps.value.push(event)
        scroll()
      }
    }
    if (pending.value) throw Error('连接中断，请刷新查看结果')
  } catch (e) {
    if (!draft.value) draft.value = text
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
  <header>
    <div class="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M2 14 16 3l14 11v14H2Z M16 3l-2 20" fill="none" stroke="currentColor"
          stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" />
      </svg>智居
    </div>
    <i />
    <div class="project">三居室方案 <span>108 m²</span></div>
    <button class="new-project" @click="newProject.showModal()" title="新建方案"><Plus />新建</button>
    <nav class="workspace-tabs">
      <button :aria-pressed="!simActive" @click="showSimulation(false)"><PencilRuler />布局设计</button>
      <button :aria-pressed="simActive" @click="showSimulation(true)"><Activity />生活模拟</button>
    </nav>
    <div class="actions">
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
      <button class="primary" :disabled="busy" @click="action('export')" title="导出 OpenCalque 图纸">
        <Download />导出<span>图纸</span>
      </button>
    </div>
  </header>
  <main>
    <Plan
      :items="layout.items"
      :busy="busy"
      :placing="placing"
      :angle="angle"
      @edit="edit"
      :picking="picking"
      @endpoint="pickEndpoint"
      @cancel="choose()"
      :analysis="analysis"
      :simulation="simulation"
      :focus="focus"
      :motion="motion"
      @configure="configure"
      @panel="panel = true"
      @play="motion = true"
      :selected="selected"
      :changed="changed"
      @select="selected = $event"
      @error="error = $event"
    />
    <aside>
      <nav v-if="!simulation" class="side-tabs">
        <button :aria-pressed="!assets" @click="showAssets(false)"><MessageSquare />布局助手</button>
        <button :aria-pressed="assets" @click="showAssets(true)"><Sofa />家具素材库</button>
      </nav>
      <div class="summary-bar" v-if="metrics && (!simulation || layout.previous)">
        <button @click="score" title="查看空间质量评分">
          <ChartNoAxesColumn />空间质量 <strong>{{ metrics.quality.score }}</strong><small>/ 100</small>
        </button>
        <button v-if="layout.previous" :disabled="busy" @click="openLibrary(true)">
          <Columns2 />修改前后对比
        </button>
        <small v-else>{{ metrics.quality.warnings }} 处使用受限</small>
      </div>
      <div class="error" v-if="error && !library">
        {{ error }}<button @click="error = ''"><X /></button>
      </div>
      <Furniture
        v-if="assets && !simulation"
        :placing="placing"
        :angle="angle"
        :busy="busy"
        @choose="choose"
        @rotate="angle = (angle + 90) % 360"
      />

      <nav v-if="simulation" class="side-tabs">
        <button :aria-pressed="panel" @click="panel = true"><Activity />模拟设置</button>
        <button :aria-pressed="!panel" @click="showChat"><MessageSquare />布局助手</button>
      </nav>
      <SimulationPanel
        v-if="simulation && panel"
        :result="simulation"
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
      <div v-show="!assets && (!panel || !simulation)" class="chat-area">
        <div class="thread" ref="thread">
          <div v-if="!layout.history.length && !pending" class="welcome">
            <h2>想调整哪里？</h2>
            <p>在图上选一件家具，或直接描述需求。你可以先预览，再决定是否应用。</p>
            <h4>常用操作</h4>
            <button v-for="[icon, label] in samples" :key="label" :disabled="busy" @click="send(label)">
              <component :is="icon" />{{ label }}<ArrowUpRight />
            </button>
          </div>
          <template v-for="(m, j) in layout.history" :key="j">
            <details v-if="!pending && j === layout.history.length - 1 && steps.length > 1">
              <summary><Check />查看工具调用</summary>
              <div v-for="s in steps.slice(1).filter((s) => !s.tested)" :key="s.step">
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
                <div>{{ m.content }}</div>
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
          </template>
          <template v-if="pending">
            <div class="user">
              <span>{{ pending }}</span>
            </div>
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
            <strong>推荐方案</strong> <small>尚未应用</small>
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
                ? '查看 ' + preview.optimization.alternatives.length + ' 套通行优化方案'
                : '查看 AI 试摆'
            }}
            · {{ scenarios[preview.settings.scene].name }} {{ preview.settings.width / 10 }} cm
            <ArrowUpRight />
          </button>
          <div class="field">
            <button class="target" v-if="target" @click="selected = ''">
              <Box />{{ objects[target.key][0] }}{{ target.fixed ? ' · 固定' : '' }}<X />
            </button>
            <textarea
              v-model="draft"
              rows="2"
              maxlength="500"
              placeholder="描述你的想法…"
              aria-label="输入布局需求"
              @keydown.enter.exact="
                (e) => {
                  if (!e.isComposing) {
                    e.preventDefault()
                    send(draft)
                  }
                }
              "
            />
            <div>
              <button
                v-if="layout.history.length"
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
                @click="send(draft)"
              >
                <Send />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  </main>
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
    @apply="apply"
    @close="library = false"
    @discard="discard"
  />
  <dialog ref="newProject" class="project-dialog" aria-labelledby="new-title">
    <div><h2 id="new-title">新建方案</h2><button aria-label="关闭" @click="newProject.close()"><X /></button></div>
    <p>在新标签页开始设计，当前图纸和对话会保留。</p>
    <a href="/?new=empty" target="_blank" rel="noopener" @click="newProject.close()">
      <LayoutTemplate /><span>空房布局<small>108 m² 三居室，保留墙体、门窗和固定设施</small></span><ArrowUpRight />
    </a>
    <a href="/?new=sample" target="_blank" rel="noopener" @click="newProject.close()">
      <Sofa /><span>从样板房开始<small>108 m² 三居室，已布置家具</small></span><ArrowUpRight />
    </a>
    <button :disabled="busy || !layout.items.length" @click="newProject.close(); openLibrary(false, true)">
      <FolderOpen />打开已有方案或导入户型
    </button>
  </dialog>
  <div class="modal" v-if="confirmReset" @click.self="confirmReset = false">
    <section role="dialog">
      <h3>恢复原始布局？</h3>
      <p>当前会话的修改和聊天记录将清空。方案库中的备份会保留。</p>
      <button @click="confirmReset = false">取消</button
      ><button class="primary" @click="action('reset')">确认重置</button>
    </section>
  </div>
</template>
