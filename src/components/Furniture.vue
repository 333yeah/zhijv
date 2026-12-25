<script setup>
import { apiFetch } from '../utils/login.js'
import { computed, ref, onMounted } from 'vue'
import { Search, RotateCw, X } from '@lucide/vue'
import { catalog, offset } from '../../shared/layouts/layout.js'
const props = defineProps(['placing', 'angle', 'busy', 'direct'])
const emit = defineEmits(['choose', 'rotate', 'grab'])
const paths = ref({}),
  query = ref(''),
  group = ref('全部')
const groups = {
  客厅: ['sofa', 'coffee', 'couch', 'armchair'],
  餐厨: ['dining', 'chair', 'fridge'],
  卧室: ['bed', 'single', 'smallBed', 'night', 'wardrobe', 'closet'],
  书房: ['desk', 'largeDesk', 'office', 'shelf'],
}
const filtered = computed(() =>
  (groups[group.value] || Object.values(groups).flat()).filter((k) =>
    catalog[k][0].includes(query.value.trim()),
  ),
)
function start(e, k) {
  e.dataTransfer.setData('text/plain', k)
  e.dataTransfer.effectAllowed = 'copy'
  emit('choose', k)
}
onMounted(async () => (paths.value = await (await apiFetch('/plan.json')).json()))
</script>
<template>
  <div class="assets">
    <div class="search"><Search /><input aria-label="搜索家具" placeholder="搜索家具" v-model="query" /></div>
    <div class="profile">
      <button
        v-for="name in ['全部', ...Object.keys(groups)]"
        @click="group = name"
        :aria-pressed="name === group"
      >
        {{ name }}
      </button>
    </div>
    <div class="placing" v-if="placing">
      {{ catalog[placing][0] }} · {{ angle }}°
      <button title="旋转待放家具" @click="emit('rotate')"><RotateCw /></button
      ><button title="取消放置" @click="emit('choose', '')"><X /></button>
    </div>
    <p v-else>拖到图纸上，或先选家具再点击摆放位置。</p>
    <div class="cards">
      <button
        v-for="k in filtered"
        :key="k"
        :aria-label="'添加' + catalog[k][0]"
        :aria-pressed="placing === k"
        :disabled="busy"
        :draggable="!direct"
        :style="direct ? { touchAction: 'none' } : {}"
        @pointerdown="direct && emit('grab', $event, null, k)"
        @dragstart="start($event, k)"
        @click="emit('choose', placing === k ? '' : k)"
      >
        <svg
          :viewBox="
            [-catalog[k][2] / 2 - 90, -catalog[k][3] / 2 - 90, catalog[k][2] + 180, catalog[k][3] + 180].join(
              ' ',
            )
          "
          :class="k"
        >
          <g
            :transform="
              'translate(' +
              offset(k, 0)
                .map((v) => -v)
                .join(' ') +
              ')'
            "
            v-html="paths[k]"
          />
        </svg>
        {{ catalog[k][0] }}<small>{{ catalog[k][2] }} × {{ catalog[k][3] }} mm</small>
      </button>
    </div>
    <p v-if="!filtered.length">没有匹配的家具，试试其他关键词或分类。</p>
  </div>
</template>
<style scoped>
.assets {
  padding: 16px 18px;
  overflow: auto;
  scrollbar-width: thin;
}
.search,
.placing {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--muted);
}
.search {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 9px 12px;
  margin-bottom: 12px;
}
.search:focus-within {
  border-color: var(--accent);
}
input {
  outline: none;
  border: none;
  flex: 1;
  font: inherit;
  min-width: 0;
}
p,
.placing {
  font-size: 13px;
  color: var(--muted);
  margin: 12px 0;
}
.placing {
  color: var(--accent);
  margin: 6px 0;
}
.placing button:first-child {
  margin-left: auto;
}
.cards {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
.cards button {
  flex-direction: column;
  gap: 2px;
  cursor: grab;
  border: 1px solid var(--line);
  padding: 10px 4px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 12px;
  background: #fafbfe;
}
.cards button:hover,
.cards button[aria-pressed='true'] {
  border-color: #285fde;
  background: var(--tint);
}
.cards svg {
  width: 90%;
  height: 72px;
  margin-bottom: 4px;
  pointer-events: none;
}
.cards small {
  color: var(--muted);
  font-weight: 400;
}
@media (max-width: 800px) {
  .assets {
    padding: 10px 14px;
  }
  .cards {
    grid-template-columns: repeat(3, 1fr);
  }
  .cards svg {
    height: 54px;
  }
  .cards small {
    font-size: 10px;
  }
  .search {
    padding: 5px 9px;
    margin-bottom: 6px;
  }
  p {
    margin: 6px 0;
    font-size: 12px;
  }
}
</style>
