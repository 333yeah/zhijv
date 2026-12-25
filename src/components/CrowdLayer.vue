<script setup>
import { computed, ref, onUnmounted, watch } from 'vue'
import { crowd } from '../../shared/simulation/crowd.js'
import { colors } from '../../shared/simulation/simulation.js'
const props = defineProps(['result', 'motion'])
const model = computed(() => crowd(props.result))
const paths = computed(() => model.value.walkers.map((w) => w.frames.join(' ')))
const tick = ref(0)
// Reservation frames are 100 ms apart. Interpolate the same straight segments
// used by the collision check, including repeated positions during a wait.
const positions = computed(() => model.value.walkers.map(({ frames, start }) => {
  const elapsed = tick.value - start
  const index = Math.floor(elapsed)
  const a = frames[index]
  if (!a) return null
  const b = frames[index + 1] || a
  const t = elapsed - index
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}))
let frame
watch(
  [model, () => props.motion],
  ([r, playing], prev) => {
    cancelAnimationFrame(frame)
    if (prev?.[0] !== r) tick.value = 0
    if (!playing || !r.walkers.length) return
    const period = Math.round(r.seconds * 10) + 10
    let origin
    function advance(now) {
      origin ??= now - tick.value * 100
      tick.value = ((now - origin) / 100) % period
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
  },
  { immediate: true },
)
onUnmounted(() => cancelAnimationFrame(frame))
</script>
<template>
  <g class="crowd-layer">
    <g v-for="(w, i) in model.walkers" :key="i">
      <polyline :points="paths[i]" :stroke="colors[i]" stroke-width="34" fill="none" stroke-opacity=".46" />
      <g v-if="positions[i]" :transform="'translate(' + positions[i].join(' ') + ')'">
        <circle :r="result.width / 2" :fill="colors[i]" fill-opacity=".85" stroke="white" stroke-width="28" />
        <text font-size="265" font-weight="bold" text-anchor="middle" fill="white" dy=".34em">{{
          i + 1
        }}</text>
      </g>
    </g>
    <text x="360" :y="(result.floor?.height ?? 9000) - 350" fill="#32355a" font-size="235">{{ (Math.floor(tick) / 10).toFixed(1) }} s</text>
  </g>
</template>
