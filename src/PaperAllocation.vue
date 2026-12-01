<script setup>
import { computed, ref, watch } from 'vue'
import { parseRoster, rosterCsv } from './roster.js'
const props = defineProps({ codes: { type: Array, default: () => [] } })
const emit = defineEmits(['refresh','expired'])
const names = ref(''), trade = ref('pipe'), batchName = ref(''), busy = ref(false), message = ref(null)
const batchId = ref(''), selected = ref(new Set()), fileInput = ref(null)
const parsedNames = computed(() => parseRoster(names.value))
const batches = computed(() => {
  const grouped = new Map()
  for (const row of props.codes.filter(row => row.preparedAttemptId)) {
    if (!grouped.has(row.batchId)) grouped.set(row.batchId, { id: row.batchId, name: row.batchName, examType: row.examType, rows: [] })
    grouped.get(row.batchId).rows.push(row)
  }
  for (const batch of grouped.values()) batch.rows.sort((a,b) => a.batchIndex - b.batchIndex)
  return [...grouped.values()]
})
const rows = computed(() => batches.value.find(batch => batch.id === batchId.value)?.rows || [])
watch(batches, value => { if (!batchId.value && value.length) batchId.value = value[0].id }, { immediate: true })
watch(batchId, () => { selected.value = new Set() })
function toggle(code) { const next = new Set(selected.value); next.has(code) ? next.delete(code) : next.add(code); selected.value = next }
async function call(path, body) {
  const response = await fetch(`/api/admin/${path}`, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body) })
  if (response.status === 401) emit('expired')
  if (!response.ok) throw (await response.json()).error
  return response
}
async function run(action) {
  if (busy.value) return
  busy.value = true; message.value = null
  try { await action() } catch (error) { message.value = error?.zh ? error : { zh:'操作未完成，请检查网络后重试。',en:'Action did not complete. Check your connection and retry.' } }
  finally { busy.value = false }
}
function allocate() { return run(async () => {
  const response = await call('papers', { names: parsedNames.value, examType: trade.value, batchName: batchName.value })
  const result = await response.json()
  batchId.value = result.batchId; names.value = ''; emit('refresh')
  message.value = { zh:`已固定${result.codes.length}份试卷并分配验证码，尚未开考。`,en:`${result.codes.length} papers and codes assigned; exams have not started.` }
}) }
function download(blob, filename) {
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url),60000)
}
function exportPdf(list = rows.value) { return run(async () => {
  message.value = { zh:`正在生成${list.length}份PDF试卷，含图纸及模型，请保持此页面打开…`,en:`Rendering ${list.length} PDF papers with drawings and models. Keep this page open…` }
  const response = await call('papers/export', { codes:list.map(row => row.code) })
  download(await response.blob(), `exam-papers-${list.length}-${new Date().toISOString().slice(0,10)}.pdf`)
  message.value = { zh:'PDF已生成，试卷与验证码均未改变。',en:'PDF generated. Papers and access codes are unchanged.' }
}) }
function exportRoster() { download(new Blob([rosterCsv(rows.value)],{type:'text/csv;charset=utf-8'}),'exam-roster.csv') }
function preview(row) { window.open(`${row.examType === 'rivet' ? '/rivet-exam' : '/pipe-exam'}#paper=${row.preparedAttemptId}`,'_blank','noopener') }
async function importNames(event) {
  const file = event.target.files?.[0]
  if (!file) return
  if (file.size > 1024*1024) { message.value={zh:'名单文件过大，请使用小于1MB的UTF-8文本或CSV。',en:'Use a UTF-8 text or CSV file smaller than 1 MB.'}; return }
  names.value = await file.text(); event.target.value = ''
}
</script>
<template>
  <section class="paper-allocation">
    <h2>名单预分配与试卷导出 / Roster & paper export</h2>
    <p class="allocation-note">每行一个姓名，可直接粘贴Excel姓名列，或导入UTF-8的TXT/CSV。每批最多100人；同名者请附加工号。预分配时固定抽题，实际开考才消耗验证码并计时。<br>Paste one name per line from Excel, or import UTF-8 TXT/CSV. Up to 100 names per batch; distinguish duplicates with employee IDs. Papers are fixed now; codes and timers activate only when exams begin.</p>
    <form @submit.prevent="allocate" class="allocation-form">
      <label>考试工种 / Trade<select v-model="trade" :disabled="busy"><option value="pipe">管工 / Pipefitter</option><option value="rivet">铆工 / Platework</option></select></label>
      <label>批次名称 / Batch name<input v-model="batchName" :disabled="busy" maxlength="80" placeholder="例如：12月管工第一批 / e.g. December batch 1"></label>
      <label class="names-field">考生名单 / Candidate names<textarea v-model="names" :disabled="busy" rows="5" maxlength="20000" placeholder="张三&#10;李四&#10;John Smith" required></textarea></label>
      <div class="allocation-actions"><input ref="fileInput" type="file" accept=".txt,.csv,text/plain,text/csv" hidden @change="importNames"><button type="button" class="secondary-button" :disabled="busy" @click="fileInput.click()">导入名单 / Import roster</button><span>{{parsedNames.length}}人 / names</span><button class="primary-button" :disabled="busy || !parsedNames.length || parsedNames.length>100">固定试卷并分配验证码 / Assign papers & codes</button></div>
    </form>
    <template v-if="batches.length">
      <label class="batch-select">预分配批次 / Assigned batch<select v-model="batchId" :disabled="busy"><option v-for="batch in batches" :key="batch.id" :value="batch.id">{{batch.name}} · {{batch.examType==='rivet'?'铆工 / Platework':'管工 / Pipefitter'}} · {{batch.rows.length}}人 / names · {{batch.id.slice(0,8)}}</option></select></label>
      <div class="allocation-actions"><button class="secondary-button" :disabled="busy || !rows.length" @click="exportRoster">导出姓名与验证码CSV / Export roster</button><button class="primary-button" :disabled="busy || !rows.length" @click="exportPdf()">导出本批PDF / Batch PDF</button><button class="secondary-button" :disabled="busy || !selected.size" @click="exportPdf(rows.filter(row=>selected.has(row.code)))">导出选中PDF / Selected PDF ({{selected.size}})</button></div>
      <label class="select-all"><input type="checkbox" :disabled="busy" :checked="!!rows.length && selected.size===rows.length" @change="selected=$event.target.checked?new Set(rows.map(row=>row.code)):new Set()">全选本批 / Select batch</label>
      <ul class="assigned-papers"><li v-for="row in rows" :key="row.code"><input type="checkbox" :disabled="busy" :checked="selected.has(row.code)" :aria-label="`选择 ${row.candidateName} / Select`" @change="toggle(row.code)"><div class="assigned-identity"><strong>{{row.candidateName}}</strong><code>{{row.code}}</code><small>{{row.usedAt?'已开考 / Started':'待开考 / Not started'}}</small></div><div class="assigned-actions"><button type="button" class="secondary-button" :disabled="busy" @click="preview(row)">预览/打印 / Preview</button><button type="button" class="secondary-button" :disabled="busy" @click="exportPdf([row])">PDF</button></div></li></ul>
      <p class="allocation-note">考生须使用名单中的完整姓名和对应工种开考。PDF不含参考答案；图纸与抽选内容和网页一致。模型题包含静态示意图，交互仍在网页完成。<br>Use the exact assigned name and trade at entry. PDFs contain no reference answers. Drawings and selections match the online paper; model interaction is completed online.</p>
    </template>
    <p v-if="message" class="allocation-message" role="status">{{message.zh}}<br>{{message.en}}</p>
  </section>
