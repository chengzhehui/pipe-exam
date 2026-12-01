import { attemptStore } from './attempt-store.mjs'
import { deepseekConfig,h3Config,integrationStatus } from './integration-config.mjs'
import { gradeQuestion,IntegrationError } from './ai-grading.mjs'
import { uploadH3Result } from './h3-results.mjs'

const now=()=>new Date().toISOString()
const errorInfo=error=>error instanceof IntegrationError?{code:error.code,...error.publicError}:{code:'processing_error',zh:'答卷处理失败，已保存完整答卷，请管理员重试。',en:'Exam processing failed. The full exam is saved; ask the administrator to retry.'}

export function initializeProcessing(attempt,config=deepseekConfig()){
  if(!config.enabled)return attempt
  const total=attempt.questions.reduce((s,q)=>s+q.points,0)
  return {...attempt,grading:{status:'queued',results:[],total,model:config.model,attempts:0},cloudSync:{status:'waiting'},processing:{stage:'queued',updatedAt:now()}}
}

export function createSubmissionWorker({store=attemptStore,grader=gradeQuestion,uploader=uploadH3Result,getDeepseek=deepseekConfig,getH3=h3Config,retryDelays=[60000,300000,900000]}={}){
  const pending=new Set()
  let running=false,interval=null,stopped=false
  function persist(attempt){attempt.processing.updatedAt=now();store.write(attempt)}
  async function process(id){
    let attempt=store.read(id)
    if(!attempt || attempt.status!=='submitted' || !attempt.processing || attempt.processing.stage==='completed')return
    const config=getDeepseek()
    try{
      if(attempt.grading.status!=='completed'){
        if(!config.enabled){attempt.grading.status='blocked';attempt.processing.stage='blocked';attempt.processing.error=errorInfo(new IntegrationError('auto_grading_disabled','自动评分已关闭，答卷和已有评分已保留。','Automatic grading is disabled; the exam and existing grades are retained.'));persist(attempt);return}
        if(!config.key){attempt.grading.status='blocked';attempt.processing.stage='blocked';attempt.processing.error=errorInfo(new IntegrationError('deepseek_not_configured','尚未配置DeepSeek密钥。','DeepSeek is not configured.'));persist(attempt);return}
        attempt.grading.status='running';attempt.grading.attempts++;attempt.grading.startedAt ||= now();attempt.processing.stage='grading';delete attempt.processing.error;delete attempt.processing.nextRetryAt;persist(attempt)
        for(const question of attempt.questions){
          if(stopped)return
          if(attempt.grading.results.some(r=>r.questionId===question.id))continue
          const result=await grader(question,attempt.answers[question.id],{config})
          attempt.grading.results.push(result);persist(attempt)
        }
        attempt.grading.score=attempt.grading.results.reduce((s,r)=>s+r.score,0)
        if(attempt.grading.results.length!==attempt.questions.length || attempt.grading.score<0 || attempt.grading.score>attempt.grading.total)throw new IntegrationError('invalid_total','评分合计异常，需管理员复核。','The grade total is invalid; administrator review is required.')
        attempt.grading.status='completed';attempt.grading.completedAt=now();attempt.grading.model=[...new Set(attempt.grading.results.map(r=>r.model).filter(Boolean))].join(', ') || 'local-rules';attempt.grading.needsReview=attempt.grading.results.some(r=>r.needsReview);persist(attempt)
      }
      const h3=getH3()
      if(!h3.ready){attempt.cloudSync.status='blocked';attempt.processing.stage='blocked';attempt.processing.error=errorInfo(new IntegrationError('h3_mapping_required','评分已完成，待配置氚云主子表控件后上传。','Grading is complete. Configure H3 main/child controls to upload results.'));persist(attempt);return}
      attempt.processing.stage='uploading';attempt.cloudSync.status='uploading';attempt.cloudSync.attempts=(attempt.cloudSync.attempts||0)+1;delete attempt.processing.error;persist(attempt)
      const uploaded=await uploader(attempt,{config:h3})
      attempt.cloudSync={...attempt.cloudSync,status:'synced',...uploaded,syncedAt:now()};attempt.processing.stage='completed';delete attempt.processing.error;delete attempt.processing.nextRetryAt;persist(attempt)
    }catch(error){
      const uploading=attempt.grading.status==='completed'
      if(uploading)attempt.cloudSync.status='failed'
      else attempt.grading.status='failed'
      const failures=uploading?attempt.cloudSync.attempts:attempt.grading.attempts
      attempt.processing.stage='failed';attempt.processing.error=errorInfo(error)
      if(error.retryable && failures<=retryDelays.length)attempt.processing.nextRetryAt=new Date(Date.now()+retryDelays[failures-1]).toISOString()
      else delete attempt.processing.nextRetryAt
      persist(attempt)
    }
  }
  async function drain(){
    if(running || stopped)return
    running=true
    try{while(pending.size && !stopped){const id=pending.values().next().value;pending.delete(id);await process(id)}}finally{running=false}
  }
  function enqueue(id){if(stopped)return;pending.add(id);setImmediate(()=>void drain())}
  function retry(id){
    const attempt=store.read(id)
    if(!attempt || attempt.status!=='submitted' || !attempt.processing)return false
    if(['grading','uploading','queued','completed'].includes(attempt.processing.stage))return true
    if(attempt.grading.status==='completed')attempt.cloudSync.attempts=0
    else attempt.grading.attempts=0
    delete attempt.processing.nextRetryAt;delete attempt.processing.error;attempt.processing.stage='queued';persist(attempt);enqueue(id);return true
  }
  function scan(recover=false){
    for(const id of store.ids()){
      const attempt=store.read(id),p=attempt?.processing
      if(!p || attempt.status!=='submitted' || p.stage==='completed')continue
      if(recover && ['grading','uploading','queued'].includes(p.stage)){enqueue(id);continue}
      if(p.nextRetryAt && Date.parse(p.nextRetryAt)<=Date.now())enqueue(id)
      if(p.stage==='blocked' && (attempt.grading.status==='completed'?getH3().ready:Boolean(getDeepseek().enabled && getDeepseek().key)))enqueue(id)
    }
  }
  function start(){stopped=false;scan(true);interval=setInterval(()=>scan(),15000);interval.unref()}
  function stop(){stopped=true;clearInterval(interval)}
  async function idle(){while(running || pending.size)await new Promise(done=>setTimeout(done,10))}
  return {enqueue,retry,start,stop,idle,scan}
}
export const submissionWorker=createSubmissionWorker()
export function processingOverview(){
  const attempts=attemptStore.ids().map(id=>attemptStore.read(id)).filter(a=>a.processing).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt))
  return {configuration:integrationStatus(),attempts:attempts.slice(0,100).map(a=>({id:a.id,name:a.name,examType:a.examType,submittedAt:a.submittedAt,stage:a.processing.stage,error:a.processing.error,gradedQuestions:a.grading.results.length,questionCount:a.questions.length,score:a.grading.status==='completed'?a.grading.score:null,total:a.grading.total,needsReview:a.grading.needsReview,cloudStatus:a.cloudSync.status}))}
}
