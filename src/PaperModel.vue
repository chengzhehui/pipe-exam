<script setup>
import { defineAsyncComponent, onMounted, onBeforeUnmount, ref } from 'vue'
const ModelView = defineAsyncComponent(() => import('./ModelView.vue'))
const UnitOverview = defineAsyncComponent(() => import('./UnitOverview.vue'))
const props = defineProps({ question: Object })
const emit = defineEmits(['ready', 'error'])
const model = ref(null), snapshot = ref('')
let interval, tries = 0
onMounted(() => {
  interval = setInterval(() => {
    try {
      if (model.value?.snapshotFailed?.() || ++tries > 180) throw new Error('Model snapshot failed')
      const result = model.value?.snapshot?.()
      if (result) { snapshot.value = result; clearInterval(interval); emit('ready') }
    } catch { clearInterval(interval); emit('error') }
  }, 500)
})
onBeforeUnmount(() => clearInterval(interval))
</script>
<template>
  <div class="paper-model">
    <img v-if="snapshot" :src="snapshot" alt="固定试卷模型示意图 / Assigned model illustration">
    <div v-else class="model-render-stage">
      <UnitOverview v-if="question.module === 'schedule'" ref="model" :asset="question.asset" :pipelines="question.pipelines" mode="overview" />
      <ModelView v-else ref="model" :asset="question.asset" :background-asset="question.backgroundAsset" :target-pipeline-id="question.targetPipelineId" :module="question.module" :targets="question.targets || []" />
    </div>
  </div>
</template>
<style scoped>
.paper-model{break-inside:avoid}.paper-model img{display:block;width:100%;max-height:125mm;object-fit:contain}.model-render-stage{width:760px;height:480px;overflow:hidden}.model-render-stage :deep(.model-canvas),.model-render-stage :deep(.unit-canvas){height:430px!important}.model-render-stage :deep(button),.model-render-stage :deep(p){display:none}
</style>
