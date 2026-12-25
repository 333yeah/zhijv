<script setup>
import { computed, ref, useId, nextTick, onUnmounted } from 'vue'
import { Check, ChevronDown } from '@lucide/vue'

const props = defineProps(['modelValue', 'label', 'options', 'disabled'])
const emit = defineEmits(['update:modelValue'])
const id = useId()
const button = ref()
const menu = ref()
const open = ref(false)
const active = ref(-1)
const rows = computed(() =>
  Array.isArray(props.options)
    ? props.options
    : Object.entries(props.options).map(([value, label]) => ({ value, label })),
)
const selected = computed(() => rows.value.findIndex((o) => o.value === props.modelValue))

function position() {
  const box = button.value.getBoundingClientRect()
  const width = Math.min(innerWidth - 20, Math.max(176, box.width))
  const up =
    innerHeight - box.bottom < Math.min(288, rows.value.length * 38 + 22) &&
    box.top > innerHeight - box.bottom
  Object.assign(menu.value.style, {
    width: width + 'px',
    left: Math.max(10, Math.min(box.right - width, innerWidth - width - 10)) + 'px',
    top: up ? 'auto' : box.bottom + 6 + 'px',
    bottom: up ? innerHeight - box.top + 6 + 'px' : 'auto',
    maxHeight: Math.min(300, (up ? box.top : innerHeight - box.bottom) - 16) + 'px',
  })
}
function close() {
  if (open.value) menu.value?.hidePopover()
}
function cleanup() {
  window.removeEventListener('resize', close)
  document.removeEventListener('scroll', onScroll, true)
}
function onScroll(e) {
  if (e.target !== menu.value) close()
}
onUnmounted(cleanup)
function reveal(i) {
  active.value = i
  nextTick(() => menu.value?.children[i]?.scrollIntoView({ block: 'nearest' }))
}
function toggle(e) {
  open.value = e.newState === 'open'
  cleanup()
  if (!open.value) return
  position()
  reveal(
    selected.value >= 0 && !rows.value[selected.value].disabled
      ? selected.value
      : rows.value.findIndex((o) => !o.disabled),
  )
  window.addEventListener('resize', close)
  document.addEventListener('scroll', onScroll, true)
}
function choose(i) {
  const row = rows.value[i]
  if (!row || row.disabled) return
  close()
  button.value.focus({ preventScroll: true })
  emit('update:modelValue', row.value)
}
function key(e) {
  if (e.key === 'Tab') {
    close()
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(e.key)) return
  if (e.key === 'Escape' && !open.value) return
  e.preventDefault()
  e.stopPropagation()
  if (!open.value) {
    button.value.click()
    return
  }
  if (e.key === 'Escape') {
    close()
    return
  }
  if (['Enter', ' '].includes(e.key)) {
    choose(active.value)
    return
  }
  const step = ['ArrowUp', 'End'].includes(e.key) ? -1 : 1
  let i = e.key === 'Home' ? -1 : e.key === 'End' ? rows.value.length : active.value
  for (let n = 0; n < rows.value.length; n++) {
    i = (i + step + rows.value.length) % rows.value.length
    if (!rows.value[i].disabled) {
      reveal(i)
      break
    }
  }
}
</script>
<template>
  <span class="choice">
    <button
      ref="button"
      type="button"
      class="choice-toggle"
      role="combobox"
      :aria-label="label"
      :aria-controls="id"
      :aria-expanded="open"
      :aria-activedescendant="open && active >= 0 ? id + '-' + active : undefined"
      :disabled="disabled"
      :popovertarget="id"
      @keydown="key"
    >
      <span>{{ rows[selected]?.label || label }}</span><ChevronDown />
    </button>
    <span
      ref="menu"
      :id="id"
      popover="auto"
      role="listbox"
      :aria-label="label"
      class="choice-list"
      @beforetoggle="toggle"
      @click.stop.prevent
    >
      <span
        v-for="(row, i) in rows"
        :key="row.value"
        :id="id + '-' + i"
        role="option"
        :aria-selected="i === selected"
        :aria-disabled="!!row.disabled"
        :class="{ active: i === active }"
        @pointermove="!row.disabled && (active = i)"
        @mousedown.prevent
        @click="choose(i)"
      >
        <span>{{ row.label }}</span><Check v-if="selected === i" />
      </span>
    </span>
  </span>
</template>
<style scoped>
.choice {
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
  vertical-align: middle;
}
.choice .choice-toggle {
  width: 100%;
  min-width: 0;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  color: var(--ink);
  background: white;
  border: 1px solid var(--line);
  border-radius: 9px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
}
.choice-toggle span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.choice .choice-toggle:hover:not(:disabled),
.choice .choice-toggle[aria-expanded='true'] {
  border-color: #b6c2d3;
  background: #fafbfc;
}
.choice-toggle svg {
  color: var(--muted);
  width: 15px;
  transition: transform 0.15s;
}
.choice-toggle[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.choice-list {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: white;
  box-shadow:
    0 10px 28px #1622381a,
    0 2px 6px #1622380d;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  color: var(--ink);
  font-size: 13px;
  font-weight: 400;
  white-space: normal;
  text-align: left;
}
.choice-list [role='option'] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  line-height: 1.5;
  padding: 8px 10px;
  border-radius: 7px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.choice-list [aria-selected='true'] {
  font-weight: 600;
  color: var(--accent);
}
.choice-list .active {
  background: var(--surface);
}
.choice-list .active[aria-selected='true'] {
  background: var(--tint);
}
.choice-list [aria-disabled='true'] {
  opacity: 0.5;
  cursor: default;
}
</style>
