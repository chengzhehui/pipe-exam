<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import PaperAllocation from './PaperAllocation.vue'
defineEmits(['close'])
const password = ref(''), authenticated = ref(false), busy = ref(false), message = ref(null)
const count = ref(1), codes = ref([]), generated = ref(''), filter = ref('unused'), search = ref(''), copyBox = ref(null)
const visible = computed(() => codes.value.filter(row => (filter.value === 'all' || (filter.value === 'used') === Boolean(row.usedAt)) && `${row.code} ${row.candidateName || ''}`.toLowerCase().includes(search.value.toLowerCase())).slice(0, 100))
const unused = computed(() => codes.value.filter(row => !row.usedAt).length)
const processing=ref(null)
const stageLabels={queued:'排队 / Queued',grading:'评分中 / Grading',uploading:'上传中 / Uploading',completed:'已完成 / Completed',blocked:'待配置 / Configuration required',failed:'失败 / Failed'}
let refreshTimer
async function request(path, options) {
  const response = await fetch(`/api/admin/${path}`, { ...options, headers: { 'Content-Type': 'application/json' } })
  const data = await response.json()
  if (response.status === 401) authenticated.value = false
  if (!response.ok) throw data.error || { zh: '操作失败，请重试。', en: 'Action failed. Please retry.' }
  return data
}
async function run(action) {
  if (busy.value) return
  busy.value = true; message.value = null
  try { await action() } catch (error) { message.value = error.zh ? error : { zh: '连接失败，请重试。', en: 'Connection failed. Please retry.' } }
  finally { busy.value = false }
}
async function refresh() { const [codeData,processData]=await Promise.all([request('codes'),request('processing')]);codes.value=codeData.codes;processing.value=processData }
function retryProcessing(id){return run(async()=>{await request(`processing/${id}/retry`,{method:'POST'});await refresh()})}
function login() { return run(async () => { await request('login', { method: 'POST', body: JSON.stringify({ password: password.value }) }); authenticated.value = true; password.value = ''; await refresh() }) }
function logout() { return run(async () => { await request('logout', { method: 'POST' }); authenticated.value = false; codes.value = []; generated.value = '' }) }
function generate() { return run(async () => { const result = await request('codes', { method: 'POST', body: JSON.stringify({ count: Number(count.value) }) }); generated.value = result.codes.map(row => row.code).join('\n'); filter.value = 'unused'; search.value = ''; await refresh() }) }
async function copy() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
    await navigator.clipboard.writeText(generated.value)
    message.value = { zh: '已复制本批验证码。', en: 'Batch codes copied.' }
  } catch {
    copyBox.value?.focus(); copyBox.value?.select()
    message.value = { zh: '已选中文本，请长按或按Ctrl+C复制。', en: 'Text selected. Long-press or press Ctrl+C to copy.' }
  }
}
onMounted(() => run(async () => { try { await request('session') } catch (error) { if (!authenticated.value && error.en?.includes('log in')) return; throw error }; authenticated.value = true; await refresh() }))
onMounted(()=>{refreshTimer=setInterval(()=>{if(authenticated.value && !busy.value)refresh().catch(()=>{})},5000)})
onBeforeUnmount(()=>clearInterval(refreshTimer))
</script>

