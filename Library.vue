<script setup>
import { ref, computed, onMounted } from 'vue'
import { X, Trash2, BookmarkPlus, ArrowRight } from '@lucide/vue'
import { modes, scenarios, simulate, traffic, HEAT_LIMIT } from './simulation'
import { offset, objects } from './layout'
import FlowLayer from './FlowLayer.vue'
const props = defineProps(['items', 'preview', 'settings', 'busy', 'error'])
const emit = defineEmits(['close', 'apply', 'discard'])
const key = 'zhijv.plans.v1'
const plans = ref([]),
  notice = ref(''),
  name = ref(''),
  removeId = ref(''),
  paths = ref(),
  dialog = ref()
const left = ref('now'),
  right = ref(props.preview ? 'preview' : '')
const choices = computed(() => [
  { id: 'now', name: '当前图纸', items: props.items },
  ...(props.preview ? [{ id: 'preview', name: 'AI 试摆', items: props.preview.items }] : []),
  ...plans.value,
])
const chosen = (id) => choices.value.find((p) => p.id === id)
const view = ref(props.settings.view)
const current = computed(() => chosen(left.value)),
  other = computed(() => chosen(right.value))
const a = computed(() => simulate(current.value.items, props.settings))
const b = computed(() => other.value && simulate(other.value.items, props.settings))
const columns = computed(() =>
  [current.value, other.value].filter(Boolean).map((p, i) => {
    const result = i ? b.value : a.value
    return {
      p,
      result: { ...result, view: view.value, heatMode: 'absolute' },
      heat: Math.round(traffic(result).max * 10) / 10,
    }
  }),
)
const delta = (n) => (n > 0 ? '+' + n : String(n))
const diff = computed(() => {
  if (!other.value) return []
  const changes = []
  for (const item of other.value.items) {
    const before = current.value.items.find((o) => o.id === item.id)
    const label = objects[item.key][0]
    if (!before) changes.push('新增' + label)
    else {
      const dx = item.x - before.x,
        dy = item.y - before.y,
        rot = ((item.angle - before.angle + 540) % 360) - 180
      if (dx || dy || rot)
        changes.push(
          label +
            [
              dx ? (dx > 0 ? '右移' : '左移') + Math.abs(dx) + ' mm' : '',
              dy ? (dy > 0 ? '下移' : '上移') + Math.abs(dy) + ' mm' : '',
              rot ? '旋转 ' + rot + '°' : '',
            ]
              .filter(Boolean)
              .join('、'),
        )
    }
  }
  for (const o of current.value.items)
    if (!other.value.items.some((i) => i.id === o.id)) changes.push('移除' + objects[o.key][0])
  return changes
})
onMounted(async () => {
  dialog.value.showModal()
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]')
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (p) =>
          p &&
          Array.isArray(p.items) &&
          p.items.every(
            (i) => i && Object.hasOwn(objects, i.key) && [i.x, i.y, i.angle].every(Number.isInteger),
          ),
      )
    )
      throw Error()
    plans.value = rows
    right.value = props.preview ? 'preview' : rows[0]?.id || ''
  } catch {
    notice.value = '无法读取本机方案，请检查浏览器存储。'
  }
  paths.value = await (await fetch('/plan.json')).json()
})
function store(rows) {
  try {
    localStorage.setItem(key, JSON.stringify(rows))
    plans.value = rows
    return true
  } catch {
    notice.value = '无法保存，请检查浏览器的本地存储权限或可用空间。'
    return false
  }
}
function save(candidate) {
  const title = name.value.trim() || (candidate ? '试摆' : '布局') + '方案 ' + (plans.value.length + 1)
  if (plans.value.some((p) => p.name === title)) {
    notice.value = '已有同名方案，请换个名字。'
    return
  }
  const id = crypto.randomUUID()
  const row = { id, name: title, items: candidate ? props.preview.items : props.items }
  if (!store([row, ...plans.value])) return
  if (!right.value || candidate) right.value = id
  name.value = ''
  notice.value = '已保存「' + title + '」'
}
function remove(id) {
  if (removeId.value !== id) {
    removeId.value = id
    return
  }
  if (!store(plans.value.filter((p) => p.id !== id))) return
  if (left.value === id) left.value = 'now'
  if (right.value === id) right.value = choices.value.find((p) => p.id !== left.value)?.id || ''
  removeId.value = ''
  notice.value = '方案已删除'
}
function pick(side, id) {
  if (side === 'left') {
    if (id === right.value) right.value = left.value
    left.value = id
  } else {
    if (id === left.value) left.value = right.value
    right.value = id
  }
}
</script>
<template>
  <dialog ref="dialog" class="library" aria-label="方案库" @cancel.prevent="emit('close')">
    <div class="library-top">
      <h3>方案库</h3>
      <span>保存在此浏览器 · {{ plans.length }} 份</span
      ><button title="关闭方案库" @click="emit('close')"><X /></button>
    </div>
    <div class="library-form">
      <input v-model="name" maxlength="32" placeholder="方案名称" aria-label="方案名称" />
      <button @click="save(false)"><BookmarkPlus />保存当前</button>
      <button v-if="preview" @click="save(true)">保存试摆</button>
      <button v-if="preview" @click="emit('discard')">放弃试摆</button>
    </div>
    <p role="status" v-if="error || notice">{{ error || notice }}</p>
    <div class="library-meta">
      {{ scenarios[settings.scene].name }} · {{ settings.width / 10 }} cm · 同一组模拟设置
      <select aria-label="对比视图" v-model="view">
        <option v-for="(title, k) in modes" :value="k">{{ title }}</option>
      </select>
    </div>
    <div v-if="other" class="delta">
      <b>右侧相对左侧</b>
      <span>评分 {{ delta(b.quality.score - a.quality.score) }}</span
      ><span>可达行程 {{ delta(b.tripsOk - a.tripsOk) }} 次</span>
      <span>使用受限 {{ delta(b.quality.warnings - a.quality.warnings) }} 处</span>
      <div>{{ diff.join('，') || '两份布局相同' }}</div>
    </div>
    <div class="plan-columns">
      <article v-for="({ p, result: r, heat }, i) in columns" :key="p.id">
        <div class="library-form">
          <select
            :aria-label="i ? '右侧方案' : '左侧方案'"
            :value="p.id"
            @change="pick(i ? 'right' : 'left', $event.target.value)"
          >
            <option v-for="option in choices" :value="option.id">{{ option.name }}</option>
          </select>
          <button v-if="plans.some((row) => row.id === p.id)" title="删除方案" @click="remove(p.id)">
            <Trash2 />{{ removeId === p.id ? '确认删除' : '' }}
          </button>
          <strong>{{ r.quality.score }} 分</strong>
        </div>
        <svg v-if="paths" viewBox="-200 -200 12400 9400" class="thumb">
          <rect width="12000" height="9000" fill="#f8f4ed" />
          <g v-html="paths.open" />
          <g
            v-for="item in p.items.filter((v) => !v.fixed)"
            :key="item.id"
            :transform="
              'translate(' +
              item.x +
              ' ' +
              item.y +
              ') rotate(' +
              item.angle +
              ') translate(' +
              offset(item.key, 0)
                .map((v) => -v)
                .join(' ') +
              ')'
            "
            v-html="paths[item.key]"
          />
          <FlowLayer :result="r" :focus="-1" :motion="false" />
        </svg>
        <div class="metric">
          <span>可达路线 {{ r.passed }} / {{ r.routes.length }}</span
          ><span>可达行程 {{ r.tripsOk }} / {{ r.total }}</span
          ><span>{{ r.meters }} m</span>
        </div>
        <div class="metric">
          <span v-for="profile in r.profiles"
            >{{ profile.width / 10 }} cm · {{ profile.passed }} / {{ profile.routes.length }}</span
          >
        </div>
        <div class="metric">
          <span>热度峰值 {{ heat }} 次</span><span>使用受限 {{ r.quality.warnings }} 处</span
          ><span>冲突 {{ r.issues.length }} 处</span>
        </div>
        <details class="notes">
          <summary>评分和路线详情</summary>
          <div v-for="f in r.quality.factors">{{ f.label }} · {{ f.points }} / {{ f.max }}</div>
          <div v-for="route in r.routes">
            {{ route.name }} · {{ route.reason || route.meters + ' m' }}
            {{ route.gap ? ' · ' + route.gap.pair.join(' / ') + ' ' + route.gap.mm + ' mm' : '' }}
          </div>
          <div v-for="z in r.zones.filter((z) => z.hits.length)">
            {{ z.room }} · {{ z.name }}{{ z.label }}受{{ z.hits.join('、') }}影响
          </div>
          <div v-for="issue in r.issues">{{ issue }}</div>
        </details>
        <button class="primary" v-if="p.id !== 'now'" :disabled="busy" @click="emit('apply', p.items)">
          应用此方案 <ArrowRight />
        </button>
      </article>
    </div>
    <p>
      {{ other ? '累计步行仅统计可达行程。' : '保存布局或在聊天中开启「仅预检」试摆，即可并排对比。'
      }}{{ view === 'heat' ? '两侧使用固定 0–' + HEAT_LIMIT + ' 次色阶。' : '' }}应用后可撤销。
    </p>
  </dialog>
