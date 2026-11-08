<script setup>
import { isPractical, questionPoints } from './examRules.js'
import FieldAnswer from './FieldAnswer.vue'
import DrawingAsset from './DrawingAsset.vue'
import OnsiteAnswer from './OnsiteAnswer.vue'
import { answerComplete } from './answerStatus.js'
import { createAnswerAutosave } from './answerAutosave.js'
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref } from 'vue'

const ModelView = defineAsyncComponent(() => import('./ModelView.vue'))
const PlanningAnswer = defineAsyncComponent(() => import('./PlanningAnswer.vue'))
const PracticalAnswer = defineAsyncComponent(() => import('./PracticalAnswer.vue'))
const AdminPanel = defineAsyncComponent(() => import('./AdminPanel.vue'))
const adminOpen = ref(location.hash === '#admin')
const examCode = ref('')
const showExamCode = ref(false)
function hashChanged() { adminOpen.value = location.hash === '#admin' }
function closeAdmin() { location.hash = ''; adminOpen.value = false }
const dirtyQuestions = ref(new Set())
const moduleLabels = { theory: '理论知识 / Theory', drawing: '识图与计算 / Drawings & calculations', prefab: '预制思路 / Prefabrication', schedule: '排产思路 / Installation planning' }
const STORAGE_KEY = 'pipe-exam.attempt-id'
const phase = ref('home')
const name = ref('')
const attempt = ref(null)
const index = ref(0)
const busy = ref(false)
const message = ref(null)
const confirmSubmit = ref(false)
const submissionDrafts = ref({})
const incompleteQuestions = ref([])
const autosaveStates = ref({})
const autosave = createAnswerAutosave({
  save: async (questionId,answer) => {
    const result = await request(`/api/attempts/${attempt.value.id}/answers`, { method: 'PUT', body: JSON.stringify({ questionId, answer, draft: true }), signal: AbortSignal.timeout(10000) })
    return result.answers[questionId]
  },
  onSaved: (id,answer) => {
    if (phase.value !== 'exam') return
    attempt.value.answers[id] = answer
    sessionStorage.removeItem(`pipe-exam.draft.${attempt.value.id}.${id}`)
    dirtyQuestions.value.delete(id)
    autosaveStates.value[id] = 'saved'
  },
  onError: id => { autosaveStates.value[id] = 'error' },
})
function queueDraft(id,answer) {
  dirtyQuestions.value.add(id)
  autosaveStates.value[id] = 'saving'
  autosave.enqueue(id,answer)
}

const questions = computed(() => attempt.value?.questions || [])
const current = computed(() => questions.value[index.value] || null)
const recordOnly = computed(() => attempt.value?.assessmentMode === 'record_only')
const answeredCount = computed(() => questions.value.filter(q => answerComplete(q, attempt.value?.answers?.[q.id]) && !dirtyQuestions.value.has(q.id)).length)
const practicalDetails = computed(() => new Map((attempt.value?.practicalDetails || []).map(d => [d.code, d])))
const details = computed(() => new Map((attempt.value?.details || []).map(detail => [detail.code, detail])))

async function request(url, options) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw (data.error || { zh: '请求失败，请稍后重试。', en: 'Request failed. Please try again.' })
  return data
}

function setError(error) {
  message.value = error?.zh && error?.en ? error : {
    zh: '连接出现问题，请检查网络后重试。',
    en: 'Connection problem. Check your network and try again.',
  }
}

async function restore() {
  const id = sessionStorage.getItem(STORAGE_KEY)
  if (!id) return
  busy.value = true
  try {
    attempt.value = await request(`/api/attempts/${encodeURIComponent(id)}`)
    name.value = attempt.value.name
    dirtyQuestions.value = new Set(attempt.value.questions.filter(q => sessionStorage.getItem(`pipe-exam.draft.${attempt.value.id}.${q.id}`)).map(q => q.id))
    phase.value = attempt.value.status === 'in_progress' ? 'exam' : 'result'
    if (phase.value === 'exam') for (const q of attempt.value.questions.filter(q => ['fields','onsite','text'].includes(q.type) || isPractical(q))) {
      try { const raw = sessionStorage.getItem(`pipe-exam.draft.${attempt.value.id}.${q.id}`); if (raw) queueDraft(q.id,JSON.parse(raw)) } catch { /* keep malformed draft for inspection */ }
    }
    const firstOpen = questions.value.findIndex(q => !attempt.value.answers?.[q.id])
    index.value = firstOpen < 0 ? 0 : firstOpen
  } catch {
    sessionStorage.removeItem(STORAGE_KEY)
  } finally { busy.value = false }
}

