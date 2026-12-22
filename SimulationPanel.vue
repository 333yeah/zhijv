<script setup>
import { computed, watch, ref } from 'vue'
import { ArrowRight, CircleAlert, Footprints, Pause, Play, Settings2 } from '@lucide/vue'
import { crowd, runCrowd } from './crowd'
import { defaults, ruleLabels } from './spatial'
import { scenarios, places, placeName, widths, traffic, options } from './simulation'
const props = defineProps(['result', 'focus', 'motion', 'items', 'picking'])
const emit = defineEmits(['pick', 'update', 'focus', 'motion', 'chat'])
const r = computed(() => props.result)
const scroller = ref()
watch(
  () => r.value.view,
  () => {
    scroller.value.scrollTop = 0
  },
)
const group = computed(() => crowd(r.value))
const stagger = computed(() => runCrowd({ ...r.value, interval: r.value.interval === 0 ? 5 : 0 }))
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
const endpoints = computed(() => {
  const keys = new Set([
    ...Object.keys(places),
    ...props.items.map((i) => 'item:' + i.id),
    r.value.from,
    r.value.to,
  ])
  return Object.fromEntries([...keys].map((key) => [key, placeName(props.items, key)]))
})
const highlighted = computed(() => r.value.routes[props.focus])
const barriers = computed(() =>
  r.value.routes
    .map((route, i) => ({ ...route, i }))
    .filter(
      (route, i, list) =>
        route.reason &&
        list.findIndex(
          (other) =>
            other.reason &&
            (other.pinch?.pair.join() ?? other.reason) === (route.pinch?.pair.join() ?? route.reason),
        ) === i,
    ),
)
function updateNumber(key, name, input, min, max) {
  const value = Math.min(max, Math.max(min, Math.round(input.valueAsNumber || 0)))
  input.value = value
  emit('update', { [key]: { ...r.value[key], [name]: value } })
}
function setNumber(key, input, min, max, scale = 1) {
  const value = Math.min(max, Math.max(min, input.valueAsNumber || min))
  const next = Math.round(value * scale * (key === 'speed' ? 10 : 1)) / (key === 'speed' ? 10 : 1)
  input.value = next / scale
  emit('update', { [key]: next })
}
</script>
<template>
  <div class="sim-panel" ref="scroller">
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
        <option v-for="(label, k) in endpoints" :key="k" :value="k">{{ label }}</option>
      </select>
      <ArrowRight />
      <select aria-label="终点" :value="r.to" @change="endpoint('to', $event.target.value)">
        <option v-for="(label, k) in endpoints" :key="k" :value="k">{{ label }}</option>
      </select>
    </div>
    <div v-if="r.scene === 'custom'" class="scenes point-picker">
      <button
        v-for="(name, key) in { from: '起点', to: '终点' }"
        :aria-pressed="picking === key"
        @click="emit('pick', key)"
      >
        {{ picking === key ? '取消选取' : '图上选' + name }}
      </button>
    </div>
    <div class="priority-setting">
      <label
        >重点路线
        <select
          aria-label="重点路线"
          :value="r.priority ?? ''"
          @change="
            emit('update', { priority: $event.target.value === '' ? null : Number($event.target.value) })
          "
        >
          <option value="">不指定</option>
          <option v-for="(route, i) in r.routes" :value="i">{{ route.name }}</option>
        </select>
      </label>
      <label v-if="r.priority != null"
        >单条绕行上限
        <input
          type="number"
          min="0"
          max="50"
          aria-label="单条绕行上限"
          :value="r.maxDetour"
          @change="setNumber('maxDetour', $event.target, 0, 50)"
        />
        %
      </label>
      <small v-if="r.priority != null">自主优化时逐档复核，0% 表示这条路线不能变长。</small>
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
    <details class="notes params">
      <summary>自定义模拟参数 · {{ r.width / 10 }} cm · {{ r.speed }} m/s</summary>
      <label class="param"
        >通行宽度（50–120 cm）<input
          aria-label="自定义通行宽度"
          type="number"
          min="50"
          max="120"
          step=".1"
          :value="r.width / 10"
          @change="setNumber('width', $event.target, 50, 120, 10)"
      /></label>
      <label class="param"
        >步速（0.3–2.5 m/s）<input
          aria-label="步速"
          type="number"
          min="0.3"
          max="2.5"
          step=".1"
          :value="r.speed"
          @change="setNumber('speed', $event.target, 0.3, 2.5)"
      /></label>
      <label class="param"
        >绝对热度上限（1–500 次）<input
          aria-label="绝对热度上限"
          type="number"
          min="1"
          max="500"
          :value="r.heatLimit"
          @change="setNumber('heatLimit', $event.target, 1, 500)"
      /></label>
      <div>可达行程共需约 {{ r.seconds }} 秒。步速只影响用时和动画。</div>
      <button @click="emit('update', { ...options(), view: r.view })">恢复默认模拟参数</button>
    </details>
    <div class="score-row">
      <button @click="emit('update', { view: 'quality' })">
        空间质量 <strong>{{ r.quality.score }}</strong> / 100
      </button>
      <small>{{ r.quality.blocked }} 次受阻 · {{ r.quality.warnings }} 处使用受限</small>
    </div>
    <template v-if="r.view === 'crowd'">
      <div class="sim-title">
        多人避让
        <button @click="emit('motion')">
          <Pause v-if="motion" /><Play v-else />{{ motion ? '暂停' : '播放' }}
        </button>
      </div>
      <label class="param"
        >人数（2–8）<input
          aria-label="模拟人数"
          type="number"
          min="2"
          max="8"
          :value="r.people"
          @change="setNumber('people', $event.target, 2, 8)"
      /></label>
      <label class="param"
        >出发间隔（秒）<input
          aria-label="出发间隔"
          type="number"
          min="0"
          max="60"
          :value="r.interval"
          @change="setNumber('interval', $event.target, 0, 60)"
      /></label>
      <div v-if="group.walkers.length">
        <div class="stats">
          <div>
            <small>发生等待</small><strong>{{ group.delayed }} 人</strong>
          </div>
          <div>
            <small>合计等待</small><strong>{{ group.wait }} s</strong>
          </div>
          <div>
            <small>全部到达</small><strong>{{ group.seconds }} s</strong>
          </div>
        </div>
        <button class="stagger" @click="emit('update', { interval: r.interval === 0 ? 5 : 0 })">
          {{ r.interval === 0 ? '改为间隔 5 秒' : '改为同时出发' }} · 预计共等待 {{ stagger.wait }} 秒
        </button>
        <div v-for="(w, i) in group.walkers" class="zone-row">
          <span>{{ i + 1 }} · {{ w.name }}</span
          >第 {{ w.start / 10 }} 秒出发，累计等待 {{ w.wait }} 秒
        </div>
      </div>
      <p v-else>没有可模拟的通行路线，请调整宽度或端点。</p>
      <p class="sim-explain">
        每人走一趟，优先分配重点路线，再依次分配可达路线，轮完后反向。按编号依次让行，必要时在起点外等待。仅估算固定路径上的相遇，不计每日频次。
      </p>
    </template>
    <template v-else-if="r.view === 'quality'">
      <div class="quality-table">
        <div class="score-status">
          <b>{{ r.quality.score }} 分</b> {{ r.tripsOk }} / {{ r.total }} 次可达 ·
          {{ r.issues.length }} 处碰撞
        </div>
        <div v-for="f in r.quality.factors" :key="f.label">
          <span>{{ f.label }}</span><progress :max="f.max" :value="f.points" /><b
            >{{ f.points }} / {{ f.max }}</b
          >
          <small>{{ f.detail }}</small>
        </div>
      </div>
      <div class="sim-title">家具使用区 <small>橙色表示受限，仅提示</small></div>
      <div v-if="!r.quality.warnings" class="sim-explain">当前未发现使用区受限。</div>
      <div v-for="z in r.zones.filter((z) => z.hits.length)" :key="z.id + z.label" class="zone-row">
        <span>{{ z.room }} · {{ z.name }}{{ z.label }} {{ z.mm }} mm</span>受 {{ z.hits.join('、') }} 影响
      </div>
      <details class="notes">
        <summary>调整经验预留值（mm）</summary>
        <label v-for="(label, k) in ruleLabels" class="param"
          >{{ label }}
          <input
            type="number"
            min="100"
            max="2000"
            :value="r.rules[k]"
            @change="updateNumber('rules', k, $event.target, 100, 2000)"
          />
        </label>
        <button @click="emit('update', { rules: defaults })">恢复预留值</button>
      </details>
    </template>
    <div v-else-if="r.view === 'stress'" class="comparison">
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
      <div class="profile">
        <button
          v-for="(title, mode) in { relative: '相对热度', absolute: '绝对热度' }"
          :aria-pressed="r.heatMode === mode"
          @click="emit('update', { heatMode: mode })"
        >
          {{ title }}
        </button>
      </div>
      {{
        heat.peak ? '最高频区域 · ' + heat.peak.area + ' · ' + heat.max.toFixed(1) + ' 次' : '暂无可达行程'
      }}
      <small
        >{{
          r.heatMode === 'absolute' ? '固定色阶，达到 ' + r.heatLimit + ' 次显示红色' : '色阶随本图峰值变化'
        }}。指向图纸查看估计次数。</small
      >
    </div>
    <div v-for="b in barriers" :key="b.i" class="barrier">
      <button @click="emit('focus', b.i)">
        {{ b.pinch ? b.pinch.pair.join(' ↔ ') : b.name }} <ArrowRight />
      </button>
      <span v-if="b.pinch"
        >参考净宽 {{ b.pinch.mm }} mm，差 {{ b.pinch.deficit }} mm。{{ b.pinch.hint }}。</span
      >
      <span v-else>{{ b.reason }}，请检查站位和沿途障碍。</span>
    </div>
    <details class="notes doors">
      <summary>门扇开度 · {{ r.doors.filter((d) => d.angle < 90).length }} 扇未全开</summary>
      <label v-for="d in r.doors" :key="d.name" class="param"
        >{{ d.name }}
        <input
          type="number"
          min="0"
          max="90"
          :value="d.requested"
          @change="updateNumber('doorAngles', d.name, $event.target, 0, 90)"
        />°
        <span>模拟 {{ d.angle }}° · {{ d.mm }} mm</span>
      </label>
      <button @click="emit('update', { doorAngles: {} })">恢复自动开门</button>
    </details>
    <div v-for="d in r.doors.filter((d) => d.obstacle)" class="warning">
      <CircleAlert />{{ d.name }}受{{ d.obstacle }}阻挡，最多开至 {{ d.angle }}°，有效净宽 {{ d.mm }} mm。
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
          <span :style="{ background: route.color }"></span>{{ r.priority === i ? '★ ' : '' }}{{ route.name }}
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
    <div v-if="highlighted" class="sim-explain">
      {{ highlighted.name }} · {{ highlighted.reason || '可通行' }}
      <template v-if="highlighted.gap"
        ><br />{{ highlighted.reason ? '参考路径' : '沿途' }}净宽 {{ highlighted.gap.mm }} mm ·
        {{ highlighted.gap.pair.join(' ↔ ') }}</template
      >
    </div>
    <div v-if="r.issues.length" class="warning"><CircleAlert />{{ r.issues.join('；') }}。</div>
    <details class="notes">
      <summary>如何计算？</summary>
      使用 25 mm 网格绕开墙体、家具和门扇，门厚假设为 40
      mm。净宽取沿途识别到的障碍边界间距。红叉标记参考路径窄点或可定位的端点，单处改善后仍需复测。累计距离只含可达行程，热度按假设次数叠加。评分用于同一场景下比较方案，不作安全认证。多人避让独立估算，未模拟轮椅转弯。
    </details>
    <button class="ask" @click="emit('chat')">向布局助手询问这个场景 <ArrowRight /></button>
  </div>
</template>
