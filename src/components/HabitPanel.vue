<script setup>
import { computed } from 'vue'
import { Brain } from '@lucide/vue'
import { labels } from '../../shared/planning/preferences.js'
import { defaults, habitProfile, habitWarning, saveHabits } from '../utils/habitStore.js'
const props = defineProps({ prefs: Object, disabled: Boolean })
const inherited = computed(() =>
  labels(defaults.value)
    .filter(([key]) => !props.prefs?.[key])
    .map(([, v]) => v),
)
</script>
<template>
  <details class="habits">
    <summary>
      <Brain :size="14" />本机习惯
      <span>{{ habitProfile.enabled ? inherited.join(' · ') || '已开启' : '未开启' }}</span>
    </summary>
    <section>
      <label
        ><input
          type="checkbox"
          :checked="habitProfile.enabled"
          :disabled="disabled"
          @change="saveHabits({ enabled: $event.target.checked, history: [] })"
        />从确认应用的方案学习</label
      >
      <p>
        仅在此浏览器保留最近 12
        次有效选择的偏好类别。至少两次且过半一致时，用于新任务排序。本图设置优先。关闭即清除。
      </p>
      <template v-if="habitProfile.enabled">
        <p>
          已记录 {{ habitProfile.history.length }} 次 ·
          {{
            labels(defaults)
              .map(([, v]) => v)
              .join('、') || '尚无稳定偏好'
          }}
        </p>
        <button
          type="button"
          :disabled="disabled || !habitProfile.history.length"
          @click="saveHabits({ enabled: true, history: [] })"
        >
          清空学习记录
        </button>
      </template>
      <p v-if="habitWarning" role="alert">{{ habitWarning }}</p>
    </section>
  </details>
</template>
<style scoped>
.habits {
  margin: 6px 0 9px;
  font-size: 12px;
  color: #49566c;
}
summary {
  font-size: 12px;
  gap: 5px;
}
summary span {
  margin-left: auto;
  color: var(--accent);
}
section {
  padding: 10px 12px;
  background: var(--surface);
  border-radius: 10px;
  margin-top: 6px;
  max-height: 165px;
  overflow: auto;
}
label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}
p {
  font-size: 12px;
  line-height: 1.55;
  margin: 5px 0;
}
button {
  color: var(--accent);
  font-size: 12px;
  padding: 4px 0;
}
</style>