async function begin() {
  if (busy.value) return
  if (!name.value.trim()) {
    message.value = { zh: '请填写姓名。', en: 'Please enter your name.' }
    return
  }
  if (!/^[a-z0-9]{5}$/i.test(examCode.value.trim())) {
    message.value = { zh: '请输入5位考试验证码。', en: 'Enter a five-character exam access code.' }
    return
  }
  busy.value = true
  message.value = null
  try {
    attempt.value = await request('/api/attempts', { method: 'POST', body: JSON.stringify({ name: name.value.trim(), code: examCode.value.trim() }) })
    autosaveStates.value = {}
    examCode.value = ''
    showExamCode.value = false
    sessionStorage.setItem(STORAGE_KEY, attempt.value.id)
    index.value = 0
    phase.value = 'exam'
  } catch (error) { setError(error) }
  finally { busy.value = false }
}

async function choose(answer) {
  if (busy.value || !current.value) return
  busy.value = true
  message.value = null
  const questionId = current.value.id
  try {
    const saved = await request(`/api/attempts/${attempt.value.id}/answers`, {
      method: 'PUT', body: JSON.stringify({ questionId, answer }),
    })
    attempt.value.answers[questionId] = saved.answers[questionId]
    dirtyQuestions.value.delete(questionId)
  } catch (error) { setError(error) }
  finally { busy.value = false }
}

function openSubmit() {
  submissionDrafts.value = {}
  for (const q of questions.value) {
    if (!isPractical(q) && !['fields','onsite','text'].includes(q.type)) continue
    const raw = sessionStorage.getItem(`pipe-exam.draft.${attempt.value.id}.${q.id}`)
    if (raw) { try { submissionDrafts.value[q.id] = JSON.parse(raw) } catch { /* retain saved response */ } }
  }
  incompleteQuestions.value = questions.value.flatMap((q, i) => answerComplete(q, submissionDrafts.value[q.id] || attempt.value.answers[q.id]) ? [] : [{ id: q.id, number: i + 1, module: moduleLabels[q.module || 'theory'] }])
  confirmSubmit.value = true
}

