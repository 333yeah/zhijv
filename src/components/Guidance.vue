<script setup>
import { computed } from 'vue'
import { BookOpen, ArrowUpRight } from '@lucide/vue'
import { goals, publicLink } from '../../shared/planning/guidance.js'
import { scenarios } from '../../shared/simulation/simulation.js'

const props = defineProps([
  'info',
  'before',
  'after',
  'facts',
  'changes',
])
const link = computed(() => publicLink(props.info.source?.url))
const route = (r) => r?.routes[props.info.focus]
const status = (t) => (t.reason ? '受阻' : t.meters + ' m')
const remaining = computed(() => props.after?.routes.filter((t) => t.reason).map((t) => t.name) || [])
const mode = { live: '联网检索', cache: '本地缓存', stale: '联网失败，使用旧缓存' }
const quote = computed(() =>
  props.info.source?.quote
    ?.split('###')
    .at(-1)
    .trim()
    .replace(/\\mathrm|[\\{}]/g, ''),
)
</script>
<template>
  <section class="guide" v-if="goals[info.key]">
    <div class="headline">
      <strong>{{ goals[info.key].title }}</strong>
      <span>{{ scenarios[info.scene]?.name }} · {{ info.width / 10 }} cm 模拟</span>
      <b v-if="route(before) && route(after)"
        >{{ route(before).name }}　{{ status(route(before)) }} → {{ status(route(after)) }}</b
      >
      <b v-else-if="route(before)">重点检查 {{ route(before).name }} · {{ status(route(before)) }}</b>
      <b v-else-if="info.route">重点检查 {{ info.route }}</b>
    </div>
    <div v-if="changes?.length">
      {{ changes.join('，') }}<template v-if="facts?.length"> · {{ facts[0] }}</template>
    </div>
    <div v-if="remaining.length" class="warn">仍受阻　{{ remaining.join('、') }}</div>
    <div v-if="info.key === 'wheelchair'" class="caution">
      仅模拟直径 {{ info.width / 10 }} cm 的圆形通行范围，未验证轮椅转弯、坡度和门槛。
    </div>
    <template v-if="link">
      <div v-if="info.offline" class="caution">
        模型暂不可用，已按通行频次进行本地复测。缓存资料仅供查阅。
      </div>
      <div v-else class="tip">{{ info.tip }}</div>
      <details>
        <summary>
          <BookOpen :size="14" /> 查看参考原文 <span>{{ mode[info.mode] }}</span>
        </summary>
        <blockquote>{{ quote }}</blockquote>
        <a :href="link" target="_blank" rel="noopener noreferrer"
          >{{ info.source.title }} <ArrowUpRight :size="14"
        /></a>
        <div v-if="info.target">候选优先考虑餐厨参考净宽达到 {{ info.target }} mm 的摆法。</div>
        <div class="caution">
          检索于 {{ new Date(info.time).toLocaleDateString('zh-CN') }} ·
          资料仅供参考，适用范围请核对原文。模拟结果不能证明符合规范。
        </div>
      </details>
    </template>
    <div class="caution" v-else>未取得可靠的网页依据，本次仅按户型做本地模拟。</div>
  </section>
</template>
<style scoped>
.guide {
  font-size: 13px;
  line-height: 1.65;
  display: grid;
  gap: 4px;
  color: #3c4a5c;
  border-left: 3px solid var(--accent);
  padding: 3px 0 3px 14px;
  margin: 8px 0 12px;
  overflow-wrap: anywhere;
}
.headline,
summary {
  display: flex;
  align-items: center;
  gap: 5px 12px;
  flex-wrap: wrap;
}
.headline strong {
  font-size: 14px;
  color: var(--ink);
}
.headline span,
summary span,
.caution {
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
}
b {
  color: #1f4ab2;
  font-variant-numeric: tabular-nums;
}
.warn {
  color: #a64a1d;
}
summary,
a {
  color: var(--accent);
  cursor: pointer;
  text-decoration: none;
  font-size: 12px;
}
summary {
  gap: 6px;
  width: fit-content;
}
summary::-webkit-details-marker {
  display: none;
}
a:hover {
  text-decoration: underline;
}
blockquote {
  margin: 6px 0 4px;
  padding: 8px 12px;
  background: var(--surface);
  border-radius: 6px;
}
</style>
