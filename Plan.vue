<script setup>
import FlowLayer from './FlowLayer.vue'
import { modes, scenarios, COLS, ROWS, STEP, traffic } from './simulation'
import { ref, computed, onMounted, watch } from 'vue'
import {
  Route,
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
  offset,
  describe,
  measure,
  inspect,
  fixtures,
  footprint,
  localParts,
  wallNames,
} from './layout'
const props = defineProps(['items', 'selected', 'changed', 'analysis', 'simulation', 'focus', 'motion'])
const emit = defineEmits(['select', 'error', 'configure', 'panel'])
const paths = ref(null),
  labels = ref(true),
  zoom = ref(100),
  pan = ref([0, 0])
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
    if (a) setMode(a.mode, a.id, a.target)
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
    paths.value = await (await fetch('/plan.json')).json()
  } catch {
    emit('error', '图纸加载失败，请刷新页面')
  }
})
function scale(n) {
  zoom.value = Math.max(60, Math.min(220, n))
  if (zoom.value <= 100) pan.value = [0, 0]
}
let drag
function start(e) {
  sample(e)
  if (zoom.value <= 100) return
  drag = [e.clientX, e.clientY, ...pan.value]
  drag.push(e.target.closest('[data-id]')?.dataset.id || '')
  e.currentTarget.setPointerCapture(e.pointerId)
}
const heatAt = ref(null)
const heat = computed(() => (props.simulation?.view === 'heat' ? traffic(props.simulation) : null))
watch(heat, () => (heatAt.value = null))
function sample(e) {
  if (!heat.value) return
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
  if (!drag) return
  const rect = e.currentTarget.getBoundingClientRect()
  pan.value = [e.clientX, e.clientY].map((v, i) => {
    const limit = ((zoom.value / 100 - 1) * (i ? rect.height : rect.width)) / 2
    return Math.max(-limit, Math.min(limit, drag[i + 2] + v - drag[i]))
  })
}
function finish(e) {
  if (!drag || Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 4)
    pick(drag?.[4] || e.target.closest('[data-id]')?.dataset.id || '')
  drag = null
}
</script>
<template>
  <section class="canvas" :class="{ analyzing: mode, simulating: simulation }" @keydown.esc="setMode('')">
    <template v-if="simulation">
      <div class="flow-tabs">
        <button
          v-for="(label, k) in modes"
          :key="k"
          :aria-pressed="simulation.view === k"
          @click="emit('configure', { view: k })"
        >
          <component
            :is="{ routes: Route, heat: Flame, stress: Activity, quality: ChartNoAxesColumn }[k]"
          />{{ label }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="legend"><span class="floor">1F</span> 平面布局 <i /> {{ items.length }} 件家具及设施</div>
      <div class="tags">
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
      class="drawing"
      @wheel.prevent="scale(zoom + Math.sign(-$event.deltaY) * 10)"
      @pointerdown="start"
      @pointermove="move"
      @pointerleave="heatAt = null"
      @pointerup="finish"
      @pointercancel="drag = null"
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
          v-for="i in items"
          :key="i.id"
          :data-id="i.id"
          :class="[
            i.fixed ? 'fixed-object' : 'piece',
            i.key,
            { chosen: !mode && selected === i.id, recent: !mode && changed.includes(i.id) },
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
        <FlowLayer v-if="simulation" :result="simulation" :focus="focus" :motion="motion" />
        <g v-if="labels" class="room">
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
    <div v-if="simulation" class="flow-key">
      <button @click="emit('panel')">
        {{ scenarios[simulation.scene].name }} · {{ simulation.width / 10 }} cm
      </button>
      <span v-if="simulation.view === 'heat'" class="heat-key"
        >0 <b /> {{ Math.round(heat.limit * 10) / 10 }}{{ simulation.heatMode === 'absolute' ? '+' : '' }} 次
        <strong v-if="heatAt !== null">此处 {{ heatAt }}</strong></span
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
        <select
          v-if="first"
          aria-label="测量到墙面"
          :value="Object.hasOwn(wallNames, second) ? second : ''"
          @change="second = $event.target.value"
        >
          <option value="" disabled>量到墙面</option>
          <option v-for="(name, key) in wallNames" :key="key" :value="key">{{ name }}</option>
        </select>
        <button v-if="measured" @click="setMode('distance')" title="重新测量"><Scan /></button>
      </template>
      <button title="关闭分析" @click="setMode('')"><X /></button>
    </div>
    <template v-else>
      <div class="toolbar">
        <button title="缩小" @click="scale(zoom - 10)"><Minus /></button>
        <button title="恢复比例" @click="scale(100)">{{ zoom }}%</button>
        <button title="放大" @click="scale(zoom + 10)"><Plus /></button><i />
        <button title="适合画布" @click="scale(100)"><Maximize /></button>
      </div>
      <div class="selected" v-if="current">
        <Scan />{{ describe(current).room }} · {{ objects[current.key][0] }}
        <small>{{ current.fixed ? '固定设施' : current.angle + '°' }}</small><button
          @click="emit('select', '')"
          title="取消选择"
        >
          <X />
        </button>
      </div>
      <span class="hint" v-else
        ><MousePointer2 />{{ zoom > 100 ? '拖动画布平移' : '点击家具可指定调整对象' }}</span
      >
      <small class="unit">单位 mm</small>
    </template>
  </section>
</template>
