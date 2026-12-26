<script setup>
import { apiFetch } from '../utils/login.js'
import TaskProgress from './TaskProgress.vue'
import Verification from './Verification.vue'
import DecisionPanel from './DecisionPanel.vue'
import DayResult from './DayResult.vue'
import Guidance from './Guidance.vue'
import {savedFloors,savedFloorsKey,restoreFloor} from '../layouts/floorProjects.js'
import ChoiceMenu from './ChoiceMenu.vue'
import { ref, computed, onMounted } from 'vue'
import { X, Trash2, ChevronDown, BookmarkPlus, ArrowRight, Upload, Download, WandSparkles } from '@lucide/vue'
import { crowd } from '../../shared/simulation/crowd.js'
import { compareRoutes, walkLabel } from '../../shared/planning/comparison.js'
import { modes, scenarios, simulate, traffic, options } from '../../shared/simulation/simulation.js'
import { archiveKey, recoveryKey, changedIds, project, readVersions, versionsKey } from '../../shared/layouts/projects.js'
import { offset, objects, footprint } from '../../shared/layouts/layout.js'
import example from '../../docs/two-room.opencalque?raw'
import { customSource, parseFloorText } from '../../shared/layouts/customPlan.js'
import FlowLayer from './FlowLayer.vue'
const props = defineProps([
  'items',
  'preview','prefs',
  'settings',
  'busy',
  'error',
  'previous',
  'compare',
  'parseProject',
  'saveMode','floorDoc','floorName','sampleActive',
])
const emit = defineEmits(['continue','close','preferences', 'apply', 'discard', 'saved', 'open','sample'])
const floorRows=ref([])
function openSavedFloor(row){
  try{emit('open',restoreFloor(row.doc),row.name,row.prefs)}
  catch(e){notice.value=e.message}
}
function deleteFloor(row){
  if(removeId.value!==row.id){removeId.value=row.id;return}
  try{
    const rest=savedFloors(localStorage).filter(r=>r.id!==row.id)
    localStorage.setItem(savedFloorsKey,JSON.stringify(rest))
    floorRows.value=rest
    removeId.value=''
    notice.value='已删除本机副本，打开的图纸不受影响。'
  }catch{notice.value='无法删除本机方案。'}
}
const key = archiveKey
const saved = ref(null),
  incoming = ref(null),
  uploading = ref(false),
  file = ref(null),
  restoreSettings = ref(true)
