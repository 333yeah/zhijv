<script setup>
import CrowdLayer from './CrowdLayer.vue'
import { computed } from 'vue'
import { HEAT_TRAVEL } from '../../shared/simulation/simulation.js'
import FlowRaster from './FlowRaster.vue'
const props = defineProps({
  result: Object, focus: Number, motion: Boolean, progress: { type: Number, default: 1 },
})
const reveal = (i, n) => Math.min(1, Math.max(0, (props.progress - 0.65 * i / Math.max(1, n - 1)) / 0.35))
const routes = computed(() => props.result.routes.filter((_, i) => props.focus < 0 || props.focus === i))
const cursors = computed(() => {
  if (props.result.view !== 'heat' || props.progress >= HEAT_TRAVEL) return []
  const t = props.progress / HEAT_TRAVEL
  return props.result.routes.filter((r) => !r.reason && r.count).map(({ points }) => {
    const k = t * (points.length - 1)
    const a = points[Math.floor(k)], b = points[Math.ceil(k)]
    return [a[0] + (b[0] - a[0]) * (k % 1), a[1] + (b[1] - a[1]) * (k % 1)]
  })
})

// Round only the display path, keeping the original cells for all measurements.
// Short sections keep the curve inside the walking corridor even at a sharp turn.
function ribbon(points) {
  if (!points.length) return ''
  const nodes = points.filter((_, i) => i % 6 === 0 || i === points.length - 1)
  let path = 'M' + nodes[0]
  for (let i = 1; i < nodes.length - 1; i++) {
    const [x, y] = nodes[i], [u, v] = nodes[i + 1]
    path += ' Q' + nodes[i] + ' ' + (x + u) / 2 + ',' + (y + v) / 2
  }
  return path + ' L' + nodes.at(-1)
}
const paths = computed(() => routes.value.map((r) => ribbon(r.points)))
const conflicts = computed(() =>
  routes.value.filter((r) => r.reason).flatMap((r) => (r.pinch ? [[r.pinch.x, r.pinch.y]] : r.ends)),
)
</script>
<template>
  <g class="flow-layer" pointer-events="none">
    <FlowRaster v-if="['heat', 'stress'].includes(result.view)" :result="result" :progress="progress" />
    <g v-for="(cursor, index) in cursors" :key="index" :transform="'translate(' + cursor.join(' ') + ')'">
      <circle r="145" fill="#285fde" fill-opacity=".17" />
      <circle r="72" fill="#285fde" stroke="white" stroke-width="28" />
    </g>
    <g v-if="result.view === 'quality'">
      <polygon
        v-for="(z, i) in result.zones"
        :key="i"
        :points="z.poly.join(' ')"
        :opacity="reveal(i, result.zones.length)"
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
      <g v-for="(r, i) in routes" :key="r.id" :style="{ color: r.color }">
        <template v-if="r.points.length">
          <g v-if="reveal(i, routes.length) > 0" fill="none" stroke="currentColor"
            stroke-linecap="round" stroke-linejoin="round"
            stroke-dasharray="1 1" :stroke-dashoffset="1 - reveal(i, routes.length)">
            <path :d="paths[i]" pathLength="1" stroke-width="365" opacity=".10" />
            <path :d="paths[i]" pathLength="1" stroke-width="265" opacity=".22" />
            <path :d="paths[i]" pathLength="1" stroke-width="172" opacity=".55" />
          </g>
        </template>
      </g>
      <g v-if="motion && progress === 1">
        <g v-for="(r, i) in routes" :key="r.id">
          <g v-if="r.meters" :style="{ color: r.color }">
            <circle r="127" fill="currentColor" stroke="white" stroke-width="19" />
            <path d="M-33 -54 L30 0 L-33 54" fill="none" stroke="white" stroke-width="32"
              stroke-linecap="round" stroke-linejoin="round" />
            <animateMotion :key="paths[i]" :path="paths[i]" rotate="auto"
              :dur="Math.max(0.25, r.meters / result.speed) + 's'" repeatCount="indefinite" />
          </g>
        </g>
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
    <g v-if="progress === 1 && (['routes', 'stress'].includes(result.view) || focus >= 0)">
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
