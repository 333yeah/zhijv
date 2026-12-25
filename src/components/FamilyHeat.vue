<script setup>
import { computed } from 'vue'
import { periods, inPeriod } from '../simulation/familyHeat.js'
const props = defineProps(['data', 'stats', 'imported'])
const period = defineModel()
const highest = computed(() => Math.max(1, ...props.data.hours))
const stamp = (n) => String(n).padStart(2, '0') + ':00'
const label = (h, n) => stamp(h) + ' – ' + stamp(h + 1) + ' · ' + n + ' 段行程'
</script>
<template>
  <div class="thermal">
    <nav aria-label="热力图时段">
      <button
        v-for="p in periods"
        :key="p.label"
        :aria-pressed="period.label === p.label"
        @click="period = p"
      >
        {{ p.label }}
      </button>
    </nav>
    <div class="caption">
      <strong>{{ stamp(period.start) }} – {{ stamp(period.end) }}</strong
      ><span>{{ stats.count }} 段行程</span>
    </div>
    <div class="histogram">
      <button
        v-for="(n, h) in data.hours"
        :key="h"
        :title="label(h, n)"
        :aria-label="label(h, n)"
        :aria-pressed="!period.label && period.start === h"
        :class="{ included: inPeriod(h, period) }"
        @click="period = { start: h, end: h + 1 }"
      >
        <i :style="{ height: n ? 10 + (90 * n) / highest + '%' : '2px' }" />
      </button>
    </div>
    <div class="ticks">
      <span v-for="n in ['00', '06', '12', '18', '24']">{{ n }}</span>
    </div>
    <p>点柱形图查看单个小时，行程按实际出发时间归类。</p>
    <template v-if="stats.count">
      <div class="caption">
        <strong>最热位置 · {{ stats.hotspot }}</strong
        ><span>约 {{ +stats.max.toFixed(1) }} 次</span>
      </div>
      <div class="scale"><span>少</span><i /><span>多</span></div>
      <p>
        全天共用色标，红色约 {{ +data.limit.toFixed(1) }} 次。无色处没有通行记录。指向图纸可查看局部热度。
      </p>
      <div class="caption"><strong>区域通行排行</strong><span>行程数</span></div>
      <div class="rank" v-for="r in stats.ranking" :key="r.name">
        <span>{{ r.name }}</span>
        <div><i :style="{ width: (100 * r.count) / stats.ranking[0].count + '%' }" /></div>
        <b>{{ r.count }}</b>
      </div>
      <p>
        每段行程经过同一区域只计一次，停留和排队不增加热度。{{ imported ? '房间范围按标注和墙线估算。' : '' }}
      </p>
    </template>
    <p v-else class="empty">这段时间没有完成的室内行程。可切换时段或查看下方受阻记录。</p>
  </div>
</template>
<style scoped>
.thermal {
  padding-bottom: 4px;
  border-bottom: 1px solid var(--line);
}
nav,
.caption,
.scale,
.ticks {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
nav {
  gap: 3px;
}
nav button {
  flex: 1;
  padding: 7px 0;
  color: var(--muted);
  font-size: 13px;
}
nav [aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
  font-weight: 600;
}
.caption {
  margin: 18px 0 10px;
  gap: 10px;
}
.caption span,
.ticks,
p,
.scale {
  font-size: 12px;
  color: var(--muted);
}
.caption span {
  white-space: nowrap;
}
.histogram {
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  height: 56px;
}
.histogram button {
  padding: 0 1px;
  min-width: 0;
  align-items: flex-end;
  border-radius: 4px;
}
.histogram i,
.rank i {
  background: #dce2eb;
  border-radius: 3px;
  display: block;
  width: 100%;
}
.included i {
  background: #759cf4;
}
.histogram button:hover i,
.histogram button[aria-pressed='true'] i {
  background: var(--accent);
}
.ticks {
  margin-top: 4px;
  font-size: 11px;
}
p {
  margin: 6px 0 10px;
  line-height: 1.6;
}
.scale {
  gap: 10px;
}
.scale i {
  height: 8px;
  border-radius: 5px;
  flex: 1;
  background: linear-gradient(90deg, #2759e9, #0cbeee, #14c990, #f4e63c, #ff7f16, #d7183e);
}
.rank {
  display: grid;
  grid-template-columns: 24% 1fr 26px;
  gap: 10px;
  align-items: center;
  padding: 4px 0;
}
.rank span {
  overflow-wrap: anywhere;
}
.rank div,
.rank i {
  height: 6px;
  background: var(--surface);
  border-radius: 4px;
}
.rank i {
  background: #658ce0;
}
.rank b {
  text-align: right;
  font-weight: 500;
}
.empty {
  padding: 18px 0;
}
</style>