async function submit() {
  if (busy.value) return
  busy.value = true
  confirmSubmit.value = false
  message.value = null
  try {
    await autosave.flush()
    attempt.value = await request(`/api/attempts/${attempt.value.id}/submit`, { method: 'POST', body: JSON.stringify({ drafts: submissionDrafts.value }) })
    for (const q of questions.value) sessionStorage.removeItem(`pipe-exam.draft.${attempt.value.id}.${q.id}`)
    dirtyQuestions.value.clear()
    phase.value = 'result'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (error) { setError(error) }
  finally { busy.value = false }
}

function newExam() {
  sessionStorage.removeItem(STORAGE_KEY)
  attempt.value = null
  index.value = 0
  phase.value = 'home'
  message.value = null
  dirtyQuestions.value.clear()
  autosaveStates.value = {}
}

function displayAnswer(question, answer) {
  if (!answer || (typeof answer === 'object' && !Object.keys(answer).length)) return '未作答 / Unanswered'
  if (question.type === 'onsite') return [answer.drawingRef ? `图纸/部位 / Reference: ${answer.drawingRef}` : '', answer.response || '', answer.performed ? '已完成现场作答 / In-person response completed' : ''].filter(Boolean).join('\n') || '未作答 / Unanswered'
  if (question.type === 'text') return [answer.drawingRef ? `模型图 / Model image: ${answer.drawingRef}` : '', answer.response || '未作答 / Unanswered'].filter(Boolean).join('\n')
  if (question.type !== 'fields') return answer
  return question.fields.map(f => {
    const option = f.options?.find(o => o.value === answer[f.key])
    return `${f.label.zh} / ${f.label.en}: ${option ? option.zh + ' / ' + option.en : answer[f.key] ?? '—'} ${f.unit || ''}`
  }).join('；')
}
onMounted(() => { window.addEventListener('hashchange', hashChanged); if (!adminOpen.value) restore() })
onBeforeUnmount(() => { window.removeEventListener('hashchange', hashChanged); autosave.dispose() })
</script>

<template>
  <div class="app-shell">
    <header class="masthead">
      <div class="brand-mark">PF</div>
      <div class="brand-title"><strong>管工考试</strong><span>PIPEFITTER EXAM</span></div>
      <div v-if="phase !== 'home'" class="header-chip">{{ attempt?.name }}</div>
    </header>

    <main>
      <AdminPanel v-if="adminOpen" @close="closeAdmin" />
      <section v-else-if="phase === 'home'" class="welcome panel">
        <p class="eyebrow">管工综合测评 / PIPEFITTER ASSESSMENT</p>
        <h1>管工考试<br /><span>Pipefitter Exam</span></h1>
        <p class="lead">基础问答 8 题 · 弯头问答 1 题 · 现场识图 5 题<br />预制思路 1 题 · 排产思路 1 题<br /><span>8 foundation responses · 1 elbow response · 5 on-site drawings<br />1 prefabrication · 1 installation planning</span><br />所有题记录作答，保存在本系统，供考官人工评阅。<br /><span>All responses are saved locally for examiner review.</span></p>
        <label class="field-label" for="candidate-name">考生姓名 <span>/ Candidate name</span></label>
        <input id="candidate-name" v-model="name" class="name-input" type="text" maxlength="80" autocomplete="name" placeholder="请输入姓名 / Enter your name" @keyup.enter="begin" />
        <label class="field-label code-label" for="exam-code">考试验证码 <span>/ Exam access code</span></label>
        <div class="code-input-wrap">
          <input id="exam-code" v-model="examCode" class="name-input code-input" :type="showExamCode ? 'text' : 'password'" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="5位字母数字 / 5-character code" @keyup.enter="begin" />
          <button class="code-visibility" type="button" :aria-label="showExamCode ? '隐藏验证码 / Hide code' : '显示验证码 / Show code'" :title="showExamCode ? '隐藏验证码 / Hide code' : '显示验证码 / Show code'" :aria-pressed="showExamCode" aria-controls="exam-code" @click="showExamCode = !showExamCode">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path v-if="showExamCode" d="m3 3 18 18"/></svg>
          </button>
        </div>
        <p class="small-note">请向管理员领取验证码，不区分大小写，每个码仅可开考一次。<br>Get a code from the administrator. Codes are case-insensitive and allow one exam start.</p>
        <button class="primary-button" :disabled="busy" @click="begin">{{ busy ? '正在开始 / Starting…' : '开始考试 / Start exam' }} <span aria-hidden="true">→</span></button>
        <p class="small-note">题目与作答提示均提供中文和英文。<br />Questions and response instructions are shown in Chinese and English.</p>
        <a class="text-button admin-entry" href="#admin">管理员后台 / Administration</a>
      </section>

      <section v-else-if="phase === 'exam' && current" class="exam-stage">
        <div class="exam-topline"><span>答题进度 / Progress</span><strong>{{ answeredCount }} / {{ questions.length }}</strong></div>
        <div class="progress-track"><div class="progress-fill" :style="{ width: `${answeredCount / questions.length * 100}%` }"></div></div>
        <div class="module-tabs"><button v-for="(label, module) in moduleLabels" :key="module" :disabled="busy" :class="{ active: (current.module || 'theory') === module }" @click="index = Math.max(0, questions.findIndex(q => (q.module || 'theory') === module))">{{ label }}<br />{{ questions.filter(q => (q.module || 'theory') === module && answerComplete(q, attempt.answers[q.id]) && !dirtyQuestions.has(q.id)).length }} / {{ questions.filter(q => (q.module || 'theory') === module).length }}</button></div>
        <div class="question-nav" aria-label="题目导航 / Question navigation">
          <button v-for="(question, questionIndex) in questions" :key="question.id" :disabled="busy" class="question-dot" :class="{ active: index === questionIndex, answered: answerComplete(question, attempt.answers?.[question.id]) && !dirtyQuestions.has(question.id) }" :aria-label="`第 ${questionIndex + 1} 题 / Question ${questionIndex + 1}`" @click="index = questionIndex; message = null">{{ questionIndex + 1 }}</button>
        </div>
        <article class="question-card panel">
          <div class="question-meta"><span>第 {{ index + 1 }} 题 / Question {{ index + 1 }}</span><span v-if="!recordOnly">{{ questionPoints(current) ? `${questionPoints(current)} 分 / points` : '不计分 / Not scored' }}</span></div>
          <h2>{{ current.stem.zh }}</h2>
          <p class="stem-en">{{ current.stem.en }}</p>
          <PlanningAnswer v-if="current.module === 'schedule' && current.scenarioVersion >= 2" :key="current.id" :attempt-id="attempt.id" :question="current" :answer="attempt.answers[current.id]" :busy="busy" :save-state="autosaveStates[current.id]" @draft="queueDraft(current.id,$event)" />
          <PracticalAnswer v-else-if="isPractical(current)" :key="current.id" :attempt-id="attempt.id" :question="current" :answer="attempt.answers[current.id]" :busy="busy" :save-state="autosaveStates[current.id]" @draft="queueDraft(current.id,$event)" />
          <DrawingAsset v-else-if="current.asset.type === 'image'" :asset="current.asset" />
          <ModelView v-else-if="current.asset.type === 'json' || current.asset.type === 'tiles'" :key="current.id" :asset="current.asset" class="question-asset" />
          <p v-if="!['image','drawing-pages'].includes(current.asset.type) && (current.asset.hint.zh || current.asset.hint.en)" class="asset-hint">{{ current.asset.hint.zh }}<br />{{ current.asset.hint.en }}</p>
          <FieldAnswer v-if="current.type === 'fields'" :key="current.id" :question="current" :answer="attempt.answers[current.id]" :attempt-id="attempt.id" :busy="busy" :save-state="autosaveStates[current.id]" @draft="queueDraft(current.id,$event)" />
          <OnsiteAnswer v-if="['onsite','text'].includes(current.type)" :key="current.id" :question="current" :answer="attempt.answers[current.id]" :attempt-id="attempt.id" :busy="busy" :save-state="autosaveStates[current.id]" @draft="queueDraft(current.id,$event)" />
          <div v-if="current.options?.length" class="options" role="radiogroup" :aria-label="`第 ${index + 1} 题选项 / Options for question ${index + 1}`">
            <button v-for="option in current.options" :key="option.key" class="option" :class="{ selected: attempt.answers?.[current.id] === option.key }" :disabled="busy" role="radio" :aria-checked="attempt.answers?.[current.id] === option.key" @click="choose(option.key)">
              <span class="option-key">{{ option.key }}</span><span class="option-copy"><strong>{{ option.zh }}</strong><small>{{ option.en }}</small></span><span class="option-check" aria-hidden="true">{{ attempt.answers?.[current.id] === option.key ? '✓' : '' }}</span>
            </button>
          </div>
        </article>
        <div class="exam-actions"><button class="secondary-button" :disabled="index === 0 || busy" @click="index--; message = null">← 上一题 / Previous</button><button v-if="index < questions.length - 1" class="primary-button" :disabled="busy" @click="index++; message = null">下一题 / Next →</button><button v-else class="primary-button" :disabled="busy" @click="openSubmit">提交试卷 / Submit</button></div>
        <button v-if="index < questions.length - 1" class="text-button" :disabled="busy" @click="openSubmit">提交试卷 / Submit exam</button>
      </section>

      <section v-else-if="phase === 'result'" class="result-stage">
        <div class="score-card panel"><p class="eyebrow">{{recordOnly?'作答提交 / RESPONSE SUBMISSION':'考试结果 / EXAM RESULT'}}</p><div v-if="!recordOnly" class="score-number">{{ attempt.score }}<span>/ {{ attempt.total }}</span></div><h1>{{ attempt.name }}</h1><p>{{recordOnly?'作答已提交，由考官人工评阅 / Responses submitted for examiner review':'考试完成 / Exam completed'}}</p><p class="sync success">全部作答已保存在本系统 / All responses saved locally</p></div>
        <div class="review-heading"><h2>答题回顾 / Review</h2><span>{{ questions.length }} 题 / questions</span></div>
        <p v-if="!recordOnly">理论 / Theory: {{ attempt.moduleScores?.theory?.score ?? attempt.score }}/{{ attempt.moduleScores?.theory?.total ?? 100 }} · 识图与计算 / Drawings: {{ attempt.moduleScores?.drawing?.score ?? 0 }}/{{ attempt.moduleScores?.drawing?.total ?? 0 }}</p>
        <p v-for="module in ['prefab','schedule']" :key="module">{{ moduleLabels[module] }}: {{ questions.filter(q => q.module === module && answerComplete(q, attempt.answers[q.id])).length }}/{{ questions.filter(q => q.module === module).length }}</p>
        <article v-for="(question, questionIndex) in questions" :key="question.id" class="review-card panel">
          <div class="review-head"><strong>{{ questionIndex + 1 }}. {{ question.stem.zh }}</strong><span v-if="!recordOnly && !isPractical(question) && question.type !== 'onsite'" :class="details.get(question.code)?.correct ? 'good' : 'bad'">{{ !attempt.answers[question.id] ? '未作答 / Unanswered' : details.get(question.code)?.correct ? '正确 / Correct' : '错误 / Incorrect' }}</span><span v-else :class="answerComplete(question, attempt.answers[question.id]) ? 'good' : 'bad'">{{ !attempt.answers[question.id] ? '未作答 / Unanswered' : answerComplete(question, attempt.answers[question.id]) ? '已收集 / Recorded' : '未完成 / Incomplete' }}</span></div>
          <p>{{ question.stem.en }}</p>
          <p v-if="(recordOnly && !isPractical(question)) || question.type === 'onsite'" class="review-answer">作答记录 / Response: {{ displayAnswer(question, attempt.answers[question.id]) }}</p>
          <template v-else-if="!isPractical(question)"><p class="review-answer">你的答案 / Your answer: {{ displayAnswer(question, attempt.answers[question.id]) }} · {{ details.get(question.code)?.points ?? 0 }}/{{ questionPoints(question) }}</p><p class="review-answer">正确答案 / Correct answer: <strong>{{ displayAnswer(question, details.get(question.code)?.answer) }}</strong></p><p>{{ details.get(question.code)?.explanation?.zh }}<br />{{ details.get(question.code)?.explanation?.en }}</p></template>
          <details v-if="details.get(question.code)?.sources?.length" class="source-notes"><summary>素材来源与改编说明 / Sources & adaptation</summary><p v-for="source in details.get(question.code).sources" :key="source.url"><a :href="source.url" target="_blank" rel="noopener">{{ source.title }}</a><br />{{ source.note }}</p></details>
          <template v-if="isPractical(question)"><p>{{ question.modelName }}</p><details v-if="question.module==='schedule' && question.scenarioVersion>=2 && attempt.answers[question.id]"><summary>回看完整策划 / Review full plan</summary><PlanningAnswer :question="question" :answer="attempt.answers[question.id]" :attempt-id="attempt.id" read-only /></details><p class="reason-review">{{ practicalDetails.get(question.code)?.summary }}</p><p class="reason-review">{{ practicalDetails.get(question.code)?.reason }}</p></template>
        </article>
        <button class="primary-button restart" @click="newExam">返回首页 / Back to home</button>
      </section>
      <div v-if="message" class="message" role="alert"><strong>{{ message.zh }}</strong><span>{{ message.en }}</span></div>
    </main>

    <div v-if="confirmSubmit" class="modal-backdrop" @click.self="confirmSubmit = false"><div class="modal panel" role="dialog" aria-modal="true" aria-labelledby="submit-title"><h2 id="submit-title">确认提交试卷？<br /><span>Submit your exam?</span></h2><div v-if="incompleteQuestions.length"><p>以下 {{ incompleteQuestions.length }} 题尚未完成，是否继续提交？<br />These {{ incompleteQuestions.length }} questions are incomplete. Submit anyway?</p><ul class="incomplete-list"><li v-for="item in incompleteQuestions" :key="item.id">第 {{ item.number }} 题 / Q{{ item.number }} · {{ item.module }}</li></ul><p>已有作答会一并保存在本系统，供考官人工评阅。<br />Existing responses will be saved locally for examiner review.</p></div><p>提交后不能修改答案。<br />Answers cannot be changed after submission.</p><div class="modal-actions"><button class="secondary-button" @click="confirmSubmit = false">继续检查 / Keep reviewing</button><button class="primary-button" @click="submit">确认提交 / Submit</button></div></div></div>
    <footer>管工考试 / Pipefitter Exam</footer>
  </div>
</template>


