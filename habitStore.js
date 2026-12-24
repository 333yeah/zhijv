import { computed, shallowRef } from 'vue'
import { habitKey, readHabits, habitDefaults, recordChoice } from './habits.js'
export const habitProfile = shallowRef(readHabits())
export const habitWarning = shallowRef('')
try {
  habitProfile.value = readHabits(localStorage.getItem(habitKey))
} catch {
  habitWarning.value = '浏览器限制存储，习惯仅在本页生效。'
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (event.key === habitKey || event.key === null) habitProfile.value = readHabits(event.newValue)
  })
export const defaults = computed(() => habitDefaults(habitProfile.value))
export function saveHabits(next) {
  habitProfile.value = next
  try {
    if (next.enabled) localStorage.setItem(habitKey, JSON.stringify(next))
    else localStorage.removeItem(habitKey)
    habitWarning.value = ''
  } catch {
    habitWarning.value = '无法更新本机存储，刷新后请重新核对。'
  }
}
export function rememberChoice(prefs, selected, rows) {
  if (!habitProfile.value.enabled) return
  saveHabits(recordChoice(habitProfile.value, prefs, selected, rows))
}
export function effectivePreferences(prefs, text = '') {
  const inherited = { ...defaults.value }
  if (/清空偏好|忘掉所有偏好|重置偏好|不使用习惯/.test(text)) return prefs
  if (/综合推荐|恢复默认|均衡|取消优先|不再优先/.test(text)) delete inherited.mode
  if (/窗/.test(text) && /无所谓|都行|不限|不在意|不用考虑|不介意|不要求/.test(text)) delete inherited.window
  return { ...inherited, ...prefs }
}
