<script setup>
import { onMounted, ref, computed } from 'vue'
import PaperModel from './PaperModel.vue'
import { paperFigures, paperStem, figureIsLandscape } from './paperFigures.js'
const data = ref(null), state = ref('loading'), message = ref(''), modelsReady = ref(0)
const questionsOnly = new URLSearchParams(location.hash.slice(1)).get('mode') === 'questions'
const orientations = ref({})
const isPipe = computed(() => data.value?.paper.examType === 'pipe')
const catalog = computed(() => data.value ? paperFigures(data.value.paper) : { figures: [], references: [] })
const modelCount = computed(() => questionsOnly ? 0 : catalog.value.figures.filter(figure => figure.kind === 'model').length)
let imagesReady = false
function checkReady() { if (imagesReady && modelsReady.value === modelCount.value && state.value !== 'error') state.value = 'ready' }
function fail() { state.value = 'error'; message.value = '图纸或模型加载失败，请刷新重试。 / A drawing or model failed to load. Please refresh.' }
function printPaper() { window.print() }
onMounted(async () => {
  try {
    const id = new URLSearchParams(location.hash.slice(1)).get('paper')
    const response = await fetch(`/api/admin/papers/${encodeURIComponent(id)}`)
    const payload = await response.json()
    if (!response.ok) throw payload.error
    data.value = payload
    document.title = `${payload.paper.name} - ${payload.assignment.code} - 考试试卷 / Exam paper`
    await Promise.all((questionsOnly ? [] : catalog.value.figures.filter(figure => figure.kind !== 'model')).map(figure => new Promise((resolve,reject) => {
      const image = new Image(); image.onload = () => { orientations.value[figure.number] = figureIsLandscape(figure,image.naturalWidth,image.naturalHeight); resolve() }; image.onerror = reject; image.src = figure.view.url
    })))
    await document.fonts.ready
    imagesReady = true; checkReady()
  } catch (error) { state.value = 'error'; message.value = error?.zh ? `${error.zh} / ${error.en}` : '无法加载试卷，请在同一浏览器登录管理员后台后重试。 / Log in to administration in this browser and retry.' }
})
</script>
<template>
  <main class="print-paper" :data-paper-state="state" :data-figure-count="catalog.figures.length">
    <div class="print-controls"><button :disabled="state !== 'ready'" @click="printPaper">打印 / 保存PDF · Print / Save PDF</button><span v-if="state==='loading'">正在准备图纸与模型… / Preparing drawings and models…</span><span v-else-if="state==='ready'">试题连续排版，图纸统一附后。 / Compact questions with numbered drawing attachments.</span><strong v-else>{{ message }}</strong></div>
    <template v-if="data">
      <section class="paper-text">
        <header class="paper-identity"><span>姓名 / Name: <strong>{{data.paper.name}}</strong></span><span>验证码 / Code: <strong>{{data.assignment.code}}</strong></span><span>工种 / Trade: <strong>{{isPipe?'管工 / Pipefitter':'铆工 / Platework'}}</strong></span></header>
        <section v-for="(q,i) in data.paper.questions" :key="q.id" class="paper-question">
          <p class="question-zh"><strong>{{i+1}}. </strong>{{paperStem(q,catalog.references[i]).zh}} <span class="question-points">（{{q.points}}分 / points）</span><strong v-if="catalog.references[i].length" class="figure-reference">（见图{{catalog.references[i].join('、')}} / See {{catalog.references[i].length>1?'figures':'figure'}} {{catalog.references[i].join(', ')}}）</strong></p>
          <p class="paper-english">{{paperStem(q,catalog.references[i]).en}}</p>
          <p v-if="q.modelName" class="model-name">{{q.modelName}}</p>
          <p v-if="q.conditions" class="model-conditions">{{q.conditions.zh}}<br><span class="paper-english">{{q.conditions.en}}</span></p>
        </section>
      </section>
      <section v-for="figure in (questionsOnly ? [] : catalog.figures)" :key="figure.number" class="paper-attachment" :class="{'is-landscape': orientations[figure.number] ?? figureIsLandscape(figure)}" :data-figure="figure.number">
        <div class="attachment-label">图{{figure.number}} / Figure {{figure.number}}</div>
        <PaperModel v-if="figure.kind==='model'" :question="figure.question" @ready="modelsReady++; checkReady()" @error="fail" />
        <img v-else class="attachment-image" :src="figure.view.url" :alt="`图${figure.number} / Figure ${figure.number}`">
      </section>
    </template>
  </main>
</template>
<style>
body:has(.print-paper){background:#e9edef}.print-paper{width:100%;padding:0;max-width:210mm;margin:20px auto;color:#17232b;font:14px/1.5 Arial,'Microsoft YaHei','PingFang SC',sans-serif}.print-controls{position:sticky;top:0;z-index:40;background:#eaf5f1;border:1px solid #a0cdbd;border-radius:10px;padding:14px;display:flex;flex-wrap:wrap;gap:12px;margin-bottom:20px}.print-controls button{background:#137d6c;color:white;border:0;border-radius:7px;padding:10px;font:inherit}.print-controls button:disabled{opacity:.5}.paper-text,.paper-attachment{background:white;padding:12mm}.paper-identity{display:flex;flex-wrap:wrap;gap:4px 18px;padding-bottom:10px;border-bottom:1px solid #a5b3bc;font-size:12px}.paper-question{margin-top:1.5em;break-inside:avoid}.paper-question+.paper-question{margin-top:3em}.paper-question p{margin:0;white-space:pre-line}.question-zh{font-size:14px}.paper-english{font-size:12px;color:#405463}.question-points{white-space:nowrap;font-size:11px}.figure-reference{font-size:12px}.model-name,.model-conditions{font-size:12px}.paper-attachment{position:relative;margin-top:18px;height:265mm;display:flex;align-items:center;justify-content:center;overflow:hidden}.attachment-label{position:absolute;left:12mm;top:6mm;font-size:14px;font-weight:bold;background:white;padding:2px 6px;z-index:1}.attachment-image{display:block;max-width:100%;max-height:240mm;object-fit:contain}.paper-attachment .paper-model{width:100%}.paper-attachment .paper-model img{max-height:240mm!important}
@page{size:A4;margin:12mm 12mm 15mm}@page question-pages{size:A4 portrait;margin:12mm 12mm 15mm}@page attachment-portrait{size:A4 portrait;margin:12mm 12mm 15mm}@page attachment-landscape{size:A4 landscape;margin:12mm 12mm 15mm}@media print{html,body:has(.print-paper){background:white;margin:0;padding:0}.print-paper{width:100%;padding:0;max-width:none;margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.print-controls{display:none}.paper-text{padding:0;page:question-pages}.paper-identity{font-size:9pt;gap:4px 14px}.question-zh{font-size:10.5pt}.paper-english{font-size:9pt}.paper-question{margin-top:1em}.paper-question+.paper-question{margin-top:2.5em}.paper-attachment{page:attachment-portrait;padding:10mm 0 0;margin:0;break-before:page;break-inside:avoid;height:260mm;box-sizing:border-box}.paper-attachment.is-landscape{page:attachment-landscape;width:273mm;height:180mm}.attachment-label{top:0;left:0;padding:0}.attachment-image,.paper-attachment .paper-model img{max-height:245mm!important}.paper-attachment.is-landscape .attachment-image,.paper-attachment.is-landscape .paper-model img{max-height:165mm!important}.paper-question p{orphans:2;widows:2}}
</style>
