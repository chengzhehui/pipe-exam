"""Build 24 target-line questions and 18 diesel/Jindan unit scenarios (PD08 firefighting excluded).
Backgrounds retain every pipe segment as lightweight centre lines; only target lines use detailed geometry.
"""
import json,gzip,hashlib,math,re
from collections import Counter,defaultdict
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT.parent/'idf-pipe-viewer/public'
OUT=ROOT/'public/exam-assets';OUT.mkdir(exist_ok=True,parents=True)
DN_NPS={6:.125,8:.25,10:.375,15:.5,20:.75,25:1,32:1.25,40:1.5,50:2,65:2.5,80:3,90:3.5,100:4,125:5,150:6,200:8,250:10,300:12,350:14,400:16,450:18,500:20,600:24,700:28,800:32,900:36,1000:40}
def clean(x):
 if isinstance(x,dict):return {k:clean(v) for k,v in x.items() if k not in {'raw','weldPointType','prefabRule','spoolNo','drawingOptions','drawingOptionsByPipelineId','drawingSplitMarkers'}}
 if isinstance(x,list):return [clean(v) for v in x]
 return x
def save_asset(code,data):
 payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode();version=hashlib.sha256(payload).hexdigest()[:16]
 name=f'{code}-{version}.json.gz';payload=gzip.compress(payload,compresslevel=6,mtime=0);(OUT/name).write_bytes(payload)
 return {'type':'json','url':f'/exam-assets/{name}','hint':{'zh':'','en':''}},version,len(payload)
def material(c):
 text=(c.get('materialDescription','')+' '+c.get('materialCode','')).upper()
 if re.search(r'304|316|321|347|S304|S316|06CR19|022CR|不锈|STAINLESS',text):return 'SS'
 if re.search(r'碳钢|CARBON|\bA106\b|\bA105\b|A234.*WPB|Q235|Q345|GBT8163|GB/T 8163|;20;|;20#;',text):return 'CS'
 return 'UNKNOWN'
