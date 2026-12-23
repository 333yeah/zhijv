<script setup>
import { ref } from 'vue'
import { Copy, FileUp, Check, ArrowRight } from '@lucide/vue'
import { customSource, examplePlan, floorPrompt, parseFloorText } from './customPlan'

const emit = defineEmits(['open'])
const raw = ref('')
const input = ref(null)
const message = ref('')
const copied = ref('')
const manual = ref('')
const promptBox = ref(null)
function resetFeedback() {
  message.value = ''
  copied.value = ''
  manual.value = ''
}
function setInput(text) {
  raw.value = text
  resetFeedback()
}
async function copy(kind) {
  const text =
    kind === 'prompt'
      ? floorPrompt
      : '上次的户型 JSON 未通过智居校验。错误信息：' +
        message.value +
        ' 请结合之前的图片与格式要求修正，保持其他正确数据，返回完整 JSON。'
  copied.value = ''
  manual.value = ''
  try {
    await navigator.clipboard.writeText(text)
    copied.value = kind
  } catch {
    manual.value = text
    promptBox.value.open = true
    const field = promptBox.value.querySelector('textarea')
    field.value = text
    field.focus()
    field.select()
  }
}
function preview() {
  message.value = ''
  try {
    emit('open', customSource(parseFloorText(raw.value)))
  } catch (e) {
    message.value = e.message
  }
}
async function chooseFile(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  message.value = ''
  try {
    if (file.size > 250000) throw Error('文件超过 250 KB')
    setInput(await file.text())
  } catch (e) {
    message.value = e.message
  }
}
</script>
<template>
  <section class="custom-import">
    <div class="step">
      <strong>1　把提示词和户型图发给自己的 AI</strong>
      <button @click="copy('prompt')">
        <Check v-if="copied === 'prompt'" /><Copy v-else />{{ copied === 'prompt' ? '已复制' : '复制提示词' }}
      </button>
    </div>
    <p>
      在豆包或 Codex
      中粘贴提示词，附上带尺寸的户型图。若图上没有比例尺，请提供一条已知边长。建议先遮住住址等信息。
    </p>
    <details ref="promptBox">
      <summary>{{ manual ? '已选中文本，请手动复制' : '查看提示词与格式示例' }}</summary>
      <textarea aria-label="提示词" readonly :value="manual || floorPrompt" rows="6" />
    </details>
    <div class="step">
      <strong>2　导入 AI 返回的 JSON</strong>
      <button @click="input.click()"><FileUp />选择文件</button>
      <input ref="input" hidden type="file" accept=".json,application/json" @change="chooseFile" />
    </div>
    <textarea
      v-model="raw"
      aria-label="户型 JSON"
      placeholder="粘贴完整的 JSON，或选择 .json 文件（最多 250 KB）"
      spellcheck="false"
      rows="7"
      @input="resetFeedback"
    />
    <div class="issue" v-if="message" role="alert">
      {{ message }}
      <button @click="copy('fix')">{{ copied === 'fix' ? '已复制，发回原对话即可' : '复制修正请求' }}</button>
    </div>
    <p>
      支持矩形外墙、横竖内墙和矩形家具。导入后可模拟生活、优化布局和导出。仅发送 AI 指令时会调用 DeepSeek。
    </p>
    <div class="step">
      <button v-if="!raw.trim()" @click="setInput(JSON.stringify(examplePlan, null, 2))">填入示例</button>
      <button v-else @click="setInput('')">清空输入</button>
      <button class="primary" :disabled="!raw.trim()" @click="preview">导入并开始设计<ArrowRight /></button>
    </div>
  </section>
</template>
<style scoped>
.step {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin: 16px 0 8px;
}
.step button {
  flex-shrink: 0;
  font-size: 13px;
}
button:not(.primary) {
  color: var(--accent);
  background: var(--tint);
}
button:not(.primary):hover {
  background: #dfeaff;
}
details {
  border-bottom: 1px solid var(--line);
  padding-bottom: 16px;
}
summary {
  color: var(--accent);
  font-size: 13px;
}
textarea {
  display: block;
  font:
    13px/1.6 ui-monospace,
    monospace;
  resize: vertical;
  height: auto;
  min-height: 112px;
  border: 1px solid #cbd2db;
  border-radius: 9px;
  padding: 12px;
  margin: 8px 0;
  background: #fafbfd;
}
textarea:focus {
  border-color: var(--accent);
}
.issue {
  color: #a53c22;
  font-size: 13px;
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
.issue button {
  margin-top: 6px;
}
</style>
