<script setup>
import FamilyDay from './FamilyDay.vue'
const family = ref(false), dayFrame = shallowRef({dots:[]})
import { useFloorDrag } from './floorDrag'
import Furniture from './Furniture.vue'
import { catalog } from './layout'
import { floorSymbol } from './floorSymbols'
import ChoiceMenu from './ChoiceMenu.vue'
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, toRaw } from 'vue'
import { Route, Send, RotateCcw } from '@lucide/vue'
import { externalGrid } from './external'
import { envelope } from './geometry'
import { updatedDocument, placeRectangle } from './customPlan'
import { modes, scenarios, traffic } from './simulation'
import { crowd } from './crowd'
import { centerOf, floorTrips, simulateFloor, floorMove, floorStats } from './floorSimulation'
import { standardItems, roomBounds } from './furnish'
import { validateIntent } from './floorIntent'
import FamilyLayer from './FamilyLayer.vue'
import FlowLayer from './FlowLayer.vue'
const props = defineProps(['source', 'state'])
const simulating = defineModel('simulating')
const { state } = props
const original = shallowRef(state.plan || toRaw(props.source.plan))
const emit = defineEmits(['changed'])
watch(
  original,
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
  paths.value = await (await fetch('/plan.json')).json()
})
function dropAsset(e) {
  const key = e.dataTransfer.getData('text/plain')
  if (!props.source.custom || simulating.value || busy.value || trial.value || !Object.hasOwn(catalog, key))
    return
  if (asset.value !== key) setAsset(key)
  pick(e)
}
function clickPiece(e, f) {
  if (simulating.value || busy.value || trial.value || asset.value || f.fixed) return
  e.stopPropagation()
  select(selected.value === f.id ? '' : f.id)
}
const picked = computed(() => original.value.furniture.find((f) => f.id === selected.value && !f.fixed))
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
const busy = ref(false)
const query = ref(state.query || '')
const trial = shallowRef(state.trial || null)
const index = ref(state.index || 0)
const candidate = computed(() => trial.value?.alternatives[index.value])
const plan = computed(() => candidate.value?.plan || original.value)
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
  trial.value = null
  index.value = 0
  error.value = note.value = ''
}
function commit(next) {
  stack.value = [...stack.value.slice(-29), original.value]
  original.value = next
  discard()
  select('')
}
function undo() {
  select('')
  original.value = stack.value.at(-1)
  stack.value = stack.value.slice(0, -1)
  discard()
}
function setScene(key) {
  select('')
  settings.value.scene = key
  if (key === 'custom') aim('from')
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
  selected.value = id
  mode.value = ''
  error.value = ''
}
function pick(e) {
  if (busy.value || trial.value || !mode.value) return
  const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    e.currentTarget.getScreenCTM().inverse(),
  )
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
const drag = useFloorDrag({ canvas, preview, original, angle, asset, busy, trial, simulating, commit, error })
function stop() {
  worker?.terminate()
  controller?.abort()
  worker = controller = null
  busy.value = false
  note.value = ''
}
watch(simulating, () => { select(''); family.value=false })
onUnmounted(() => {
  Object.assign(state, {
    plan: original.value,
    stack: stack.value,
    query: query.value,
    settings: settings.value,
    trial: trial.value,
    index: index.value,
  })
  skip()
  stop()
})
function show(run) {
  stop()
  if (!run.alternatives.length) {
    note.value =
      '已复测 ' +
      run.tested +
      ' 套，未找到满足限制且更好的摆法。' +
      (props.source.custom ? '可尝试用现有家具重排。' : '')
    return
  }
  if (!run.items) simulating.value = true
  trial.value = run
  index.value = 0
}
function optimize(limits = {}) {
  discard()
  select('')
  busy.value = true
  note.value = '正在复测各档通行宽度…'
  const job = new Worker(new URL('./floorWorker.js', import.meta.url), { type: 'module' })
  worker = job
  job.onmessage = ({ data }) => {
    if (job !== worker) return
    if (data.error) {
      stop()
      error.value = data.error
    } else if (data.result) show(data.result)
    else note.value = '正在试摆第 ' + data.tested + ' 套…'
  }
  job.onerror = () => {
    if (worker === job) {
      stop()
      error.value = '优化中断，请重试。'
    }
  }
  job.postMessage({ plan: original.value, settings: JSON.parse(JSON.stringify(settings.value)), limits })
}
async function ask() {
  const text = query.value.trim()
  if (!text || busy.value) return
  discard()
  select('')
  busy.value = true
  note.value = '正在理解需求…'
  const job = new AbortController()
  controller = job
  const { rooms, furniture } = original.value
  try {
    const context = {
      scene: settings.value.scene,
      width: settings.value.width,
      canFurnish: !!props.source.custom,
      rooms: rooms.map((r, i) => {
        const [l, t, u, v] = roomBounds(original.value, r)
        return [i, r.name, { widthMm: u - l, depthMm: v - t }]
      }),
      furniture: furniture.map((f) => ({ id: f.id, name: f.name, fixed: f.fixed, center: center(f) })),
    }
    const response = await fetch('/floor-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: job.signal,
      body: JSON.stringify({ session: sessionStorage.zhijv, text, context }),
    })
    const data = await response.json()
    if (job !== controller) return
    controller = null
    busy.value = false
    note.value = ''
    if (response.status === 404) throw Error('当前服务尚未加载自定义户型助手，请切换至新版服务。')
    if (data.error) throw Error(data.error)
    if (data.notice) {
      note.value = data.notice
      return
    }
    const intent = validateIntent(data.intent, original.value)
    const next = { ...settings.value }
    for (const k of ['scene', 'view', 'width', 'people', 'speed', 'interval'])
      if (intent[k] != null) next[k] = intent[k]
    if (intent.fromRoom != null)
      Object.assign(next, {
        scene: 'custom',
        from: point(rooms[intent.fromRoom]),
        to: point(rooms[intent.toRoom]),
      })
    settings.value = next
    if (intent.action === 'simulate') simulating.value = true
    if (intent.action === 'furnish' && !props.source.custom)
      throw Error('新增家具仅支持预设户型或智居 JSON。')
    if (['optimize', 'furnish'].includes(intent.action)) optimize(intent)
    else if (intent.action === 'move') {
      const { id, dx, dy } = intent
      const moved = floorMove(original.value, id, dx, dy)
      show({
        tested: 1,
        original: floorStats(result.value),
        alternatives: [
          {
            plan: moved,
            stats: floorStats(simulateFloor(moved, next)),
            moves: [{ name: furniture.find((f) => f.id === id).name, dx, dy }],
          },
        ],
      })
    } else note.value = '已切换至' + scenarios[next.scene].name + ' · ' + modes[next.view]
  } catch (e) {
    if (job.signal.aborted) return
    if (e.name === 'AbortError') return
    stop()
    error.value = e.message + ' 可使用本地优化通行。'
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
  canUndo: computed(() => !busy.value && !trial.value && stack.value.length > 0),
  canExport: computed(() => !trial.value),
})
</script>
<template>
  <main class="external-grid" @click.capture="drag.guard">
    <div class="paper">
      <nav v-if="simulating && !family" class="choices layers">
        <button v-for="(label, k) in modes" :aria-pressed="settings.view === k" @click="settings.view = k">
          {{ label }}
        </button>
      </nav>
      <svg
        :class="{ editable: !trial && !busy && !simulating }"
        ref="canvas"
        :viewBox="viewBox"
        @click="pick"
        @drop.prevent="dropAsset"
        @dragover.prevent
        aria-label="导入户型图"
      >
        <rect :width="plan.width" :height="plan.height" fill="#fbf7ef" />
        <polygon v-for="wall in plan.walls" :points="wall.join(' ')" fill="#364155" />
        <polygon v-for="d in plan.doors" :points="d.parts.join(' ')" fill="#b3e5db" />
        <g
          v-for="{ f, symbol } in symbols"
          :key="f.id"
          :class="[
            'piece',
            symbol?.key === 'table' ? 'dining' : symbol?.key,
            { chosen: selected === f.id, locked: f.fixed },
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
      <FamilyDay v-if="family && simulating" :plan="plan" :grid="grid" :width="settings.width" :speed="settings.speed" @frame="dayFrame=$event" @close="family=false"/>
    </KeepAlive>
    <div v-if="!family" class="controls">
      <button v-if="simulating && !busy" class="day-entry" @click="mode='';family=true">家庭的一天 <span>24 小时模拟 →</span></button>
      <h3 v-if="!simulating || trial || busy">布局助手</h3>
      <p role="alert" v-if="error">{{ error }}</p>
      <p role="status" v-if="note">{{ note }}</p>
      <div v-if="trial" class="candidates">
        <strong>试摆预览 · 应用后可拖动</strong>
        <p>已复测 {{ trial.tested }} 套 · {{ trial.items ? '按房间成组试摆' : '仅调整通行' }}</p>
        <div class="choices">
          <button :aria-pressed="index === -1" @click="index = -1">原图</button>
          <button v-for="(row, i) in trial.alternatives" :aria-pressed="index === i" @click="index = i">
            {{ i ? '备选 ' + i : '推荐' }}
          </button>
        </div>
        <template v-if="candidate">
          <template v-if="trial.items">
            <p v-if="trial.tradeoff" role="alert">{{ trial.tradeoff }}</p>
            <p v-if="candidate.tightSeats" role="alert">
              {{ candidate.tightSeats }} 把椅背到墙不足 30 cm，拉椅空间有限。
            </p>
            <p>
              <strong>{{ candidate.summary }}</strong>
            </p>
            <p>
              {{ trial.regroup ? '重排' : '新增' }} {{ trial.items.length }} 件家具 · 已复测
              {{ trial.scenes.length }} 个场景
            </p>
            <details>
              <summary>家具清单</summary>
              <p v-for="item in trial.items">
                {{ plan.rooms[item.room].name }} · {{ item.name }} {{ item.width }} × {{ item.depth }} mm
              </p>
            </details>
          </template>
          <p v-for="m in candidate.moves">
            {{ m.name }} {{ m.dx ? (m.dx > 0 ? '右移' : '左移') + Math.abs(m.dx) + ' mm' : '' }}
            {{ m.dy ? (m.dy > 0 ? '下移' : '上移') + Math.abs(m.dy) + ' mm' : '' }}
          </p>
          <p v-if="trial.items">
            {{ scenarios[settings.scene].name }} · {{ candidate.stats.passed }}/{{
              candidate.stats.total
            }}
            条可达，{{ candidate.stats.warnings }} 处使用受限
          </p>
          <p v-else>
            评分 {{ trial.original.score ?? '—' }} → {{ candidate.stats.score ?? '—' }} · 可达
            {{ trial.original.passed }} → {{ candidate.stats.passed }} 条
          </p>
          <p v-if="!trial.items">三档合计 {{ trial.original.all }} → {{ candidate.stats.all }} 条可达</p>
        </template>
        <div class="choices">
          <button @click="discard">放弃</button
          ><button class="primary" :disabled="!candidate" @click="commit(candidate.plan)">应用方案</button>
        </div>
      </div>
      <button class="primary full" v-else-if="busy" @click="stop">停止</button>
      <template v-else-if="!simulating">
        <form @submit.prevent="ask">
          <textarea
            v-model="query"
            rows="2"
            maxlength="500"
            aria-label="自定义户型需求"
            :placeholder="blank ? '例如：两人住，布置全屋，主卧要有书桌' : '例如：只移动餐桌，优化通行'"
          />
          <button title="发送给 DeepSeek" :disabled="!query.trim()"><Send /></button>
        </form>
        <p>发送时将需求、房间名称与尺寸、家具摘要交给 DeepSeek。</p>
        <button v-if="blank" class="primary full" @click="localDesign">试摆基础家具</button>
        <div v-else class="choices">
          <button v-if="source.custom" class="primary" @click="optimize({ action: 'regroup' })">
            用现有家具重排
          </button>
          <button @click="optimize()"><Route />优化通行</button>
        </div>
      </template>
      <template v-if="simulating">
        <h3>
          生活模拟 <small>空间评分 {{ result.quality.score ?? '—' }}</small>
        </h3>
        <fieldset :disabled="busy || !!trial">
          <div class="choices">
            <button v-for="(s, k) in scenarios" :aria-pressed="settings.scene === k" @click="setScene(k)">
              {{ s.name }}
            </button>
          </div>
          <div class="choices" v-if="!family && simulating && settings.scene === 'custom'">
            <button @click="aim('from')" :aria-pressed="mode === 'from'">选起点</button>
            <button @click="aim('to')" :aria-pressed="mode === 'to'">选终点</button>
          </div>
          <div class="choices">
            <button
              v-for="p in result.profiles"
              :aria-pressed="p.width === settings.width"
              @click="settings.width = p.width"
            >
              {{ p.width / 10 }} cm · {{ p.passed }}/{{ p.routes.length }}
            </button>
          </div>
          <div v-if="['crowd', 'routes'].includes(settings.view)" class="choices">
            <label
              >步速
              <ChoiceMenu
                label="步速"
                v-model="settings.speed"
                :options="
                  [...new Set([0.6, 1, 1.2, 1.5, settings.speed])].map((value) => ({
                    value,
                    label: value + ' m/s',
                  }))
                "
            /></label>
          </div>
          <div v-if="settings.view === 'crowd'" class="choices">
            <label
              >人数
              <ChoiceMenu
                label="人数"
                v-model="settings.people"
                :options="[2, 3, 4, 5, 6, 7, 8].map((value) => ({ value, label: value + '' }))"
            /></label>
            <label
              >间隔
              <ChoiceMenu
                label="间隔"
                v-model="settings.interval"
                :options="
                  [...new Set([0, 1, 2, 3, 5, 10, settings.interval])].map((value) => ({
                    value,
                    label: value + ' 秒',
                  }))
                "
            /></label>
          </div>
        </fieldset>
        <p v-if="!result.routes.length">{{ empty }}</p>
        <p v-else-if="!result.passed">所选宽度下暂无可达路线，可切换通行宽度或尝试优化。</p>
        <button
          v-for="(r, i) in result.routes"
          :key="r.id"
          class="journey"
          :aria-pressed="focus === i"
          @click="focus = focus === i ? -1 : i"
        >
          <span>{{ r.name }} · {{ r.count }} 次</span><b>{{ r.reason || r.meters + ' m' }}</b>
        </button>
      </template>
      <template v-else-if="!trial && !busy">
        <h3>家具试摆</h3>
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
        <div v-if="source.custom" class="choices">
          <template v-if="picked">
            <button @click="editPicked(true)">旋转 90°</button>
            <button @click="editPicked(false)">移除所选</button>
          </template>
        </div>
        <Furniture
          v-if="source.custom"
          direct
          @grab="drag.start"
          :placing="asset"
          :angle="angle"
          :busy="busy"
          @choose="setAsset"
          @rotate="angle = (angle + 90) % 360"
        />
      </template>
      <p>
        {{ plan.width / 1000 }} × {{ plan.height / 1000 }} m · {{ plan.rooms.length }} 个房间标注 ·
        {{ plan.doors.length }} 个门洞
      </p>
      <p v-if="plan.approx.length || plan.ignored.length">
        估算外框 {{ plan.approx.length }} 件，未识别 {{ plan.ignored.length }} 件，请核对障碍物。
      </p>
      <p>
        <span v-if="simulating">按门洞全开、25 mm 网格估算。</span>刷新可恢复图纸，关闭前请保存到本机或导出。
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
.choices label {
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  font-size: 12px;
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
.journey {
  width: 100%;
  justify-content: space-between;
  text-align: left;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  overflow-wrap: anywhere;
}
.journey b {
  flex: none;
  max-width: 48%;
}
.journey[aria-pressed='true'] {
  background: var(--tint);
}
.full {
  width: 100%;
  min-height: 36px;
}
fieldset {
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;
}
form {
  border: 1px solid #cbd2db;
  border-radius: 10px;
  padding: 7px;
}
form:focus-within {
  border-color: var(--accent);
}
form textarea {
  flex: 1;
  height: 44px;
  font-size: 13px;
}
form button {
  color: var(--accent);
}
.candidates {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px;
}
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
