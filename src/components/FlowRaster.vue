<script setup>
import { computed, ref, watch } from 'vue'
import { rasterRenderer } from '../simulation/flowRaster.js'
import { STEP } from '../../shared/simulation/simulation.js'
const props = defineProps(['result', 'progress'])
const canvas = ref(null)
const cols = computed(() => props.result.grid.cols)
const rows = computed(() => props.result.grid.length / cols.value)
let render
watch([canvas, () => props.result, () => props.progress], ([el, result, progress], [, prior, last]) => {
  if (!el) return
  if (!render || prior !== result || progress < last) render = rasterRenderer(el, result, progress < 1)
  render(progress)
}, { flush: 'post' })
</script>
<template>
  <foreignObject :x="-STEP / 2" :y="-STEP / 2" :width="cols * STEP" :height="rows * STEP">
    <canvas ref="canvas" :width="cols" :height="rows" style="display:block;width:100%;height:100%" />
  </foreignObject>
</template>
