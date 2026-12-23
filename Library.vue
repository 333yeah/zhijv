<script setup>
import { ref, computed, onMounted } from 'vue'
import { X, Trash2, BookmarkPlus, ArrowRight, Upload, Download, WandSparkles } from '@lucide/vue'
import { crowd } from './crowd'
import { compareRoutes, walkLabel } from './comparison.js'
import { modes, scenarios, simulate, traffic, options } from './simulation'
import { archiveKey, recoveryKey, changedIds, project, readVersions, versionsKey } from './projects'
import { offset, objects, footprint } from './layout'
import example from './docs/two-room.opencalque?raw'
import ImportedPlan from './ImportedPlan.vue'
import FlowLayer from './FlowLayer.vue'
const props = defineProps([
  'items',
  'preview',
  'settings',
  'busy',
  'error',
  'previous',
  'compare',
  'parseProject',
  'saveMode',
])
const emit = defineEmits(['close', 'apply', 'discard'])
const key = archiveKey
const external = ref(null)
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
    const data = await props.parseProject(JSON.parse(text))
    if (data.external) {
      external.value = { plan: data.external, text }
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
const run = computed(() => (props.compare ? null : props.preview?.optimization))
const trials = computed(() => {
  if (!props.preview || props.compare) return []
  const rows = run.value?.alternatives || [{ name: 'AI 试摆', items: props.preview.items }]
  return rows.map((p, i) => ({
    ...p,
    id: i === 0 ? 'preview' : 'candidate-' + i,
    settings: props.preview.settings,
    trial: true,
  }))
})
const left = ref(props.compare ? 'before' : 'now'),
  right = ref(props.compare ? 'now' : props.preview ? 'preview' : '')
function constraintNames(ids) {
  return ids.map((id) => objects[props.items.find((i) => i.id === id).key][0]).join('、')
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
const view = ref('layout')
const highlights = computed(() => (other.value ? changedIds(current.value.items, other.value.items) : []))
const chosenSettings = computed(() => {
  const trial = selectedTrial.value
  if (trial) return trial.settings
  return restoreSettings.value
    ? other.value?.settings || current.value?.settings || props.settings
    : props.settings
})

const current = computed(() => chosen(left.value)),
  other = computed(() => chosen(right.value))
const selectedTrial = computed(() => [other.value, current.value].find((p) => p?.trial))
const higher = computed(() =>
  trials.value.find(
    (p) => p.stats?.score > trials.value[0].stats.score && p.actions.length > trials.value[0].actions.length,
  ),
)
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
    if (!right.value) right.value = saved.value?.id || rows[0]?.id || (props.previous ? 'before' : '')
  } catch {
    notice.value = '无法读取本机方案，请检查浏览器存储。'
  }
  try {
    versions.value = readVersions(localStorage)
  } catch {
    notice.value = '无法读取历史版本。'
  }
  paths.value = await (await fetch('/plan.json')).json()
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
  if (plans.value.some((p) => p.name === title)) {
    notice.value = '已有同名方案，请换个名字。'
    return
  }
  const id = crypto.randomUUID()
  const row = {
    id,
    name: title,
    items: candidate ? selectedTrial.value.items : props.items,
    settings: candidate ? selectedTrial.value.settings : props.settings,
  }
  if (!store([row, ...plans.value])) return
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
    :class="{ optimizer: run }"
    aria-label="方案库"
    @cancel.prevent="emit('close')"
  >
    <ImportedPlan v-if="external" :source="external" @back="external = null" />
    <template v-else>
      <div class="library-top">
        <h3 v-if="run"><WandSparkles />通行优化</h3>
        <h3 v-else>{{ compare ? '修改前后对比' : preview ? 'AI 候选方案' : saveMode ? '保存当前方案' : '方案库' }}</h3>
        <span v-if="run"
          >{{ run.rounds.filter((r) => r.count).length }} 轮搜索 · 复测 {{ run.tested }} 套 · 保留
          {{ trials.length }} 套</span
        >
        <span v-else>保存在此浏览器 · {{ plans.length }} 份</span
        ><button title="关闭方案库" @click="emit('close')"><X /></button>
      </div>
      <template v-if="run">
        <div class="trial-cards">
          <button
            v-for="p in trials"
            :key="p.id"
            :aria-pressed="selectedTrial?.id === p.id"
            @click="pickTrial(p)"
            :aria-label="p.name"
          >
            <span>{{ p.name }}</span><strong>{{ p.stats.score }} <small>分</small></strong>
            <small
              >移动 {{ p.actions.length }} 件 ·
              <span style="white-space: nowrap">{{ p.moveMm / 10 }} cm</span></small
            >
          </button>
        </div>
        <div v-if="selectedTrial" class="rationale">
          <b>{{ selectedTrial.name }}</b> {{ selectedTrial.reason }}。<template
            v-if="selectedTrial.id === 'preview' && higher"
            >与 {{ higher.stats.score }} 分方案相比，少移动
            {{ higher.actions.length - selectedTrial.actions.length }} 件家具。</template
          >
          <span v-if="selectedTrial.stats.trips < selectedTrial.stats.total"
            >仍有 {{ selectedTrial.stats.total - selectedTrial.stats.trips }} 次行程受阻。</span
          >
        </div>
        <details class="audit">
          <summary>
            诊断与复测记录{{ checks.length ? ' · ' + checks.length + ' 组场景与宽度通过复核' : '' }}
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
            件。优先恢复重点路线，再比较各档可达行程、重点路线长度、通行余量、质量分和移动成本。只展示复测有改善的方案。
          </p>
        </details>
      </template>
      <div class="library-form" v-if="!run">
        <input
          ref="file"
          hidden
          type="file"
          accept=".opencalque,.json"
          aria-label="载入户型文件"
          @change="fileSelected"
        />
        <button @click="file.click()" :disabled="uploading"><Upload />加载户型</button>
        <button @click="load()" :disabled="uploading" v-if="!compare && !preview">一居室示例</button>
        <button @click="download(choices[0])"><Download />下载项目</button>
        <input ref="nameInput" v-model="name" @keydown.enter.prevent="!$event.isComposing && save(false)" maxlength="32" placeholder="方案名称" aria-label="方案名称" />
        <button @click="save(false)"><BookmarkPlus />保存当前</button>
        <button v-if="selectedTrial" @click="save(true)">保存试摆</button>
        <button v-if="preview && !compare" @click="emit('discard')">放弃试摆</button>
      </div>
      <details v-if="!run && versions.length" class="notes history">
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
      <div class="library-meta">
        <button v-if="run && selectedTrial" @click="save(true)" class="save-trial">
          <BookmarkPlus />保存所选
        </button>
        <button v-if="run" @click="emit('discard')">放弃试摆</button>
        {{ scenarios[chosenSettings.scene].name }} · {{ chosenSettings.width / 10 }} cm ·
        {{ chosenSettings.speed }} m/s
        <label v-if="!selectedTrial && (other?.settings || current?.settings)"
          ><input type="checkbox" v-model="restoreSettings" />使用{{
            other?.settings ? '右' : '左'
          }}侧保存参数对比及应用</label
        >
        <select aria-label="对比视图" v-model="view">
          <option value="layout">家具变化</option>
          <option v-for="(title, k) in modes" :value="k">{{ title }}</option>
        </select>
      </div>
      <div v-if="other" class="delta">
        <b>右侧相对左侧</b>
        <span>评分 {{ delta(b.quality.score - a.quality.score) }}</span
        ><span>可达行程 {{ a.tripsOk }} → {{ b.tripsOk }} 次</span>
        <span>使用受限 {{ a.quality.warnings }} → {{ b.quality.warnings }} 处</span>
        <span>{{ walkLabel(walk) }}</span>
        <div class="gain" v-if="walk.gained.length">恢复通行 · {{ walk.gained.join('、') }}</div>
        <div class="loss" v-if="walk.lost.length">新增受阻 · {{ walk.lost.join('、') }}</div>
        <div>{{ diff.join('，') || '两份布局相同' }}</div>
      </div>
      <div class="plan-columns">
        <article v-for="({ p, result: r, heat }, i) in columns" :key="p.id">
          <div class="library-form">
            <select
              :aria-label="i ? '右侧方案' : '左侧方案'"
              :value="p.id"
              @change="pick(i ? 'right' : 'left', $event.target.value)"
            >
              <option v-for="option in choices" :value="option.id">{{ option.name }}</option>
            </select>
            <button
              v-if="p.id.startsWith('v-') || plans.some((row) => row.id === p.id)"
              title="删除方案"
              @click="remove(p.id)"
            >
              <Trash2 />{{ removeId === p.id ? '确认删除' : '' }}
            </button>
            <strong>{{ r.quality.score }} 分</strong>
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
          <div class="metric" v-if="!run || view === 'heat'">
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
          <details class="notes">
            <summary>评分和路线详情</summary>
            <div v-for="f in r.quality.factors">{{ f.label }} · {{ f.points }} / {{ f.max }}</div>
            <div v-for="route in r.routes">
              {{ route.name }} · {{ route.reason || route.meters + ' m' }}
              {{ route.gap ? ' · ' + route.gap.pair.join(' / ') + ' ' + route.gap.mm + ' mm' : '' }}
            </div>
            <div v-for="z in r.zones.filter((z) => z.hits.length)">
              {{ z.room }} · {{ z.name }}{{ z.label }}受{{ z.hits.join('、') }}影响
            </div>
            <div v-for="issue in r.issues">{{ issue }}</div>
          </details>
          <div v-if="p.id !== 'now'" class="plan-actions">
            <button :title="'下载' + p.name" @click="download(p)"><Download /></button>
            <button
              class="primary"
              :disabled="busy || uploading"
              @click="emit('apply', p.items, chosenSettings)"
            >
              {{
                p.trial
                  ? run
                    ? '确认应用' + p.name
                    : '确认应用 AI 方案'
                  : p.id === 'before'
                    ? '恢复修改前'
                    : '应用此方案'
              }}
              <ArrowRight />
            </button>
          </div>
        </article>
      </div>
      <p>
        <span v-if="view === 'layout' && other">橙色标出左侧差异，绿色标出右侧差异。</span>
        {{
          other
            ? '步行距离仅比较两侧均可达的行程，按次数累计。'
            : '可加载智居项目 JSON 或单页 .opencalque 图纸。'
        }}{{
          view === 'heat' ? '两侧使用固定 0–' + chosenSettings.heatLimit + ' 次色阶。' : ''
        }}应用后可撤销。
      </p>
    </template>
  </dialog>
</template>
<style scoped>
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
  scrollbar-width: thin;
}
.library::backdrop {
  background: #17133270;
}
.library-top,
.library-meta,
.library-form,
.metric,
.delta {
  display: flex;
  align-items: center;
  gap: 10px;
}
.library-top h3 {
  margin: 0;
  font-size: 19px;
}
.library-top button,
.library-meta select,
.library-form strong {
  margin-left: auto;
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
.library-form strong {
  font-size: 19px;
  color: var(--accent);
}
input,
select {
  color: var(--ink);
  background: white;
  padding: 8px;
  border: 1px solid #dcdde8;
  border-radius: 7px;
  font: inherit;
  min-width: 0;
  max-width: 60%;
}
.library-form select {
  flex: 1;
  font-weight: 600;
}
.delta {
  background: var(--tint);
  padding: 10px 14px;
  color: #264d93;
  border-radius: 9px;
  font-size: 13px;
  flex-wrap: wrap;
  gap: 5px 18px;
}
.delta div {
  width: 100%;
  color: #515675;
}
.delta .gain {
  color: #08745b;
}
.delta .loss {
  color: #b43e21;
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
  max-height: 34vh;
  background: #f7f8fb;
  border-radius: 10px;
}
.metric {
  justify-content: space-between;
  padding: 7px 2px;
  font-size: 12px;
  border-bottom: 1px solid var(--line);
}
article .primary {
  width: 100%;
  padding: 8px;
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
  .library-form input {
    width: 100%;
    max-width: 100%;
  }
  .metric {
    gap: 2px;
    font-size: 11px;
  }
}
.plan-actions {
  display: flex;
  gap: 6px;
}
.library-form input:not([type='file']) {
  flex: 1;
  min-width: 116px;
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
.optimizer .library-meta {
  margin: 5px 0;
  gap: 7px;
  flex-wrap: wrap;
}
.optimizer .library-meta button {
  padding: 5px 8px;
  background: #f5f5fb;
}
.optimizer .library-meta .save-trial {
  color: var(--accent);
  font-weight: 600;
}
.optimizer .library-form {
  margin: 7px 0;
}
.optimizer .thumb {
  max-height: 29vh;
}
.optimizer .notes {
  margin: 6px 0;
}
.optimizer .delta {
  padding: 7px 12px;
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
  .optimizer .library-meta button {
    font-size: 11px;
  }
  .optimizer .thumb {
    max-height: 22vh;
  }
  .optimizer .library-top {
    gap: 5px;
  }
}
</style>
