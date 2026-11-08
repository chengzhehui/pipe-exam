<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import UnitOverview from './UnitOverview.vue'
import { loadJsonAsset } from './model/loadJson.js'
import { planMetrics } from './planning.js'
const props=defineProps({question:Object,answer:Object,attemptId:String,busy:Boolean,readOnly:Boolean,saveState:String})
const emit=defineEmits(['draft'])
const key=`pipe-exam.draft.${props.attemptId}.${props.question.id}`
let restored=null
if(!props.readOnly)try{restored=JSON.parse(sessionStorage.getItem(key)||'null')}catch{/* use saved */}
const blank={crews:3,fitters:2,welders:2,helpers:2,hours:8,assemblyRate:'',weldRate:'',durationDays:'',cranes:[],craneUnknown:false,craneReason:'',reason:'',assignments:[],idleDays:[]}
const plan=ref({...blank,...(restored||props.answer||{})}),step=ref(0),catalog=shallowRef(null),error=ref(false)
const day=ref(1),crew=ref(1),focusedPipeline=ref(''),focusedId=ref(''),mode=ref('material'),search=ref(''),page=ref(0),pending=ref(new Set()),feedback=ref(''),showCheck=ref(false)
const aborter=new AbortController()
const steps=['工区 / Area','班组与产量 / Crews','吊车 / Cranes','工期 / Duration','前三天 / 3-day plan']
const byId=computed(()=>new Map((catalog.value?.targets||[]).map(t=>[t.id,t])))
const assigned=computed(()=>new Map(plan.value.assignments.map(a=>[a.weldId,a])))
const lineTargets=computed(()=>(catalog.value?.targets||[]).filter(t=>t.pipelineId===focusedPipeline.value&&t.sf==='F'))
const visibleTargets=computed(()=>lineTargets.value.slice(page.value*60,(page.value+1)*60))
const lines=computed(()=>{
 const all=catalog.value?.pipelines||[];const filtered=all.filter(p=>p.label.toLowerCase().includes(search.value.toLowerCase())).slice(0,100)
 const current=all.find(p=>p.id===focusedPipeline.value);return current&&!filtered.some(p=>p.id===current.id)?[current,...filtered]:filtered
})
const metrics=computed(()=>planMetrics(props.question,plan.value,byId.value))
const capacityFields=[['crews','班组数量','Crew count',1,20],['fitters','每组管工','Fitters/crew',1,20],['welders','每组焊工','Welders/crew',1,20],['helpers','每组辅助工','Helpers/crew',1,20],['hours','每日小时','Hours/day',1,24],['assemblyRate','每组日组对量（寸口）','Fit-up diameter-inches/crew/day',.1,10000],['weldRate','每组日焊接量（寸口）','Weld diameter-inches/crew/day',.1,10000]]
function change(){if(props.readOnly)return;const answer=JSON.parse(JSON.stringify(plan.value));sessionStorage.setItem(key,JSON.stringify(answer));emit('draft',answer)}
function pickLine(id){focusedPipeline.value=id;page.value=0;focusedId.value='';pending.value=new Set()}
function pickWeld(id){if(props.readOnly)return;focusedId.value=id;const s=new Set(pending.value);s.has(id)?s.delete(id):s.add(id);pending.value=s}
function selectLine(){pending.value=new Set(lineTargets.value.filter(t=>!assigned.value.has(t.id)).map(t=>t.id))}
function allocate(){
 if(props.readOnly)return
 if(!Number.isInteger(Number(plan.value.crews))||plan.value.crews<1||plan.value.crews>20||crew.value>plan.value.crews){feedback.value='请先设置有效班组数量 / Set a valid crew count';return}
 if(plan.value.idleDays.includes(day.value)){feedback.value='该日设为不安排，请先取消 / Clear the no-work day first';return}
 const ids=[...pending.value].filter(id=>!assigned.value.has(id))
 if(!ids.length){feedback.value='没有新增焊口；已安排焊口请先撤回 / No new welds; remove existing assignments before moving';return}
 plan.value.assignments.push(...ids.map(weldId=>({weldId,day:day.value,crew:crew.value})));pending.value=new Set();feedback.value=`已安排 / Assigned: ${ids.length}`;change()
}
function remove(id){plan.value.assignments=plan.value.assignments.filter(a=>a.weldId!==id);change()}
function addCrane(){plan.value.cranes.push({classT:50,count:1,days:1});change()}
function idle(){
 if(plan.value.idleDays.includes(day.value)&&plan.value.assignments.some(a=>a.day===day.value)){plan.value.idleDays=plan.value.idleDays.filter(d=>d!==day.value);feedback.value='已有任务，不能标记无作业 / Remove the day’s tasks first'}
 change()
}
watch(()=>props.answer,()=>{if(!props.readOnly)sessionStorage.removeItem(key)})
watch(()=>plan.value.crews,()=>{crew.value=Math.min(crew.value,Math.max(1,Number(plan.value.crews)||1))})
onMounted(async()=>{try{catalog.value=await loadJsonAsset(props.question.catalogAsset.url,aborter.signal)}catch(e){if(!aborter.signal.aborted){console.error(e);error.value=true}}})
onBeforeUnmount(()=>aborter.abort())
</script>
<template>
 <div class="planning-answer">
  <p class="model-name">{{question.modelName}}</p>
  <nav class="plan-steps"><button v-for="(label,i) in steps" :key="label" :class="{active:step===i}" @click="step=i">{{i+1}}. {{label}}</button></nav>
  <p v-if="error" role="alert">工区数据加载失败，请刷新 / Area data failed; reload</p>
  <p v-else-if="!catalog">正在加载焊口清单 / Loading weld catalog…</p>
  <template v-if="step===0">
   <p class="task-conditions">{{question.conditions.zh}}<br />{{question.conditions.en}}</p>
   <div class="area-stats"><span>管线 / Lines: {{question.pipelines.length}}</span><span>焊口 / Joints: {{question.summary.weldCount}}</span><span>预制 / Shop: {{question.summary.shopInch}} 寸口 / DI</span><span>现场 / Field: {{question.summary.fieldInch}} 寸口 / DI</span><span>模型标高 / Model EL: {{question.summary.elevationMin}}–{{question.summary.elevationMax}} m</span></div>
   <p class="small-note">寸口按每道口的公称英寸累计，不按周长计；仅对有效口径的模型焊口计量，未形成施工审核工程量。<br />Diameter-inches sum nominal inches per joint, not circumference. Model quantities cover valid bore welds and are not a construction-certified take-off.</p>
   <p v-if="question.summary.assumedSF" class="task-conditions">{{question.summary.assumedSF}} 个焊口缺少原始 S/F，已采用本题固定教学划分。<br />{{question.summary.assumedSF}} welds lack source S/F; fixed teaching assignments are used.</p>
  </template>
  <fieldset v-if="step===1" :disabled="busy||readOnly" class="plan-fields"><label v-for="[key,zh,en,min,max] in capacityFields" :key="key">{{zh}} / {{en}}<input v-model.number="plan[key]" type="number" :min="min" :max="max" :step="min<1?.1:1" inputmode="decimal" @input="change" /></label></fieldset>
  <template v-if="step===2">
   <p>题设吊件 / Lift: {{question.craneCase.liftWeightT}} t ＋ 索具 / Rigging: {{question.craneCase.riggingT}} t；半径 / Radius: {{question.craneCase.radiusM}} m；吊钩高度 / Hook height: {{question.craneCase.hookHeightM}} m</p>
   <p class="small-note">{{question.craneCase.note.zh}}<br />{{question.craneCase.note.en}}</p>
   <div class="crane-cards"><p v-for="c in question.craneCase.options" :key="c.classT">{{c.classT}}t 级 / class · 12m幅度载荷 / load at 12m: {{c.ratedAtRadiusT}}t · 最大高度 / max hook: {{c.maxHookM}}m</p></div>
   <fieldset :disabled="busy||readOnly" class="plan-fields"><div v-for="(crane,i) in plan.cranes" :key="i" class="crane-row"><label>吨位 / Class<select v-model.number="crane.classT" @change="change"><option v-for="c in question.craneCase.options" :key="c.classT" :value="c.classT">{{c.classT}}t</option></select></label><label>台数 / Count<input v-model.number="crane.count" type="number" min="1" max="20" @input="change" /></label><label>天数 / Days<input v-model.number="crane.days" type="number" min="1" max="3650" @input="change" /></label><button @click="plan.cranes.splice(i,1);change()">移除 / Remove</button></div><button v-if="plan.cranes.length<10" @click="addCrane">添加吊车 / Add crane</button><label class="inline-check"><input v-model="plan.craneUnknown" type="checkbox" @change="change" />资料不足，保留选型 / More data needed</label><label>吊车配置依据、并行使用或缺失条件 / Crane reasoning and missing conditions<textarea v-model="plan.craneReason" maxlength="2000" rows="3" @input="change"></textarea></label></fieldset>
  </template>
  <template v-if="step===3"><fieldset :disabled="busy||readOnly" class="plan-fields"><label>预计剩余现场焊接工作日 / Remaining field welding days<input v-model.number="plan.durationDays" type="number" min="1" max="3650" @input="change" /></label><label>班组、产能、工序衔接及工期依据 / Crew, output, sequence and duration assumptions<textarea v-model="plan.reason" maxlength="4000" rows="5" @input="change"></textarea></label></fieldset><button @click="showCheck=!showCheck">核对所填计划 / Check my plan</button><div v-if="showCheck"><p>仅按焊接产能推算 / Welding-only estimate: {{metrics.minimumDays ?? '—'}} 天 / days</p><p v-for="warning in metrics.warnings" :key="warning">{{warning}}</p><p class="small-note">此推算未自动计入吊装、组对等待和检验；按所填班组及日产量核对，不作为统一标准答案。<br />This check excludes lifting, fit-up waits and inspection and uses your own crew/output assumptions.</p></div></template>
  <template v-if="(step===0||step===4)&&catalog">
   <div class="view-modes"><button v-for="[key,label] in [['material','材质 / Material'],['sf','预制安装 / Shop-field'],['plan','日计划 / Daily plan']]" :key="key" :class="{active:mode===key}" @click="mode=key">{{label}}</button></div>
   <p class="small-note">{{mode==='material'?'蓝：碳钢；橙：不锈钢；灰：待确认 / Blue: carbon steel; orange: stainless; gray: unknown':mode==='sf'?'焊口绿预制/红现场；管段黄橙；安装件灰 / Welds green shop/red field; spools yellow/orange; installation gray':'橙：第1天；紫：第2天；青：第3天；黄：当前口 / Orange: day1; purple: day2; cyan: day3; yellow: current'}}</p>
   <UnitOverview :asset="question.asset" :styles="catalog" :targets="catalog.targets" :pipelines="catalog.pipelines" :focused-pipeline="focusedPipeline" :focused-id="focusedId" :mode="mode" :assignments="plan.assignments" :day="day" :crew="crew" @line="pickLine" @weld="pickWeld" />
  </template>
  <template v-if="step===4&&catalog">
   <div class="daily-controls"><label>日期 / Day<select v-model.number="day"><option v-for="d in 3" :key="d" :value="d">{{d}}</option></select></label><label>班组 / Crew<select v-model.number="crew"><option v-for="g in Math.min(20,Math.max(1,Math.floor(Number(plan.crews)||1)))" :key="g" :value="g">{{g}}</option></select></label><label>搜索管线 / Find line<input v-model="search" placeholder="管线号 / Line number" /></label><label>当前管线 / Current line<select :value="focusedPipeline" @change="pickLine($event.target.value)"><option value="">请选择 / Select</option><option v-for="p in lines" :key="p.id" :value="p.id">{{p.label}}</option></select></label></div>
   <p v-if="question.pipelines.length>100" class="small-note">搜索后显示前100条匹配管线 / Search lists the first 100 matches.</p>
   <p v-if="focusedId" class="focused-target">{{byId.get(focusedId)?.label}} · DN{{byId.get(focusedId)?.dn}} · EL {{((byId.get(focusedId)?.point[2]||0)/100000).toFixed(2)}} m</p>
   <div v-if="!readOnly" class="allocation-actions"><button :disabled="busy||!focusedPipeline" @click="selectLine">选本线未安排现场口 / Select unassigned field welds</button><button :disabled="busy||!pending.size" @click="allocate">分配 {{pending.size}} 口 / Assign</button></div>
   <p v-if="feedback" role="status">{{feedback}}</p>
   <label v-if="!readOnly" class="inline-check"><input v-model="plan.idleDays" type="checkbox" :value="day" @change="idle" />本日不安排焊接（理由写在工期依据中） / No welding this day; explain in duration reasoning</label>
   <div class="target-list"><label v-for="t in visibleTargets" :key="t.id" class="target-row"><input type="checkbox" :disabled="busy||readOnly||assigned.has(t.id)" :checked="pending.has(t.id)" @change="pickWeld(t.id)" /><span>{{t.label}} · {{t.nps}}″ · {{t.material}} · EL {{(t.point[2]/100000).toFixed(2)}}m<br /><small v-if="assigned.has(t.id)">D{{assigned.get(t.id).day}} / G{{assigned.get(t.id).crew}}</small></span></label></div>
   <div v-if="lineTargets.length>60" class="daily-controls"><button :disabled="page===0" @click="page--">上一页 / Previous</button><span>{{page+1}} / {{Math.ceil(lineTargets.length/60)}}</span><button :disabled="(page+1)*60>=lineTargets.length" @click="page++">下一页 / Next</button></div>
   <p>累计 / Assigned: {{metrics.assignedCount}} 口 / joints · {{metrics.assignedInch.toFixed(2)}} 寸口 / DI</p>
   <div class="day-summary"><p v-for="r in metrics.daily" :key="`${r.day}-${r.crew}`">D{{r.day}} / G{{r.crew}}: {{r.count}} 口 / joints · {{r.inch.toFixed(2)}} DI · CS {{r.cs.toFixed(2)}} / SS {{r.ss.toFixed(2)}}</p></div>
   <details><summary>本日任务清单 / This day’s assignments</summary><div class="target-list"><div v-for="a in plan.assignments.filter(a=>a.day===day)" :key="a.weldId" class="target-row"><span>G{{a.crew}} · {{byId.get(a.weldId)?.label}}</span><button v-if="!readOnly" :disabled="busy" @click="remove(a.weldId)">撤回 / Remove</button></div></div></details>
  </template>
  <div class="plan-navigation"><button :disabled="step===0" @click="step--">上一步 / Back</button><button v-if="step<4" @click="step++">下一步 / Next</button></div>
  <p v-if="!readOnly" class="small-note" role="status">{{saveState==='saving'?'正在自动保存… / Saving automatically…':saveState==='error'?'已保留草稿，交卷时会再次提交 / Draft retained; submission will send it again':saveState==='saved'||answer?'已自动保存 / Saved automatically':'填写后自动保存 / Changes save automatically'}}<br>交卷时也会保留未完成草稿 / Partial drafts are retained on submission.</p>
 </div>
</template>
