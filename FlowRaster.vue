<script setup>
import { computed, ref, watch } from 'vue'
import { STEP, buildTraffic, traffic, reachable } from './simulation'
const props = defineProps(['result', 'progress'])
const canvas = ref(null)
const cols = computed(() => props.result.grid.cols)
const rows = computed(() => props.result.grid.length / cols.value)
const gradient = [
  [39, 89, 233],
  [12, 190, 238],
  [20, 201, 144],
  [244, 230, 60],
  [255, 127, 22],
  [215, 24, 62],
]
function color(t, visibility = 0) {
  const a = t * (gradient.length - 1),
    i = Math.min(gradient.length - 2, Math.floor(a))
  return [
    ...gradient[i].map((v, k) => v + (gradient[i + 1][k] - v) * (a - i)),
    Math.min(225, Math.sqrt(t) * 270 + visibility),
  ]
}

// Store only changed cells per frame. No pathfinding or PNG encoding in the render loop.
const frames = 360
function renderer(result, animate) {
  const ctx = canvas.value.getContext('2d')
  const pixels = ctx.createImageData(cols.value, rows.value)
  const buckets = Array.from({ length: frames }, () => [])
  const bucket = (t) => buckets[Math.min(frames - 1, Math.floor(t * frames))]
  const { grid, width } = result
  let draw, finish
  if (result.view === 'heat') {
    const { field, limit } = traffic(result)
    const paint = (i, value) => {
      if (value > 0) pixels.data.set(color(Math.min(1, value / limit), result.family ? Math.min(88, value * 88) : 0), 4 * i)
    }
    const running = new Float32Array(grid.length)
    // Interleaving contributions changes floating-point addition order.
    // Use the canonical field for the last frame and for static previews.
    finish = () => field.forEach((value, i) => paint(i, value))
    if (animate) buildTraffic(result, (i, weight, t) => bucket(t).push(i, weight))
    draw = (cells) => {
      for (let k = 0; k < cells.length; k += 2) {
        const i = cells[k]
        running[i] += cells[k + 1]
        paint(i, running[i])
      }
    }
  } else {
    const order = []
    const open = reachable(grid, width, (i) => order.push(i), result.startCell)
    const paint = (i) => pixels.data.set(
      open[i] ? [26, 184, 138, 104] : grid[i] < width / 2 ? [242, 156, 44, 147] : [224, 64, 65, 137],
      4 * i,
    )
    // Follow the entry flood first, then expose narrow and isolated regions.
    if (animate) order.forEach((i, k) => bucket(0.82 * k / order.length).push(i))
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] < 250) continue
      if (!animate) paint(i)
      else if (!open[i]) bucket(grid[i] < width / 2 ? 0.83 : 0.94).push(i)
    }
    draw = (cells) => cells.forEach(paint)
  }
  let cursor = 0
  return (progress) => {
    if (progress === 1 && finish) finish()
    else while (cursor < Math.floor(progress * frames)) draw(buckets[cursor++])
    ctx.putImageData(pixels, 0, 0)
  }
}
let render
watch([canvas, () => props.result, () => props.progress], ([el, result, progress], [, prior, last]) => {
  if (!el) return
  if (!render || prior !== result || progress < last) render = renderer(result, progress < 1)
  render(progress)
}, { flush: 'post' })
</script>
<template>
  <foreignObject :x="-STEP / 2" :y="-STEP / 2" :width="cols * STEP" :height="rows * STEP">
    <canvas ref="canvas" :width="cols" :height="rows" style="display:block;width:100%;height:100%" />
  </foreignObject>
</template>
