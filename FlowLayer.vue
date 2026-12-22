<script setup>
import { computed } from 'vue'
import { COLS, ROWS, STEP, traffic, reachable } from './simulation'
const props = defineProps(['result', 'focus', 'motion'])
const routes = computed(() => props.result.routes.filter((_, i) => props.focus < 0 || props.focus === i))
const gradient = [
  [39, 89, 233],
  [12, 190, 238],
  [20, 201, 144],
  [244, 230, 60],
  [255, 127, 22],
  [215, 24, 62],
]
function color(t) {
  const a = t * (gradient.length - 1),
    i = Math.min(gradient.length - 2, Math.floor(a))
  return [
    ...gradient[i].map((v, k) => v + (gradient[i + 1][k] - v) * (a - i)),
    Math.min(225, Math.sqrt(t) * 270),
  ]
}
const heat = computed(() => traffic(props.result))
const raster = computed(() => {
  const { grid, view, width } = props.result
  const canvas = document.createElement('canvas')
  canvas.width = COLS
  canvas.height = ROWS
  const context = canvas.getContext('2d'),
    pixels = context.createImageData(COLS, ROWS)
  if (view === 'heat') {
    const { field, max } = heat.value
    for (let i = 0; i < grid.length; i++) if (field[i] > 0) pixels.data.set(color(field[i] / max), 4 * i)
  } else {
    const open = reachable(grid, width)
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] < 250) continue
      pixels.data.set(
        open[i] ? [26, 184, 138, 104] : grid[i] < width / 2 ? [242, 156, 44, 147] : [224, 64, 65, 137],
        4 * i,
      )
    }
  }
  context.putImageData(pixels, 0, 0)
  return canvas.toDataURL()
})
const conflicts = computed(() =>
  routes.value.filter((r) => r.reason).flatMap((r) => (r.pinch ? [[r.pinch.x, r.pinch.y]] : r.ends)),
)
</script>
<template>
  <g class="flow-layer" pointer-events="none">
    <image
      v-if="result.view !== 'routes'"
      :href="raster"
      :x="-STEP / 2"
      :y="-STEP / 2"
      :width="COLS * STEP"
      :height="ROWS * STEP"
      preserveAspectRatio="none"
    />
    <template v-if="result.view === 'routes' || focus >= 0">
      <g v-for="r in routes" :key="r.name" :style="{ color: r.color }">
        <template v-if="r.points.length">
          <polyline
            :points="r.points.join(' ')"
            stroke="white"
            stroke-width="105"
            fill="none"
            stroke-linejoin="round"
          />
          <polyline
            :points="r.points.join(' ')"
            stroke="currentColor"
            stroke-width="64"
            fill="none"
            stroke-linejoin="round"
          />
          <circle
            v-for="[x, y] in r.ends"
            :cx="x"
            :cy="y"
            r="93"
            fill="currentColor"
            stroke="white"
            stroke-width="32"
          />
          <circle v-if="motion && r.meters" r="82" stroke="currentColor" stroke-width="42" fill="white">
            <animateMotion
              :key="r.points.join(' ')"
              :path="'M' + r.points.join(' L')"
              :dur="Math.max(2, r.meters) + 's'"
              repeatCount="indefinite"
            />
          </circle>
        </template>
      </g>
    </template>
    <g v-if="result.view !== 'heat' || focus >= 0">
      <g v-for="([x, y], i) in conflicts" :key="i" :transform="'translate(' + x + ' ' + y + ')'">
        <circle r="135" fill="#d62c32" stroke="white" stroke-width="32" /><path
          d="M-50 -50L50 50M-50 50L50 -50"
          stroke="white"
          stroke-width="38"
          stroke-linecap="round"
        />
      </g>
    </g>
  </g>
</template>
