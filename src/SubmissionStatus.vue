<script setup>
import { computed } from 'vue'
const props=defineProps({attempt:Object})
const labels={queued:'排队评分 / Waiting for grading',grading:'正在逐题评分 / Grading questions',uploading:'正在上传氚云 / Uploading to H3',completed:'评分及氚云上传完成 / Graded and uploaded to H3',blocked:'需要配置后继续 / Configuration required',failed:'处理暂未完成 / Processing incomplete'}
const grade=computed(()=>props.attempt.grading)
</script>
<template>
  <section v-if="attempt.processing" class="processing-status panel" aria-live="polite">
    <h2>{{labels[attempt.processing.stage] || attempt.processing.stage}}</h2>
    <p v-if="grade.status!=='completed'">评分进度 / Grading progress: {{grade.completedQuestions}} / {{attempt.questions.length}}</p>
    <template v-else>
      <p class="ai-total">{{grade.score}} <span>/ {{grade.total}}</span></p>
      <p>{{grade.needsReview?'AI初评，待考官复核 / Provisional AI grade — examiner review required':'自动评分完成 / Automatic grading complete'}}</p>
    </template>
    <p>氚云 / H3: {{attempt.cloudSync?.status==='synced'?'已上传 / Uploaded':attempt.cloudSync?.status==='uploading'?'上传中 / Uploading':attempt.cloudSync?.status==='blocked'?'待配置主子表控件 / Main/child control mapping required':attempt.cloudSync?.status==='failed'?'上传失败，已保留结果 / Upload failed; results retained':'等待评分完成 / Waiting for grades'}}</p>
    <p v-if="attempt.processing.error" class="processing-warning">{{attempt.processing.error.zh}}<br>{{attempt.processing.error.en}}</p>
    <p v-if="attempt.processing.nextRetryAt">将自动重试 / Automatic retry: {{new Date(attempt.processing.nextRetryAt).toLocaleString()}}</p>
    <p class="small-note">答卷已保存在服务器，刷新可查看处理进度。仅纸质或现场作答但未录入的内容无法自动评分。<br>Your exam is saved on the server. Refresh to view progress. Paper or in-person work must be recorded before it can be assessed.</p>
  </section>
</template>
<style scoped>
.processing-status{padding:24px;margin:20px 0}.processing-status h2{font-size:19px;line-height:1.6}.ai-total{font-size:44px;font-weight:750;margin:12px 0}.ai-total span{font-size:22px;font-weight:500;color:#607d86}.processing-warning{padding:12px;border-radius:9px;background:#fff4e8;color:#80551b;line-height:1.7}.processing-status p{overflow-wrap:anywhere}
</style>
