<script setup>
import { computed } from 'vue'
import { ArrowRight, ChevronRight, Settings2, MessageSquare, Route, Check } from '@lucide/vue'
import { scenarios } from '../../shared/simulation/simulation.js'
const props = defineProps(['result', 'focus', 'routine', 'busy', 'blank', 'summary'])
const emit = defineEmits(['settings', 'details', 'focus', 'update', 'family', 'chat', 'optimize'])
const selected = computed(() => props.result.routes[props.focus])
function choose(row) {
  if (row.width != null) emit('update', { width: row.width })
  else if (row.route != null) emit('focus', row.route === props.focus ? -1 : row.route)
}
</script>
<template>
  <div class="life">
    <div class="topline">
      <strong>{{ scenarios[result.scene].name }}</strong>
      <button @click="emit('settings')"><Settings2 />模拟设置</button>
    </div>
    <section :key="result.view" class="insight">
      <h2>{{ summary.title }}</h2>
      <p>{{ summary.text }}</p>
      <div v-if="summary.rows?.length" class="shortlist">
        <div class="caption">
          {{ summary.label }}
          <button v-if="selected" @click="emit('focus', -1)">显示全部</button>
        </div>
        <component
          v-for="(row, i) in summary.rows"
          :key="i"
          :is="row.route != null || row.width != null ? 'button' : 'div'"
          class="line"
          :aria-pressed="
            row.route != null
              ? focus === row.route
              : row.width != null
                ? row.width === result.width
                : undefined
          "
          @click="choose(row)"
        >
          <i v-if="row.color" :style="{ background: row.color }"></i>
          <span>{{ row.name }}</span>
          <small>{{ row.value }}</small>
          <Check v-if="row.width === result.width || row.route === focus" />
        </component>
        <p v-if="selected" class="selection">
          {{ selected.name }} · {{ selected.reason || selected.meters + ' 米' }}
        </p>
      </div>
      <button class="more" @click="emit('details')">查看分析明细<ChevronRight /></button>
    </section>
    <button class="day" @click="emit('family')">
      <span
        ><strong>家庭的一天 <ArrowRight /></strong>
        <small>{{
          routine ? routine.people.length + ' 人的作息将参与方案排序' : '按家人的作息，模拟 24 小时'
        }}</small></span
      >
      <svg viewBox="0 0 102 66" aria-hidden="true" fill="none">
        <path d="M6 55a45 45 0 0 1 90 0" stroke="#88a8d8" stroke-dasharray="2 4" />
        <circle cx="69" cy="14" r="8" fill="#efac55" />
        <path
          d="M14 55V39l17-13 17 13v16M40 33l15-10 19 14v18M31 26v29m24-32v32M2 55H100M20 60h59M35 65h22"
          stroke="currentColor"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    <div class="actions-life">
      <button @click="emit('chat')"><MessageSquare />布局助手</button>
      <button
        class="primary"
        v-if="!blank && result.routes.length"
        :disabled="busy"
        @click="emit('optimize')"
      >
        <Route />{{ selected ? (result.floor ? '改善这段路' : '优先考虑这段路') : (result.floor ? '改善通行' : 'AI 改善通行') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.life {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  padding-top: 18px;
}
.topline,
.caption,
.line,
.day,
.actions-life,
.day strong {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.topline button,
.caption button {
  font-size: 13px;
  color: var(--muted);
  margin-right: -8px;
  padding: 7px 8px;
}
.topline strong {
  font-size: 14px;
  font-weight: 550;
}
.insight {
  margin: 26px 0 24px;
}
h2 {
  font-size: 23px;
  line-height: 1.4;
  letter-spacing: -0.5px;
  overflow-wrap: anywhere;
  margin: 0 0 7px;
}
p {
  font-size: 13px;
  color: var(--muted);
  margin: 0;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.shortlist {
  margin-top: 25px;
  border-top: 1px solid var(--line);
  padding-top: 11px;
}
.caption {
  font-size: 12px;
  color: var(--muted);
  height: 32px;
}
.line {
  width: calc(100% + 16px);
  margin: 0 -8px;
  padding: 10px 8px;
  gap: 10px;
  text-align: left;
  font-size: 14px;
}
.line span {
  flex: 1;
  overflow-wrap: anywhere;
}
.line i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.line small {
  color: var(--muted);
  font-size: 13px;
}
.line[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
}
.selection {
  margin-top: 6px;
}
.more {
  margin: 9px 0 0 -8px;
  padding: 7px 8px;
  font-size: 13px;
  gap: 3px;
}
.more,
.caption button {
  color: var(--accent);
}
.day {
  background: #f3f6fc;
  text-align: left;
  padding: 17px 16px;
  gap: 4px;
  border-radius: 13px;
  flex: none;
}
.day:hover:not(:disabled) {
  background: #ebf1fc;
}
.day strong {
  justify-content: flex-start;
  gap: 7px;
  font-size: 16px;
}
.day small {
  display: block;
  color: #586880;
  font-size: 12px;
  margin-top: 5px;
}
.day svg:not(.lucide) {
  width: 29%;
  max-width: 106px;
  height: auto;
  color: #5075b0;
  stroke-width: 1.5;
  flex-shrink: 0;
}
.actions-life {
  margin-top: auto;
  padding-top: 26px;
  gap: 10px;
}
.actions-life button {
  flex: 1;
  font-size: 14px;
  min-height: 44px;
  padding: 8px;
}
.actions-life button:first-child {
  border: 1px solid var(--line);
}
@media (prefers-reduced-motion: no-preference) {
  .insight {
    animation: appear 0.2s ease-out;
  }
  .day .lucide {
    transition: transform 0.2s;
  }
  .day:hover .lucide {
    transform: translateX(3px);
  }
}
@media (max-height: 720px) {
  .insight {
    margin: 14px 0;
  }
  .shortlist {
    margin-top: 15px;
  }
  .day {
    padding: 12px;
  }
  .actions-life {
    padding-top: 16px;
  }
}
</style>
