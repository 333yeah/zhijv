<script setup>
import { computed, ref } from 'vue'
import { ArrowUp } from '@lucide/vue'
import ChoiceMenu from './ChoiceMenu.vue'
import PreferenceTags from './PreferenceTags.vue'
import { preferences, priorities, learn } from '../../shared/planning/preferences.js'
import { ordered } from '../../shared/planning/decision.js'
const props = defineProps({ rows: Array, current: Number, prefs: Object, sample: Boolean })
const emit = defineEmits(['pick', 'change'])
const text = ref(''),
  message = ref('')
const sorted = computed(() => ordered(props.rows, props.prefs))
const selected = computed(() => props.rows[props.current])
const hasWindow = computed(() => props.prefs.window && sorted.value.some((r) => r.metrics.window != null))
const adding = computed(() => sorted.value.some((r) => r.metrics.added))
const walk = computed(() => sorted.value.every((r) => r.metrics.routes === r.metrics.total))
const columns = computed(() => [
  [
    walk.value ? '累计步行' : '各档通行',
    (r) => (walk.value ? r.stats.meters + ' m' : r.metrics.routes + '/' + r.metrics.total),
  ],
  ['客厅空地', (r) => (r.metrics.square == null ? '—' : r.metrics.square.toFixed(1) + ' m')],
  hasWindow.value
    ? ['床距窗', (r) => (r.metrics.window == null ? '—' : Math.round(r.metrics.window / 10) + ' cm')]
    : adding.value
      ? ['新增', (r) => r.metrics.added + ' 件']
      : ['搬动', (r) => r.metrics.moved + ' 件'],
])
const reason = computed(() => {
  const a = selected.value
  if (!a) return '正在查看原图，选择一套方案预览。'
  const others = sorted.value.filter((r) => r !== a)
  const m = a.metrics
  const facts = []
  if (
    props.prefs.mode === 'effort' &&
    others.length &&
    others.every(
      (b) => b.metrics.added === m.added && b.metrics.moved === m.moved && b.metrics.travel === m.travel,
    )
  )
    facts.push('这些方案的添置和搬动量相同')
  if (a.day && others.some((b) => b.day.blocked !== a.day.blocked || b.day.seconds !== a.day.seconds))
    facts.push('全天受阻 ' + a.day.blocked + ' 次，等待 ' + a.day.seconds + ' 秒')
  if (props.prefs.window && m.window == null) facts.push('缺少床或窗位，未比较床距窗')
  if (props.prefs.mode === 'space' && m.square == null) facts.push('缺少客厅标注')
  if (props.prefs.reference && JSON.stringify(props.prefs.reference) === JSON.stringify(m.anchors))
    facts.push('保留了你喜欢的摆位')
  if (others.length) {
    const b = a === sorted.value[0] ? others[0] : sorted.value[0]
    const n = b.metrics
    const delta = []
    function diff(x, y, unit, label, up, down) {
      const v = +(x - y).toFixed(2)
      if (v) delta.push(label + (v > 0 ? up : down) + Math.abs(v) + unit)
    }
    if (hasWindow.value)
      diff(Math.round(m.window / 10), Math.round(n.window / 10), ' cm', '床离窗', '远 ', '近 ')
    diff(m.square, n.square, ' m', '客厅空地边长', '多 ', '少 ')
    if (walk.value) diff(a.stats.meters, b.stats.meters, ' m', '', '多走 ', '少走 ')
    else diff(m.routes, n.routes, ' 条', '各档合计', '多通 ', '少通 ')
    diff(m.moved, n.moved, ' 件', '', '多搬 ', '少搬 ')
    if (!m.added && m.moved === n.moved)
      diff(Math.round(m.travel / 10), Math.round(n.travel / 10), ' cm', '总搬动距离', '多 ', '少 ')
    if (delta.length) facts.push('相比 ' + letter(b) + '，' + delta.slice(0, 2).join('，'))
  }
  return (
    facts.join('。') || '各档通行合计 ' + m.routes + '/' + m.total + '，' + a.stats.warnings + ' 处使用受限'
  )
})
function letter(row) {
  return 'ABC'[row.order ?? props.rows.indexOf(row)]
}
function update(next) {
  message.value = ''
  emit('change', preferences(next))
}
function feedback() {
  try {
    const next = learn(props.prefs, text.value, sorted.value)
    if (JSON.stringify(next) === JSON.stringify(preferences(props.prefs))) {
      message.value = '偏好没有变化。可试试「客厅要宽敞」或「通行优先」。'
      return
    }
    update(next)
    if (next.people !== props.prefs.people || next.elder !== props.prefs.elder)
      message.value = '本轮只调整排序。家具位置未改变。'
    text.value = ''
  } catch (e) {
    message.value = e.message
  }
}
</script>
<template>
  <section class="decision" :class="{ wide: sample }" aria-label="方案取舍">
    <div class="decision-head">
      <strong>方案对比</strong>
      <ChoiceMenu
        label="推荐偏好"
        :options="priorities"
        :modelValue="prefs.mode || 'balanced'"
        @update:modelValue="update({ ...prefs, mode: $event })"
      />
    </div>
    <PreferenceTags :prefs="prefs" hideMode @change="update" />
    <div class="matrix">
      <div class="line labels">
        <span>方案</span><span v-for="[title] in columns" :key="title">{{ title }}</span>
      </div>
      <TransitionGroup name="rank">
        <button
          v-for="(row, i) in sorted"
          type="button"
          :key="letter(row)"
          class="line"
          :aria-pressed="selected === row"
          @click="emit('pick', rows.indexOf(row))"
        >
          <span
            ><b>{{ letter(row) }}</b
            ><small v-if="!i">推荐</small></span
          >
          <span v-for="[title, value] in columns" :key="title">{{ value(row) }}</span>
        </button>
      </TransitionGroup>
    </div>
    <div class="explain" aria-live="polite">{{ reason }}</div>
    <details class="sort-only">
      <summary>按偏好排序 · 仅比较现有方案</summary>
      <p>只改变推荐顺序，不移动家具。{{ sample ? '要继续改动，请先应用选中的方案。' : '要改变摆位，请选择「继续调整」。' }}</p>
    <form class="feedback" @submit.prevent="feedback">
      <input
        v-model="text"
        maxlength="200"
        aria-label="调整候选偏好"
        :placeholder="rows.length > 1 ? '说说偏好，如「喜欢第二套，通行优先」' : '记下偏好，如「通行优先」'"
      />
      <button aria-label="按偏好重新排序" title="按偏好重新排序" :disabled="!text.trim()"><ArrowUp /></button>
    </form>
    <div role="status" v-if="message">{{ message }}</div>
    </details>
    <details>
      <summary>如何比较</summary>
      只在本次候选中重排，点应用才会改图。有全天作息时先比较受阻和等待，再考虑专项通行目标与偏好。
      客厅空地为估算的最大空正方形边长，床距窗取最近的一对。少添少搬按新增件数、搬动件数和总位移比较，不含报价。
      {{ walk ? '累计步行按当前场景可达行程计算。' : '各档通行合计各宽度下可达的路线数。' }}
    </details>
  </section>
