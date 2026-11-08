<script setup>
import { defineAsyncComponent, ref, watch } from 'vue'
const ModelView = defineAsyncComponent(() => import('./ModelView.vue'))
const props = defineProps({ question: Object, answer: Object, attemptId: String, busy: Boolean, saveState: String })
const emit = defineEmits(['draft'])
const key = `pipe-exam.draft.${props.attemptId}.${props.question.id}`
let restored = null
try { restored = JSON.parse(sessionStorage.getItem(key) || 'null') } catch { /* use saved answer */ }
const initial = restored || props.answer || {}
const choices = ref(Object.fromEntries((props.question.module === 'prefab' ? props.question.targets : []).map(t => [t.id, initial.choices?.[t.id] === 'S' ? 'S' : 'F'])))
const selected = ref([...(initial.selected || [])])
const reason = ref(initial.reason || '')
const focused = ref('')
const popup = ref('')
function change() {
  const answer = props.question.module === 'prefab' ? { choices: { ...choices.value }, reason: reason.value } : { selected: [...selected.value], reason: reason.value }
  sessionStorage.setItem(key, JSON.stringify(answer))
  emit('draft',answer)
}
function pick(id) {
  if (props.busy) return
  focused.value = id
  if (props.question.module === 'prefab') { popup.value = id; return }
  else selected.value = selected.value.includes(id) ? selected.value.filter(v => v !== id) : [...selected.value, id]
  change()
}
function assign(value) {
  if (props.busy) return
  choices.value[popup.value] = value
  popup.value = ''; change()
}
function moveUp(index) {
  const copy = [...selected.value]
  ;[copy[index - 1], copy[index]] = [copy[index], copy[index - 1]]
  selected.value = copy
  change()
}
watch(() => props.answer, () => { sessionStorage.removeItem(key) })
</script>

<template>
  <div class="practical-answer">
    <p class="model-name">{{ question.modelName }}</p>
    <ModelView :asset="question.asset" :background-asset="question.backgroundAsset" :target-pipeline-id="question.targetPipelineId" :module="question.module" :focused-id="focused" :targets="question.targets" :choices="choices" :selected="selected" @pick="pick">
      <div v-if="popup" class="weld-popup" role="dialog" aria-label="焊口划分 / Weld assignment" @keydown.esc="popup = ''">
        <div class="weld-popup-title"><strong>{{ question.targets.find(t => t.id === popup)?.label }} · 焊口 / Weld</strong><button type="button" aria-label="关闭 / Close" @click="popup = ''">×</button></div>
        <div class="weld-popup-options">
          <button type="button" :disabled="busy" :aria-pressed="choices[popup] === 'S'" @click="assign('S')">🟢 预制 / Shop</button>
          <button type="button" :disabled="busy" :aria-pressed="choices[popup] === 'F'" @click="assign('F')">🔴 安装 / Field</button>
        </div>
      </div>
    </ModelView>
    <p v-if="question.module === 'prefab'" class="asset-hint">点击焊缝圆环就地划分。焊缝：默认全部为安装口：绿色预制、红色安装；预制管段交替显示黄色和橙色，安装件统一灰蓝色。复杂闭环会增加辅助色。<br />Tap a weld ring to assign it. All welds default to field: green shop, red field. Spools alternate yellow/orange; installation components are uniformly blue-gray. Complex loops may use extra colors.</p>
    <p v-else class="asset-hint">点击模型或清单选择首批管线；橙色表示已选。按选择先后排序，可上移调整。<br />Tap the model or list to select the first batch. Orange marks selected lines. Selection order can be adjusted below.</p>
    <p v-if="focused" class="focused-target">当前对象 / Current: {{ question.targets.find(t => t.id === focused)?.label }}</p>
    <div class="target-list">
      <label v-for="target in question.targets" :key="target.id" class="target-row" :class="{ focused: focused === target.id }">
        <template v-if="question.module === 'prefab'">
          <span>{{ target.label }}<small v-if="target.dn"><br />DN{{target.dn}} · EL {{target.elevationM}}m</small></span>
          <select v-model="choices[target.id]" :disabled="busy" :aria-label="target.label" @change="focused = target.id; change()">
            <option value="S">预制 / Shop</option><option value="F">现场 / Field</option>
          </select>
        </template>
        <template v-else><input type="checkbox" :checked="selected.includes(target.id)" :disabled="busy" @change="pick(target.id)" /><span>{{ target.label }}<small v-if="target.dn"><br />DN{{target.dn}} · EL {{target.elevationM}}m</small></span></template>
      </label>
    </div>
    <div v-if="question.module === 'schedule' && selected.length" class="batch-order">
      <strong>首批安装顺序 / First-batch sequence</strong>
      <div v-for="(id, i) in selected" :key="id" class="target-row"><span>{{ i + 1 }}. {{ question.targets.find(t => t.id === id)?.label }}</span><button v-if="i" :disabled="busy" @click="moveUp(i)">上移 / Up</button></div>
    </div>
    <label class="field-label" :for="`reason-${question.id}`">作答理由 / Reason</label>
    <textarea :id="`reason-${question.id}`" v-model="reason" rows="5" maxlength="4000" :disabled="busy" placeholder="请说明选择理由及假设 / Explain your reasoning and assumptions" @input="change"></textarea>
    <p class="small-note" role="status">{{ saveState === 'saving' ? '正在自动保存… / Saving automatically…' : saveState === 'error' ? '已保留草稿，交卷时会再次提交 / Draft retained; submission will send it again' : saveState === 'saved' || answer ? '已自动保存 / Saved automatically' : '选择和理由会自动保存 / Selections and reasoning save automatically' }}</p>
  </div>
</template>
