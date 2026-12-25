<script setup>
import { apiFetch } from '../utils/login.js'
import SceneView from './SceneView.vue'
import { layoutModel } from '../scene/model.js'
import ChoiceMenu from './ChoiceMenu.vue'
import FamilyLayer from './FamilyLayer.vue'
import FlowLayer from './FlowLayer.vue'
import { simulate, modes, COLS, ROWS, STEP, traffic } from '../../shared/simulation/simulation.js'
import { ref, computed, onMounted, watch, toRaw, onUnmounted } from 'vue'
import {
  Settings2,
  Route,
  RotateCcw,
  SkipForward,
  Users,
  RotateCw,
  Trash2,
  ChartNoAxesColumn,
  Flame,
  Activity,
  Minus,
  Plus,
  Maximize,
  Tags,
  MousePointer2,
  X,
  Scan,
  Ruler,
  ScanLine,
  CircleAlert,
  CircleCheck,
} from '@lucide/vue'
import {
  objects,
  change,
  offset,
  describe,
  measure,
  inspect,
  fixtures,
  footprint,
  localParts,
  wallNames,
} from '../../shared/layouts/layout.js'
const props = defineProps([
  'items', 'proposal',
  'selected',
  'changed',
  'analysis',
  'simulation', 'family', 'frame',
  'picking',
  'focus',
  'motion',
  'busy',
  'placing',
  'angle',
])
const emit = defineEmits(['play', 'endpoint', 'select', 'error', 'configure', 'panel', 'edit', 'cancel'])
const paths = ref(null),
  labels = ref(true),
  zoom = ref(100),
  pan = ref([0, 0])
const three=defineModel('three')
const dismissed = ref(false)
watch(() => props.proposal, () => { dismissed.value = false })
const review=computed(()=>{
  if(!three.value||dismissed.value||props.simulation||!props.proposal||!paths.value||props.placing)return null
  const {items,settings}=props.proposal
  const oldResult=simulate(props.items,settings)
  return {before:layoutModel(paths.value.shell,props.items,oldResult.doors),oldResult,result:simulate(items,settings)}
})
function validateMove(id,x,y) {
  try {
    change(toRaw(props.items).filter(i=>!i.fixed),[{op:'move',id,x,y}])
    return ''
  } catch(e){return e.message}
}
function place3d(id,x,y){
  if(props.busy||props.simulation||review.value)return
  if(props.placing)emit('edit',{op:'add',key:props.placing,angle:props.angle,x,y})
  else if(id)emit('edit',{op:'move',id,x,y})
}
function click3d(id,x,y){
  if(props.placing)place3d('',x,y)
  else if(!review.value)pick(id)
}
watch(three,on=>{if(on){cancel();setMode('')}})
const current = computed(() => props.items.find((i) => i.id === props.selected))
const mode = ref(''),
  first = ref(''),
  second = ref('')