</template>
<style scoped>
.library {
  width: min(960px, 96vw);
  border: 0;
  color: var(--ink);
  padding: 22px 26px;
  border-radius: 18px;
  max-height: 94dvh;
  scrollbar-width: thin;
}
.library::backdrop {
  background: #17133270;
}
.library-top,
.library-meta,
.library-form,
.metric,
.delta {
  display: flex;
  align-items: center;
  gap: 10px;
}
.library-top h3 {
  margin: 0;
  font-size: 19px;
}
.library-top button,
.library-meta select,
.library-form strong {
  margin-left: auto;
}
.library-top span,
.library-meta,
p {
  color: var(--muted);
  font-size: 12px;
}
.library-form,
.library-meta {
  margin: 12px 0;
  flex-wrap: wrap;
}
.library-form button {
  font-size: 13px;
  background: #f1f0ff;
  color: var(--purple);
}
.library-form strong {
  font-size: 19px;
  color: var(--purple);
}
input,
select {
  color: var(--ink);
  background: white;
  padding: 8px;
  border: 1px solid #dcdde8;
  border-radius: 7px;
  font: inherit;
  min-width: 0;
  max-width: 60%;
}
.library-form select {
  flex: 1;
  font-weight: 600;
}
.delta {
  background: #f3f2ff;
  padding: 10px 14px;
  color: #463bad;
  border-radius: 9px;
  font-size: 13px;
  flex-wrap: wrap;
  gap: 5px 18px;
}
.delta div {
  width: 100%;
  color: #515675;
}
.plan-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
  gap: 18px;
  justify-items: center;
}
article {
  width: 100%;
  max-width: 470px;
  min-width: 0;
}
.thumb {
  display: block;
  width: 100%;
  max-height: 34vh;
  background: #f7f8fb;
  border-radius: 10px;
}
.metric {
  justify-content: space-between;
  padding: 7px 2px;
  font-size: 12px;
  border-bottom: 1px solid var(--line);
}
article .primary {
  width: 100%;
  padding: 8px;
}
p {
  margin: 10px 0 0;
}
@media (max-width: 600px) {
  .library {
    padding: 13px;
  }
  .library-form {
    gap: 5px;
  }
  .library-form button {
    padding: 7px;
  }
  .library-form input {
    width: 100%;
    max-width: 100%;
  }
  .metric {
    gap: 2px;
    font-size: 11px;
  }
}
</style>
