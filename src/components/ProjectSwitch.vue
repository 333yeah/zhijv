<script setup>
import { ref, computed } from 'vue'
import { ChevronDown, Check, X } from '@lucide/vue'
const props = defineProps(['options', 'disabled'])
const selected = defineModel()
const emit = defineEmits(['close'])
const popup = ref()
const toggle = ref()
const label = computed(() => props.options.find((o) => o.value === selected.value)?.label)
function open() {
  const rect = toggle.value.getBoundingClientRect()
  popup.value.style.left = Math.max(6, Math.min(innerWidth - 252, rect.left)) + 'px'
  popup.value.style.top = rect.bottom + 5 + 'px'
  popup.value.togglePopover()
}
function pick(row, close = false) {
  popup.value.hidePopover()
  if (close) emit('close', row)
  else selected.value = row.value
}
</script>
<template>
  <div class="project-switch">
    <button ref="toggle" class="choice-toggle" aria-label="切换方案" :disabled="disabled" @click="open">
      <span>{{ label }}</span
      ><ChevronDown />
    </button>
    <div ref="popup" popover="auto" class="project-list">
      <div v-for="row in options" :key="row.value" :class="{ current: row.value === selected }">
        <button @click="pick(row)">
          <span>{{ row.label }}</span
          ><Check v-if="row.value === selected" />
        </button>
        <button :aria-label="'关闭' + row.label" title="关闭方案" @click="pick(row, true)"><X /></button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.choice-toggle,
.project-list button:first-child {
  width: 100%;
  min-width: 0;
  justify-content: space-between;
}
button span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.project-list {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(246px, 96vw);
  max-height: 60dvh;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 10px 28px #1622381a;
  color: var(--ink);
  font-size: 13px;
}
.project-list div {
  display: flex;
  border-radius: 8px;
}
.current {
  color: var(--accent);
  background: var(--tint);
}
.project-list button:last-child,
.choice-toggle svg {
  color: var(--muted);
}
.project-list button:last-child:hover {
  color: #ae4629;
}
@media (max-width: 600px) {
  .choice-toggle {
    font-size: 12px;
  }
}
</style>
