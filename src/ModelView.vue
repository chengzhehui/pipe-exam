<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { createPipeLengthLabelSprite, createWeldCodeLabelSprite } from './model/dimensionLabels.js'
import { prefabColors } from './model/prefabColors.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const props = defineProps({ asset: { type: Object, required: true }, backgroundAsset: Object, targetPipelineId: String, module: String, focusedId: String, targets: { type: Array, default: () => [] }, choices: { type: Object, default: () => ({}) }, selected: { type: Array, default: () => [] } })
const emit = defineEmits(['pick'])
defineExpose({ snapshot() {
  if (loading.value || error.value || !renderer || !modelRoot) return null
  fit(modelRoot); controls.update(); renderer.render(scene, camera)
  return renderer.domElement.toDataURL('image/png')
}, snapshotFailed: () => error.value })
const host = ref(null)
const error = ref(false)
const loading = ref(true)
const panMode = ref(false)
const pointers = new Set()
let welds = []
const componentPaints = []
function togglePan() {
  panMode.value = !panMode.value
  controls.touches.ONE = panMode.value ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE
  controls.mouseButtons.LEFT = panMode.value ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE
}
let scene, camera, renderer, controls, tiles, modelRoot, observer, frame, backgroundRoot
let disposed = false
const aborter = new AbortController()
const pickables = []
const paints = []
const labels = []
const labelsVisible = ref(true)
const labelGroup = new THREE.Group()
function scaleLabels() {
  const unit = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(host.value?.clientHeight || 1, 1)
  labels.forEach(label => { const height = (label.userData.examId ? 20 : 18) * unit; label.scale.set(height / label.userData.aspectRatio, height, 1) })
}
watch(labelsVisible, () => { labelGroup.visible = labelsVisible.value; renderNeeded = true })
let renderNeeded = true
let pointerStart = null

function repaint() {
  renderNeeded = true
  const spoolColors = prefabColors(welds, props.choices)
  for (const { mesh, index, id } of componentPaints) {
    const color = spoolColors.has(id) ? new THREE.Color(spoolColors.get(id)) : new THREE.Color('#8CA8B8')
    if (index === undefined) mesh.material.color.copy(color)
    else { mesh.setColorAt(index, color); mesh.instanceColor.needsUpdate = true }
  }
  labels.forEach(label => {
    if (!label.userData.examId) return
    const color = props.choices[label.userData.examId] === 'S' ? 0x22C55E : 0xDC2626
    if (label.userData.colorHex === color) return
    const replacement = createWeldCodeLabelSprite(label.userData.text, color)
    label.material.map.dispose(); label.material.dispose()
    replacement.material.sizeAttenuation = false
    label.material = replacement.material
    label.userData.colorHex = color
  })
  for (const { mesh, index, id } of paints) {
    const color = new THREE.Color(props.module === 'prefab' ? (props.choices[id] === 'S' ? '#22C55E' : '#DC2626') : (props.selected.includes(id) ? '#f28a22' : '#7095a8'))
    if (index === undefined) mesh.material.color.copy(color)
    else { mesh.setColorAt(index, color); mesh.instanceColor.needsUpdate = true }
  }
}
watch(() => [props.choices, props.selected, props.focusedId], repaint, { deep: true })

function pick(event) {
  if (panMode.value || !pointerStart || Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 7) return
  const rect = renderer.domElement.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera)
  const hit = ray.intersectObjects(pickables.filter(object => object.parent !== labelGroup || labelsVisible.value), false)[0]
  if (hit) {
    const id = hit.instanceId === undefined ? hit.object.userData.examId : hit.object.userData.examIds?.[hit.instanceId]
    if (id) emit('pick', id)
  }
}