<template>
  <section class="admin-panel panel">
    <div class="admin-heading"><div><p class="eyebrow">管理员后台 / ADMINISTRATION</p><h1>考试管理<br><span>Exam administration</span></h1></div><button type="button" class="secondary-button" @click="$emit('close')">返回考试 / Back</button></div>
    <form v-if="!authenticated" class="admin-login" @submit.prevent="login">
      <label class="field-label" for="admin-password">管理员密码 / Administrator password</label>
      <input id="admin-password" v-model="password" class="name-input" type="password" autocomplete="current-password" maxlength="200" required :disabled="busy">
      <button class="primary-button" :disabled="busy">登录后台 / Log in</button>
    </form>
    <template v-else>
      <PaperAllocation :codes="codes" @refresh="run(refresh)" @expired="authenticated=false" />
      <section v-if="processing" class="processing-admin">
        <h2>自动评分与氚云 / Grading & H3</h2>
        <p>DeepSeek: {{processing.configuration.deepseekConfigured?'已配置 / Configured':'未配置 / Not configured'}} · {{processing.configuration.model}}</p>
        <p>自动评分 / Auto grading: {{processing.configuration.autoGrading?'开启 / Enabled':'关闭 / Disabled'}} · 氚云 / H3: {{processing.configuration.h3Ready?'就绪 / Ready':'待配置字段 / Field mapping required'}}</p>
        <details v-if="!processing.configuration.h3Ready"><summary>待配置项 / Missing settings</summary><p class="missing-settings">{{processing.configuration.h3Missing.join(' · ')}}</p></details>
        <p v-if="processing.configuration.reference?.status==='approved'" class="admin-note">正式参考答案 / Approved reference: {{processing.configuration.reference.version}}</p>
        <p class="admin-note">按已确认的正式参考答案自动评分，仅对具体存在不确定性的答卷标记复核。上传失败时保留本地结果，可重试。<br>Approved references are used for automatic grading. Only specific uncertainty in a response requires review. Failed uploads retain local results and can be retried.</p>
        <article v-for="row in processing.attempts" :key="row.id" class="processing-row"><strong>{{row.name}} · {{row.examType==='rivet'?'铆工 / Platework':'管工 / Pipefitter'}}</strong><p>{{stageLabels[row.stage]}} · {{row.gradedQuestions}} / {{row.questionCount}} · {{row.score===null?'—':`${row.score} / ${row.total}`}}</p><p v-if="row.error">{{row.error.zh}}<br>{{row.error.en}}</p><small>{{row.id}}</small><button v-if="['failed','blocked'].includes(row.stage)" class="secondary-button" :disabled="busy" @click="retryProcessing(row.id)">重试评分/上传 / Retry</button></article>
      </section>
      <div class="admin-summary"><span>未使用 / Unused: <strong>{{ unused }}</strong> · 已使用 / Used: {{ codes.length - unused }}</span><button class="secondary-button" :disabled="busy" @click="logout">退出登录 / Log out</button></div>
      <form class="admin-generate" @submit.prevent="generate"><label for="code-count">生成数量 / Quantity<input id="code-count" v-model="count" type="number" min="1" max="100" step="1" inputmode="numeric" required :disabled="busy"></label><button class="primary-button" :disabled="busy">生成验证码 / Generate codes</button></form>
      <p class="admin-note">每个验证码为5位字母和数字，不区分大小写。成功开始一场考试后即作废，刷新可继续原考试。<br>Each code contains 5 letters and digits, case-insensitive. It is consumed when an exam starts; refreshing resumes that exam.</p>
      <div v-if="generated" class="generated-batch"><label for="batch-codes">本批验证码 / Generated batch</label><textarea id="batch-codes" ref="copyBox" :value="generated" rows="4" readonly @focus="$event.target.select()"></textarea><button class="secondary-button" @click="copy">复制本批 / Copy batch</button></div>
      <div class="admin-filters"><label>筛选 / Status<select v-model="filter"><option value="unused">未使用 / Unused</option><option value="used">已使用 / Used</option><option value="all">全部 / All</option></select></label><label>搜索 / Search<input v-model="search" type="search" placeholder="验证码或姓名 / Code or name"></label><button class="secondary-button" :disabled="busy" @click="run(refresh)">刷新 / Refresh</button></div>
      <ul class="admin-codes"><li v-for="row in visible" :key="row.code"><input :value="row.code" readonly :aria-label="`验证码 / Access code ${row.code}`" @focus="$event.target.select()"><div><strong :class="row.usedAt ? 'bad' : 'good'">{{ row.usedAt ? '已使用 / Used' : '未使用 / Unused' }}</strong><p v-if="row.preparedAttemptId">{{row.candidateName}} · {{row.examType==='rivet'?'铆工 / Platework':'管工 / Pipefitter'}} · {{row.batchName}}</p><p>生成 / Created: {{ new Date(row.createdAt).toLocaleString() }}</p><p v-if="row.usedAt">{{ row.candidateName }} · 使用 / Used: {{ new Date(row.usedAt).toLocaleString() }}</p></div></li></ul>
      <p v-if="!visible.length" class="admin-note">暂无匹配记录 / No matching codes.</p><p class="admin-note">最多显示前100条匹配记录，可搜索查找。永久测试码：NJNCC。<br>Showing up to 100 matching records. Search to find a code. Permanent test code: NJNCC.</p>
    </template>
    <p v-if="message" class="admin-message" role="status">{{ message.zh }}<br>{{ message.en }}</p>
  </section>
</template>

<style scoped>
.admin-panel{padding:30px;max-width:800px;margin:auto}.admin-heading,.admin-summary{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.admin-heading h1{font-size:25px;margin:0 0 20px}.admin-heading h1 span{font-size:19px;color:#607d86}.admin-login{max-width:420px;margin:25px 0}.admin-login button{margin-top:18px;width:100%}.admin-summary{padding:15px 0;border-bottom:1px solid #d9e5e5;font-size:14px}.admin-generate{display:flex;align-items:end;gap:12px;margin:20px 0}.admin-generate label,.admin-filters label{display:flex;flex-direction:column;gap:7px;font-size:13px}.admin-panel input,.admin-panel select,.admin-panel textarea{min-height:44px;font:inherit;max-width:100%;padding:10px;border:1px solid #bdd7d1;border-radius:9px;background:#fff;color:#173342;min-width:0}.admin-generate input{width:110px}.admin-note{font-size:13px;line-height:1.7;color:#607d86}.generated-batch{padding:16px;background:#edf7f4;border-radius:12px;display:grid;gap:10px;margin:20px 0}.generated-batch textarea{width:100%;font-family:monospace;font-size:19px;letter-spacing:2px;resize:vertical}.admin-filters{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin-top:25px}.admin-filters label:nth-child(2){flex:1}.admin-codes{list-style:none;padding:0}.admin-codes li{display:flex;gap:15px;align-items:center;padding:15px 0;border-bottom:1px solid #e4eeee;overflow-wrap:anywhere}.admin-codes li>input{width:100px;flex:none;font-family:monospace;font-size:19px;letter-spacing:2px;text-align:center}.admin-codes li>div{min-width:0;font-size:13px}.admin-codes p{margin:5px 0;color:#607d86;font-size:12px}.admin-message{background:#fff4e8;padding:13px;border-radius:8px;font-size:14px;line-height:1.6}@media(max-width:650px){.admin-panel{padding:22px 17px}.admin-generate{flex-wrap:wrap}.admin-generate button{flex:1}.admin-panel .secondary-button{font-size:12px;padding:9px 12px}.admin-codes li{gap:9px;align-items:start}}
</style>