const issues = computed(() => inspect(props.items))
const item = (id) => props.items.find((i) => i.id === id)
const measured = computed(() =>
  mode.value === 'distance' && item(first.value) && second.value
    ? measure(props.items, first.value, second.value)
    : null,
)
const marked = computed(() => {
  const ids =
    mode.value === 'check'
      ? issues.value.flatMap((i) => [i.id, i.target])
      : mode.value === 'distance'
        ? [first.value, second.value]
        : []
  return [...new Set(ids)].flatMap((id) => {
    const obj = item(id)
    return obj ? footprint(obj) : fixtures.find((f) => f.name === id)?.parts || []
  })
})
function setMode(next, id = '', target = '') {
  mode.value = next
  first.value = id
  second.value = target
  if (next) {
    scale(100)
    emit('select', '')
  }
}
watch(
  () => props.items,
  () => {
    if (
      mode.value === 'distance' &&
      (!item(first.value) ||
        (second.value &&
          !item(second.value) &&
          !Object.hasOwn(wallNames, second.value) &&
          !fixtures.some((f) => f.name === second.value)))
    )
      setMode('distance')
  },
)
watch(
  () => props.analysis,
  (a) => {
    if (a) {three.value=false;setMode(a.mode, a.id, a.target)}
  },
)
watch(
  () => !!props.simulation,
  (active) => {
    if (active) {
      setMode('')
      scale(100)
    }
  },
)
function pick(id) {
  if (props.picking) return emit('endpoint', id)
  if (props.simulation) return
  if (mode.value !== 'distance') {
    emit('select', id)
    return
  }
  if (!first.value || second.value || first.value === id || !id) {
    first.value = id
    second.value = ''
  } else second.value = id
}
const names = [
  ['主卧', 1940, 2820],
  ['卫生间', 5100, 2260],
  ['儿童房', 8070, 2700],
  ['次卧', 10400, 2690],
  ['走廊', 6890, 4600],
  ['客餐厅', 3470, 7850],
  ['书房', 10100, 6820],
]
onMounted(async () => {
  try {
    paths.value = await (await apiFetch('/plan.json')).json()
  } catch {
    emit('error', '图纸加载失败，请刷新页面')
  }
})
function scale(n) {
  zoom.value = Math.max(60, Math.min(220, n))
  if (zoom.value <= 100) pan.value = [0, 0]
}
const canvas = ref(),
  ghost = ref(null)
