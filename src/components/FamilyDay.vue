<script setup>
import { apiFetch } from '../utils/login.js'
import { computed, ref, shallowRef, watch, onUnmounted, onDeactivated, nextTick } from 'vue'
import { ArrowLeft, Play, Pause, Plus, X } from '@lucide/vue'
import FamilyHeat from './FamilyHeat.vue'
import { familyTraffic, periods } from '../simulation/familyHeat.js'
import ChoiceMenu from './ChoiceMenu.vue'
import { locations, assignRooms, simulateDay, frameAt } from '../simulation/family.js'
import { draftDay } from '../../shared/simulation/dayDraft.js'
import { example, parseDay, demo, activities, checkDay } from '../../shared/simulation/daySchedule.js'
const props = defineProps(['items', 'grid', 'width', 'speed', 'plan'])
const emit = defineEmits(['close', 'frame', 'routine', 'improve'])
const text = ref(''),
  people = ref([]),
  error = ref(''),
  busy = ref(false),
  notes = ref([]),
  local = ref(false),
  report = shallowRef(null),
  scroll = ref()
const rooms = computed(() => locations(props))
const choices = computed(() => [
  { label: '未匹配', value: -1 },
  ...rooms.value.map((r, value) => ({ label: r.name, value })),
])
const actions = activities.map((value) => ({ value, label: value }))
const speeds = [1, 5, 60, 600, 1800].map((value) => ({ value, label: value + '×' }))
const clock = (t) =>
  t > 864000
    ? '次日'
    : [Math.floor(t / 36000), Math.floor(t / 600) % 60, Math.floor(t / 10) % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
const duration = (t) => (t >= 600 ? (t / 600).toFixed(1) + ' 分钟' : (t / 10).toFixed(1) + ' 秒')
let job, raf, last
const playing = ref(false),
  now = ref(0),
  rate = ref(60)
const overview = ref(true)
const period = shallowRef(periods[0])
const daily = computed(() => report.value && familyTraffic(report.value, props.grid, props.plan))
const stats = computed(() => daily.value?.summary(period.value))
// Retain the same heat raster between arrivals, including while dragging the clock.
const completed = computed(() => daily.value?.walks.filter((w) => w.end <= now.value).length || 0)
const heat = computed(() => (overview.value ? stats.value?.result : daily.value?.completed(completed.value)))
function switchView(showMap) {
  pause()
  overview.value = showMap
}
function pause() {
  playing.value = false
  cancelAnimationFrame(raf)
}
onDeactivated(pause)
onUnmounted(() => {
  pause()
  job?.abort()
})
function tick(ts) {
  now.value = Math.min(864000, now.value + (Math.max(0, Math.min(ts - last, 100)) * rate.value) / 100)
  last = ts
  if (now.value >= 864000) pause()
  else raf = requestAnimationFrame(tick)
}
function play() {
  pause()
  if (now.value >= 864000) now.value = 0
  playing.value = true
  last = performance.now()
  raf = requestAnimationFrame(tick)
}
function seek(t) {
  pause()
  now.value = Math.min(864000, t)
}
const frame = computed(
  () =>
    report.value?.tracks.map((track, i) => ({
      ...frameAt(track, now.value),
      id: i + 1,
      name: track.name,
      color: track.color,
    })) || [],
)
watch([frame, heat, overview], ([rows, result, isMap]) => {
  const dots = rows.filter((r) => r.xy)
  emit('frame', {
    heat: result,
    hour: isMap ? null : now.value / 36000,
    overview: isMap,
    dots: isMap
      ? []
      : dots.map((r) => {
          const group = dots.filter((o) => String(o.xy) === String(r.xy))
          return { ...r, xy: [r.xy[0] + (group.indexOf(r) - (group.length - 1) / 2) * 430, r.xy[1]] }
        }),
  })
})
function edit(clear = true) {
  if (clear) emit('routine', null)
  pause()
  report.value = null
  error.value = ''
  nextTick(() => {
    if (scroll.value) scroll.value.scrollTop = 0
  })
}
watch([() => props.grid, () => props.width, () => props.speed], () => edit(false))
function review(draft) {
  people.value = assignRooms(checkDay(draft.people), rooms.value)
  notes.value = draft.notes || []
  local.value = !!draft.local
  edit()
}
function personTitle(p) {
  return (
    [p.name, p.role !== p.name && p.role !== '全天在家' ? p.role : ''].filter(Boolean).join(' · ') ||
    '未命名成员'
  )
}
function travel(p) {
  return (
    p.events
      .filter((e) => e.action === '出门' || e.action === '回家')
      .map((e) => e.time + ' ' + e.action)
      .join(' · ') || '全天在家'
  )
}
function useLocal() {
  job?.abort()
  job = null
  busy.value = false
  review(draftDay(text.value))
}
async function generate() {
  busy.value = true
  error.value = ''
  const controller = new AbortController()
  job = controller
  try {
    const response = await apiFetch('/day', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(22000)]),
      body: JSON.stringify({ session: sessionStorage.zhijv, text: text.value }),
    })
    const data = await response.json()
    if (job !== controller) return
    if (!response.ok || data.error) return useLocal()
    review(data)
  } catch {
    if (job === controller) useLocal()
  } finally {
    if (job === controller) {
      busy.value = false
      job = null
    }
  }
}
function change(p, e, action) {
  e.action = action
  e.room = assignRooms([{ ...p, events: [e] }], rooms.value)[0].events[0].room
  if (['睡觉', '午休'].includes(action)) e.room = p.bed
  if (['出门', '回家'].includes(action)) e.minutes = 0
}
function describeAgain() {
  text.value = ''
  people.value = []
  edit()
}
function jumpTo(t) {
  switchView(false)
  seek(t)
  scroll.value.scrollTop = 0
  rate.value = 1
}
function run() {
  error.value = ''
  try {
    for (const p of people.value) p.events.sort((a, b) => a.time.localeCompare(b.time))
    report.value = simulateDay(people.value, rooms.value, props.grid, props.width, props.speed)
    emit('routine', {people:JSON.parse(JSON.stringify(people.value)),width:props.width,speed:props.speed})
    scroll.value.scrollTop = 0
    now.value = Math.min(...report.value.tracks.map((t) => t.events[0].t))
    rate.value = 5
    period.value = periods[0]
    switchView(true)
  } catch (e) {
    error.value = e.message
    const index = people.value.findIndex((p) => {
      try {
        checkDay([p])
        return false
      } catch {
        return true
      }
    })
    const detail = scroll.value.querySelectorAll('details')[index]
    if (detail) {
      detail.open = true
      detail.scrollIntoView({ block: 'nearest' })
    }
  }
}
const blocked = computed(() => report.value.issues.filter((e) => e.reason).length)
const waiting = computed(() => report.value.issues.reduce((n, e) => n + e.wait + e.delay, 0))
const peak = computed(() => {
  const hours = Array(24).fill(0)
  for (const e of report.value.issues) if (e.t < 864000) hours[Math.floor(e.t / 36000)] += e.wait + e.delay
  return hours.indexOf(Math.max(...hours))
})
</script>
<template>
  <section class="day" ref="scroll">
    <div class="head">
      <button aria-label="返回模拟分析" @click="emit('close')"><ArrowLeft /></button
      ><strong>家庭的一天</strong><small>24 小时</small>
    </div>
    <template v-if="!people.length">
      <h2>家里的一天怎么过？</h2>
      <p>说说几个人住、什么时候出门，或谁常在家办公。AI 会补全作息，你可以逐项修改。</p>
      <textarea
        v-model="text"
        rows="5"
        :placeholder="example"
        maxlength="500"
        :disabled="busy"
        aria-label="家庭生活描述"
      />
      <button class="primary wide" :disabled="busy || !text.trim()" @click="generate">
        {{ busy ? '正在拟定作息…' : '生成家庭作息' }}
      </button>
      <button v-if="text.trim()" class="wide" @click="useLocal">
        {{ busy ? '不等了，先用本地草稿' : '用这段描述在本地生成' }}
      </button>
      <button v-else class="wide" @click="review({ people: parseDay(demo()) })">使用三口之家示例</button>
      <p>AI 生成仅发送这段描述。选择本地生成可离线使用。</p>
    </template>
    <template v-else-if="!report">
      <h3>核对作息 · {{ people.length }} 人</h3>
      <p v-if="local" class="notice" role="status">
        这是本地规则生成的草稿。称呼、人数和时间可能有遗漏，请核对后再模拟。
      </p>
      <p v-if="notes.length" class="notice">
        <span v-for="note in notes">{{ note }}</span>
      </p>
      <p>未说明的活动和时间为估算。展开成员可修改作息和房间。</p>
      <details v-for="(p, i) in people">
        <summary>
          <span
            >{{ personTitle(p) }}<small>{{ travel(p) }}</small></span
          >
        </summary>
        <div class="row">
          <input aria-label="称呼" maxlength="16" v-model="p.name" /><input
            aria-label="身份"
            maxlength="32"
            v-model="p.role"
          /><button aria-label="删除成员" @click="people.splice(i, 1)"><X /></button>
        </div>
        <div class="row">
          起始卧室
          <ChoiceMenu
            label="起始卧室"
            v-model="p.bed"
            :options="choices"
            @update:model-value="
              (v) =>
                p.events.forEach((e) => {
                  if (['睡觉', '午休'].includes(e.action)) e.room = v
                })
            "
          />
        </div>
        <div class="event" v-for="(e, j) in p.events">
          <input aria-label="计划时间" type="time" v-model="e.time" />
          <ChoiceMenu
            label="活动"
            :model-value="e.action"
            @update:model-value="change(p, e, $event)"
            :options="actions"
          />
          <label
            ><input type="number" aria-label="持续分钟" v-model.number="e.minutes" min="0" max="720" />
            分</label
          >
          <button aria-label="删除活动" @click="p.events.splice(j, 1)"><X /></button>
          <ChoiceMenu class="destination" label="活动地点" v-model="e.room" :options="choices" />
        </div>
        <button
          class="wide"
          :disabled="p.events.length >= 14"
          @click="p.events.push({ action: '休闲', time: '', room: p.bed, minutes: 15 })"
        >
          <Plus />添加活动
        </button>
      </details>
      <button
        v-if="people.length < 6"
        @click="people.push(assignRooms(parseDay(demo().slice(0, 1)), rooms)[0])"
      >
        <Plus />添加成员
      </button>
      <div class="footer">
        <p role="alert" v-if="error">{{ error }}</p>
        <button @click="describeAgain">重新描述</button><button class="primary" @click="run">开始模拟</button>
      </div>
    </template>
    <template v-else>
      <nav class="views" aria-label="家庭模拟结果">
        <button :aria-pressed="overview" @click="switchView(true)">人流热力图</button>
        <button :aria-pressed="!overview" @click="switchView(false)">动态回放</button>
      </nav>
      <FamilyHeat v-if="overview" :data="daily" :stats="stats" :imported="!!plan" v-model="period" />
      <template v-else>
        <div class="row player">
          <b>{{ clock(now) }}</b><button
            @click="playing ? pause() : play()"
            :aria-label="playing ? '暂停' : '播放'"
          >
            <Pause v-if="playing" /><Play v-else />{{ playing ? '暂停' : '播放' }}</button
          ><ChoiceMenu label="播放速度" :options="speeds" v-model="rate" />
        </div>
        <input
          type="range"
          min="0"
          max="864000"
          step="1"
          aria-label="一天时间轴"
          :value="now"
          @input="seek(+$event.target.value)"
        />
        <div class="row">
          <button v-for="hour in [0, 6, 12, 18, 24]" @click="seek(hour * 36000)">{{ hour }} 时</button>
        </div>
        <p>图上热度累计至当前时间，已完成 {{ completed }} 段行程。</p>
        <div v-for="p in frame" class="person">
          <b :style="{ background: p.color }">{{ p.id }}</b>{{ p.name }}<small>{{ p.label }}</small>
        </div>
      </template>
      <div class="row">
        <h3>全天报告</h3>
        <button @click="edit">调整作息</button>
      </div>
      <strong>累计等待 {{ duration(waiting) }} · {{ blocked }} 项未完成</strong>
      <p v-if="waiting">等待最集中的时段为 {{ peak }} 至 {{ peak + 1 }} 时，按请求发起时间统计。</p>
      <p v-else-if="!blocked">当天计划均可完成，未检测到排队。</p>
      <template v-for="e in report.issues">
      <button class="issue" @click="jumpTo(e.t)">
        <small
          >{{ clock(e.t) }} · {{ e.name }} · {{ e.from?.name || '未匹配' }} →
          {{ e.to?.name || '未匹配' }}</small
        >
        {{
          e.reason ||
          [e.wait ? '洗漱排队 ' + duration(e.wait) : '', e.delay ? '通行避让 ' + duration(e.delay) : '']
            .filter(Boolean)
            .join(' · ')
        }}
      </button>
      <button v-if="plan && (e.reason || e.delay) && !['已超出当天','跨日未完成'].includes(e.reason) && e.from?.xy && e.to?.xy && String(e.from.xy) !== String(e.to.xy)"
        class="improve" @click="emit('improve', e)">试着改善这段路 →</button>
      </template>
      <p v-if="report.issues.some((e) => e.wait)">可将洗漱时间错开，或改用另一间卫生间后再模拟。</p>
      <p v-if="blocked">核对上方受阻地点、房间标注和沿途家具净空。</p>
      <details>
        <summary>全天活动 · 点击回放</summary>
        <template v-for="track in report.tracks"
          ><button class="issue" v-for="e in track.events" @click="jumpTo(e.t)">
            {{ clock(e.t) }} · {{ track.name }} · {{ e.action }} {{ e.to?.name }}
          </button></template
        >
      </details>
      <p>
        通行宽度 {{ width / 10 }} cm，步速
        {{ speed }}
        m/s。按房间代表点寻路，同一洗漱地点一次一人，同时请求按成员顺序安排，外出期间不模拟。等待按人次累计。
      </p>
    </template>
  </section>
