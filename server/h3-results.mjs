import { h3Config } from './integration-config.mjs'
import { IntegrationError } from './ai-grading.mjs'

const tradeLabel=type=>type==='rivet'?'铆工 / Structural & platework fitter':'管工 / Pipefitter'
function h3DateTime(value,timeZone){
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))throw new IntegrationError('h3_invalid_datetime','考试时间无效，结果未上传。','The exam timestamp is invalid; results have not been uploaded.')
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]))
  return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`
}
function formatField(mapping,scope,key,value){
  if(scope==='main' && ['submittedAt','gradedAt'].includes(key))return h3DateTime(value,mapping.timeZone || 'Asia/Shanghai')
  if(typeof value==='boolean' && mapping.valueFormats?.[`${scope}.${key}`]==='yes_no')return value?'是':'否'
  return value
}
function bounded(text,max=12000){if(String(text).length>max)throw new IntegrationError('h3_text_too_long','氚云文本超出适配长度，需调整字段或映射；完整答卷已保留。','H3 text exceeds the adapter limit; adjust the fields or mapping. The full exam is saved.');return String(text)}
function explanation(value){return `${value?.zh || ''}\n${value?.en || ''}`.trim()}
export function candidateSummary(q,answer){
  if(!answer)return '未录入作答 / No response entered'
  if(['text','onsite'].includes(q.type))return answer.response || '未录入作答 / No response entered'
  if(q.type==='fields')return q.fields.map(f=>`${f.label.zh}: ${answer[f.key]??'未填'} ${f.unit || ''}`).join('\n')
  if(q.module==='prefab')return `${Object.entries(answer.choices||{}).map(([id,sf])=>`${q.targets.find(t=>t.id===id)?.label || id}:${sf}`).join('、')}\n依据：${answer.reason || ''}`
  const counts=new Map()
  for(const a of answer.assignments||[]){const k=`第${a.day}天/第${a.crew}组`;counts.set(k,(counts.get(k)||0)+1)}
  return `班组${answer.crews??''}，每组管工/焊工/辅助工${answer.fitters??''}/${answer.welders??''}/${answer.helpers??''}，每天${answer.hours??''}小时；组对/焊接${answer.assemblyRate??''}/${answer.weldRate??''}寸口/组天；工期${answer.durationDays??''}天。\n吊车：${JSON.stringify(answer.cranes || [])}；${answer.craneReason || ''}\n前三天安排${answer.assignments?.length || 0}口：${[...counts].map(([k,v])=>`${k}:${v}口`).join('；')}。\n依据：${answer.reason || ''}\n本字段为排产摘要，完整逐口任务保留在服务器试卷${q.id}对应的答卷快照中。`
}
export function buildH3Object(attempt,mapping){
  if(attempt.grading?.status!=='completed')throw new IntegrationError('grading_incomplete','评分尚未完成，不能上传结果。','Grading is not complete; results cannot be uploaded.')
  const grades=new Map(attempt.grading.results.map(r=>[r.questionId,r]))
  const allReviewed=attempt.grading.results.every(r=>!r.needsReview)
  const versions=[...new Set(attempt.questions.map(q=>q.assessmentReference?.version).filter(Boolean))].join(';')
  const values={examId:attempt.id,name:attempt.name,examType:tradeLabel(attempt.examType),score:attempt.grading.score,total:attempt.grading.total,questionCount:attempt.questions.length,submittedAt:attempt.submittedAt,gradedAt:attempt.grading.completedAt,gradeStatus:allReviewed?'AI评分完成 / AI graded':'AI初评待复核 / AI provisional — review required',model:attempt.grading.model,referenceVersion:versions,needsReview:!allReviewed}
  const object={}
  for(const [key,code] of Object.entries(mapping.main))if(code && values[key]!==undefined)object[code]=formatField(mapping,'main',key,values[key])
  object[mapping.child.control]=attempt.questions.map((q,index)=>{
    const grade=grades.get(q.id)
    if(!grade)throw new IntegrationError('grading_incomplete','逐题评分缺失，结果未上传。','Question grades are missing; results have not been uploaded.')
    const ref=q.asset?.views?.[0]?.drawingRef || q.modelName || q.referenceVariant || ''
    const referenceAnswer=[q.assessmentReference.referenceAnswer,q.assessmentReference.selected.referenceAnswer,...(q.assessmentReference.selected.items || []).map(i=>`${i.itemNo}: ${i.referenceAnswer}`)].join('\n')
    const row={number:index+1,questionId:q.id,module:q.module || 'theory',question:`${q.stem.zh}\n${q.stem.en}`,reference:`${ref}${q.materialItemNos?'；材料序号 '+q.materialItemNos.join('、'):''}`,maxScore:q.points,answer:candidateSummary(q,attempt.answers[q.id]),score:grade.score,explanation:explanation(grade.explanation),criteria:JSON.stringify(grade.criteria),needsReview:grade.needsReview,reviewReason:explanation(grade.reviewReason),referenceAnswer}
    return Object.fromEntries(Object.entries(mapping.child.fields).filter(([key,code])=>code && row[key]!==undefined).map(([key,code])=>{const value=formatField(mapping,'child',key,row[key]);return [code,typeof value==='string'?bounded(value):value]}))
  })
  return object
}

export async function uploadH3Result(attempt,{config=h3Config(),fetchImpl=fetch}={}){
  if(!config.ready)throw new IntegrationError('h3_mapping_required','氚云字段映射待配置；评分和答卷已保存在本机。','H3 field mapping is required; grades and answers are saved locally.')
  async function call(body){
    let response,data
    try{response=await fetchImpl(config.url,{method:'POST',headers:{'Content-Type':'application/json',EngineCode:config.engineCode,EngineSecret:config.engineSecret},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});data=await response.json()}catch{throw new IntegrationError('h3_connection','氚云连接异常，结果已保存，将重试。','H3 connection failed; the results are saved and will be retried.',true)}
    if(!response.ok || data.Successful!==true)throw new IntegrationError(`h3_rejected_${response.status}`,'氚云拒绝写入，请检查表单权限、必填项和控件映射。','H3 rejected the write. Check form permissions, required fields and control mappings.',response.status>=500 || response.status===429)
    return data.ReturnData
  }
  const {mapping}=config
  // Query before every retry: a previous create may have succeeded before its
  // HTTP response was lost. The exam ID control should be unique in H3 as well.
  const result=await call({ActionName:'LoadBizObjects',SchemaCode:mapping.schemaCode,Filter:JSON.stringify({FromRowNum:0,ToRowNum:2,RequireCount:false,ReturnItems:[],SortByCollection:[],Matcher:{Type:'And',Matchers:[{Type:'Item',Name:mapping.main.examId,Operator:2,Value:attempt.id}]}})})
  const rows=result?.BizObjectArray
  if(!Array.isArray(rows) || rows.length>1)throw new IntegrationError('h3_duplicate_exam','氚云存在重复试卷编号或查询结果异常，请管理员核对。','H3 has duplicate exam IDs or an invalid query response; administrator review is required.')
  if(rows.length===1){
    if(!rows[0].ObjectId)throw new IntegrationError('h3_invalid_object','氚云记录缺少ObjectId。','The H3 record has no ObjectId.')
    return {objectId:rows[0].ObjectId,reconciled:true}
  }
  const payload=buildH3Object(attempt,mapping)
  const created=await call({ActionName:'CreateBizObject',SchemaCode:mapping.schemaCode,BizObject:JSON.stringify(payload),IsSubmit:true})
  if(!created?.BizObjectId)throw new IntegrationError('h3_unknown_create','氚云未返回记录编号，将先查询确认后再重试。','H3 did not return a record ID; the next retry will query before creating again.',true)
  return {objectId:created.BizObjectId,reconciled:false}
}
