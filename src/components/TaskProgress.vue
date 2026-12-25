<script setup>
import { computed } from 'vue'
import { Check, CircleAlert, LoaderCircle, ListChecks, RotateCcw } from '@lucide/vue'
import Verification from './Verification.vue'
const props = defineProps({ events: Array, busy: Boolean })
const plan = computed(() => props.events?.findLast((e) => e.phase === 'plan'))
const failed = computed(() => props.events?.filter((e) => e.phase === 'rollback') || [])
const rows = computed(() => {
  const current = plan.value
  if (!current) return []
  const entries = props.events.filter((e) => e.attempt === current.attempt)
  return current.activity.map((name, i) => {
    const done = entries.find((e) => e.phase === 'done' && e.index === i)
    const error = entries.find((e) => e.phase === 'rollback' && e.index === i)
    return { name: done?.step || name, done: !!done, error }
  })
})
const count = computed(() => rows.value.filter((r) => r.done).length)
const stopped = computed(() => rows.value.some((r) => r.error))
</script>
<template>
  <details v-if="plan" class="task-steps" :open="busy || stopped" aria-label="任务进度">
    <summary>
      <ListChecks :size="16" />{{ stopped ? '已回滚' : busy ? '执行计划' : '任务记录' }} · {{ count }}/{{
        rows.length
      }}
      步
      <small v-if="plan.attempt">已尝试修正 {{ plan.attempt }} 次</small>
    </summary>
    <ol>
      <li v-for="(row, i) in rows" :key="i" :class="{ complete: row.done, bad: row.error }">
        <CircleAlert v-if="row.error" /><Check v-else-if="row.done" />
        <LoaderCircle v-else-if="busy && !stopped && i === count" class="spin" /><span v-else>{{
          i + 1
        }}</span>
        {{ row.name }}
      </li>
    </ol>
    <div v-for="event in failed" :key="event.attempt" class="rollback">
      <RotateCcw :size="13" /> 第 {{ event.attempt + 1 }} 轮 · 第 {{ event.index + 1 }} 步未通过
      <Verification v-if="event.verification && !event.verification.passed" :result="event.verification" />
      <div v-else>{{ event.step }}</div>
    </div>
  </details>
</template>
<style scoped>
.task-steps {
  font-size: 13px;
  line-height: 1.55;
  color: var(--ink);
  margin: 10px 0;
  padding: 10px 12px;
  background: #f6f8fc;
  border-radius: 12px;
  overflow-wrap: anywhere;
}
.task-steps summary {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-weight: 600;
  color: #394b70;
}
summary:after {
  content: '展开';
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
}
details[open] > summary:after {
  content: '收起';
}
ol {
  padding: 0;
  margin: 9px 0 0;
  list-style: none;
}
li {
  display: flex;
  gap: 7px;
  align-items: center;
  color: #737e90;
  padding: 3px 0;
}
li svg,
li span {
  width: 15px;
  height: 15px;
  flex: none;
  text-align: center;
  font-size: 11px;
}
.complete {
  color: #245f53;
}
.bad,
.rollback {
  color: #995017;
}
.rollback {
  margin-top: 6px;
  padding: 6px 8px;
  background: #fff3df;
  border-radius: 7px;
  font-size: 12px;
}
</style>
