<script setup>
import { computed, ref, onUnmounted, watch } from 'vue'
import { crowd } from './crowd'
import { colors } from './simulation'
const props = defineProps(['result', 'motion'])
const model = computed(() => crowd(props.result))
const paths = computed(() => model.value.walkers.map((w) => w.frames.join(' ')))
const tick = ref(0)
let timer
watch(
  [model, () => props.motion],
  ([r, playing], prev) => {
    clearInterval(timer)
    if (prev?.[0] !== r) tick.value = 0
    if (playing && r.walkers.length)
      timer = setInterval(() => {
        tick.value = (tick.value + 1) % (Math.round(r.seconds * 10) + 10)
      }, 100)
  },
  { immediate: true },
)
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <g class="crowd-layer">
    <g v-for="(w, i) in model.walkers" :key="i">
      <polyline :points="paths[i]" :stroke="colors[i]" stroke-width="34" fill="none" stroke-opacity=".46" />
      <g v-if="w.frames[tick - w.start]" :transform="'translate(' + w.frames[tick - w.start].join(' ') + ')'">
        <circle :r="result.width / 2" :fill="colors[i]" fill-opacity=".85" stroke="white" stroke-width="28" />
        <text font-size="265" font-weight="bold" text-anchor="middle" fill="white" dy=".34em">{{
          i + 1
        }}</text>
      </g>
    </g>
    <text x="360" y="8650" fill="#32355a" font-size="235">{{ (tick / 10).toFixed(1) }} s</text>
  </g>
</template>
