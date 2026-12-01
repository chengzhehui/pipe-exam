<script setup>
import { ref, watch } from 'vue'
const props = defineProps({ question: Object, answer: Object, attemptId: String, busy: Boolean, saveState: String })
const emit = defineEmits(['draft'])
const key = `pipe-exam.draft.${props.attemptId}.${props.question.id}`
let draft = null
try { draft = JSON.parse(sessionStorage.getItem(key) || 'null') } catch { /* retain saved answer */ }
const value = ref({ ...(draft || props.answer || {}) })
function change() { sessionStorage.setItem(key, JSON.stringify(value.value)); emit('draft', { ...value.value }) }
watch(() => props.answer, () => { sessionStorage.removeItem(key) })
</script>
<template>
  <div class="field-answer">
    <p v-if="question.id === 'EC-EXAMINER' && question.referenceVariant" class="small-note">请分别填写本题规格的两种弯头高度，单位为mm。填写后自动保存。<br>Enter both elbow heights for the size shown, in mm. Your response saves automatically.</p>
    <p v-else-if="question.id === 'EC-EXAMINER'" class="small-note">请选择考官指定的规格，分别填写两种弯头高度，单位为mm。填写后自动保存。<br>Select the size specified by the examiner and enter both elbow heights in mm. Your response saves automatically.</p>
    <p v-else class="small-note">请填写高度数值，单位为mm，填写后自动保存。<br>Enter the height in mm. Your response saves automatically.</p>
    <label v-for="field in question.fields" :key="field.key" class="answer-field">
      <span>{{ field.label.zh }} / {{ field.label.en }} <small>{{ field.unit }}</small></span>
      <select v-if="field.type === 'select'" v-model="value[field.key]" :disabled="busy" @change="change"><option value="">请选择 / Select</option><option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.zh === option.en ? option.zh : `${option.zh} / ${option.en}` }}</option></select>
      <input v-else v-model="value[field.key]" type="number" min="0" max="100000000" :step="field.step || 1" inputmode="decimal" :disabled="busy" @input="change" />
    </label>
    <p class="small-note" role="status">{{ saveState === 'saving' ? '正在自动保存… / Saving automatically…' : saveState === 'error' ? '已保留草稿，交卷时会再次提交 / Draft retained; submission will send it again' : saveState === 'saved' || answer ? '已自动保存 / Saved automatically' : '请填写答案（自动保存） / Enter your answers (saved automatically)' }}</p>
  </div>
</template>
