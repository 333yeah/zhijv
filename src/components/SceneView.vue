<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { layoutModel } from '../scene/model.js'
import { X, Maximize, Minus, Plus, RotateCcw, Box } from '@lucide/vue'
const props = defineProps([
  'plan',
  'items',
  'review',
  'result',
  'progress',
  'focus',
  'motion',
  'frame',
  'replay',
  'selected',
  'editable',
  'placing',
  'validate',
])
const emit = defineEmits(['place', 'pick', 'drop', 'dismiss'])
const active = defineModel()
const canvas = ref(null),
  ready = ref(false),
  failure = ref(false),
  stage = ref(''),
  detail = ref(''),
  probe = ref(null)
const simulation = computed(() => !!props.result || !!props.frame)
let engine,
  stop,
  version = 0
function close() {
  version++
  stop?.()
  engine?.destroy()
  engine = null
  stage.value = ''
  ready.value = false
  probe.value = null
}
function fallback() {
  failure.value = true
  active.value = false
}
async function open() {
  close()
  if (!active.value || !props.plan || !canvas.value) return
  failure.value = false
  const current = version
  try {
    const view = await import('../scene/view.js')
    if (version !== current) return
    engine = view.createView(canvas.value, props.plan, !!props.items, (v, label) => {
      stage.value = v
      detail.value = label
    })
    const drawing = computed(() => layoutModel(props.plan, props.items, props.result?.doors))
    stop = watch(
      () => ({
        model: drawing.value,
        result: props.result,
        progress: props.progress,
        focus: props.focus,
        motion: props.motion,
        frame: props.frame,
        replay: props.replay,
        review: props.review,
        selected: props.selected,
        editable: props.editable && !props.review && !simulation.value,
        placing: props.placing,
        validate: props.validate,
        place: (...args) => emit('place', ...args),
        click: (...args) => emit('pick', ...args),
        drop: (...args) => emit('drop', ...args),
      }),
      (data) => engine.update(data),
      { immediate: true },
    )
    ready.value = true
  } catch (e) {
    console.error(e)
    fallback()
  }
}
function hover(e) {
  engine?.movePointer(e)
  const value = engine?.probe(e)
  probe.value = value == null ? null : { value, x: e.offsetX, y: e.offsetY }
}
const escape = (e) => {
  if (e.key === 'Escape') engine?.cancel()
}
watch([active, () => !!props.plan], open, { flush: 'post' })
watch(
  () => [props.result, props.frame?.heat],
  () => (probe.value = null),
)
onMounted(() => {
  window.addEventListener('keydown', escape)
  open()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', escape)
  close()
})
</script>
<template>
  <div class="dimension" :class="{ running: simulation && !frame }" role="group" aria-label="视图">
    <button :aria-pressed="!active" @click="active = false">2D</button>
    <button :aria-pressed="active" @click="active = true"><Box />3D</button>
  </div>
  <button v-if="failure" class="scene-error" role="alert" @click="failure = false">
    3D 加载失败，请检查 WebGL 或刷新重试。已返回 2D ×
  </button>
  <div v-if="active" class="scene" :class="{ night: simulation, playing: simulation && !frame }">
    <canvas
      ref="canvas"
      aria-label="三维户型"
      :style="{ opacity: ready ? 1 : 0 }"
      @contextmenu.prevent
      @wheel.prevent="engine?.setZoom(Math.exp(-Math.sign($event.deltaY) * 0.09))"
      @pointerdown="engine?.down($event)"
      @pointermove="hover"
      @pointerup="engine?.up($event)"
      @pointercancel="engine?.cancel()"
      @lostpointercapture="engine?.cancel()"
      @pointerleave="probe = null"
      @dragover.prevent
      @drop.prevent="engine?.drop($event)"
      @webglcontextlost.prevent="fallback"
    />
    <span v-if="!ready" class="loading">正在搭建户型…</span>
    <span v-if="probe" class="probe" :style="{ left: probe.x + 'px', top: probe.y + 'px' }"
      >{{ probe.value }} 次</span
    >
    <div class="view-tools">
      <button title="放大模型" @click="engine?.setZoom(1.15)"><Plus /></button>
      <button title="缩小模型" @click="engine?.setZoom(1 / 1.15)"><Minus /></button>
      <button title="恢复视角" @click="engine?.reset()"><Maximize /></button>
    </div>
    <div v-if="review" class="review">
      <button @click="engine?.startStory()" title="重播方案变化">
        <RotateCcw /><span>{{ stage || '预览' }} · 尚未应用</span
        ><span v-if="detail" class="summary">{{ detail }}</span>
      </button>
      <button v-if="items" @click="emit('dismiss')" title="返回原图" aria-label="返回原图"><X /></button>
    </div>
    <span v-else-if="!simulation && !selected && !placing" class="instructions"
      >拖动空白处旋转 · 滚轮缩放 · 右键平移</span
    >
  </div>
