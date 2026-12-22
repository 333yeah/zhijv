<script setup>
import CrowdLayer from './CrowdLayer.vue'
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
    const { field, limit } = heat.value
    for (let i = 0; i < grid.length; i++)
      if (field[i] > 0) pixels.data.set(color(Math.min(1, field[i] / limit)), 4 * i)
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
      v-if="['heat', 'stress'].includes(result.view)"
      :href="raster"
      :x="-STEP / 2"
      :y="-STEP / 2"
      :width="COLS * STEP"
      :height="ROWS * STEP"
      preserveAspectRatio="none"
    />
    <g v-if="result.view === 'quality'">
      <polygon
        v-for="(z, i) in result.zones"
        :key="i"
        :points="z.poly.join(' ')"
        :stroke="z.hits.length ? '#c54916' : '#00836b'"
        stroke-dasharray="70 25"
        stroke-width="20"
        :fill="z.hits.length ? '#ff782a' : '#10b89a'"
        fill-opacity=".31"
      />
    </g>
    <g v-for="d in result.doors" :key="d.name">
      <polygon
        :points="d.parts[0].join(' ')"
        :fill="d.angle < 90 ? '#cd493b' : '#34415e'"
        :stroke="d.angle < 90 ? '#cd493b' : '#34415e'"
        stroke-width="16"
      />
      <circle :cx="d.x" :cy="d.y" r="54" fill="#34415e" />
    </g>
    <CrowdLayer v-if="result.view === 'crowd'" :result="result" :motion="motion" />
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
              :dur="Math.max(0.25, r.meters / result.speed) + 's'"
              repeatCount="indefinite"
            />
          </circle>
        </template>
      </g>
    </template>
    <g
      v-if="focus >= 0 && result.routes[focus]?.gap"
      v-for="g in [result.routes[focus]?.gap]"
      :style="{ color: g.deficit ? '#b82824' : '#263953' }"
    >
      <line
        :x1="g.from[0]"
        :y1="g.from[1]"
        :x2="g.to[0]"
        :y2="g.to[1]"
        stroke="currentColor"
        stroke-width="44"
      />
      <circle v-for="p in [g.from, g.to]" :cx="p[0]" :cy="p[1]" r="53" fill="currentColor" />
      <g :transform="'translate(' + g.x + ' ' + (g.y - 350) + ')'">
        <rect x="-760" y="-170" width="1520" height="340" rx="88" fill="currentColor" />
        <text fill="white" text-anchor="middle" dy=".34em" font-size="220" font-weight="600"
          >{{ g.mm }} mm</text
        >
      </g>
    </g>
    <g v-if="['routes', 'stress'].includes(result.view) || focus >= 0">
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
