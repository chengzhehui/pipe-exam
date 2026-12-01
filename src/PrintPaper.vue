<script setup>
import { onMounted, ref, computed } from 'vue'
import PaperModel from './PaperModel.vue'
import { questionSeconds } from './examRules.js'
const data = ref(null), state = ref('loading'), message = ref(''), modelsReady = ref(0)
const isPipe = computed(() => data.value?.paper.examType === 'pipe')
const modelCount = computed(() => data.value?.paper.questions.filter(q => ['json','tiles'].includes(q.asset.type)).length || 0)
let imagesReady = false
const views = q => q.asset.views?.length ? q.asset.views : q.asset.type === 'image' ? [q.asset] : []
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
    const images = payload.paper.questions.flatMap(views)
    await Promise.all(images.map(view => new Promise((resolve,reject) => {
      const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = view.url
    })))
    await document.fonts.ready
    imagesReady = true; checkReady()
  } catch (error) { state.value = 'error'; message.value = error?.zh ? `${error.zh} / ${error.en}` : '无法加载试卷，请在同一浏览器登录管理员后台后重试。 / Log in to administration in this browser and retry.' }
})
</script>
<template>
  <main class="print-paper" :data-paper-state="state">
    <div class="print-controls"><button :disabled="state !== 'ready'" @click="printPaper">打印 / 保存PDF · Print / Save PDF</button><span v-if="state==='loading'">正在准备图纸与模型… / Preparing drawings and models…</span><span v-else-if="state==='ready'">预览和打印不会消耗验证码，也不会开始计时。 / Previewing does not redeem the code or start the timer.</span><strong v-else>{{ message }}</strong></div>
    <template v-if="data">
      <section class="paper-cover">
        <h1>{{ isPipe ? '管工考试试卷' : '铆工考试试卷' }}<small>{{ isPipe ? 'Pipefitter Examination' : 'Structural & Platework Fitter Examination' }}</small></h1>
        <dl><dt>姓名 / Name</dt><dd>{{data.paper.name}}</dd><dt>验证码 / Access code</dt><dd class="paper-code">{{data.assignment.code}}</dd><dt>批次 / Batch</dt><dd>{{data.assignment.batchName}}</dd><dt>试卷编号 / Paper ID</dt><dd>{{data.paper.id}}</dd></dl>
        <p>共 {{data.paper.questions.length}} 题，满分100分。 / {{data.paper.questions.length}} questions, 100 points.</p>
        <p>本试卷已绑定上述姓名、验证码与工种。请使用相同姓名登录对应工种，网页将显示与本试卷一致的题目、规格和图纸。<br>This paper is bound to the name, access code and trade above. Enter the same name in the matching exam to receive these exact questions, sizes and drawings.</p>
        <p>{{isPipe?'理论每题60秒，识图与计算每题90秒，预制与排产每题120秒。':'前10题每题60秒，后3题每题90秒。'}}<br>{{isPipe?'Theory 60s; drawings/calculations 90s; prefabrication/planning 120s per question.':'First 10 questions: 60s each; final 3: 90s each.'}}</p>
        <p>按顺序作答，不可返回；到时自动进入下一题，最后一题到时自动提交。计时从网页实际开考开始。<br>Answer in order with no return. Timeouts advance automatically and the final timeout submits the exam. Timing starts when you begin online.</p>
        <p>纸质作答须按考官要求录入网页，系统仅对网页提交的内容进行评分。模型题的完整交互在网页完成，纸上图为同一模型的示意图。<br>Record paper responses online as instructed. Only online submissions are graded. Complete model interactions online; printed images illustrate the same assigned models.</p>
        <p>后台下载的PDF末尾附有对应原始PDF图纸，保留原页幅；密集材料表建议按原幅面或A3打印。“预览/打印”仅输出当前答题页。<br>Downloaded PDFs append the original PDF drawings at their source sizes. Use the original size or A3 for dense material tables. Preview / Print outputs these answer pages only.</p>
      </section>
      <section v-for="(q,i) in data.paper.questions" :key="q.id" class="paper-question">
        <header><strong>{{data.paper.name}} · {{data.assignment.code}}</strong><span>第 {{i+1}} 题 / Q{{i+1}} · {{q.points}}分 / points · {{questionSeconds(q,data.paper.examType,i)}}秒 / s</span></header>
        <h2>{{q.stem.zh}}</h2><p class="paper-english">{{q.stem.en}}</p>
        <figure v-for="(view,v) in views(q)" :key="view.url"><figcaption>{{view.label?.zh || view.drawingRef || `图 ${v+1}`}} <span v-if="view.label?.en"> / {{view.label.en}}</span></figcaption><img :src="view.url" :alt="view.label?.zh || '试题图纸 / Question drawing'"></figure>
        <template v-if="['json','tiles'].includes(q.asset.type)">
          <p class="model-name">{{q.modelName}}</p>
          <PaperModel :question="q" @ready="modelsReady++; checkReady()" @error="fail" />
          <p v-if="q.module==='prefab'" class="model-note">标注预制口S与安装口F，并说明划分理由；完整模型请在网页查看。<br>Mark shop welds S and field welds F and explain your reasoning. View the complete model online.</p>
          <p v-if="q.module==='prefab'" class="weld-labels">{{q.targets.map(t=>`${t.label} (DN${t.dn}, EL ${t.elevationM}m): ____`).join('　')}}</p>
          <template v-if="q.module==='schedule'"><p>{{q.conditions?.zh}}<br><span class="paper-english">{{q.conditions?.en}}</span></p><p>班组 / Crews: ____　每日组对量 / Fit-up per day: ____　每日焊接量 / Welding per day: ____</p><p>吊车安排 / Crane plan: ____________________　预计工期 / Duration: ____</p><p>前三天工作安排与优先级理由 / First three days, task priorities and reasons:</p></template>
        </template>
        <p v-for="field in q.fields || []" :key="field.key" class="paper-field">{{field.label.zh}} / {{field.label.en}}: __________________ {{field.unit}}</p>
        <div class="paper-answer"><strong>作答 / Answer</strong><div v-for="line in (views(q).length || ['prefab','schedule'].includes(q.module) ? 5 : 12)" :key="line" class="answer-line"></div></div>
      </section>
    </template>
  </main>