</template>
<style scoped>
.day button.improve { color:var(--accent); font-size:12px; margin-bottom:10px }
.views {
  display: flex;
  padding: 4px;
  background: var(--surface);
  border-radius: 11px;
  margin-bottom: 14px;
}
.views button {
  flex: 1;
  color: var(--muted);
}
.views [aria-pressed='true'] {
  background: white;
  color: var(--ink);
  font-weight: 600;
  box-shadow: 0 1px 4px #16255012;
}
.day {
  overflow: auto;
  min-width: 0;
  min-height: 0;
  padding: 18px 20px;
  background: white;
  scrollbar-width: thin;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.head,
.row,
.person,
.footer {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
}
.head {
  font-size: 16px;
  margin-bottom: 18px;
}
small,
p {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
}
small {
  margin-left: auto;
}
textarea,
input {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 7px;
  min-width: 0;
  width: 100%;
  color: inherit;
  font: inherit;
}
textarea {
  padding: 12px;
  font-size: 14px;
  line-height: 1.7;
  margin-bottom: 12px;
}
textarea:focus {
  border-color: var(--accent);
}
button {
  padding: 7px;
  font-size: 13px;
}
.wide {
  width: 100%;
}
details,
.issue {
  border-top: 1px solid var(--line);
  padding: 12px 0;
}
.notice {
  color: #84521b;
  padding: 9px 12px;
  background: #fff6e8;
  border-radius: 8px;
}
.notice span,
summary small {
  display: block;
}
summary::after {
  content: '';
  width: 7px;
  height: 7px;
  border: solid var(--muted);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg);
  margin: 0 6px 4px auto;
}
details[open] summary::after {
  transform: rotate(225deg);
}
summary {
  color: var(--ink);
  cursor: pointer;
  font-weight: 600;
}
.row {
  margin: 8px 0;
}
.event {
  display: grid;
  grid-template-columns: minmax(86px, 1.3fr) minmax(76px, 1fr) 74px 26px;
  gap: 5px;
  margin: 12px 0;
  align-items: center;
}
.event label {
  white-space: nowrap;
}
.event input {
  padding: 4px;
}
.event label input {
  width: 49px;
}
.destination {
  grid-column: 2/4;
}
.footer {
  flex-wrap: wrap;
  position: sticky;
  bottom: -18px;
  background: white;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.player b {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -1px;
}
input[type='range'] {
  padding: 0;
  accent-color: var(--accent);
}
.person {
  padding: 8px 0;
}
.person b {
  border-radius: 50%;
  color: white;
  width: 22px;
  text-align: center;
}
.issue {
  display: block;
  width: 100%;
  text-align: left;
  border-radius: 0;
}
.issue small {
  display: block;
}
[role='alert'] {
  width: 100%;
  margin: 0;
  color: #b04429;
}
</style>