function setupInteraction(data) {
  const valid = new Set(props.targets.map(t => t.id))
  const byId = new Map(data.components.map(c => [c.id, c]))
  if (props.module === 'prefab') {
    welds = (data.symbolComponents || []).filter(c => c.type === 'weld' && valid.has(c.id))
    modelRoot.traverse(mesh => {
      if (!mesh.isMesh) return
      const originalMaterial = mesh.material
      mesh.material = originalMaterial.clone()
      mesh.material.userData = { ...mesh.material.userData, sharedMaterial: false }
      if (!originalMaterial.userData.sharedMaterial) originalMaterial.dispose()
      const register = (id, index) => {
        if (valid.has(id)) {
          paints.push({ mesh, index, id })
          if (index === undefined) mesh.userData.examId = id
          else mesh.userData.examIds[index] = id
          if (!pickables.includes(mesh)) pickables.push(mesh)
        } else componentPaints.push({ mesh, index, id })
      }
      if (mesh.isInstancedMesh) {
        mesh.material.color.set('#ffffff'); mesh.userData.examIds = []
        for (let i = 0; i < mesh.count; i++) register(mesh.userData.instanceComponentIds?.[i], i)
      } else {
        let owner = mesh
        while (owner && !owner.userData.componentId && !owner.userData.component) owner = owner.parent
        const id = owner?.userData.componentId || owner?.userData.component?.id
        register(id)
      }
    })
    props.targets.forEach(target => {
      // Transparent, screen-sized touch target; visible geometry remains the IDF weld ring.
      const marker = new THREE.Sprite(new THREE.SpriteMaterial({ opacity: 0, depthWrite: false, sizeAttenuation: false }))
      marker.scale.set(0.065, 0.065, 1)
      marker.position.copy(modelRoot.userData.toWorld(target.point))
      marker.userData.examId = target.id
      modelRoot.add(marker)
      pickables.push(marker)
      const label = createWeldCodeLabelSprite(target.label, props.choices[target.id] === 'S' ? 0x22C55E : 0xDC2626)
      label.material.sizeAttenuation = false
      label.position.copy(marker.position)
      label.userData.examId = target.id; label.userData.text = target.label
      labelGroup.add(label); labels.push(label); pickables.push(label)
    })
    // localQuantity is the individual pipe length in metres, not a material-group total.
    for (const component of data.components) {
      if (component.type !== 'pipe' || component.hideInModel || !component.start || !component.end) continue
      const metres = Number(component.localQuantity ?? component.quantity)
      if (!Number.isFinite(metres) || metres <= 0) continue
      const label = createPipeLengthLabelSprite(`${Math.round(metres * 1000)} mm`)
      label.material.sizeAttenuation = false
      label.position.copy(modelRoot.userData.toWorld(component.start)).add(modelRoot.userData.toWorld(component.end)).multiplyScalar(0.5)
      labelGroup.add(label); labels.push(label)
    }
    scene.add(labelGroup)
    scaleLabels()
  } else if (props.module === 'schedule') {
    modelRoot.traverse(mesh => {
      if (!mesh.isMesh) return
      mesh.material = new THREE.MeshStandardMaterial({ color: '#7095a8', roughness: 0.8 })
      if (mesh.isInstancedMesh) {
        mesh.material.color.set('#ffffff')
        mesh.userData.examIds = []
        for (let i = 0; i < mesh.count; i++) {
          const c = mesh.userData.componentsByInstance?.[i] || byId.get(mesh.userData.instanceComponentIds?.[i])
          const id = c?.pipelineId
          mesh.userData.examIds[i] = valid.has(id) ? id : null
          paints.push({ mesh, index: i, id })
        }
        pickables.push(mesh)
      } else {
        const c = mesh.userData.component || byId.get(mesh.userData.componentId)
        const id = c?.pipelineId
        if (valid.has(id)) { mesh.userData.examId = id; pickables.push(mesh); paints.push({ mesh, id }) }
      }
    })
  }
  repaint()
}

function fit(object) {
  if (!object) return
  const box = new THREE.Box3().setFromObject(object)
  if (box.isEmpty()) return
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 1)
  const verticalFov = THREE.MathUtils.degToRad(camera.fov)
  const limitingFov = Math.min(verticalFov, 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect))
  const distance = radius / Math.sin(limitingFov / 2) * 1.12
  camera.position.copy(center).add(new THREE.Vector3(1, 0.7, 1).normalize().multiplyScalar(distance))
  controls.target.copy(center)
  camera.near = Math.max(radius / 1000, 0.01)
  camera.far = radius * 1000
  camera.updateProjectionMatrix()
  controls.update()
}
function zoom(factor) {
  camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
  controls.update(); renderNeeded = true
}

