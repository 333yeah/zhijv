<script setup>
import { X } from '@lucide/vue'
import { labels } from '../../shared/planning/preferences.js'
const props = defineProps({ prefs: Object, disabled: Boolean, hideMode: Boolean })
const emit = defineEmits(['change'])
function remove(key) {
  const next = { ...props.prefs }
  delete next[key]
  emit('change', next)
}
</script>

<template>
  <div class="pref-tags" aria-label="本图偏好">
    <button
      v-for="[key, label] in labels(prefs).filter(([key]) => !hideMode || key !== 'mode')"
      :key="key"
      type="button"
      :aria-label="'移除偏好 ' + label"
      :disabled="disabled"
      @click="remove(key)"
      title="仅本图使用，点击移除"
    >
      {{ label }} <X />
    </button>
  </div>
</template>

<style scoped>
.pref-tags:empty {
  display: none;
}
.pref-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin: 8px 0;
}
.pref-tags button {
  color: #344765;
  background: #f0f4f9;
  gap: 4px;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 6px;
}
.pref-tags button:hover:not(:disabled) {
  background: #e4ebf5;
}
.pref-tags svg {
  width: 13px;
  height: 13px;
  color: #65758d;
}
</style>
