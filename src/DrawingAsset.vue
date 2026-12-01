<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue'

const props = defineProps({ asset: { type: Object, required: true }, selectedUrl: { type: String, default: '' } })
const emit = defineEmits(['select-view'])
const views = computed(() => props.asset.views?.length ? props.asset.views : [{ url: props.asset.url, label: { zh: '图纸', en: 'Drawing' } }])
const selected = ref(0), expanded = ref(false), scale = ref(1), x = ref(0), y = ref(0), failed = ref(false)
const stage = ref(null)
const current = computed(() => views.value[selected.value] || null)
const pointers = new Map()
let previousOverflow = ''
function reset() { scale.value = 1; x.value = 0; y.value = 0; pointers.clear() }
watch([() => props.asset, () => props.selectedUrl], () => {
  const requested = props.selectedUrl || props.asset.url
  const index = views.value.findIndex(v => requested && v.url === requested)
  selected.value = index >= 0 ? index : props.asset.manualSelection ? -1 : 0
  reset(); failed.value = false
}, { immediate: true })
function selectView(index) {
  if (!views.value[index]) return
  selected.value = index
  emit('select-view', views.value[index])
}
watch(selected, () => { reset(); failed.value = false })
watch(expanded, value => {
  reset()
  if (value) { previousOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; window.addEventListener('keydown', keydown) }
  else { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', keydown) }
})
function keydown(event) { if (event.key === 'Escape') expanded.value = false }
function zoom(factor, cx = 0, cy = 0) {
  const next = Math.max(1, Math.min(12, scale.value * factor)), ratio = next / scale.value
  x.value = cx - (cx - x.value) * ratio; y.value = cy - (cy - y.value) * ratio; scale.value = next
  if (next === 1) { x.value = 0; y.value = 0 }
}
function point(event) { const rect = stage.value.getBoundingClientRect(); return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 } }
function down(event) { if (event.pointerType === 'mouse' && event.button !== 0) return; pointers.set(event.pointerId, point(event)); event.currentTarget.setPointerCapture(event.pointerId) }
function move(event) {
  if (!pointers.has(event.pointerId)) return
  const before = [...pointers.values()]; pointers.set(event.pointerId, point(event)); const after = [...pointers.values()]
  if (before.length === 1) { x.value += after[0].x - before[0].x; y.value += after[0].y - before[0].y }
  else if (before.length === 2) {
    const distance = a => Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y)
    const mid = a => ({ x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 })
    const b = mid(before), a = mid(after)
    if (distance(before) > 1) zoom(distance(after) / distance(before), b.x, b.y)
    x.value += a.x - b.x; y.value += a.y - b.y
  }
}
function wheel(event) { const p = point(event); zoom(Math.exp(-event.deltaY * .002), p.x, p.y) }
onBeforeUnmount(() => { if (expanded.value) document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', keydown) })
</script>

<template>
  <section class="iso-drawing question-asset">
    <p v-if="asset.drawingNumber" class="iso-source">{{ asset.drawingNumber }}<template v-if="asset.sourcePage"> · PDF {{ asset.sourcePage }}</template><br>{{asset.atlasLabel ? `${asset.atlasLabel.zh} / ${asset.atlasLabel.en}` : asset.manualSelection?'支架图集 / Support drawing atlas':'原始项目图纸 / Original project drawing'}}</p>
    <div v-if="!asset.randomSelection && views.length > 1" class="iso-views" :class="{'page-views':asset.manualSelection}" aria-label="图纸视图 / Drawing views">
      <button v-for="(view, index) in views" :key="view.url" type="button" :class="{ active: selected === index }" :aria-pressed="selected === index" @click="selectView(index)">{{ view.label.zh }}<small v-if="view.label.en !== view.label.zh">{{ view.label.en }}</small></button>
    </div>
    <p v-if="!current" class="page-placeholder">请考官点击上方{{asset.selectorLabel?.zh || '页码'}}选择图纸。<br>Examiner: select a drawing above.</p>
    <p v-else-if="asset.manualSelection" class="selected-page">当前图纸：{{current.label.zh}} / Selected drawing: {{current.label.en}}</p>
    <p v-if="asset.randomSelection && current" class="selected-page">本题抽取：{{current.label.zh}} / Selected: {{current.label.en}}</p>
    <p v-if="current?.drawingNumber" class="iso-source">原图号 / Original drawing: {{current.drawingNumber}}</p>
    <button v-if="current" class="iso-preview" type="button" aria-label="放大图纸 / Enlarge drawing" @click="expanded = true"><img :src="current.url" :alt="current.label.zh + ' / ' + current.label.en" loading="lazy" @error="failed = true"><span>点击放大 / Tap to enlarge</span></button>
    <p v-if="failed" role="alert">图纸加载失败，请重试或打开PDF / Image unavailable. Retry or open PDF.</p>
    <p class="small-note">{{ asset.hint?.zh }}<br>{{ asset.hint?.en }}</p>
    <a v-if="current && (current.pdfUrl || asset.pdfUrl)" :href="current.pdfUrl || asset.pdfUrl" target="_blank" rel="noopener">查看该页PDF / Open page PDF ↗</a>
    <Teleport to="body">
      <div v-if="expanded && current" class="iso-overlay" role="dialog" aria-modal="true" aria-label="图纸放大 / Drawing enlargement" @keydown.esc="expanded = false">
        <div class="iso-toolbar"><button type="button" @click="expanded = false">返回答题 / Back</button><button type="button" aria-label="缩小 / Zoom out" @click="zoom(1 / 1.5)">−</button><span>{{ Math.round(scale * 100) }}%</span><button type="button" aria-label="放大 / Zoom in" @click="zoom(1.5)">＋</button><button type="button" @click="reset">复位 / Fit</button></div>
        <label v-if="asset.manualSelection" class="overlay-pages">{{asset.selectorLabel ? `${asset.selectorLabel.zh} / ${asset.selectorLabel.en}` : '图集页码 / Atlas page'}} <select :value="selected" @change="selectView(Number($event.target.value))"><option v-for="(view,index) in views" :key="view.url" :value="index">{{view.label.zh === view.label.en ? view.label.zh : `${view.label.zh} / ${view.label.en}`}}</option></select></label>
        <p>单指拖动 · 双指缩放 / Drag to pan · Pinch to zoom</p>
        <div ref="stage" class="iso-stage" @pointerdown.prevent="down" @pointermove.prevent="move" @pointerup="pointers.delete($event.pointerId)" @pointercancel="pointers.delete($event.pointerId)" @lostpointercapture="pointers.delete($event.pointerId)" @wheel.prevent="wheel"><img :src="current.url" :alt="current.label.zh + ' / ' + current.label.en" draggable="false" :style="{ transform: `translate(${x}px, ${y}px) scale(${scale})` }"></div>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.page-views{flex-wrap:wrap;overflow:visible}.page-placeholder{padding:22px;border:1px dashed #a4b7c4;border-radius:8px;font-size:14px;line-height:1.8;background:#f5f8fa}.selected-page{font-size:14px;font-weight:600}.overlay-pages{display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;margin-top:8px}.overlay-pages select{padding:7px;border:1px solid #a4b7c4;border-radius:6px;background:white;color:#203b4c;max-width:50vw}

.iso-source{font-size:.85rem;color:#526473;overflow-wrap:anywhere}.iso-views{display:flex;gap:6px;overflow-x:auto;padding:4px 0 10px}.iso-views button{flex:0 0 auto;max-width:220px;padding:8px 10px;font-size:.8rem;border:1px solid #cad5da;background:#f5f8fa;color:#31495a;border-radius:8px}.iso-views button.active{background:#deedf4;border-color:#327d9f}.iso-views small{display:block;font-size:.72rem}.iso-preview{display:block;position:relative;width:100%;padding:0;border:1px solid #cad5da;background:white;border-radius:8px;overflow:hidden;cursor:zoom-in}.iso-preview img{display:block;width:100%;max-height:460px;object-fit:contain}.iso-preview span{position:absolute;bottom:6px;right:6px;background:#17374ee8;color:#fff;border-radius:5px;padding:6px;font-size:.75rem}.iso-drawing>a{font-size:.85rem}.iso-overlay{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;background:#e8eef2;color:#203b4c;padding:max(8px,env(safe-area-inset-top)) 8px max(8px,env(safe-area-inset-bottom));box-sizing:border-box}.iso-toolbar{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap}.iso-toolbar button{padding:10px;min-height:44px;border:1px solid #a4b7c4;border-radius:7px;background:white;color:#203b4c;cursor:pointer}.iso-toolbar span{font-size:.8rem;min-width:38px;text-align:center}.iso-overlay>p{font-size:.75rem;text-align:center;margin:8px 0}.iso-stage{flex:1;position:relative;overflow:hidden;touch-action:none;min-height:0;cursor:grab;background:white}.iso-stage img{position:absolute;width:100%;height:100%;object-fit:contain;user-select:none;pointer-events:none;transform-origin:center}
</style>
