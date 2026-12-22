<script setup>
import { computed } from 'vue'
import { ArrowRight, CircleAlert, Footprints, Pause, Play, Settings2 } from '@lucide/vue'
import { scenarios, places, widths, traffic } from './simulation'
const props = defineProps(['result', 'focus', 'motion'])
const emit = defineEmits(['update', 'focus', 'motion', 'chat'])
const r = computed(() => props.result)
const heat = computed(() => traffic(r.value))
function frequency(i, input) {
  const frequencies = r.value.routes.map((route) => route.count)
  frequencies[i] = Math.max(1, Math.min(99, Math.round(input.valueAsNumber || 1)))
  input.value = frequencies[i]
  emit('update', { frequencies })
}
function endpoint(key, value) {
  const other = key === 'from' ? 'to' : 'from'
  emit('update', { [key]: value, ...(r.value[other] === value ? { [other]: r.value[key] } : {}) })
}
</script>
<template>
  <div class="sim-panel">
    <div class="sim-title"><Settings2 />生活场景</div>
    <div class="scenes">
      <button
        v-for="(s, k) in scenarios"
        :key="k"
        :aria-pressed="r.scene === k"
        @click="emit('update', { scene: k })"
      >
        {{ s.name }}
      </button>
    </div>
    <div v-if="r.scene === 'custom'" class="endpoints">
      <select aria-label="起点" :value="r.from" @change="endpoint('from', $event.target.value)">
        <option v-for="(label, k) in places" :key="k" :value="k">{{ label }}</option>
      </select>
      <ArrowRight />
      <select aria-label="终点" :value="r.to" @change="endpoint('to', $event.target.value)">
        <option v-for="(label, k) in places" :key="k" :value="k">{{ label }}</option>
      </select>
    </div>
    <div class="sim-title">通行宽度 <small>圆形占地直径</small></div>
    <div class="profile">
      <button
        v-for="w in widths"
        :key="w"
        :aria-pressed="w === r.width"
        @click="emit('update', { width: w })"
      >
        {{ w / 10 }} cm
      </button>
    </div>
    <div v-if="r.view === 'stress'" class="comparison">
      <div class="sim-title">压力测试 <small>可达路线数</small></div>
      <button v-for="p in r.profiles" :key="p.width" @click="emit('update', { width: p.width })">
        {{ p.width / 10 }} cm
        <span><b :style="{ width: (100 * p.passed) / p.routes.length + '%' }"></b></span> {{ p.passed }} /
        {{ p.routes.length }}
      </button>
    </div>
    <div v-else class="stats">
      <div>
        <small>可达路线</small><strong>{{ r.passed }} / {{ r.routes.length }}</strong>
      </div>
      <div>
        <small>可达行程</small><strong>{{ r.tripsOk }} / {{ r.total }}</strong>
      </div>
      <div>
        <small>累计步行</small><strong>{{ r.meters }} m</strong>
      </div>
    </div>
    <div class="hotspot" v-if="r.view === 'heat'">
      {{ heat.peak ? '最高频区域 · ' + heat.peak.area : '暂无可达行程'
      }}<small>按场景次数叠加，不代表实际拥堵</small>
    </div>
    <div class="sim-title">
      <Footprints />路线明细
      <button v-if="focus >= 0" @click="emit('focus', -1)">显示全部</button>
      <button v-else-if="r.view === 'routes'" @click="emit('motion')">
        <Pause v-if="motion" /><Play v-else />{{ motion ? '静态' : '播放' }}
      </button>
      <small v-else>点击查看路径</small>
    </div>
    <div class="journeys">
      <div class="trip-row" v-for="(route, i) in r.routes" :key="route.name">
        <button :aria-pressed="focus === i" @click="emit('focus', focus === i ? -1 : i)">
          <span :style="{ background: route.color }"></span>{{ route.name }}
          <b :class="{ bad: route.reason }">{{ route.reason ? '未通过' : route.meters + ' m' }}</b>
        </button>
        <label
          ><input
            type="number"
            min="1"
            max="99"
            :aria-label="route.name + '通行次数'"
            :value="route.count"
            @change="frequency(i, $event.target)"
          />次</label
        >
      </div>
      <button v-if="r.frequencies" class="restore" @click="emit('update', { frequencies: null })">
        恢复默认次数
      </button>
    </div>
    <div v-if="r.passed < r.routes.length && r.view === 'stress'" class="sim-explain">
      红叉标出 50 cm 参考路线上的疑似窄点。没有参考路线时，标出可定位的受阻路线端点。
    </div>
    <div v-if="focus >= 0 && r.routes[focus].reason" class="warning">
      {{ r.routes[focus].reason }}。<template v-if="r.routes[focus].pinch"
        >参考路线在{{ r.routes[focus].pinch.area }}附近偏窄。</template
      >请检查家具位置和通行宽度。
    </div>
    <div v-if="r.issues.length" class="warning">
      <CircleAlert />{{ r.issues.join('；') }}。路线按门已打开计算。
    </div>
    <details class="notes">
      <summary>如何计算？</summary>
      每条路线从设施旁的站位出发，在 5 cm
      网格上绕开家具和墙体。次数为每个场景假设的单向通行次数，累计步行仅计入可达行程。压力测试比较不同宽度下的通行能力，未模拟轮椅转弯、多人避让或门扇运动。
    </details>
    <button class="ask" @click="emit('chat')">向布局助手询问这个场景 <ArrowRight /></button>
  </div>
</template>
