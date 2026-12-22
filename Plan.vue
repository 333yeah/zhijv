<script setup>
import { ref, computed, onMounted } from 'vue'
import { Minus, Plus, Maximize, Tags, MousePointer2, X, Scan } from '@lucide/vue'
import { catalog, offset, describe } from './layout'
const props = defineProps(['items', 'selected', 'changed'])
const emit = defineEmits(['select', 'error'])
const paths = ref(null),
  labels = ref(true),
  zoom = ref(100),
  pan = ref([0, 0])
const current = computed(() => props.items.find((i) => i.id === props.selected))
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
  if (zoom.value <= 100) return
  drag = [e.clientX, e.clientY, ...pan.value]
  drag.push(e.target.closest('[data-id]')?.dataset.id || '')
  e.currentTarget.setPointerCapture(e.pointerId)
}
function move(e) {
  if (!drag) return
  const rect = e.currentTarget.getBoundingClientRect()
  pan.value = [e.clientX, e.clientY].map((v, i) => {
    const limit = ((zoom.value / 100 - 1) * (i ? rect.height : rect.width)) / 2
    return Math.max(-limit, Math.min(limit, drag[i + 2] + v - drag[i]))
  })
}
function finish(e) {
  if (!drag || Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 4)
    emit('select', drag?.[4] || e.target.closest('[data-id]')?.dataset.id || '')
  drag = null
}
</script>
<template>
  <section class="canvas">
    <div class="legend"><span class="floor">1F</span> 平面布局 <i /> {{ items.length }} 件家具</div>
    <button class="tags" :class="{ on: labels }" @click="labels = !labels" :aria-pressed="labels">
      <Tags />房间名称
    </button>
    <div
      class="drawing"
      @wheel.prevent="scale(zoom + Math.sign(-$event.deltaY) * 10)"
      @pointerdown="start"
      @pointermove="move"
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
          <g v-html="paths.base" />
        </g>
        <g
          v-for="i in items"
          :key="i.id"
          :data-id="i.id"
          class="piece"
          :class="[i.key, { chosen: selected === i.id, recent: changed.includes(i.id) }]"
          :style="{ transform: 'translate(' + i.x + 'px,' + i.y + 'px) rotate(' + i.angle + 'deg)' }"
        >
          <title>{{ catalog[i.key][0] }}</title>
          <rect
            :x="-catalog[i.key][2] / 2"
            :y="-catalog[i.key][3] / 2"
            :width="catalog[i.key][2]"
            :height="catalog[i.key][3]"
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
            v-html="paths[i.key]"
          />
          <rect
            class="outline"
            :x="-catalog[i.key][2] / 2 - 35"
            :y="-catalog[i.key][3] / 2 - 35"
            :width="catalog[i.key][2] + 70"
            :height="catalog[i.key][3] + 70"
            rx="70"
          />
        </g>
        <g v-if="labels" class="room">
          <text v-for="[name, x, y] in names" :key="name" :x="x" :y="y" dy=".34em">{{ name }}</text>
        </g>
        <g transform="translate(12700 100)">
          <text y="-330" font-size="260" font-weight="700">N</text>
          <path d="M0 -220L-178 334L0 194L178 334Z" fill="#394554" />
          <path d="M0 -158L0 161L132 267Z" fill="white" />
        </g>
      </svg>
    </div>
    <div class="toolbar">
      <button title="缩小" @click="scale(zoom - 10)"><Minus /></button>
      <button title="恢复比例" @click="scale(100)">{{ zoom }}%</button>
      <button title="放大" @click="scale(zoom + 10)"><Plus /></button><i />
      <button title="适合画布" @click="scale(100)"><Maximize /></button>
    </div>
    <div class="selected" v-if="current">
      <Scan />{{ describe(current).room }} · {{ catalog[current.key][0] }} <small>{{ current.angle }}°</small
      ><button @click="emit('select', '')" title="取消选择"><X /></button>
    </div>
    <span class="hint" v-else
      ><MousePointer2 />{{ zoom > 100 ? '拖动画布平移' : '点击家具可指定调整对象' }}</span
    >
    <small class="unit">单位 mm</small>
  </section>
</template>
