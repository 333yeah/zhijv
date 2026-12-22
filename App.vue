<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import {
  ArrowUp,
  FolderOpen,
  ArrowUpRight,
  Download,
  Undo2,
  RotateCcw,
  Sparkles,
  Sofa,
  Activity,
  PencilRuler,
  Ruler,
  Table2,
  Check,
  LoaderCircle,
  X,
  Box,
} from '@lucide/vue'
import Library from './Library.vue'
import Plan from './Plan.vue'
import SimulationPanel from './SimulationPanel.vue'
import { buildGrid, options, simulate } from './simulation'
import { doorStates } from './spatial'
import { objects } from './layout'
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
  readOnly = ref(false)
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
function discard() {
  preview.value = null
  library.value = false
}
async function apply(items) {
  await action('apply', { items: items.filter((i) => !i.fixed) })
  if (!error.value) {
    discard()
    showSimulation(true)
  }
}
const doorKey = computed(() => JSON.stringify(settings.value.doorAngles))
const grid = computed(() =>
  buildGrid(layout.value.items, doorStates(layout.value.items, JSON.parse(doorKey.value))),
)
const simulation = computed(() =>
  simActive.value && layout.value.items.length
    ? simulate(layout.value.items, settings.value, grid.value)
    : null,
)
function configure(patch) {
  const switched = patch.scene && patch.scene !== settings.value.scene
  settings.value = options({ ...settings.value, ...(switched ? { frequencies: null } : {}), ...patch })
  sessionStorage.simulationSettings = JSON.stringify(settings.value)
  focus.value = -1
}
function showSimulation(active, details = active) {
  simActive.value = active
  panel.value = details
  selected.value = ''
  focus.value = -1
  if (!details) scroll()
}
const samples = [
  [Activity, '模拟日常起居，生成人流热力图'],
  [Ruler, '量一下沙发和餐桌的净距'],
  [Sofa, '把客厅沙发向右移动 50 厘米'],

  [Table2, '试摆餐桌上移 25 厘米，对比 65 厘米通行效果'],
]
function sample(label) {
  if (label.startsWith('试摆')) readOnly.value = true
  send(label)
}
const target = computed(() => layout.value.items.find((i) => i.id === selected.value))
function showChat() {
  panel.value = false
  scroll()
}
async function scroll() {
  await nextTick()
  thread.value.scrollTop = thread.value.scrollHeight
}
async function request(path, data = {}) {
  const r = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, ...data }),
  })
  if (!r.ok) throw Error((await r.json()).error)
  return r
}
async function action(path, data = {}) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  confirmReset.value = false
  if (path === 'reset') {
    readOnly.value = false
    configure(options())
  }
  try {
    const r = await request(path, data)
    if (path === 'export') {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download = '智居-三居室.opencalque'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } else {
      layout.value = await r.json()
      preview.value = null
      analysis.value = null
      focus.value = -1
      selected.value = ''
      changed.value = []
      steps.value = []
      await scroll()
    }
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
async function send(text) {
  if (!text.trim() || busy.value) return
  busy.value = true
  preview.value = null
  pending.value = text
  draft.value = ''
  steps.value = []
  error.value = ''
  changed.value = []
  scroll()
  try {
    const r = await request('chat', {
      text,
      selected: selected.value,
      readOnly: readOnly.value,
      simulation: settings.value,
    })
    let buffer = ''
    for await (const part of r.body.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer + part).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.error) throw Error(event.error)
        if (event.items) {
          const output = event.log.length ? null : steps.value.findLast((s) => s.analysis)?.analysis
          if (output?.mode === 'simulation') {
            configure(output.settings)
            showSimulation(true, false)
          } else if (output) showSimulation(false)
          analysis.value = output?.mode === 'simulation' ? null : output || null
          const trial = steps.value.findLast((s) => s.preview)?.preview
          if (event.log.length) preview.value = null
          else if (trial) {
            preview.value = trial
            configure(trial.settings)
          }
          layout.value = event
          changed.value = event.log.map((i) => i.id)
          pending.value = ''
          selected.value = ''
        } else steps.value.push(event)
        scroll()
      }
    }
    if (pending.value) throw Error('连接中断，请刷新查看结果')
  } catch (e) {
    draft.value = text
    error.value = e.message
    pending.value = ''
    steps.value = []
  } finally {
    busy.value = false
    scroll()
  }
}
onMounted(() => action('state'))
</script>
<template>
  <header>
    <div class="brand">
      <svg width="34" height="34" viewBox="0 0 36 36">
        <rect width="36" height="36" rx="10" fill="#5448de" />
        <path
          d="M8 27V14L18 7L28 14V27H21V19H15V27Z"
          stroke="white"
          stroke-width="2.6"
          stroke-linejoin="round"
          fill="none"
        /></svg
      >智居
    </div>
    <i />
    <div class="project">三居室方案 <span>108 m²</span></div>
    <nav class="workspace-tabs">
      <button :aria-pressed="!simActive" @click="showSimulation(false)"><PencilRuler />布局设计</button>
      <button :aria-pressed="simActive" @click="showSimulation(true)"><Activity />生活模拟</button>
    </nav>
    <div class="actions">
      <button
        :disabled="busy || !layout.items.length"
        @click="library = true"
        title="方案库"
        aria-label="方案库"
      >
        <FolderOpen /><b>方案库</b>
      </button>
      <button :disabled="busy || !layout.canUndo" @click="action('undo')" title="撤销上一轮">
        <Undo2 /><b>撤销</b>
      </button>
      <button :disabled="busy" @click="confirmReset = true" title="重置户型"><RotateCcw /><b>重置</b></button>
      <button class="primary" :disabled="busy" @click="action('export')" title="导出 OpenCalque 图纸">
        <Download />导出<span>图纸</span>
      </button>
    </div>
  </header>
  <main>
    <Plan
      :items="layout.items"
      :analysis="analysis"
      :simulation="simulation"
      :focus="focus"
      :motion="motion"
      @configure="configure"
      @panel="panel = true"
      :selected="selected"
      :changed="changed"
      @select="selected = $event"
      @error="error = $event"
    />
    <aside>
      <nav v-if="simulation" class="side-tabs">
        <button :aria-pressed="panel" @click="panel = true"><Activity />模拟设置</button>
        <button :aria-pressed="!panel" @click="showChat"><Sparkles />布局助手</button>
      </nav>
      <SimulationPanel
        v-if="simulation && panel"
        :result="simulation"
        :focus="focus"
        :motion="motion"
        @update="configure"
        @focus="focus = $event"
        @motion="motion = !motion"
        @chat="showChat"
      />
      <div v-show="!panel || !simulation" class="chat-area">
        <div v-if="!simulation" class="heading">
          <Sparkles />布局助手
          <small
            ><em :class="{ offline: !layout.configured }" />
            {{ layout.configured ? 'DeepSeek' : '等待配置' }}</small
          >
        </div>
        <div class="thread" ref="thread">
          <div v-if="!layout.history.length && !pending" class="welcome">
            <div class="avatar"><Sparkles /></div>
            <h2>想怎么调整你的家？</h2>
            <p>我可以调整家具、检查碰撞，还能模拟生活动线，找出通行受阻的位置。</p>
            <h4>试试这些指令</h4>
            <button v-for="[icon, label] in samples" :key="label" :disabled="busy" @click="sample(label)">
              <component :is="icon" />{{ label }}<ArrowUpRight />
            </button>
          </div>
          <template v-for="(m, j) in layout.history" :key="j">
            <details v-if="!pending && j === layout.history.length - 1 && steps.length > 1">
              <summary><Check />查看工具调用</summary>
              <div v-for="s in steps.slice(1)" :key="s.step">
                {{ s.tool }} · {{ s.step }}
                <pre v-if="s.actions">{{ JSON.stringify(s.actions, null, 2) }}</pre>
              </div>
            </details>
            <div :class="m.role">
              <template v-if="m.role === 'assistant'">
                <Sparkles />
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
            <div class="thinking"><LoaderCircle class="spin" />{{ steps.at(-1)?.step || '连接中' }}</div>
          </template>
        </div>
        <div class="compose">
          <div class="error" v-if="error">
            {{ error }}<button @click="error = ''"><X /></button>
          </div>
          <button class="show-preview" v-if="preview && !busy" @click="library = true">
            试摆已就绪 · 方案对比 <ArrowUpRight />
          </button>
          <div class="field">
            <button class="target" v-if="target" @click="selected = ''">
              <Box />{{ objects[target.key][0] }}{{ target.fixed ? ' · 固定' : '' }}<X />
            </button>
            <textarea
              v-model="draft"
              rows="2"
              maxlength="500"
              :placeholder="readOnly ? '输入想试摆的方案，不会改图…' : '描述你想调整的布局…'"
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
                class="preflight"
                title="仅检查可行性，不修改图纸"
                :aria-pressed="readOnly"
                :disabled="busy"
                @click="readOnly = !readOnly"
              >
                <Check v-if="readOnly" />仅预检</button
              ><small>Enter 发送</small
              ><button class="primary" :disabled="busy || !draft.trim()" title="发送" @click="send(draft)">
                <ArrowUp />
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
    :preview="preview"
    :settings="settings"
    @apply="apply"
    @close="library = false"
    @discard="discard"
  />
  <div class="modal" v-if="confirmReset" @click.self="confirmReset = false">
    <section role="dialog">
      <h3>恢复原始布局？</h3>
      <p>当前会话的修改和聊天记录将清空。</p>
      <button @click="confirmReset = false">取消</button
      ><button class="primary" @click="action('reset')">确认重置</button>
    </section>
  </div>
</template>
