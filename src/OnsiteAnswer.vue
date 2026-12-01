<script setup>
import { computed, ref, watch } from 'vue'
import DrawingAsset from './DrawingAsset.vue'
const props = defineProps({ question: Object, answer: Object, attemptId: String, busy: Boolean, saveState: String })
const emit = defineEmits(['draft'])
const key = `pipe-exam.draft.${props.attemptId}.${props.question.id}`
let draft
try { draft = JSON.parse(sessionStorage.getItem(key) || 'null') } catch { /* use saved answer */ }
const value = ref({ response: '', ...(draft || props.answer || {}) })
if (props.question.asset.randomSelection || (!props.question.asset.manualSelection && props.question.asset.views?.length === 1)) value.value.drawingRef = props.question.asset.views[0].drawingRef
const drawingUrl = computed(() => props.question.asset.views?.find(v => v.drawingRef === value.value.drawingRef)?.url || '')
function selectDrawing(view) { value.value.drawingRef = view.drawingRef; change() }
function change() { sessionStorage.setItem(key,JSON.stringify(value.value)); emit('draft',{...value.value}) }
watch(() => props.answer, () => { sessionStorage.removeItem(key) })
</script>
<template>
  <section class="onsite-answer" :class="{ 'written-answer': question.type === 'text' }">
    <DrawingAsset v-if="question.asset.type === 'drawing-pages'" :asset="question.asset" :selected-url="drawingUrl" @select-view="selectDrawing" />
    <div v-else-if="question.type === 'onsite'" class="onsite-notice"><strong>查看现图 / View drawing</strong><p>图纸由考官现场提供，以口述或现场演示作答，可在下方记录要点。<br>The examiner supplies the drawing in person. Respond orally or demonstrate, and record key points below.</p></div>
    <label class="answer-field"><span>{{question.paperAnswer?'请写在答卷上 / Please write your answer on the answer sheet':'作答记录（可记录口述或演示要点） / Response or demonstration notes'}}</span><textarea v-model="value.response" :rows="question.paperAnswer ? 8 : 5" maxlength="6000" :disabled="busy" :placeholder="question.paperAnswer?'请填写本题答案 / Write your answer to this question':'请记录作答内容或口述要点 / Enter your response or oral-answer notes'" @input="change"></textarea></label>
    <p class="small-note">{{question.paperAnswer?'答卷内容自动保存，交卷时一并提交。 / Written answers save automatically and are included on submission.':'作答记录自动保存，交卷时一并提交。 / Notes are saved automatically and included on submission.'}}</p>
    <p class="small-note" role="status">{{ saveState === 'saving' ? '正在自动保存… / Saving automatically…' : saveState === 'error' ? '已保留草稿，交卷时会再次提交 / Draft retained; submission will send it again' : saveState === 'saved' || answer ? '已自动保存 / Saved automatically' : '尚未记录 / Not recorded' }}</p>
  </section>
</template>
<style scoped>
.onsite-notice{padding:15px;background:#edf7f4;border:1px solid #bcd8ce;border-radius:10px;font-size:14px;line-height:1.7}.onsite-notice p{font-size:13px;margin:8px 0 0;color:#526f79}.onsite-answer textarea{font:inherit;min-height:130px;padding:12px;width:100%;border:1px solid #bdd7d1;border-radius:9px;resize:vertical}
</style>