</template>
<style scoped>
.decision {
  font-size: 13px;
  color: var(--ink);
  margin: 6px 0 12px;
  font-variant-numeric: tabular-nums;
}
.decision-head,
.feedback {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.decision-head strong {
  font-size: 15px;
}
.decision-head :deep(.choice-toggle) {
  border: none;
  color: var(--accent);
  padding: 4px;
  min-height: 30px;
  font-size: 12px;
}
.line {
  display: grid;
  grid-template-columns: minmax(60px, 1fr) 1.22fr 1fr 0.9fr;
  gap: 2px;
  align-items: center;
  width: 100%;
  padding: 9px 8px;
  text-align: right;
  font-size: 12px;
  white-space: nowrap;
}
.line span:first-child {
  display: flex;
  align-items: center;
  gap: 5px;
}
.line b {
  font-size: 14px;
}
.line small {
  font-size: 11px;
  color: var(--accent);
}
.line.labels {
  padding-block: 6px;
  color: var(--muted);
  font-size: 11px;
}
.line[aria-pressed='true'],
.line[aria-pressed='true']:hover {
  color: #194cba;
  background: var(--tint);
  font-weight: 600;
}
.explain,
.decision details,
.decision [role='status'] {
  font-size: 12px;
  line-height: 1.65;
  color: var(--muted);
  margin: 8px 0;
}
.explain {
  color: #394961;
}
.feedback {
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 4px 5px 4px 10px;
}
.feedback:focus-within {
  border-color: var(--accent);
}
.feedback input {
  width: 0;
  flex: 1;
  min-width: 0;
  font: inherit;
  font-size: 12px;
  outline: none;
  border: 0;
  color: var(--ink);
  padding: 0;
}
.feedback button {
  padding: 5px;
  background: var(--ink);
  color: white;
  border-radius: 7px;
}
.feedback button:hover:not(:disabled) {
  background: var(--accent);
}
.sort-only { margin:8px 0 }
.sort-only p { font-size:12px; color:var(--muted) }
.decision summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--muted);
}
@media (min-width: 800px) {
  .wide {
    display: grid;
    grid-template-columns: 1.25fr 1fr;
    column-gap: 26px;
    align-items: center;
  }
  .wide .decision-head {
    grid-column: 1;
    grid-row: 1;
  }
  .wide .matrix {
    grid-column: 1;
    grid-row: 2/6;
  }
  .wide :deep(.pref-tags),
  .wide .explain,
  .wide .feedback,
  .wide details,
  .wide [role='status'] {
    grid-column: 2;
  }
  .wide .line {
    padding-block: 6px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .rank-move {
    transition: transform 0.24s ease;
  }
}
</style>