function download(p) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(project(p.items, p.settings || props.settings), null, 2)], {
      type: 'application/json',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = '智居-' + p.name + '.zhijv.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
function fileSelected(e) {
  const source = e.target.files[0]
  e.target.value = ''
  if (source) load(source)
}
async function load(source) {
  notice.value = ''
  uploading.value = true
  try {
    if (source?.size > 250000) throw Error('文件超过 250 KB')
    const text = source ? await source.text() : example
    const doc = parseFloorText(text)
    if (doc?.format === 'zhijv-floor') {
      emit('open', customSource(doc))
      return
    }
    const data = await props.parseProject(doc)
    if (data.external) {
      emit('open', { plan: data.external, text })
      return
    }
    incoming.value = { id: 'import', name: source.name.slice(0, 60), ...data }
    left.value = 'now'
    right.value = 'import'
    notice.value = '已载入预览，确认应用后才会更改当前图纸。'
  } catch (e) {
    notice.value = e instanceof SyntaxError ? '文件不是有效的 JSON。' : e.message
  } finally {
    uploading.value = false
  }
}

const versions = ref([])
const stamp = (time) =>
  new Date(time).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const plans = ref([]),
  notice = ref(''),
  name = ref(''),
  nameInput = ref(null),
  removeId = ref(''),
  paths = ref(),
  dialog = ref()
const archive = computed(() => !props.compare && !props.preview && !props.saveMode)
const showSample=ref(props.sampleActive)
const displayComparison=computed(()=>!archive.value || showSample.value || incoming.value)
const expanded = ref(false)
const run = computed(() => (props.compare ? null : props.preview?.optimization))
const trials = computed(() => {
  if (!props.preview || props.compare) return []
  const rows = run.value?.alternatives || [{ name: 'AI 试摆', ...props.preview }]
  return rows.map((p, i) => ({
    ...p,
    ...(p.metrics ? {name:'方案 ' + 'ABC'[p.order ?? i] + (i ? '' : ' · 推荐')} : {}),
    id: i === 0 ? 'preview' : 'candidate-' + i,
    settings: props.preview.settings,
    trial: true,
  }))
})
const left = ref(props.compare ? 'before' : 'now'),
  right = ref(props.compare ? 'now' : props.preview ? trials.value.find(t=>t.candidateId===props.preview.candidateId)?.id || 'preview' : '')
function constraintNames(ids) {
  return ids.map((id) => objects[(props.items.find(i=>i.id===id) || props.preview.items.find(i=>i.id===id))?.key]?.[0] || '家具').join('、')
}
function pickTrial(p) {
  left.value = 'now'
  right.value = p.id
  notice.value = ''
}
const choices = computed(() => [
  { id: 'now', name: '当前图纸', items: props.items },
  ...trials.value,
  ...(props.previous ? [{ id: 'before', name: '上次修改前', items: props.previous }] : []),
  ...[incoming.value, saved.value].filter(Boolean),
  ...plans.value,
  ...versions.value.map((row) => ({ ...row, name: stamp(row.created) + ' · ' + row.name })),
])
const chosen = (id) => choices.value.find((p) => p.id === id)
const view = ref(!props.compare && props.preview?.analysisSettings?.view || 'layout')
const highlights = computed(() => (other.value ? changedIds(current.value.items, other.value.items) : []))
const chosenSettings = computed(() => {
  const trial = selectedTrial.value
  if (trial) return props.preview.analysisSettings || trial.settings
  return restoreSettings.value
    ? other.value?.settings || current.value?.settings || props.settings
    : props.settings
})

const current = computed(() => chosen(left.value)),
  other = computed(() => chosen(right.value))
const selectedTrial = computed(() => [other.value, current.value].find((p) => p?.trial))
const a = computed(() => simulate(current.value.items, chosenSettings.value))
const b = computed(() => other.value && simulate(other.value.items, chosenSettings.value))
const walk = computed(() => b.value && compareRoutes(a.value, b.value))
const checks = computed(() => selectedTrial.value?.checks || [])
const priorityCheck = computed(
  () => checks.value.find((c) => c.priority && c.width === chosenSettings.value.width)?.priority,
)
const columns = computed(() =>
  [current.value, other.value].filter(Boolean).map((p, i) => {
    const result = i ? b.value : a.value
    return {
      p,
      result: { ...result, view: view.value, heatMode: 'absolute' },
      heat: Math.round(traffic(result).max * 10) / 10,
    }
  }),
)
const delta = (n) => (n > 0 ? '+' + n : String(n))
const diff = computed(() => {
  if (!other.value) return []
  const changes = []
  for (const item of other.value.items) {
    const before = current.value.items.find((o) => o.id === item.id)
    const label = objects[item.key][0]
    if (!before) changes.push('新增' + label)
    else {
      const dx = item.x - before.x,
        dy = item.y - before.y,
        rot = ((item.angle - before.angle + 540) % 360) - 180
      if (dx || dy || rot)
        changes.push(
          label +
            [
              dx ? (dx > 0 ? '右移' : '左移') + Math.abs(dx) + ' mm' : '',
              dy ? (dy > 0 ? '下移' : '上移') + Math.abs(dy) + ' mm' : '',
              rot ? '旋转 ' + rot + '°' : '',
            ]
              .filter(Boolean)
              .join('、'),
        )
    }
  }
  for (const o of current.value.items)
    if (!other.value.items.some((i) => i.id === o.id)) changes.push('移除' + objects[o.key][0])
  return changes
})
onMounted(async () => {
  dialog.value.showModal()
  if (props.saveMode) nameInput.value?.focus()
  try {
    floorRows.value=savedFloors(localStorage)
    if(props.floorDoc)name.value=props.floorName
    const rows = JSON.parse(localStorage.getItem(key) || '[]')
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (p) =>
          p &&
          typeof p.id === 'string' &&
          /^[-a-f0-9]{36}$/.test(p.id) &&
          typeof p.name === 'string' &&
          Array.isArray(p.items) &&
          p.items.every(
            (i) => i && Object.hasOwn(objects, i.key) && [i.x, i.y, i.angle].every(Number.isInteger),
          ),
      )
    )
      throw Error()
    plans.value = rows.map((p) => ({ ...p, settings: p.settings ? options(p.settings) : null }))
    const previousSave = JSON.parse(localStorage.getItem(recoveryKey) || 'null')
    if (
      previousSave?.id === 'auto' &&
      Array.isArray(previousSave.items) &&
      previousSave.items.every(
        (i) =>
          i &&
          typeof i.key === 'string' &&
          Object.hasOwn(objects, i.key) &&
          [i.x, i.y, i.angle].every(Number.isInteger),
      ) &&
      changedIds(previousSave.items, props.items).length
    )
      saved.value = { ...previousSave, settings: options(previousSave.settings) }
    if (archive.value) {
      right.value = saved.value?.id || rows.find((row) => changedIds(row.items, props.items).length)?.id || ''
      if (!right.value && props.previous) {
        left.value = 'before'
        right.value = 'now'
      }
      if (!right.value) right.value = rows[0]?.id || ''
    }
  } catch {
    notice.value = '无法读取本机方案，请检查浏览器存储。'
  }
  if (props.saveMode) return
  try {
    versions.value = readVersions(localStorage)
  } catch {
    notice.value = '无法读取历史版本。'
  }
  paths.value = await (await apiFetch('/plan.json')).json()
})
function store(rows) {
  try {
    localStorage.setItem(key, JSON.stringify(rows))
    plans.value = rows
    return true
  } catch {
    notice.value = '无法保存，请检查浏览器的本地存储权限或可用空间。'
    return false
  }
}
function save(candidate) {
  const title =
    name.value.trim() ||
    (candidate ? selectedTrial.value.name : '布局方案') + ' · ' + (plans.value.length + 1)
  if (plans.value.some((p) => p.name === title) || floorRows.value.some(p=>p.name===title)) {
    notice.value = '已有同名方案，请换个名字。'
    return
  }
  const id = crypto.randomUUID()
  if(props.floorDoc){
    try{
      const rows=savedFloors(localStorage)
      if(rows.some(r=>r.name===title)){notice.value='已有同名方案，请换个名字。';return}
      localStorage.setItem(savedFloorsKey,JSON.stringify([{name:title,id,doc:props.floorDoc,prefs:props.prefs},...rows]))
      emit('saved',title)
    }catch{notice.value='本机存储不可用，请导出文件备份。'}
    return
  }
  const row = {
    id,
    name: title,
    prefs: props.prefs,
    items: candidate ? selectedTrial.value.items : props.items,
    settings: candidate ? selectedTrial.value.settings : props.settings,
  }
  if (!store([row, ...plans.value])) return
  if (props.saveMode) return emit('saved', title)
  if (!right.value) right.value = id
  name.value = ''
  notice.value = '已保存「' + title + '」'
}
function remove(id) {
  if (removeId.value !== id) {
    removeId.value = id
    return
  }
  if (id.startsWith('v-')) {
    try {
      const rest = readVersions(localStorage).filter((row) => row.id !== id)
      localStorage.setItem(versionsKey, JSON.stringify(rest))
      versions.value = rest
    } catch {
      notice.value = '无法删除历史版本。'
      return
    }
  } else if (!store(plans.value.filter((p) => p.id !== id))) return
  if (left.value === id) {
    left.value = 'now'
    if (right.value === 'now') right.value = choices.value.find((p) => p.id !== 'now')?.id || ''
  }
  if (right.value === id) right.value = choices.value.find((p) => p.id !== left.value)?.id || ''
  removeId.value = ''
  notice.value = '方案已删除'
}
function pick(side, id) {
  notice.value = ''
  removeId.value = ''
  if (side === 'left') {
    if (id === right.value) right.value = left.value
    left.value = id
  } else {
    if (id === left.value) left.value = right.value
    right.value = id
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="library"
    :class="{ optimizer: run, saving: saveMode, compact: !displayComparison }"
    aria-labelledby="library-title"
    @cancel.prevent="emit('close')"
  >
      <div class="library-top">
        <h3 id="library-title" v-if="run"><WandSparkles />{{ run.spatial ? "空间试摆" : run.guidance ? "布局建议" : "通行优化" }}</h3>
        <h3 id="library-title" v-else>
          {{ compare ? '修改前后对比' : preview ? 'AI 候选方案' : saveMode ? '保存当前方案' : '方案库' }}
        </h3>
        <ChoiceMenu
          v-if="!saveMode && displayComparison"
          class="view-choice"
          label="对比视图"
          v-model="view"
          :options="{ layout: '家具变化', ...modes }"
        />
        <button title="关闭方案库" @click="emit('close')"><X /></button>
      </div>
      <template v-if="run">
        <DecisionPanel v-if="trials[0]?.metrics" sample :rows="trials" :prefs="prefs" :current="trials.indexOf(selectedTrial)"
          @pick="pickTrial(trials[$event])" @change="emit('preferences',$event); pickTrial(trials[0])" />
        <div v-else class="trial-cards">
          <button
            v-for="p in trials"
            :key="p.id"
            :aria-pressed="selectedTrial?.id === p.id"
            @click="pickTrial(p)"
            :aria-label="p.name"
          >
            <template v-if="run.spatial">
              <strong>{{ p.name }}</strong>
              <small v-for="fact in p.facts" :key="fact">{{ fact }}</small>
            </template>
            <template v-else>
            <span>{{ p.name }}</span><strong>{{ p.stats.score }} <small>分</small></strong>
            <small
              ><template v-if="p.day">等待 {{ p.day.seconds }} 秒 · </template><template v-else>移动 {{ p.actions.length }} 件 · </template>
              <span style="white-space: nowrap">{{ p.moveMm / 10 }} cm</span></small
            >
            </template>
          </button>
        </div>
        <Guidance v-if="run.guidance && selectedTrial" :info="run.guidance"
          :before="current.id === 'now' ? a : null" :after="other?.trial ? b : null"
          :facts="selectedTrial.facts" :changes="selectedTrial.changes" />
        <div v-else-if="selectedTrial && !run.spatial" class="rationale">
          <b>{{ selectedTrial.name }}</b> {{ selectedTrial.reason }}。
          <span v-if="selectedTrial.stats.issues" class="loss">仍有 {{ selectedTrial.stats.issues }} 处冲突。</span>
          <span v-if="selectedTrial.stats.trips < selectedTrial.stats.total"
            >仍有 {{ selectedTrial.stats.total - selectedTrial.stats.trips }} 次行程受阻。</span
          >
        </div>
        <DayResult :run="run" :row="selectedTrial" />
      </template>
      <form v-if="saveMode" @submit.prevent="save(false)">
        <label
          >方案名称
          <input ref="nameInput" v-model="name" maxlength="32" placeholder="布局方案" />
        </label>
        <p v-if="notice" role="alert">{{ notice }}</p>
        <div class="save-row"><span>保存在此浏览器</span><button class="primary">保存</button></div>
      </form>
      <template v-else>
        <div class="library-form" v-if="archive">
          <input
            ref="file"
            hidden
            type="file"
            accept=".opencalque,.json"
            aria-label="载入户型文件"
            @change="fileSelected"
          />
          <button @click="file.click()" :disabled="uploading"><Upload />加载户型</button>
          <button @click="load()" :disabled="uploading">一居室示例</button>
          <button @click="emit('sample')">三居室样板房</button>
        </div>
        <div v-if="archive && floorRows.length" class="saved-floors">
          <h4>本机户型</h4>
          <div v-for="row in floorRows" :key="row.id">
            <button @click="openSavedFloor(row)"><strong>{{row.name}}</strong><ArrowRight/></button>
            <button :aria-label="'删除'+row.name" title="删除本机副本" @click="deleteFloor(row)">
              <Trash2/>{{removeId===row.id?'确认删除':''}}
            </button>
          </div>
        </div>
        <p v-if="!displayComparison && notice" role="status">{{notice}}</p>
        <button v-if="archive && !sampleActive" @click="showSample=!showSample">
          三居室样板房 · 已存方案与历史版本 <ChevronDown/>
        </button>
        <template v-if="displayComparison">
        <h4 v-if="archive && sampleActive">三居室样板房 · 方案对比</h4>
        <details v-if="archive && versions.length" class="notes history">
          <summary>历史版本 · {{ versions.length }} 份</summary>
          <p>本机保留最近 40 份，点击版本与当前布局对比，确认应用后恢复。</p>
          <div class="version-list">
            <button
              v-for="row in versions"
              :key="row.id"
              :aria-pressed="right === row.id"
              @click="pickTrial(row)"
            >
              <strong>{{ row.name }}</strong><span>{{ stamp(row.created) }}</span
              ><small>{{ scenarios[row.settings.scene].name }} · {{ row.settings.width / 10 }} cm</small>
            </button>
          </div>
        </details>
        <p role="status" v-if="error || notice">{{ error || notice }}</p>
        <div v-if="!selectedTrial && (other?.settings || current?.settings)" class="library-meta">
          <label
            ><input type="checkbox" v-model="restoreSettings" />使用{{
              other?.settings ? '右' : '左'
            }}侧保存的模拟参数</label
          >
        </div>
        <div class="plan-columns">
          <article v-for="({ p, result: r }, i) in columns" :key="p.id">
            <div class="plan-title">
              <i v-if="other && view === 'layout'" :class="{ after: i }"></i>
              <ChoiceMenu
                :label="i ? '右侧方案' : '左侧方案'"
                :modelValue="p.id"
                :options="choices.map((o) => ({ value: o.id, label: o.name }))"
                @update:modelValue="pick(i ? 'right' : 'left', $event)"
              />
              <button
                v-if="p.id.startsWith('v-') || plans.some((row) => row.id === p.id)"
                title="删除方案"
                @click="remove(p.id)"
              >
                <Trash2 />{{ removeId === p.id ? '确认删除' : '' }}
              </button>
              <button :title="'下载' + p.name" @click="download(p)"><Download /></button>
            </div>
            <svg v-if="paths" viewBox="-200 -200 12400 9400" class="thumb">
              <rect width="12000" height="9000" fill="#f8f4ed" />
              <g v-html="view === 'layout' ? paths.base : paths.open" />
              <g
                v-for="item in p.items.filter((v) => !v.fixed)"
                :key="item.id"
                :transform="
                  'translate(' +
                  item.x +
                  ' ' +
                  item.y +
                  ') rotate(' +
                  item.angle +
                  ') translate(' +
                  offset(item.key, 0)
                    .map((v) => -v)
                    .join(' ') +
                  ')'
                "
                v-html="paths[item.key]"
              />
              <g
                v-if="view === 'layout'"
                :stroke="i ? '#007e68' : '#d75b1e'"
                :fill="i ? '#10bd96' : '#fb995a'"
                stroke-width="48"
                fill-opacity=".28"
              >
                <template v-for="obj in p.items.filter((obj) => highlights.includes(obj.id))" :key="obj.id">
                  <polygon v-for="poly in footprint(obj)" :points="poly.join(' ')" />
                </template>
              </g>
              <FlowLayer v-else :result="r" :focus="-1" :motion="false" />
            </svg>
            <div class="score-line">
              空间质量 <strong>{{ r.quality.score }}</strong>分
              <span
                v-if="i && r.quality.score !== a.quality.score"
                :class="r.quality.score > a.quality.score ? 'gain' : 'loss'"
              >
                {{ delta(r.quality.score - a.quality.score) }}
              </span>
              <small>可达路线 {{ r.passed }} / {{ r.routes.length }}</small>
            </div>
          </article>
        </div>
        <div v-if="other" class="changes">
          <span>{{ diff.length > 1 ? diff.length + ' 件家具变动' : diff[0] || '两份布局相同' }}</span>
          <span v-if="walk.gained.length" class="gain">恢复通行 {{ walk.gained.length }} 条</span>
          <span v-if="walk.lost.length" class="loss">新增受阻 {{ walk.lost.length }} 条</span>
          <span v-if="b.quality.warnings !== a.quality.warnings"
            >使用受限 {{ a.quality.warnings }} → {{ b.quality.warnings }} 处</span
          >
        </div>
        <TaskProgress :events="selectedTrial?.trace" />
        <Verification :result="selectedTrial?.verification" />
        <div class="comparison-tools">
          <button v-if="selectedTrial?.candidateId" @click="emit('continue',selectedTrial)">基于此方案继续调整</button>
          <button :aria-expanded="expanded" @click="expanded = !expanded">详细指标 <ChevronDown /></button>
          <button v-if="preview && !compare" @click="emit('discard')">放弃试摆</button>
          <button v-if="selectedTrial" @click="save(true)"><BookmarkPlus />保存试摆</button>
          <template v-for="{ p } in columns" :key="p.id">
            <button
              v-if="p.id !== 'now'"
              class="primary"
              :disabled="busy || uploading"
              @click="emit('apply', p.items, p.trial ? p.settings : chosenSettings, p.prefs, p.candidateId)"
            >
              {{
                p.trial
                  ? run
                    ? '确认应用' + p.name
                    : '确认应用 AI 方案'
                  : p.id === 'before'
                    ? '恢复修改前'
                    : columns.every((c) => c.p.id !== 'now')
                      ? '应用' + (p.id === left ? '左' : '右') + '侧方案'
                      : '应用此方案'
              }}
              <ArrowRight />
            </button>
          </template>
        </div>
        <section v-if="expanded" class="report">
          <b
            >{{ scenarios[chosenSettings.scene].name }} · {{ chosenSettings.width / 10 }} cm ·
            {{ chosenSettings.speed }} m/s</b
          >
          <p v-if="diff.length > 1">{{ diff.join('，') }}</p>
          <p v-if="walk?.gained.length">恢复通行 · {{ walk.gained.join('、') }}</p>
          <p v-if="walk?.lost.length">新增受阻 · {{ walk.lost.join('、') }}</p>
          <p v-if="other">{{ walkLabel(walk) }}</p>
          <p v-if="view === 'heat'">固定色阶 0–{{ chosenSettings.heatLimit }} 次</p>
          <div class="plan-columns">
            <article v-for="{ p, result: r, heat } in columns" :key="p.id">
              <b>{{ p.name }}</b>
              <div class="metric">
                <span>可达路线 {{ r.passed }} / {{ r.routes.length }}</span
                ><span>可达行程 {{ r.tripsOk }} / {{ r.total }}</span
                ><span v-if="!other">累计 {{ r.meters }} m</span>
              </div>
              <div class="metric" style="flex-wrap: wrap">
                <span v-for="profile in r.profiles"
                  >{{ profile.width / 10 }} cm · {{ profile.passed }} / {{ profile.routes.length }}</span
                >
              </div>
              <div class="metric">
                <span>热度峰值 {{ heat }} 次</span><span>使用受限 {{ r.quality.warnings }} 处</span
                ><span>冲突 {{ r.issues.length }} 处</span>
              </div>
              <div class="metric" v-if="view === 'crowd'">
                <template v-if="crowd(r).walkers.length"
                  ><span>等待 {{ crowd(r).delayed }} 人</span><span>共等待 {{ crowd(r).wait }} s</span
                  ><span>全部到达 {{ crowd(r).seconds }} s</span></template
                >
                <span v-else>无可达行程</span>
              </div>
              <div v-for="f in r.quality.factors">{{ f.label }} · {{ f.points }} / {{ f.max }}</div>
              <div v-for="route in r.routes">
                {{ route.name }} · {{ route.reason || route.meters + ' m' }}
                {{ route.gap ? ' · ' + route.gap.pair.join(' / ') + ' ' + route.gap.mm + ' mm' : '' }}
              </div>
              <div v-for="z in r.zones.filter((z) => z.hits.length)">
                {{ z.room }} · {{ z.name }}{{ z.label }}受{{ z.hits.join('、') }}影响
              </div>
              <div v-for="issue in r.issues">{{ issue }}</div>
            </article>
          </div>
        </section>
        <details v-if="run && !run.spatial" class="audit">
          <summary>
            诊断与复测记录 · {{ run.rounds.filter((r) => r.count).length }} 轮搜索 · {{ run.tested }} 套{{
              checks.length ? ' · ' + checks.length + ' 组场景与宽度通过复核' : ''
            }}
          </summary>
          <template v-if="checks.length">
            <b>{{ selectedTrial.name }} 相对原图</b>
            <div class="fact" v-if="priorityCheck">
              重点路线 · {{ priorityCheck.name }} ·
              {{ priorityCheck.before == null ? '受阻' : priorityCheck.before + ' m' }} →
              {{ priorityCheck.after == null ? '受阻' : priorityCheck.after + ' m' }} · 绕行上限
              {{ chosenSettings.maxDetour }}%
            </div>
            <table>
              <thead>
                <tr>
                  <th>场景</th>
                  <th>宽度</th>
                  <th>可达路线</th>
                  <th>共同可达</th>
                  <th>累计步行 (m)</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="c in checks"
                  :key="c.scene + c.width"
                  :class="{ active: c.width === chosenSettings.width && c.scene === chosenSettings.scene }"
                >
                  <td>{{ scenarios[c.scene].name }}</td>
                  <td>{{ c.width / 10 }} cm</td>
                  <td>{{ c.before }} → {{ c.after }} / {{ c.total }}</td>
                  <td>{{ c.common }} 次</td>
                  <td>
                    {{
                      c.common ? Math.round(c.left * 10) / 10 + ' → ' + Math.round(c.right * 10) / 10 : '—'
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
            <div>
              逐条检查原本可达的路线。任一组新增受阻路线，或共同可达行程的累计步行增加超过
              {{ run.detourLimit }}%，即排除该方案。本次因此排除 {{ run.rejected }} 套。
            </div>
          </template>
          <div v-for="fact in selectedTrial?.facts" class="fact">{{ fact }}</div>
          <div v-for="note in run.notes">· {{ note }}</div>
          <div v-for="round in run.rounds">
            {{ round.title }} · 复测 {{ round.count }} 套 · 当前优选 {{ round.score }} 分
          </div>
          <div v-if="run.limits.onlyIds">只移动 {{ constraintNames(run.limits.onlyIds) }}</div>
          <div v-if="run.limits.lockedIds.length">锁定 {{ constraintNames(run.limits.lockedIds) }}</div>
          <p>
            限定原房间内移动，每件最多 {{ run.limits.maxMoveMm }} mm，每套最多
            {{ run.limits.maxItems }}
            件。{{ run.day ? "对以下空间筛选结果再按家庭全天作息排序。" : "" }}优先恢复重点路线，再比较各档可达行程、重点路线长度、通行余量、质量分和移动成本。只展示复测有改善的方案。
          </p>
        </details>
        </template>
      </template>
  </dialog>
</template>
<style scoped>
.library.compact { width:min(540px,95vw); }
.saved-floors>div { display:flex; align-items:center; border-bottom:1px solid var(--line); }
.saved-floors button:first-child { flex:1; justify-content:space-between; overflow-wrap:anywhere; }
.saved-floors button:last-child { color:var(--muted); flex:none; }
.saved-floors button:last-child:hover { color:#ae4629; }

.version-list {
  max-height: 160px;
  overflow: auto;
  margin: 6px 0;
}
.version-list button {
  width: 100%;
  justify-content: space-between;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ink);
  border-bottom: 1px solid var(--line);
}
.version-list button[aria-pressed='true'] {
  background: var(--tint);
  color: var(--accent);
}
.version-list button small {
  font-size: 12px;
}
.history summary {
  color: var(--accent);
}

.library {
  width: min(960px, 96vw);
  border: 0;
  color: var(--ink);
  padding: 22px 26px;
  border-radius: 18px;
  max-height: 94dvh;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.library::backdrop {
  background: #17133270;
}
.library-top,
.library-meta,
.library-form,
.metric {
  display: flex;
  align-items: center;
  gap: 10px;
}
.library-top h3 {
  margin: 0;
  font-size: 19px;
}
.library-top {
  position: sticky;
  top: -22px;
  background: white;
  z-index: 2;
  padding: 14px 0;
  margin: -8px 0 10px;
  border-bottom: 1px solid var(--line);
}
.library-top h3 {
  margin-right: auto;
}
.library-top button {
  padding: 8px;
}
.library-top span,
.library-meta,
p {
  color: var(--muted);
  font-size: 12px;
}
.library-form,
.library-meta {
  margin: 12px 0;
  flex-wrap: wrap;
}
.library-form button {
  font-size: 13px;
  background: var(--tint);
  color: var(--accent);
}
input {
  color: var(--ink);
  background: white;
  padding: 8px;
  border: 1px solid #dcdde8;
  border-radius: 7px;
  font: inherit;
  min-width: 0;
  max-width: 60%;
}
.gain {
  color: #08745b;
}
.loss {
  color: #b43e21;
}
.library.saving {
  width: min(390px, 94vw);
}
.saving label {
  display: grid;
  gap: 7px;
  margin: 20px 0;
}
.saving input {
  max-width: 100%;
  padding: 10px;
}
.saving p {
  color: #b43e21;
}
.save-row,
.score-line,
.plan-title,
.comparison-tools,
.changes {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--muted);
}
.save-row {
  justify-content: space-between;
}
.plan-title {
  height: 42px;
  margin-bottom: 6px;
}
.plan-title i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #d75b1e;
  flex: none;
}
.plan-title i.after {
  background: #007e68;
}
.plan-title .choice {
  margin-right: auto;
}
.plan-title :deep(.choice-toggle) {
  border: 0;
  font-size: 15px;
  padding: 5px 6px;
  font-weight: 600;
}
.plan-title button {
  padding: 6px;
  white-space: nowrap;
}
.score-line {
  padding: 12px 0;
  font-variant-numeric: tabular-nums;
}
.score-line strong {
  color: var(--ink);
  font-size: 24px;
  line-height: 32px;
  margin: 0 -3px 0 3px;
}
.score-line small {
  margin-left: auto;
  font-size: inherit;
}
.score-line span {
  font-weight: 600;
  margin-left: 3px;
}
.changes {
  gap: 4px 20px;
  flex-wrap: wrap;
  color: var(--ink);
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
.comparison-tools {
  flex-wrap: wrap;
  margin-top: 4px;
}
.comparison-tools button:first-child {
  margin: 0 auto 0 -10px;
}
.comparison-tools [aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.report {
  margin-top: 15px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.report article {
  margin-top: 14px;
  font-size: 12px;
  line-height: 1.9;
  color: var(--muted);
}
.report b {
  color: var(--ink);
}
@media (max-width: 600px) {
  .library-top {
    top: -13px;
    padding: 10px 0;
    gap: 4px;
  }
  .library-top h3 {
    font-size: 16px;
  }
  .comparison-tools button {
    padding: 8px;
    font-size: 12px;
  }
  .plan-title {
    height: 34px;
  }
  .score-line {
    padding: 6px 0;
  }
}
.audit table {
  border-collapse: collapse;
  width: 100%;
  font-size: clamp(10px, 2.75vw, 12px);
  text-align: left;
  font-variant-numeric: tabular-nums;
  margin: 6px 0;
}
.audit th,
.audit td {
  border-bottom: 1px solid var(--line);
  padding: 3px clamp(1px, 0.6vw, 8px);
}
.audit tr.active {
  color: #264d93;
  background: var(--tint);
  font-weight: 600;
}
.plan-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
  gap: 18px;
  justify-items: center;
}
article {
  width: 100%;
  max-width: 470px;
  min-width: 0;
}
.thumb {
  display: block;
  width: 100%;
  max-height: 37vh;
  padding: 14px;
  aspect-ratio: 1.32;
  background: #f7f8fb;
  border-radius: 10px;
}
@media (max-width: 785px) {
  .plan-columns { gap: 8px; }
  .thumb { max-height: 22dvh; padding: 8px; }
  .changes { gap: 4px 12px; font-size: 12px; padding: 10px 0; }
}
.metric {
  justify-content: space-between;
  padding: 7px 2px;
  font-size: 12px;
  border-bottom: 1px solid var(--line);
}
p {
  margin: 10px 0 0;
}
@media (max-width: 600px) {
  .library {
    padding: 13px;
  }
  .library-form {
    gap: 5px;
  }
  .library-form button {
    padding: 7px;
  }

  .metric {
    gap: 2px;
    font-size: 11px;
  }
}
.library-meta input {
  vertical-align: middle;
}
.library-top h3 {
  white-space: nowrap;
}
@media (max-width: 600px) {
  .library-form button {
    font-size: 12px;
  }
  .library-top span {
    font-size: 10px;
  }
}
.optimizer .library-top h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #264d93;
}
.trial-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 12px 0;
}
.trial-cards button {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 8px;
  padding: 10px 14px;
  color: #454a62;
  text-align: left;
  background: #fafbfe;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.trial-cards span {
  font-weight: 650;
}
.trial-cards strong {
  grid-row: span 2;
  font-size: 23px;
  letter-spacing: -0.5px;
}
.trial-cards small {
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
.trial-cards button[aria-pressed='true'] {
  background: var(--tint);
  border-color: #285fde;
  color: #285fde;
  box-shadow: inset 0 0 0 1px #b9cef4;
}
.trial-cards button:hover {
  border-color: #285fde;
}
.rationale {
  font-size: 13px;
  color: #424760;
  line-height: 1.75;
}
.rationale b {
  color: #08745b;
  margin-right: 6px;
}
.audit {
  margin-top: 4px;
  font-size: 12px;
  color: #686982;
  line-height: 1.8;
}
.fact {
  color: #08745b;
  font-weight: 600;
}
.audit summary {
  color: var(--accent);
  cursor: pointer;
  display: list-item;
}
.optimizer .thumb {
  max-height: 29vh;
}
@media (max-width: 650px) {
  .trial-cards {
    gap: 5px;
  }
  .trial-cards button {
    display: flex;
    flex-direction: column;
    align-items: start;
    padding: 6px;
    font-size: 12px;
  }
  .trial-cards small {
    font-size: 10px;
  }
  .trial-cards strong {
    font-size: 18px;
  }
  .optimizer .thumb {
    max-height: 22vh;
  }
  .optimizer .library-top {
    gap: 5px;
  }
}
</style>
