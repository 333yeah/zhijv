<script setup>
import { computed, ref, shallowRef } from 'vue'
import { Download, Undo2, ArrowLeft } from '@lucide/vue'
import { externalGrid, analyzePath, moveInPlan } from './external'
import { envelope } from './geometry'
import { widths } from './simulation'
const props = defineProps(['source'])
defineEmits(['back'])
const plan = shallowRef(props.source.plan)
const stack = shallowRef([])
const selected = ref('')
const error = ref('')
const width = ref(650)
const mode = ref('from')
const grid = computed(() => externalGrid(plan.value))
function roomPoint(room) {
  return [room.x, room.y]
}
const first = plan.value.rooms[0],
  last = plan.value.rooms.at(-1)
const from = ref(first ? roomPoint(first) : null)
const to = ref(last && first !== last ? roomPoint(last) : null)
const routes = computed(() =>
  widths.map((w) => ({ width: w, ...analyzePath(grid.value, from.value, to.value, w) })),
)
const route = computed(() => routes.value.find((r) => r.width === width.value))
const font = computed(() => Math.max(plan.value.width, plan.value.height) / 48)
const viewBox = computed(() => {
  const { width: w, height: h } = plan.value,
    pad = font.value * 2
  return [-pad, -pad, w + pad * 2, h + pad * 2].join(' ')
})
const center = (f) => {
  const [x, y, u, v] = envelope([f.parts[0]])
  return [(x + u) / 2, (y + v) / 2]
}
function aim(value) {
  mode.value = value
  selected.value = ''
  error.value = ''
}
function select(id) {
  selected.value = id
  mode.value = id ? 'move' : 'from'
  error.value = ''
}
function pick(e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM().inverse())
  const { x, y } = p
  error.value = ''
  if (x < 0 || x > plan.value.width || y < 0 || y > plan.value.height) {
    error.value = '请在外墙范围内选点'
    return
  }
  if (mode.value === 'move') {
    try {
      const next = moveInPlan(plan.value, selected.value, x, y)
      stack.value = [...stack.value.slice(-29), plan.value]
      plan.value = next
    } catch (e) {
      error.value = e.message
    }
  } else {
    if (mode.value === 'from') {
      from.value = [x, y]
      mode.value = 'to'
    } else {
      to.value = [x, y]
      mode.value = 'from'
    }
  }
}
function undo() {
  plan.value = stack.value.at(-1)
  stack.value = stack.value.slice(0, -1)
  error.value = ''
}
function download() {
  const doc = JSON.parse(props.source.text)
  for (const f of plan.value.furniture) {
    const n = doc.nodes[f.id]
    n.x += f.dx || 0
    n.y += f.dy || 0
  }
  const a = document.createElement('a')
  a.download = '智居-调整后.opencalque'
  a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
</script>
<template>
  <section class="external">
    <div class="external-top">
      <button @click="$emit('back')"><ArrowLeft />方案库</button>
      <strong>{{ plan.name }}</strong>
      <button title="撤销移动" :disabled="!stack.length" @click="undo"><Undo2 />撤销</button>
      <button class="primary" @click="download"><Download />导出图纸</button>
    </div>
    <div class="external-grid">
      <div class="paper">
        <svg :viewBox="viewBox" @click="pick" aria-label="导入户型图">
          <rect :width="plan.width" :height="plan.height" fill="#fbf7ef" />
          <polygon v-for="wall in plan.walls" :points="wall.join(' ')" fill="#364155" />
          <polygon v-for="d in plan.doors" :points="d.parts.join(' ')" fill="#b3e5db" />
          <g v-for="f in plan.furniture" :key="f.id">
            <polygon
              v-for="poly in f.parts"
              :points="poly.join(' ')"
              :fill="selected === f.id ? '#b9cef4' : f.fixed ? '#c6d0db' : '#fff'"
              :stroke="selected === f.id ? '#285fde' : '#748094'"
              :stroke-width="font * 0.1"
            />
            <text
              :x="center(f)[0]"
              :y="center(f)[1]"
              :font-size="font * 0.84"
              fill="#4c526b"
              text-anchor="middle"
            >
              {{ f.name.slice(0, 6) }}
            </text>
          </g>
          <text
            v-for="room in plan.rooms"
            :x="room.x"
            :y="room.y - font * 1.45"
            :font-size="font"
            text-anchor="middle"
            fill="#5d5a55"
          >
            {{ room.name }}
          </text>
          <polyline
            v-if="route.points"
            :points="route.points.join(' ')"
            fill="none"
            stroke="#285fde"
            :stroke-width="font * 0.42"
            stroke-linejoin="round"
          />
          <template v-for="(pt, i) in [from, to]">
            <g v-if="pt" :transform="'translate(' + pt.join(' ') + ')'">
              <circle :r="font" :fill="i ? '#008575' : '#285fde'" />
              <text fill="white" text-anchor="middle" :font-size="font" dy=".35em">
                {{ i ? '终' : '起' }}
              </text>
            </g>
          </template>
        </svg>
        <p>
          {{
            mode === 'move'
              ? '点击图纸指定家具中心'
              : mode === 'from'
                ? '点击图纸选择起点'
                : '点击图纸选择终点'
          }}
          · 浅绿为门洞
        </p>
      </div>
      <div class="controls">
        <h3>户型通行分析</h3>
        <p>
          {{ plan.width / 1000 }} × {{ plan.height / 1000 }} m · {{ plan.rooms.length }} 个房间标注 ·
          {{ plan.doors.length }} 个门洞
        </p>
        <p v-if="plan.doors.length">门洞宽度 · {{ plan.doors.map((d) => d.width).join(' / ') }} mm</p>
        <div class="scenes">
          <button
            v-for="(label, k) in { from: '选起点', to: '选终点' }"
            :aria-pressed="mode === k"
            @click="aim(k)"
          >
            {{ label }}
          </button>
        </div>
        <div class="profiles">
          <button v-for="r in routes" @click="width = r.width" :aria-pressed="r.width === width">
            <b>{{ r.width / 10 }} cm</b> {{ r.reason || r.meters + ' m' }}
          </button>
        </div>
        <h4>移动家具</h4>
        <select aria-label="导入户型家具" :value="selected" @change="select($event.target.value)">
          <option value="">选择一件家具</option>
          <option v-for="(f, i) in plan.furniture" :disabled="f.fixed" :value="f.id">
            {{ i + 1 }} · {{ f.name }}{{ f.fixed ? '（固定）' : '' }}
          </option>
        </select>
        <p role="alert" v-if="error">{{ error }}</p>
        <p v-if="plan.approx.length">有 {{ plan.approx.length }} 个图元按标称尺寸外框估算。</p>
        <p v-if="plan.ignored.length" role="alert">
          未计入 {{ plan.ignored.length }} 个未知图元 ·
          {{ [...new Set(plan.ignored)].join('、') }}。请核对遗漏的障碍物。
        </p>
        <p>
          按门洞全开、家具轮廓和 25 mm 网格估算。暂不计算门扇、生活评分与 AI
          推荐。此处独立试摆，关闭前请导出保留修改。
        </p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.external-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.external-top strong {
  margin-right: auto;
  overflow-wrap: anywhere;
}
.external-top button {
  font-size: 13px;
  padding: 7px;
}
.external-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 254px;
  gap: 18px;
}
.paper {
  background: #f3f5f9;
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.paper svg {
  width: 100%;
  max-height: 63vh;
  cursor: crosshair;
}
p {
  font-size: 12px;
  color: #606783;
  line-height: 1.65;
}
h3,
h4 {
  margin: 8px 0;
}
select {
  border: 1px solid var(--line);
  background: white;
  padding: 8px;
  border-radius: 7px;
  width: 100%;
}
.profiles {
  margin: 14px 0;
  display: grid;
  gap: 6px;
}
.profiles button {
  justify-content: space-between;
  font-size: 13px;
  background: #f5f6fb;
  text-align: right;
}
.profiles [aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
}
[role='alert'] {
  color: #ae4629;
}
@media (max-width: 720px) {
  .external-grid {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .external-top strong {
    width: 100%;
    order: -1;
  }
  .paper svg {
    max-height: 36vh;
  }
}
</style>