</template>
<style scoped>
.dimension,
.view-tools,
.scene-error,
.review,
.probe {
  display: flex;
  align-items: center;
  position: absolute;
  z-index: 2;
  background: #ffffffef;
  border: 1px solid #2036531c;
  border-radius: 11px;
  padding: 4px;
  gap: 2px;
  box-shadow:
    0 4px 16px #1821360a,
    0 1px 3px #18213608;
  color: var(--ink);
}
.dimension {
  top: 19px;
  left: 18px;
}
.dimension button,
.view-tools button {
  height: 32px;
  padding: 0 10px;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
}
.dimension button[aria-pressed='true'] {
  background: var(--ink);
  color: white;
}
.dimension svg {
  width: 15px;
}
.scene {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at 43% 30%, #fffefa, #efeae4);
  isolation: isolate;
  overflow: hidden;
  --top: 65px;
  --bottom: 60px;
}
.scene:before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at center, #1b354a, #081320 85%);
  opacity: 0;
  transition: opacity 0.65s;
}
.scene.night:before {
  opacity: 1;
}
.scene.night {
  --bottom: 22px;
}
.scene.playing {
  --bottom: 73px;
}
canvas {
  position: absolute;
  left: 0;
  top: var(--top);
  width: 100%;
  height: calc(100% - var(--top) - var(--bottom));
  touch-action: none;
  cursor: grab;
  transition: opacity 0.25s;
}
canvas:active {
  cursor: grabbing;
}
.loading,
.instructions,
.review,
.scene-error {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  bottom: 22px;
  font-size: 12px;
}
.instructions,
.loading {
  color: #787169;
  pointer-events: none;
}
.loading {
  bottom: 50%;
}
.night .loading {
  color: white;
}
.view-tools {
  right: 18px;
  top: 19px;
}
.review,
.scene-error {
  padding: 9px 15px;
  gap: 7px;
  font-size: 13px;
}
.review {
  padding: 3px;
  gap: 0;
}
.review .summary {
  border-left: 1px solid var(--line);
  padding-left: 10px;
  margin-left: 4px;
  color: var(--muted);
  max-width: 42vw;
  overflow: hidden;
  text-overflow: ellipsis;
}
.playing .review {
  bottom: 76px;
}
.scene-error {
  bottom: 80px;
}
.probe {
  transform: translate(-50%, calc(-100% - 12px));
  padding: 5px 10px;
  font-size: 12px;
  pointer-events: none;
}
@media (max-width: 1350px) {
  .running.dimension {
    top: 73px;
    left: 10px;
  }
  .playing .view-tools {
    top: 73px;
    right: 10px;
  }
}
@media (max-width: 800px), (max-height: 580px) {
  .scene {
    --top: 42px;
    --bottom: 36px;
  }
  .instructions {
    bottom: 8px;
    font-size: 11px;
  }
  .dimension,
  .view-tools {
    top: 6px;
    padding: 2px;
  }
  .dimension {
    left: 6px;
  }
  .view-tools {
    right: 6px;
  }
  .dimension button,
  .view-tools button {
    padding: 0 7px;
    height: 26px;
    font-size: 12px;
  }
  .running.dimension,
  .playing .view-tools {
    top: 52px;
  }
  .playing.scene {
    --top: 65px;
    --bottom: 54px;
  }
  .review {
    bottom: 4px;
    font-size: 11px;
    padding: 6px 9px;
  }
  .review .summary {
    max-width: 44vw;
  }
  .playing .review {
    bottom: 52px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .scene:before,
  canvas {
    transition: none;
  }
}
</style>