questions=[];inventory=[];chosen_by_project=Counter()
for project in ['diesel','henanjindan']:
 manifest=json.loads((SOURCE/f'data/{project}/{project}-units-manifest.json').read_text(encoding='utf-8'))
 units=sorted(manifest['units'],key=lambda u:u['componentCount'])
 for ui,u in enumerate(units):
  model=json.loads((SOURCE/u['modelUrl'].lstrip('/')).read_text(encoding='utf-8'))
  code=f'{project}-{ui+1:02d}';pmap={p['pipelineId']:i for i,p in enumerate(model['pipelines'])}
  comps={c['id']:c for c in model['components']};byline=defaultdict(list);segments=defaultdict(list)
  for c in model['components']:byline[c.get('pipelineId')].append(c)
  edges=[]
  for seg in model['segments']:
   if seg.get('type')=='weld' or not seg.get('start') or not seg.get('end'):continue
   owner=comps.get(seg.get('componentId'),{}).get('pipelineId')
   if owner not in pmap:continue
   edges.extend([pmap[owner],*seg['start'],*seg['end']]);segments[owner].append(seg)
  welds_by_line=defaultdict(list);targets=[];sf_origins=Counter();skipped=0;seen_welds=set()
  for w in model.get('symbolComponents',[]):
   if w.get('type')!='weld' or not w.get('start') or w.get('hideInModel') or w.get('excludeFromWeldTable'):continue
   if w['id'] in seen_welds:continue
   seen_welds.add(w['id'])
   pid=w.get('weldOwnerPipelineId') or w.get('pipelineId')
   if pid not in pmap:continue
   nps=DN_NPS.get(round(float(w.get('spec') or 0)))
   if not nps:skipped+=1;continue
   linked=[comps[c] for c in w.get('connectedComponentIds',[]) if c in comps]
   mc=next((material(c) for c in linked if material(c)!='UNKNOWN'),'UNKNOWN')
   own=w.get('weldPointType');origin='source' if own in ['S','F'] else 'scenario'
   # Missing source S/F is a declared teaching assumption, not an engineering approval.
   idx=len(welds_by_line[pid]);sf=own if origin=='source' else ('F' if idx%4==0 or any(c.get('type') in ['valve','flange'] for c in linked) else 'S')
   t={'id':w['id'],'label':f"L{pmap[pid]+1:04d}-W{str(w.get('weldNo') or idx+1)}",'pipelineId':pid,'point':w.get('displayStart') or w['start'],'dn':w.get('spec'),'nps':nps,'sf':sf,'material':mc,'assignmentOrigin':origin,'direction':w.get('direction') or [0,0,1]}
   targets.append(t);welds_by_line[pid].append(w);sf_origins[origin]+=1
  pts=[t['point'] for t in targets]
  if not pts:continue
  bounds={'min':[min(p[i] for p in pts) for i in range(3)],'max':[max(p[i] for p in pts) for i in range(3)]}
  outlines={'kind':'unit-overview','edges':edges,'pipelines':[{'id':p['pipelineId'],'label':p['pipelineName']} for p in model['pipelines']],'bounds':bounds}
  background,bg_version,bg_bytes=save_asset('unit-'+code,outlines)
  total=round(sum(t['nps'] for t in targets),2);shop=round(sum(t['nps'] for t in targets if t['sf']=='S'),2);field=round(total-shop,2)
  unit_name=u['unitName'];project_name=manifest['projectName']
  overview=[dict(p,material=next((material(c) for c in byline[p['id']] if material(c)!='UNKNOWN'),'UNKNOWN')) for p in outlines['pipelines']]
  summary={'weldCount':len(targets),'totalInch':total,'shopInch':shop,'fieldInch':field,'elevationMin':round(bounds['min'][2]/100000,2),'elevationMax':round(bounds['max'][2]/100000,2),'unclassifiedMaterial':sum(t['material']=='UNKNOWN' for t in targets),'assumedSF':sf_origins['scenario'],'omittedUnknownBore':skipped}
  parents={}
  def find(c):
   if c not in parents:parents[c]=c
   if parents[c]!=c:parents[c]=find(parents[c])
   return parents[c]
  types={t['id']:t['sf'] for t in targets}
  raw_welds=[w for ws in welds_by_line.values() for w in ws]
  for w in raw_welds:
   ids=[c for c in w.get('connectedComponentIds',[]) if c in comps]
   if types[w['id']]=='S' and ids:
    for c in ids:parents[find(c)]=find(ids[0])
  neighbours={find(c):set() for c in list(parents)}
  for w in raw_welds:
   if types[w['id']]!='F':continue
   ids=list({find(c) for c in w.get('connectedComponentIds',[]) if c in parents})
   for a in ids:
    for b in ids:
     if a!=b:neighbours[a].add(b)
  group_colors={}
  for root in sorted(neighbours):
   if root in group_colors:continue
   queue=[root];queued={root}
   for a in queue:
    used={group_colors[b] for b in neighbours[a] if b in group_colors};color=1
    while color in used:color+=1
    group_colors[a]=color
    for b in sorted(neighbours[a]):
     if b not in queued and b not in group_colors:queued.add(b);queue.append(b)
  edge_materials=[];edge_spools=[]
  for seg in model['segments']:
   if seg.get('type')=='weld' or not seg.get('start') or not seg.get('end'):continue
   c=comps.get(seg.get('componentId'),{})
   if c.get('pipelineId') not in pmap:continue
   edge_materials.append({'CS':0,'SS':1,'UNKNOWN':2}[material(c)])
   cid=seg.get('componentId');edge_spools.append(group_colors.get(find(cid),0) if cid in parents else 0)
  catalog={'edgeMaterials':edge_materials,'edgeSpools':edge_spools,'spoolPalette':['#8ca8b8','#facc15','#f59e0b','#a78bfa','#38bdf8'],'kind':'unit-catalog','targets':targets,'pipelines':overview,'summary':summary}
  cat_asset,cat_version,cat_bytes=save_asset('catalog-'+code,catalog)
  conditions={'zh':'教学场景：预制焊接已完成；设备、支架、材料和管段已就绪。计划对象为现场口。每天8小时、单班制；标高为模型坐标标高。班组由2名管工、2名焊工、2名辅助工组成，可在方案中调整。未提供现场风险条件请填写假设。','en':'Teaching scenario: shop welds are complete; equipment, supports, materials and spools are ready. Plan field welds only. One 8-hour shift/day; elevations use the model datum. Baseline crew: 2 fitters, 2 welders, 2 helpers; explain changes and assumptions.'}
  crane_case={'liftWeightT':2.5,'riggingT':.5,'radiusM':12,'hookHeightM':max(12,math.ceil(summary['elevationMax']+3)),'note':{'zh':'以下为教学工况卡，不是厂家载荷表；未知重量的实际吊件不据此选型。','en':'Teaching load cards, not manufacturer load charts; not for sizing real lifts of unknown weight.'},'options':[{'classT':25,'ratedAtRadiusT':4,'maxHookM':25},{'classT':50,'ratedAtRadiusT':8,'maxHookM':40},{'classT':80,'ratedAtRadiusT':12,'maxHookM':55}]}
  questions.append({'id':'SP-'+code,'code':'SP-'+code,'version':2,'scenarioVersion':2,'module':'schedule','points':0,'type':'思路题','projectName':project_name,'unitName':unit_name,'modelName':project_name+' / '+unit_name,'modelVersion':bg_version+'-'+cat_version,'stem':{'zh':'请完成该单元的班组、日产量、吊车和工期策划，并将前三天的现场焊缝任务分配到具体班组。','en':'Plan crews, daily output, cranes and duration for this unit, then assign specific field welds to crews for the first three days.'},'asset':background,'catalogAsset':cat_asset,'pipelines':overview,'summary':summary,'conditions':conditions,'craneCase':crane_case,'options':[]})
  # 12 lines from each project, distributed across four smaller units, favouring non-axis geometry.
  if ui<4 and chosen_by_project[project]<12:
   candidates=[]
   for pid,ws in welds_by_line.items():
    if not 12<=len(ws)<=90 or not segments[pid]:continue
    oblique=sum(sum(abs(b-a)>10 for a,b in zip(s['start'],s['end']))>1 for s in segments[pid])
    spread=max(w['start'][2] for w in ws)-min(w['start'][2] for w in ws)
    candidates.append((oblique,spread,pid,ws))
   candidates.sort(reverse=True)
   for _,__,pid,ws in candidates[:3]:
    detail={'pipelineName':next(p['label'] for p in overview if p['id']==pid),'components':clean(byline[pid]),'segments':clean(segments[pid]),'symbolComponents':clean(ws)}
    asset,version,size=save_asset('line-'+code+'-'+str(chosen_by_project[project]+1),detail)
    pref_targets=[{'id':w['id'],'label':f"W{i:03d}",'point':w.get('displayStart') or w['start'],'dn':w.get('spec'),'elevationM':round(w['start'][2]/100000,3)} for i,w in enumerate(ws,1)]
    prefid=f'PF-{project}-{chosen_by_project[project]+1:02d}'
    questions.append({'id':prefid,'code':prefid,'version':2,'scenarioVersion':2,'module':'prefab','points':0,'type':'思路题','projectName':project_name,'unitName':unit_name,'targetPipelineId':pid,'modelName':project_name+' / '+unit_name+' / '+detail['pipelineName'],'modelVersion':version+'-'+bg_version,'asset':asset,'backgroundAsset':background,'stem':{'zh':'在整单元管线背景中，对高亮目标管线逐口划分预制口与安装口。只考虑管线尺寸、标高、分段运输及焊接可达性；不考虑钢结构与设备约束，并说明依据。','en':'Classify each weld of the highlighted target line within the complete unit background. Consider pipe dimensions, elevation, transport sections and weld access; ignore structural/equipment constraints and explain your decisions.'},'targets':pref_targets,'options':[]})
    chosen_by_project[project]+=1
  inventory.append({'project':project,'unit':unit_name,'pipelines':len(overview),'welds':len(targets),'backgroundGzip':bg_bytes,'catalogGzip':cat_bytes,**summary})
  print(project,unit_name,len(targets),'welds;',bg_bytes,'background bytes',flush=True)
  del model,comps,byline,segments,targets
# Preserve the earlier exclusion of the firefighting unit from planning exams.
questions=[q for q in questions if not (q['module']=='schedule' and q.get('unitName')=='PD08' and q['code'].startswith('SP-diesel-'))]
(ROOT/'data/scenario-questions.json').write_text(json.dumps(questions,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
(ROOT/'data/scenario-inventory.json').write_text(json.dumps(inventory,ensure_ascii=False,indent=2),encoding='utf-8')
print('BANK',dict(Counter(q['module'] for q in questions)),dict(chosen_by_project),flush=True)
