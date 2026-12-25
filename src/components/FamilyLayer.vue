<script setup>
import { ref, watch } from 'vue'
import FlowRaster from './FlowRaster.vue'
import { STEP, traffic } from '../../shared/simulation/simulation.js'
const props = defineProps(['frame'])
const hover = ref(null)
watch(
  () => props.frame.heat,
  () => (hover.value = null),
)
function probe(event) {
  const result = props.frame.heat
  const matrix = event.currentTarget.getScreenCTM()
  if (!matrix || !result) return
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const { grid } = result
  const col = Math.round(x / STEP),
    row = Math.round(y / STEP)
  const cell = row * grid.cols + col
  if (col < 0 || col >= grid.cols || !(grid[cell] > 1)) {
    hover.value = null
    return
  }
  const size = (Math.max(grid.cols, grid.length / grid.cols) * STEP) / 50
  const value = traffic(result).field[cell]
  hover.value = {
    size,
    x: Math.max(2.6 * size, Math.min(x, grid.cols * STEP - 2.6 * size)),
    y: y < size * 2.5 ? y + size * 1.6 : y - size * 1.6,
    label: value > 0 ? '约 ' + Math.max(0.1, +value.toFixed(1)) + ' 次' : '0 次',
  }
}
</script>
<template>
  <g pointer-events="none">
    <g v-if="frame.heat?.routes.length" :opacity="frame.overview ? 1 : 0.62">
      <FlowRaster :result="frame.heat" :progress="1" />
    </g>
    <rect
      v-if="frame.overview && frame.heat"
      :width="frame.heat.grid.cols * STEP"
      :height="(frame.heat.grid.length / frame.heat.grid.cols) * STEP"
      fill="transparent"
      pointer-events="all"
      @pointermove="probe"
      @pointerleave="hover = null"
    />
    <g v-if="hover" :transform="'translate(' + hover.x + ' ' + hover.y + ') scale(' + hover.size + ')'">
      <rect x="-2.55" y="-.84" width="5.1" height="1.68" rx=".35" fill="#182337" />
      <text font-size=".89" fill="white" text-anchor="middle" dy=".32em">{{ hover.label }}</text>
    </g>
    <polyline
      v-for="p in frame.dots.filter((p) => p.path)"
      :key="p.id"
      :points="p.path.join(' ')"
      :stroke="p.color"
      fill="none"
      stroke-width="95"
      opacity=".55"
      stroke-linecap="round"
    />
    <g v-for="p in frame.dots" :key="p.id" :transform="'translate(' + p.xy.join(' ') + ')'">
      <circle r="208" :fill="p.color" stroke="white" stroke-width="36" />
      <text text-anchor="middle" y="73" font-size="216" font-weight="700" fill="white">{{ p.id }}</text>
    </g>
  </g>
</template>