</template>
<style>
body:has(.print-paper){background:#e9edef}.print-paper{max-width:210mm;margin:20px auto;color:#17232b;font:14px/1.6 Arial,'Microsoft YaHei','PingFang SC',sans-serif}.print-controls{position:sticky;top:0;z-index:40;background:#eaf5f1;border:1px solid #a0cdbd;border-radius:10px;padding:14px;display:flex;flex-wrap:wrap;gap:12px;margin-bottom:20px}.print-controls button{background:#137d6c;color:white;border:0;border-radius:7px;padding:10px;font:inherit}.print-controls button:disabled{opacity:.5}.paper-cover,.paper-question{background:white;padding:12mm;margin-bottom:18px;min-height:265mm}.paper-cover h1{font-size:28px;margin:28mm 0 20mm}.paper-cover h1 small{display:block;font-size:19px}.paper-cover dl{display:grid;grid-template-columns:42mm 1fr;gap:12px;overflow-wrap:anywhere}.paper-cover dd{margin:0}.paper-code{font-size:22px;letter-spacing:4px;font-weight:bold}.paper-question header{border-bottom:1px solid #a5b3bc;padding-bottom:8px;display:flex;justify-content:space-between;gap:10px;font-size:12px}.paper-question h2{font-size:19px;line-height:1.55;margin:18px 0 8px}.paper-english{font-size:12px;color:#405463}.paper-question figure{margin:12px 0;break-inside:avoid}.paper-question figure img{width:100%;max-height:135mm;object-fit:contain}.paper-question figcaption{font-size:12px;margin-bottom:5px}.paper-answer{margin-top:15px}.answer-line{height:8mm;border-bottom:1px solid #b3bdc5}.paper-field{margin:15px 0}.weld-labels{font-size:11px;line-height:2.4;overflow-wrap:anywhere}.model-note{font-size:12px}.model-name{font-size:12px;font-weight:bold}.paper-question p{white-space:pre-line}
@page{size:A4;margin:12mm 12mm 15mm}@media print{html,body:has(.print-paper){background:white;margin:0;padding:0}.print-paper{max-width:none;margin:0;font-size:11pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}.print-controls{display:none}.paper-cover,.paper-question{padding:0;margin:0;min-height:0;break-before:page}.paper-cover{break-before:auto}.paper-question h2{break-after:avoid}.paper-question header{break-after:avoid}.paper-question figure img{max-height:130mm}.answer-line{break-inside:avoid}.paper-question .model-name{break-after:avoid}}
</style>