async function loadJson(url) {
  const response = await fetch(url, { signal: aborter.signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  if (!url.endsWith('.gz')) return response.json()
  const encoding = response.headers.get('content-encoding') || ''
  if (encoding.includes('gzip')) return response.json()
  if (!response.body || !('DecompressionStream' in window)) throw new Error('Gzip decoding is not available')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(stream).text())
}

onMounted(async () => {
  try {
    scene = new THREE.Scene()
    scene.background = new THREE.Color('#f3f8fa')
    camera = new THREE.PerspectiveCamera(42, 1, 0.01, 10000)
    camera.position.set(100, 80, 100)
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    host.value.appendChild(renderer.domElement)
    renderer.domElement.addEventListener('pointerdown', event => {
      pointers.add(event.pointerId)
      pointerStart = pointers.size === 1 ? { x: event.clientX, y: event.clientY } : null
    })
    renderer.domElement.addEventListener('pointermove', event => {
      if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 7) pointerStart = null
    })
    renderer.domElement.addEventListener('pointerup', event => { pick(event); pointers.delete(event.pointerId); pointerStart = null })
    renderer.domElement.addEventListener('pointercancel', event => { pointers.delete(event.pointerId); pointerStart = null })
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.screenSpacePanning = true
    controls.touches.ONE = THREE.TOUCH.ROTATE
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN
    scene.add(new THREE.HemisphereLight(0xffffff, 0x95adba, 2.2))
    const light = new THREE.DirectionalLight(0xffffff, 1.8)
    light.position.set(1, 2, 3)
    scene.add(light)
    observer = new ResizeObserver(() => {
      const width = host.value?.clientWidth || 1
      const height = host.value?.clientHeight || 1
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      scaleLabels()
      renderNeeded = true
      if (modelRoot) fit(modelRoot)
    })
    observer.observe(host.value)
    if (props.asset.type === 'json') {
      const data = await loadJson(props.asset.url)
      if (disposed) return
      const { createPipeSceneModel } = await import('./model/pipeScene.js')
      if (disposed) return
      modelRoot = createPipeSceneModel({
        ...data,
        components: data.components || [],
        symbolComponents: props.module === 'schedule' ? (data.symbolComponents || []).filter(c => c.type !== 'weld') : data.symbolComponents || [],
        segments: data.segments || [],
      }, { preserveComponentBoundaries: props.module === 'prefab' })
      scene.add(modelRoot)
      setupInteraction(data)
      fit(modelRoot)
      if (props.backgroundAsset) {
        const context = await loadJson(props.backgroundAsset.url)
        if (disposed) return
        const positions = []
        for (let i=0;i<context.edges.length;i+=7) {
          if (context.pipelines[context.edges[i]]?.id === props.targetPipelineId) continue
          for (const point of [context.edges.slice(i+1,i+4), context.edges.slice(i+4,i+7)]) { const p=modelRoot.userData.toWorld(point); positions.push(p.x,p.y,p.z) }
        }
        const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
        backgroundRoot=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:'#84919b',transparent:true,opacity:0.22,depthWrite:false}))
        backgroundRoot.name='context-unselectable'; scene.add(backgroundRoot); renderNeeded=true
      }
    } else if (props.asset.type === 'tiles') {
      const { TilesRenderer } = await import('3d-tiles-renderer/three')
      if (disposed) return
      tiles = new TilesRenderer(props.asset.url)
      tiles.setCamera(camera)
      tiles.setResolutionFromRenderer(camera, renderer)
      scene.add(tiles.group)
      tiles.addEventListener('load-model', () => fit(tiles.group))
    }
    loading.value = false
    const animate = () => {
      frame = requestAnimationFrame(animate)
      const changed = controls?.update()
      tiles?.update()
      if (changed || renderNeeded || tiles) { renderer?.render(scene, camera); renderNeeded = false }
    }
    animate()
  } catch (cause) {
    if (disposed) return
    console.error('Exam model load failed:', cause)
    loading.value = false
    error.value = true
  }
})

onBeforeUnmount(() => {
  disposed = true
  aborter.abort()
  cancelAnimationFrame(frame)
  observer?.disconnect()
  controls?.dispose()
  tiles?.dispose()
  modelRoot?.traverse((object) => {
    object.geometry?.dispose?.()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    materials.forEach(material => { if (material && !material.userData?.sharedMaterial) { material.map?.dispose(); material.dispose?.() } })
  })
  backgroundRoot?.geometry.dispose(); backgroundRoot?.material.dispose()
  labels.forEach(label => { label.material.map?.dispose(); label.material.dispose() })
  labelGroup.clear()
  renderer?.dispose()
  renderer?.domElement?.remove()
})
</script>

<template>
  <div class="model-wrap">
    <div ref="host" class="model-canvas" role="img" aria-label="可旋转的管道三维模型 / Interactive piping model"></div>
    <div v-if="loading" class="model-overlay">正在加载模型 / Loading model…</div>
    <div v-if="error" class="model-overlay error">模型加载失败 / Model failed to load</div>
    <slot />
    <p class="model-caption">单指旋转；双指同向拖动平移、捏合缩放。也可切换单指平移。<br />One finger: rotate. Two fingers: drag to pan, pinch to zoom. Or enable one-finger pan.</p>
    <button type="button" class="pan-toggle" :aria-pressed="panMode" :disabled="loading || error" @click="togglePan">{{ panMode ? '切回旋转 / Rotate' : '单指平移 / Pan' }}</button>
    <div v-if="backgroundAsset" class="context-controls"><button type="button" @click="fit(backgroundRoot || modelRoot)">整单元 / Whole unit</button><button type="button" @click="fit(modelRoot)">定位目标线 / Target line</button><span>灰色背景不可选 / Gray context cannot be selected</span></div>
    <button v-if="module === 'prefab'" type="button" class="text-button" :aria-pressed="labelsVisible" @click="labelsVisible = !labelsVisible">{{ labelsVisible ? '隐藏焊缝及管长 / Hide labels' : '显示焊缝及管长 / Show labels' }}</button>
    <button type="button" class="text-button" @click="fit(modelRoot || tiles?.group)">重置视角 / Reset view</button>
    <div class="zoom-buttons"><button type="button" @click="zoom(0.7)">放大 / Zoom in</button><button type="button" @click="zoom(1.4)">缩小 / Zoom out</button></div>
  </div>
</template>