let drag
const drawn = computed(() => {
  const g = ghost.value
  if (!g) return props.items
  return g.add ? [...props.items, g.item] : props.items.map((i) => (i.id === g.item.id ? g.item : i))
})
function world(e) {
  const m = canvas.value?.querySelector('svg')?.getScreenCTM()
  return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null
}
function cancel() {
  drag = null
  ghost.value = null
}
function escape(e) {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
  cancel()
  if (props.placing || props.picking) emit('cancel')
  else setMode('')
}
onMounted(() => window.addEventListener('keydown', escape))
onUnmounted(() => window.removeEventListener('keydown', escape))
watch(
  () => [props.placing, props.angle, props.busy, props.simulation],
  () => {
    cancel()
    if (props.placing) setMode('')
  },
)
function start(e) {
  if (e.button !== 0 || !e.isPrimary) return
  sample(e)
  const origin = world(e)
  if (!origin) return
  const id = e.target.closest('[data-id]')?.dataset.id || ''
  const obj = item(id)
  const movable = !mode.value && !props.simulation && !props.busy && obj && !obj.fixed
  drag = {
    pointer: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    pan: pan.value,
    id,
    origin,
    obj: movable ? obj : null,
  }
  e.currentTarget.setPointerCapture(e.pointerId)
}
function previewAt(e) {
  const p = world(e)
  if (!p) return
  const add = !!props.placing
  const source = add ? { id: 'ghost', key: props.placing, angle: props.angle } : drag.obj
  const snap = (n) => Math.round(n / 10) * 10
  const x = add ? snap(p.x) : source.x + snap(p.x - drag.origin.x)
  const y = add ? snap(p.y) : source.y + snap(p.y - drag.origin.y)
  const action = add
    ? { op: 'add', key: source.key, angle: source.angle, x, y }
    : { op: 'move', id: source.id, x, y }
  let error = ''
  try {
    change(
      toRaw(props.items).filter((i) => !i.fixed),
      [action],
    )
  } catch (e) {
    error = e.message
  }
  ghost.value = { item: { ...source, x, y }, add, action, error }
}
function place(e) {
  previewAt(e)
  const g = ghost.value
  cancel()
  if (!g) return
  if (g.error) emit('error', g.error)
  else emit('edit', g.action)
}
function hoverAsset(e) {
  if (props.placing && !props.busy) previewAt(e)
}
function leave() {
  heatAt.value = null
  if (props.placing && !drag) ghost.value = null
}
const progress = ref(1)
const replayId = ref(0)
const duration = { routes: 2400, heat: 5800, stress: 2200, quality: 1800 }
const phase = { routes: '绘制动线', heat: '累积人流', stress: '检测通行', quality: '检查使用区' }
const heatAt = ref(null)
let animationFrame
function skip() {
  cancelAnimationFrame(animationFrame)
  progress.value = 1
}
function replay() {
  skip()
  heatAt.value = null
  replayId.value++
  const { view, routes, zones } = props.simulation
  if (view === 'heat' && !routes.some((r) => !r.reason && r.count)) return
  if (view === 'quality' && !zones.length) return
  const ms = duration[view]
  if (!ms) {
    if (!props.motion) emit('play')
    return
  }
  progress.value = 0
  let start
  function advance(time) {
    start ??= time
    progress.value = Math.min(1, (time - start) / ms)
    if (progress.value < 1) animationFrame = requestAnimationFrame(advance)
  }
  animationFrame = requestAnimationFrame(advance)
}
watch(() => props.simulation, (result) => {
  const autoplay = result?.view === 'routes' ? props.motion : !matchMedia('(prefers-reduced-motion: reduce)').matches
  if (result && duration[result.view] && autoplay) replay()
  else skip()
}, { immediate: true })
watch(() => props.motion, (playing) => { if (!playing) skip() })
onUnmounted(skip)
const heat = computed(() => (props.simulation?.view === 'heat' ? traffic(props.simulation) : null))
watch(heat, () => (heatAt.value = null))
function sample(e) {
  if (!heat.value || progress.value < 1) return
  const matrix = e.currentTarget.querySelector('svg')?.getScreenCTM()
  if (!matrix) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  const x = Math.round(p.x / STEP),
    y = Math.round(p.y / STEP)
  heatAt.value =
    x >= 0 && y >= 0 && x < COLS && y < ROWS ? Math.round(heat.value.field[y * COLS + x] * 10) / 10 : null
}
function move(e) {
  sample(e)
  if (props.placing && !props.busy) {
    previewAt(e)
    return
  }
  if (!drag || drag.pointer !== e.pointerId) return
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return
  drag.moved = true
  if (drag.obj) {
    previewAt(e)
    return
  }
  if (zoom.value <= 100) return
  const rect = e.currentTarget.getBoundingClientRect()
  pan.value = [e.clientX - drag.x, e.clientY - drag.y].map((delta, i) => {
    const limit = ((zoom.value / 100 - 1) * (i ? rect.height : rect.width)) / 2
    return Math.max(-limit, Math.min(limit, drag.pan[i] + delta))
  })
}
function finish(e) {
  if (!drag || drag.pointer !== e.pointerId) return
  if (!props.busy && (props.placing || (drag.obj && drag.moved))) {
    place(e)
    return
  }
  if (!drag.moved) pick(drag.id)
  cancel()
}
function drop(e) {
  if (props.placing && !props.busy) place(e)
}
</script>
<template>
  <section class="canvas" :class="{ analyzing: mode, simulating: simulation, picking }">
    <SceneView v-model="three" :plan="paths?.shell" :items="review ? proposal.items : items"
      :review="review" @dismiss="dismissed = true" :result="simulation" :frame="family ? props.frame : null" :focus="focus"
      :progress="progress" :replay="replayId" :motion="motion" :selected="review ? '' : selected"
      :editable="!busy" :placing="placing" :validate="validateMove"
      @pick="click3d" @place="place3d" @drop="(_,x,y)=>placing && place3d('',x,y)" />
    <template v-if="simulation">
      <div v-if="!family" class="flow-tabs">
        <button
          v-for="(label, k) in modes"
          :key="k"
          :aria-pressed="simulation.view === k"
          @click="emit('configure', { view: k })"
        >
          <component
            :is="
              { routes: Route, heat: Flame, stress: Activity, quality: ChartNoAxesColumn, crowd: Users }[k]
            "
          />{{ label }}
        </button>
      </div>
    </template>
    <template v-else-if="!three">
      <div class="tags" v-if="!placing">
        <button
          title="测量距离"
          :aria-pressed="mode === 'distance'"
          @click="setMode(mode === 'distance' ? '' : 'distance', selected)"
        >
          <Ruler />测距
        </button>
        <button
          title="全屋碰撞检测"
          :aria-pressed="mode === 'check'"
          @click="setMode(mode === 'check' ? '' : 'check')"
        >
          <ScanLine />碰撞检测<span v-if="issues.length">{{ issues.length }}</span>
        </button>
        <i />
        <button title="显示房间名称" :class="{ on: labels }" @click="labels = !labels" :aria-pressed="labels">
          <Tags /><b>房间名称</b>
        </button>
      </div>
    </template>
    <div
      v-if="!three" ref="canvas"
      class="drawing"
      @dragover.prevent="hoverAsset"
      @drop.prevent="drop"
      @dragleave.self="leave"
      @wheel.prevent="scale(zoom + Math.sign(-$event.deltaY) * 10)"
      @pointerdown="start"
      @pointermove="move"
      @pointerleave="leave"
      @pointerup="finish"
      @pointercancel="cancel"
      :class="{ grab: zoom > 100 }"
    >
      <svg
        v-if="paths"
        viewBox="-1450 -1170 14500 11030"
        :style="{ transform: 'translate(' + pan[0] + 'px,' + pan[1] + 'px) scale(' + zoom / 100 + ')' }"
      >
        <defs>
          <pattern id="wood" patternUnits="userSpaceOnUse" width="2080" height="560">
            <rect width="2080" height="560" fill="#f1e2cd" />
            <rect width="2080" height="274" fill="#f6e9d7" />
            <path
              d="M0 0H2080 M0 280H2080 M0 0V280 M1020 280V560"
              fill="none"
              stroke="#dcc5aa"
              stroke-width="14"
            />
          </pattern>
          <pattern id="tile" patternUnits="userSpaceOnUse" width="520" height="520">
            <rect width="520" height="520" fill="#f2f1ec" />
            <path d="M0 520V0H520" fill="none" stroke="#dbd9d0" stroke-width="20" />
          </pattern>
          <pattern id="bath" patternUnits="userSpaceOnUse" width="250" height="250">
            <rect width="250" height="250" fill="#d6e6eb" />
            <path d="M0 250V0H250" stroke="white" stroke-width="16" fill="none" />
          </pattern>
        </defs>
        <g class="measure">
          <path
            d="M0 -310V-830M12000 -310V-830M0 -640H12000M-40 -570L40 -710M11960 -570L12040 -710M-300 0H-860M-300 9000H-860M-680 0V9000M-750 40L-610 -40M-750 9040L-610 8960"
          />
          <text x="6000" y="-735">12,000</text>
          <text transform="translate(-790 4500) rotate(-90)">9,000</text>
        </g>
        <g class="structure">
          <rect width="12000" height="9000" fill="url(#tile)" />
          <path d="M0 0H12000V4000H0Z M8400 5200H12000V9000H8400Z" fill="url(#wood)" />
          <rect x="3800" width="2600" height="4000" fill="url(#bath)" />
          <g v-html="simulation ? paths.open : paths.base" />
        </g>
        <g
          v-for="i in drawn"
          :key="i.id"
          :data-id="i.id"
          :class="[
            i.fixed ? 'fixed-object' : 'piece',
            i.key,
            {
              ghost: ghost?.item.id === i.id,
              invalid: ghost?.item.id === i.id && ghost?.error,
              chosen:
                (!mode && selected === i.id) ||
                (simulation?.scene === 'custom' && [simulation.from, simulation.to].includes('item:' + i.id)),
              recent: !mode && changed.includes(i.id),
            },
          ]"
          :style="{ transform: 'translate(' + i.x + 'px,' + i.y + 'px) rotate(' + i.angle + 'deg)' }"
        >
          <title>{{ objects[i.key][0] }}</title>
          <polygon
            v-for="(poly, k) in localParts(i.key)"
            :key="k"
            :points="poly.flat().join(' ')"
            fill="transparent"
          />
          <g
            :transform="
              'translate(' +
              offset(i.key, 0)
                .map((v) => -v)
                .join(' ') +
              ')'
            "
            v-if="!i.fixed"
            v-html="paths[i.key]"
          />
          <polygon
            v-for="(poly, k) in localParts(i.key)"
            :key="'o' + k"
            class="outline"
            :points="poly.flat().join(' ')"
            pointer-events="none"
          />
        </g>
        <FlowLayer v-if="simulation && !family" :key="replayId" :result="simulation" :focus="focus"
          :motion="motion" :progress="progress" />
        <FamilyLayer v-if="family" :frame="props.frame"/>
        <g v-if="labels && !(family && props.frame.dots.length)" class="room">
          <text v-for="[name, x, y] in names" :key="name" :x="x" :y="y" dy=".34em">{{ name }}</text>
        </g>
        <g transform="translate(12700 100)">
          <text y="-330" font-size="260" font-weight="700">N</text>
          <path d="M0 -220L-178 334L0 194L178 334Z" fill="#394554" />
          <path d="M0 -158L0 161L132 267Z" fill="white" />
        </g>
        <g class="analysis-layer" :class="{ danger: mode === 'check' || measured?.collision }">
          <polygon v-for="(poly, index) in marked" :key="index" :points="poly.flat().join(' ')" />
          <g v-if="measured?.from" class="distance-line">
            <path
              v-if="measured.horizontalMm && measured.verticalMm"
              class="projection"
              :d="'M' + measured.from.join(' ') + ' H' + measured.to[0] + ' V' + measured.to[1]"
            />
            <line :x1="measured.from[0]" :y1="measured.from[1]" :x2="measured.to[0]" :y2="measured.to[1]" />
            <circle v-for="p in [measured.from, measured.to]" :cx="p[0]" :cy="p[1]" r="75" />
            <g
              :transform="
                'translate(' +
                (measured.from[0] + measured.to[0]) / 2 +
                ' ' +
                ((measured.from[1] + measured.to[1]) / 2 - 380) +
                ')'
              "
            >
              <rect x="-830" y="-190" width="1660" height="380" rx="95" />
              <text dy=".34em">{{ measured.mm }} mm</text>
            </g>
          </g>
        </g>
      </svg>
    </div>
    <div v-if="ghost || placing" class="placement" :class="{ bad: ghost?.error }" role="status">
      {{
        ghost?.error ||
        (ghost
          ? objects[ghost.item.key][0] + ' · ' + ghost.item.x + ', ' + ghost.item.y + ' mm'
          : '点击图纸放置' + objects[placing][0])
      }}
      <button title="取消操作" @click="escape({ key: 'Escape' })"><X /></button>
    </div>
    <div v-if="picking" class="flow-key">
      点击家具设为{{ picking === 'from' ? '起点' : '终点' }}<button @click="emit('cancel')">取消</button>
    </div>
    <div v-else-if="simulation && !family" class="flow-key">
      <button title="调整通行宽度" @click="emit('panel')">
        <Settings2 />{{ simulation.width / 10 }} cm
      </button>
      <span v-if="progress < 1" class="flow-progress">
        {{ phase[simulation.view] }}
        <progress :value="progress" max="1" :aria-label="phase[simulation.view]" />
      </span>
      <span v-else-if="simulation.view === 'heat'" class="heat-key"
        >0 <b /> {{ Math.round(heat.limit * 10) / 10 }}{{ simulation.heatMode === 'absolute' ? '+' : '' }} 次
        <strong v-if="heatAt !== null">此处 {{ heatAt }}</strong></span
      >
      <span v-else-if="simulation.view === 'crowd'"
        >{{ simulation.people }} 人 · 间隔 {{ simulation.interval }} 秒</span
      >
      <span v-else-if="simulation.view === 'quality'" class="stress-key"
        ><i />可用<i />受限 · {{ simulation.quality.score }} 分</span
      >
      <span v-else-if="simulation.view === 'stress'" class="stress-key"
        ><i />入户可达<i />偏窄<i />不连通</span
      >
      <span v-else
        >{{ simulation.passed }} / {{ simulation.routes.length }} 条可达 · {{ simulation.meters }} m</span
      >
      <button v-if="progress < 1" class="playback" @click="skip" title="直接显示结果">
        <SkipForward />跳过
      </button>
      <button v-else class="playback" @click="replay" title="重新播放模拟">
        <RotateCcw />重播
      </button>
    </div>
    <div v-else-if="mode" class="results" role="status">
      <template v-if="mode === 'check'">
        <CircleAlert v-if="issues.length" class="alert" /><CircleCheck v-else />
        <div class="report">
          <strong>{{ issues.length ? '发现 ' + issues.length + ' 处冲突' : '未发现碰撞' }}</strong>
          <div v-for="issue in issues" :key="issue.id + issue.target">
            {{ issue.room }} · {{ issue.message }}
          </div>
          <small v-if="!issues.length">已检查家具、房间边界、柜体与开门范围</small>
        </div>
      </template>
      <template v-else>
        <Ruler />
        <div v-if="measured" class="report measurements">
          <strong>{{ measured.name }} → {{ measured.label }}</strong>
          <div>
            净距 <b>{{ measured.mm }} mm</b> <span v-if="measured.collision" class="alert">重叠</span>
            <span v-if="measured.centerMm != null"> · 中心距 {{ measured.centerMm }} mm</span>
          </div>
          <div class="components">
            <span
              >水平 <b>{{ measured.horizontalMm }} mm</b></span
            ><span
              >竖直 <b>{{ measured.verticalMm }} mm</b></span
            >
          </div>
        </div>
        <div class="report" v-else-if="item(first)">
          <strong>{{ objects[item(first).key][0] }}</strong>
          <div>再点一个对象，或选择墙面</div>
        </div>
        <span v-else>依次点击两个对象，测量边缘净距</span>
        <ChoiceMenu v-if="first" label="测量到墙面"
          :modelValue="Object.hasOwn(wallNames, second) ? second : ''"
          :options="[{value:'',label:'量到墙面',disabled:true},...Object.entries(wallNames).map(([value,label])=>({value,label}))]"
          @update:modelValue="second=$event" />
        <button v-if="measured" @click="setMode('distance')" title="重新测量"><Scan /></button>
      </template>
      <button title="关闭分析" @click="setMode('')"><X /></button>
    </div>
    <template v-else>
      <div class="toolbar" v-if="!three && !placing && !ghost">
        <button title="缩小" @click="scale(zoom - 10)"><Minus /></button>
        <button title="恢复比例" @click="scale(100)">{{ zoom }}%</button>
        <button title="放大" @click="scale(zoom + 10)"><Plus /></button><i />
        <button title="适合画布" @click="scale(100)"><Maximize /></button>
      </div>
      <div class="selected" v-if="current && !placing && !ghost && !review">
        <Scan />{{ describe(current).room }} · {{ objects[current.key][0] }}
        <small>{{ current.fixed ? '固定设施' : current.angle + '°' }}</small>
        <template v-if="!current.fixed">
          <button
            title="顺时针旋转 90°"
            :disabled="busy"
            @click="emit('edit', { op: 'rotate', id: current.id, angle: 90 })"
          >
            <RotateCw />
          </button>
          <button title="移除家具" :disabled="busy" @click="emit('edit', { op: 'remove', id: current.id })">
            <Trash2 />
          </button>
        </template>
        <button @click="emit('select', '')" title="取消选择">
          <X />
        </button>
      </div>
      <span class="hint" v-else-if="!three && !ghost && !placing"
        ><MousePointer2 />{{ zoom > 100 ? '拖动画布平移' : family ? (props.frame.overview ? '在右侧选择时段查看热度' : '拖动时间轴查看家庭活动') : '拖动家具摆放，点击可旋转或移除' }}</span
      >
      <small class="unit" v-if="!three && !ghost && !placing">单位 mm</small>
    </template>
  </section>
</template>
