<script setup>
import { computed } from 'vue'
const props = defineProps(['run', 'row'])
const summary = computed(() => props.run?.day)
const current = computed(() => props.row?.day)
const delta = computed(() => Math.round((current.value.seconds - summary.value.original.seconds) * 10) / 10)
</script>
<template>
  <details v-if="summary && current" class="day-ranking">
    <summary>
      <strong>已按全天作息排序</strong>
      <span>受阻 {{ summary.original.blocked }} → {{ current.blocked }} 次</span>
      <span :class="{ more: delta > 0 }"
        >等待{{ delta === 0 ? '不变' : (delta > 0 ? '增加 ' : '减少 ') + Math.abs(delta) + ' 秒' }}</span
      >
    </summary>
    <p>
      按生成时的作息、{{ summary.width / 10 }} cm 通行宽度和 {{ summary.speed }} m/s 步速复测
      {{ summary.checked }} 套，排除 {{ summary.rejected }} 套新增受阻的方案。
    </p>
    <p>先比全天受阻次数，再比总等待时间，相同时沿用布局排序。等待包含洗漱排队和途中避让。</p>
    <p>原图 {{ summary.original.seconds }} 秒 · 当前候选 {{ current.seconds }} 秒</p>
  </details>
</template>
<style scoped>
.day-ranking {
  font-size: 12px;
  color: var(--muted);
  margin: 8px 0 12px;
  line-height: 1.65;
}
.day-ranking summary {
  cursor: pointer;
  display: flex;
  gap: 4px 12px;
  flex-wrap: wrap;
  align-items: center;
}
.day-ranking strong {
  color: var(--ink);
  font-size: 13px;
}
.day-ranking summary::after {
  content: '⌄';
  color: var(--muted);
}
.day-ranking[open] summary::after {
  transform: rotate(180deg);
}
.day-ranking p {
  margin: 5px 0;
}
.more {
  color: #a64a1d;
}
</style>
