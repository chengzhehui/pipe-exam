<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { loadJsonAsset } from './model/loadJson.js'
const props = defineProps({ asset:Object, styles:Object, targets:Array, pipelines:Array, focusedPipeline:String, focusedId:String, mode:String, assignments:Array, day:Number, crew:Number })
const emit=defineEmits(['line','weld'])
defineExpose({ snapshot() {
  if (loading.value || failed.value || !renderer || !lines) return null
  whole(); controls.update(); renderer.render(scene,camera)
  return renderer.domElement.toDataURL('image/png')
}, snapshotFailed: () => failed.value })
const host=ref(null), loading=ref(true), failed=ref(false), pan=ref(false), fullscreen=ref(false)
let renderer,scene,camera,controls,observer,frame,lines,geometry,data,transform,scale,ringRoot,ringMesh
let dirty=true, disposed=false, start=null, lineStyleKey=''
const pointers=new Set(),controller=new AbortController(),touchTargets=[],ringTargets=[]
const palette=['#64748b','#ef8b2c','#7165c3','#118e9c']
function togglePan(){pan.value=!pan.value; controls.touches.ONE=pan.value?THREE.TOUCH.PAN:THREE.TOUCH.ROTATE;controls.mouseButtons.LEFT=pan.value?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE}
function recolor(){
  if(!data)return
  const color=new THREE.Color(),colors=[]
  const byId=new Map((props.pipelines||[]).map(p=>[p.id,p]))
  const styleKey=(props.mode||'')+'|'+(props.focusedPipeline||'')
  if(lineStyleKey!==styleKey){
  lineStyleKey=styleKey
  for(let i=0;i<data.edges.length;i+=7){const id=data.pipelines[data.edges[i]]?.id;const p=byId.get(id);color.set(props.focusedPipeline&&id!==props.focusedPipeline?'#bac5cb':props.mode==='material'?(props.styles?.edgeMaterials?.[i/7]===0?'#2978b4':props.styles?.edgeMaterials?.[i/7]===1?'#c67c28':'#89939d'):props.mode==='sf'?(props.styles?.spoolPalette?.[props.styles?.edgeSpools?.[i/7]]||'#8ca8b8'):'#6f98a8');colors.push(color.r,color.g,color.b,color.r,color.g,color.b)}
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  }
  const assigned=new Map((props.assignments||[]).map(a=>[a.weldId,a]))
  ringTargets.forEach((t,i)=>{const a=assigned.get(t.id);color.set(props.mode==='material'?(t.material==='CS'?'#2978b4':t.material==='SS'?'#c67c28':'#89939d'):props.mode==='sf'?(t.sf==='S'?'#22c55e':'#dc2626'):a?palette[a.day]:t.sf==='S'?'#22c55e':'#64748b');if(t.id===props.focusedId)color.set('#facc15');ringMesh?.setColorAt(i,color)})
  if(ringMesh?.instanceColor)ringMesh.instanceColor.needsUpdate=true
  dirty=true
}
function clearRings(){
  if(!ringRoot)return
  ringRoot.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose()})
  scene.remove(ringRoot);ringRoot=null;ringMesh=null;touchTargets.length=0;ringTargets.length=0
}
function showLine(){
  if(!transform)return
  clearRings();ringRoot=new THREE.Group();scene.add(ringRoot)
  const selected=(props.targets||[]).filter(t=>t.pipelineId===props.focusedPipeline)
  if(selected.length){
    ringMesh=new THREE.InstancedMesh(new THREE.TorusGeometry(1,.15,6,16),new THREE.MeshBasicMaterial({color:'white',depthTest:false}),selected.length)
    const matrix=new THREE.Matrix4(),quat=new THREE.Quaternion(),zaxis=new THREE.Vector3(0,0,1)
    selected.forEach((t,i)=>{ringTargets.push(t);const pos=transform(t.point);const d=t.direction||[0,0,1];quat.setFromUnitVectors(zaxis,new THREE.Vector3(d[0],d[2],-d[1]).normalize());const r=Math.max(t.nps*1270*scale,.12);matrix.compose(pos,quat,new THREE.Vector3(r,r,r));ringMesh.setMatrixAt(i,matrix)
      if(t.sf==='F'){const marker=new THREE.Sprite(new THREE.SpriteMaterial({opacity:0,depthWrite:false,sizeAttenuation:false}));marker.position.copy(pos);marker.scale.set(.055,.055,1);marker.userData.weldId=t.id;ringRoot.add(marker);touchTargets.push(marker)}
    });ringMesh.renderOrder=4;ringRoot.add(ringMesh)
  }
  recolor()
}
function fitLine(){
  if(!data)return
  const box=new THREE.Box3()
  for(let i=0;i<data.edges.length;i+=7)if(!props.focusedPipeline||data.pipelines[data.edges[i]]?.id===props.focusedPipeline){box.expandByPoint(transform(data.edges.slice(i+1,i+4)));box.expandByPoint(transform(data.edges.slice(i+4,i+7)))}
  fit(box)
}
function fit(box){
  if(!box||box.isEmpty())return
  const c=box.getCenter(new THREE.Vector3()),r=Math.max(box.getSize(new THREE.Vector3()).length()/2,1)
  const fov=THREE.MathUtils.degToRad(camera.fov),limit=Math.min(fov,2*Math.atan(Math.tan(fov/2)*camera.aspect))
  camera.position.copy(c).add(new THREE.Vector3(1,.7,1).normalize().multiplyScalar(r/Math.sin(limit/2)*1.1));controls.target.copy(c);camera.near=.001;camera.far=100000;camera.updateProjectionMatrix();controls.update();dirty=true
}
function whole(){if(lines)fit(new THREE.Box3().setFromObject(lines))}
function zoom(k){camera.position.sub(controls.target).multiplyScalar(k).add(controls.target);controls.update();dirty=true}
function click(e){
  if(!start||pan.value||Math.hypot(e.clientX-start.x,e.clientY-start.y)>7)return
  const rect=renderer.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();ray.params.Line.threshold=Math.max(.12,camera.position.distanceTo(controls.target)/rect.height*3)
  ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera)
  const hit=ray.intersectObjects(touchTargets,false)[0]
  if(hit){emit('weld',hit.object.userData.weldId);return}
  const lineHit=ray.intersectObject(lines,false)[0]
  if(lineHit){const index=Math.floor(lineHit.index/2)*7;const id=data.pipelines[data.edges[index]]?.id;if(id)emit('line',id)}
}
watch(()=>props.focusedPipeline,()=>{showLine();fitLine()})
watch(()=>[props.mode,props.assignments,props.focusedId],recolor,{deep:true})
onMounted(async()=>{
 try{
  scene=new THREE.Scene();scene.background=new THREE.Color('#f3f8fa');camera=new THREE.PerspectiveCamera(42,1,.001,100000)
  renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));host.value.appendChild(renderer.domElement)
  controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.screenSpacePanning=true;controls.touches.TWO=THREE.TOUCH.DOLLY_PAN
  renderer.domElement.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);start=pointers.size===1?{x:e.clientX,y:e.clientY}:null})
  renderer.domElement.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>7)start=null})
  renderer.domElement.addEventListener('pointerup',e=>{click(e);start=null;pointers.delete(e.pointerId)})
  renderer.domElement.addEventListener('pointercancel',e=>{start=null;pointers.delete(e.pointerId)})
  observer=new ResizeObserver(()=>{const w=host.value.clientWidth||1,h=host.value.clientHeight||1;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true});observer.observe(host.value)
  data=await loadJsonAsset(props.asset.url,controller.signal);if(disposed)return
  const min=data.bounds.min,max=data.bounds.max,center=min.map((v,i)=>(v+max[i])/2);scale=100/Math.max(...max.map((v,i)=>v-min[i]),1)
  transform=p=>new THREE.Vector3((p[0]-center[0])*scale,(p[2]-center[2])*scale,-(p[1]-center[1])*scale)
  const positions=[];for(let i=0;i<data.edges.length;i+=7)for(const p of [data.edges.slice(i+1,i+4),data.edges.slice(i+4,i+7)]){const v=transform(p);positions.push(v.x,v.y,v.z)}
  geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));lines=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({vertexColors:true}));scene.add(lines);showLine();whole();loading.value=false
  const animate=()=>{frame=requestAnimationFrame(animate);const changed=controls.update();if(changed||dirty){renderer.render(scene,camera);dirty=false}};animate()
 }catch(e){if(!disposed){console.error(e);failed.value=true;loading.value=false}}
})
onBeforeUnmount(()=>{disposed=true;controller.abort();cancelAnimationFrame(frame);observer?.disconnect();controls?.dispose();clearRings();geometry?.dispose();lines?.material.dispose();renderer?.dispose();renderer?.domElement.remove()})
</script>
<template>
 <div class="unit-view" :class="{ fullscreen }">
  <div ref="host" class="unit-canvas"></div>
  <div v-if="loading||failed" class="unit-status">{{failed?'模型加载失败 / Model failed':'正在加载 / Loading…'}}</div>
  <div class="unit-toolbar"><button :disabled="loading||failed" @click="togglePan">{{pan?'旋转 / Rotate':'单指平移 / Pan'}}</button><button @click="fullscreen=!fullscreen">{{fullscreen?'退出全屏 / Exit':'全屏 / Full screen'}}</button></div>
  <div class="unit-actions"><button :disabled="loading||failed" @click="whole">整单元 / Unit</button><button :disabled="loading||failed||!focusedPipeline" @click="fitLine">定位本线 / Line</button><button :disabled="loading||failed" @click="zoom(.65)">＋</button><button :disabled="loading||failed" @click="zoom(1.5)">－</button></div>
  <p class="small-note">单指旋转；双指平移与缩放。先点管线，再点现场焊缝。<br />Rotate with one finger; pan/zoom with two. Pick a line, then a field weld.</p>
 </div>
</template>