</template>
<style scoped>
.paper-allocation{padding:20px 0;border-bottom:1px solid #d9e5e5}.paper-allocation h2{font-size:20px}.allocation-note{font-size:13px;line-height:1.7;color:#607d86}.allocation-form{display:grid;grid-template-columns:1fr 1fr;gap:14px}.allocation-form label,.batch-select{display:flex;flex-direction:column;gap:7px;font-size:13px;min-width:0}.paper-allocation input,.paper-allocation select,.paper-allocation textarea{font:inherit;min-height:44px;padding:10px;border:1px solid #bdd7d1;border-radius:9px;max-width:100%;width:100%;background:white;color:#173342}.paper-allocation input[hidden]{display:none}.names-field,.allocation-actions{grid-column:1/-1}.allocation-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin:10px 0}.allocation-actions span{font-size:13px}.batch-select{margin-top:24px}.assigned-papers{list-style:none;margin:0;padding:0}.assigned-papers li{display:flex;align-items:center;gap:12px;border-bottom:1px solid #e1e9ed;padding:12px 0}.assigned-papers input[type=checkbox],.select-all input{width:22px;min-height:22px;flex:none}.assigned-identity{display:flex;flex:1;min-width:0;flex-direction:column;gap:4px;overflow-wrap:anywhere}.assigned-identity code{font-size:20px;color:#137d6c;letter-spacing:2px}.assigned-identity small{color:#607d86}.assigned-actions{display:flex;gap:6px;flex-wrap:wrap}.select-all{display:flex;align-items:center;gap:8px;font-size:13px;margin:16px 0}.allocation-message{padding:12px;background:#edf7f4;border-radius:10px;font-size:13px;line-height:1.7}@media(max-width:650px){.allocation-form{grid-template-columns:1fr}.assigned-papers li{align-items:flex-start;flex-wrap:wrap}.assigned-actions{width:100%;padding-left:34px}.allocation-actions button{font-size:12px;flex:1}.assigned-papers button{font-size:12px;padding:9px 12px}}
</style>
