<script setup>
import { lifeSummary } from '../simulation/lifeSummary.js'
import LifeOverview from './LifeOverview.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import { computed, watch, ref } from 'vue'
import { ArrowRight, ArrowLeft, CircleAlert, Pause, Play, Columns2 } from '@lucide/vue'
import { crowd, runCrowd } from '../../shared/simulation/crowd.js'
import { defaults, ruleLabels } from '../../shared/simulation/spatial.js'
import { scenarios, places, placeName, widths, traffic, options } from '../../shared/simulation/simulation.js'
const props = defineProps([
  'result',
  'plan',
  'focus',
  'motion',
  'items',
  'picking',
  'compare',
  'routine',
  'busy',
  'blank',
  'empty',
])
const emit = defineEmits(['pick', 'update', 'focus', 'motion', 'chat', 'compare', 'family', 'optimize'])
const r = computed(() => props.result)
const summary = computed(() => lifeSummary(r.value, props.empty, props.plan))
const scroller = ref()
const page = ref('home')
const editing = computed(() => page.value === 'settings')
function openSettings() {
  page.value = 'settings'
}
defineExpose({ openSettings })
const sceneOptions = Object.fromEntries(Object.entries(scenarios).map(([k, s]) => [k, s.name]))
const widthOptions = computed(() =>
  [...new Set([...widths, r.value.width])].map((value) => ({ value, label: value / 10 + ' cm' })),
)
watch(page, () => {
  scroller.value.scrollTop = 0
  if (!editing.value && props.picking) emit('pick', '')
  if (editing.value && props.focus >= 0) emit('focus', -1)
})
watch(
  () => r.value.view,
  () => {
    page.value = 'home'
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
    <LifeOverview
      v-if="page === 'home'"
      :result="r"
      :focus="focus"
      :routine="routine"
      :busy="busy"
      :blank="blank"
      :summary="summary"
      @settings="openSettings"
      @details="page = 'details'"
      @focus="emit('focus', $event)"
      @update="emit('update', $event)"
      @chat="emit('chat')"
      @family="emit('family')"
      @optimize="emit('optimize')"
    />
    <template v-else>
      <div class="sim-tools">
        <button @click="page = 'home'"><ArrowLeft />返回概览</button>
        <strong>{{ editing ? '模拟设置' : '分析明细' }}</strong>
      </div>
      <template v-if="editing">
        <div class="param">
          生活场景
          <ChoiceMenu
            label="生活场景"
            :modelValue="r.scene"
            :options="sceneOptions"
            @update:modelValue="emit('update', { scene: $event })"
          />
        </div>
        <div v-if="!r.floor && r.scene === 'custom'" class="endpoints">
          <ChoiceMenu
            label="起点"
            :modelValue="r.from"
            :options="endpoints"
            @update:modelValue="endpoint('from', $event)"
          />
          <ArrowRight />
          <ChoiceMenu
            label="终点"
            :modelValue="r.to"
            :options="endpoints"
            @update:modelValue="endpoint('to', $event)"
          />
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
        <div class="param">
          通行宽度
          <ChoiceMenu
            label="通行宽度"
            :modelValue="r.width"
            :options="widthOptions"
            @update:modelValue="emit('update', { width: $event })"
          />
        </div>
        <label class="param"
          >步速（米/秒）<input
            aria-label="步速"
            type="number"
            min="0.3"
            max="2.5"
            step=".1"
            :value="r.speed"
            @change="setNumber('speed', $event.target, 0.3, 2.5)"
        /></label>
        <template v-if="r.view === 'crowd'">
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
        </template>
        <template v-if="r.view === 'heat'">
          <div class="param">
            热度色阶
            <ChoiceMenu
              label="热度色阶"
              :modelValue="r.heatMode"
              :options="{ relative: '相对热度', absolute: '绝对热度' }"
              @update:modelValue="emit('update', { heatMode: $event })"
            />
          </div>
          <label v-if="r.heatMode === 'absolute'" class="param"
            >绝对热度上限（1–500 次）<input
              aria-label="绝对热度上限"
              type="number"
              min="1"
              max="500"
              :value="r.heatLimit"
              @change="setNumber('heatLimit', $event.target, 1, 500)"
          /></label>
        </template>
        <details v-if="!r.floor" class="notes">
          <summary>路线偏好与自定义宽度</summary>
          <div class="priority-setting">
            <div class="param">
              重点路线
              <ChoiceMenu
                label="重点路线"
                :modelValue="r.priority ?? null"
                :options="[
                  { label: '不指定', value: null },
                  ...r.routes.map((route, i) => ({ label: route.name, value: i })),
                ]"
                @update:modelValue="emit('update', { priority: $event })"
              />
            </div>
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
        </details>
      </template>
      <p v-else-if="!r.routes.length && r.view !== 'quality'">{{ empty }}</p>
      <template v-else>
        <section v-if="r.view === 'heat'" class="heat-summary">
          <div class="heat-title">
            最高频区域
            <ChoiceMenu
              label="热度色阶"
              :modelValue="r.heatMode"
              :options="{ relative: '相对热度', absolute: '绝对热度' }"
              @update:modelValue="emit('update', { heatMode: $event })"
            />
          </div>
          <div v-if="heat.peak" class="peak">
            <strong>{{ summary.hotspot }}</strong><span>{{ heat.max.toFixed(1) }} <small>次</small></span>
          </div>
          <div v-else class="peak">暂无可达行程</div>
          <p>
            {{
              r.tripsOk === r.total
                ? r.total + ' 次行程全部可达'
                : r.total + ' 次行程中 ' + r.tripsOk + ' 次可达'
            }}
            · 累计步行 {{ r.meters }} m
          </p>
          <small v-if="r.heatMode === 'absolute'">固定色阶 · {{ r.heatLimit }} 次及以上显示为红色</small>
        </section>
        <template v-if="r.view === 'crowd'">
          <div class="sim-title">
            多人避让
            <button @click="emit('motion')">
              <Pause v-if="motion" /><Play v-else />{{ motion ? '暂停' : '播放' }}
            </button>
          </div>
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
            <details class="notes">
              <summary>查看每人等待时间</summary>
              <div v-for="(w, i) in group.walkers" class="zone-row">
                <span>{{ i + 1 }} · {{ w.name }}</span
                >第 {{ w.start / 10 }} 秒出发，累计等待 {{ w.wait }} 秒
              </div>
            </details>
          </div>
          <p v-else>没有可模拟的通行路线，请调整宽度或端点。</p>
          <details class="notes">
            <summary>避让规则</summary>
            每人走一趟，优先分配重点路线，再依次分配可达路线，轮完后反向。按编号依次让行，必要时在起点外等待。仅估算固定路径上的相遇，不计每日频次。
          </details>
        </template>
        <template v-else-if="r.view === 'quality'">
          <div class="peak quality-peak">
            <strong>空间质量</strong><span>{{ r.quality.score ?? '—' }} <small>/ 100</small></span>
          </div>
          <div v-if="r.quality.factors" class="quality-table">
            <div v-for="f in r.quality.factors" :key="f.label">
              <span>{{ f.label }}</span><progress :max="f.max" :value="f.points" /><b
                >{{ f.points }} / {{ f.max }}</b
              >
            </div>
          </div>
          <details class="notes">
            <summary>评分说明</summary>
            <p v-if="r.floor">综合三档宽度的可达率、沿途余量和家具使用空间估算。门洞按全开计算。</p>
            <p v-for="f in r.quality.factors" :key="f.label">{{ f.label }} · {{ f.detail }}</p>
          </details>
          <details class="notes">
            <summary>家具使用区 · {{ r.quality.warnings }} 处受限</summary>
            <div v-if="!r.quality.warnings" class="sim-explain">当前未发现使用区受限。</div>
            <div v-for="(z, i) in r.zones.filter((z) => z.hits.length)" :key="i" class="zone-row">
              <span v-if="r.floor">{{ z.hits.join('、') }} · 使用空间受限</span>
              <template v-else
                ><span>{{ z.room }} · {{ z.name }}{{ z.label }} {{ z.mm }} mm</span>受
                {{ z.hits.join('、') }} 影响</template
              >
            </div>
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
        <div v-else-if="r.view === 'routes'" class="stats">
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
        <div v-for="b in barriers" :key="b.i" class="barrier">
          <button @click="emit('focus', b.i)">
            {{ b.pinch ? b.pinch.pair.join(' ↔ ') : b.name }} <ArrowRight />
          </button>
          <span v-if="b.pinch"
            >参考净宽 {{ b.pinch.mm }} mm，差 {{ b.pinch.deficit }} mm。{{ b.pinch.hint }}。</span
          >
          <span v-else>{{ b.reason }}，请检查站位和沿途障碍。</span>
        </div>
      </template>
      <details v-if="editing && !r.floor" class="notes">
        <summary>每条路线的通行次数</summary>
        <label class="param" v-for="(route, i) in r.routes" :key="route.id"
          >{{ route.name }}
          <input
            type="number"
            min="1"
            max="99"
            :aria-label="route.name + '通行次数'"
            :value="route.count"
            @change="frequency(i, $event.target)"
          />
        </label>
        <button v-if="r.frequencies" @click="emit('update', { frequencies: null })">恢复默认次数</button>
      </details>
      <template v-if="!editing && r.routes.length">
        <section v-if="['routes', 'heat'].includes(r.view) || highlighted" class="route-list">
          <div class="sim-title">
            路线明细
            <button v-if="focus >= 0" @click="emit('focus', -1)">显示全部</button>
            <button v-else-if="!editing && r.view === 'routes'" @click="emit('motion')">
              <Pause v-if="motion" /><Play v-else />{{ motion ? '静态' : '播放' }}
            </button>
            <small v-else>{{ r.passed }} / {{ r.routes.length }} 条可达</small>
          </div>
          <div class="journeys">
            <div class="trip-row" v-for="(route, i) in r.routes" :key="route.name">
              <button :aria-pressed="focus === i" @click="emit('focus', focus === i ? -1 : i)">
                <span :style="{ background: route.color }"></span>{{ r.priority === i ? '★ ' : ''
                }}{{ route.name }}
                <b :class="{ bad: route.reason }">{{ route.reason ? '未通过' : route.meters + ' m' }}</b>
              </button>
              <small>{{ route.count }} 次</small>
            </div>
          </div>
          <div v-if="highlighted" class="sim-explain">
            {{ highlighted.name }} · {{ highlighted.reason || '可通行' }}
            <template v-if="highlighted.gap"
              ><br />{{ highlighted.reason ? '参考路径' : '沿途' }}净宽 {{ highlighted.gap.mm }} mm ·
              {{ highlighted.gap.pair.join(' ↔ ') }}</template
            >
          </div>
        </section>
        <details v-else class="notes">
          <summary>路线明细 · {{ r.passed }} / {{ r.routes.length }} 条可达</summary>
          <div class="journeys">
            <button v-for="(route, i) in r.routes" :key="route.id" @click="emit('focus', i)">
              {{ route.name }} <b>{{ route.reason || route.meters + ' m' }}</b>
            </button>
          </div>
        </details>
      </template>
      <template v-if="editing">
        <template v-if="!r.floor">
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
          <details class="notes">
            <summary>如何计算？</summary>
            当前可达行程约需 {{ r.seconds }} 秒，步速只影响用时和动画。 使用 25 mm
            网格绕开墙体、家具和门扇，门厚假设为 40
            mm。净宽取沿途识别到的障碍边界间距。红叉标记参考路径窄点或可定位的端点，单处改善后仍需复测。累计距离只含可达行程，热度按假设次数叠加。评分用于同一场景下比较方案，不作安全认证。多人避让独立估算，未模拟轮椅转弯。
          </details>
          <button class="reset-settings" @click="emit('update', { ...options(), view: r.view })">
            恢复默认模拟参数
          </button>
        </template>
        <button class="primary done" @click="page = 'home'">完成</button>
      </template>
      <template v-else>
        <details class="notes diagnostics" v-if="r.issues?.length || r.doors.some((d) => d.obstacle)">
          <summary><CircleAlert />查看空间冲突</summary>
          <div v-for="d in r.doors.filter((d) => d.obstacle)" class="warning">
            <CircleAlert />{{ d.name }}受{{ d.obstacle }}阻挡，最多开至 {{ d.angle }}°，有效净宽
            {{ d.mm }} mm。
          </div>
          <div v-if="r.issues?.length" class="warning"><CircleAlert />{{ r.issues.join('；') }}。</div>
        </details>
        <div class="sim-links">
          <button v-if="compare" @click="emit('compare')"><Columns2 />修改前后对比</button>
          <button @click="emit('chat')">询问布局助手 <ArrowRight /></button>
        </div>
      </template>
    </template>
  </div>
</template>
