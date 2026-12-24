<script setup>
import { computed } from 'vue'
import { CheckCircle2, CircleAlert, CircleHelp } from '@lucide/vue'
const props = defineProps(['result'])
const passed = computed(() => props.result?.checks.filter((c) => c.status === 'pass').length)
const labels = { pass: '已满足', fail: '未满足', unknown: '无法验证' }
const icons = { pass: CheckCircle2, fail: CircleAlert, unknown: CircleHelp }
</script>
<template>
  <details v-if="result?.checks.length" class="verification" :open="!result.passed">
    <summary>
      需求核验 · {{ passed }}/{{ result.checks.length }} 项满足
      <span v-if="passed < result.checks.length">{{ result.passed ? '有偏好待确认' : '未通过' }}</span>
    </summary>
    <p v-for="(c, i) in result.checks" :key="i" :class="c.status">
      <component :is="icons[c.status]" :size="15" />
      <b>{{ c.soft ? '偏好 · ' : '' }}{{ labels[c.status] }}</b>
      <span
        >{{ c.quote }}<small v-if="c.detail">{{ c.detail }}</small></span
      >
    </p>
  </details>
</template>
<style scoped>
.verification {
  font-size: 13px;
  line-height: 1.55;
  margin: 8px 0;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
summary::after {
  content: '展开';
  margin-left: auto;
  font-weight: 400;
  font-size: 12px;
}
details[open] > summary::after {
  content: '收起';
}
summary span,
.fail {
  color: #ac3912;
}
p {
  margin: 6px 0;
  display: flex;
  gap: 5px;
  align-items: start;
}
p svg {
  flex: none;
  margin-top: 2px;
}
p b {
  flex: none;
  font-weight: 500;
}
p span {
  color: var(--ink);
}
small {
  display: block;
  font-size: 12px;
  color: #5c697c;
}
.pass {
  color: #16715a;
}
.unknown {
  color: #956217;
}
</style>
