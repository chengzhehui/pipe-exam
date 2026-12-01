"""Generate versioned answer/rubric JSON and an editable Chinese Word review copy."""
import gzip
import hashlib
import io
import json
import math
import os
import subprocess
from collections import Counter
from datetime import date
from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image

from prepare_material_items import build as build_materials
from review_content import PIPE, RIVET, MODEL_SCENES, SUPPORT, PLAN, ISO, PID, SOURCES

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
TITLE = '管工与铆工考试_参考答案及评分标准_人工审阅稿'


def read(name):
    return json.loads((DATA/name).read_text(encoding='utf-8'))


def model(question, key='asset'):
    return json.loads(gzip.decompress((ROOT/'public'/question[key]['url'].lstrip('/')).read_bytes()))


def prefab_example(question):
    """Greedy geometry envelope example, explicitly unapproved; no claimed optimum."""
    geometry = model(question)
    components = {c['id']: c for c in geometry['components'] if c.get('type') not in ('weld','component')}
    parent, bounds = {}, {}
    for key, component in components.items():
        points = [component[k] for k in ['start','end','center'] if isinstance(component.get(k),list)]
        points += [p for s in geometry['segments'] if s.get('componentId') == key for p in [s['start'],s['end']]]
        if not points:
            continue
        parent[key] = key
        bounds[key] = ([min(p[i] for p in points) for i in range(3)], [max(p[i] for p in points) for i in range(3)])
    def find(key):
        while parent[key] != key:
            parent[key] = parent[parent[key]]
            key = parent[key]
        return key
    welds = {c['id']:c for c in geometry['components'] if c.get('type')=='weld'}
    result = []
    unknown = []
    for target in question['targets']:
        attached = welds.get(target['id'],{}).get('connectedComponentIds',[])
        roots = list(dict.fromkeys(find(key) for key in attached if key in parent))
        choice = 'F'
        if len(roots)==2:
            left,right = roots
            lo = [min(bounds[left][0][i],bounds[right][0][i]) for i in range(3)]
            hi = [max(bounds[left][1][i],bounds[right][1][i]) for i in range(3)]
            lengths = sorted([(hi[i]-lo[i])/100000 for i in range(3)],reverse=True)
            if lengths[0] <= 6 and lengths[1] <= 2.5 and lengths[2] <= 2.5:
                choice = 'S'
                parent[right] = left
                bounds[left] = (lo,hi)
        elif len(roots)==1:
            # Closing already-connected loops is deliberately retained in the field.
            choice = 'F'
        else:
            unknown.append(target['label'])
        result.append({**target,'exampleChoice':choice})
    spans = [[(bounds[k][1][i]-bounds[k][0][i])/100000 for i in range(3)] for k in bounds if find(k)==k]
    return result, unknown, max([max(s) for s in spans] or [0])


def schedule_example(question):
    catalog = model(question,'catalogAsset')
    field = [t for t in catalog['targets'] if t.get('sf')=='F']
    unit_inch = question['summary']['fieldInch']
    eligible = [o for o in question['craneCase']['options'] if o['ratedAtRadiusT'] >= question['craneCase']['liftWeightT']+question['craneCase']['riggingT'] and o['maxHookM'] >= question['craneCase']['hookHeightM']]
    crane = f"教学卡最低满足者{eligible[0]['classT']}t级（额定能力{eligible[0]['ratedAtRadiusT']}t、最大钩高{eligible[0]['maxHookM']}m）" if eligible else '三张工况卡均不满足；需补充实际设备工况/改变站位，不可硬选80t'
    # Teaching productivity assumptions, no claim of an industry quota.
    crews, fitup, weld = 4, 100, 80
    day_capacity = crews*min(fitup,weld)
    days = math.ceil(unit_inch/day_capacity)
    planned = math.ceil(days*1.2)+1
    assigned = []
    used = set()
    for day in [1,2,3]:
        for crew in range(1,crews+1):
            load = 0
            for target in sorted(field,key=lambda t:(t.get('pipelineId',''),-t['point'][2],t['id'])):
                inch = target.get('nps',0)
                if target['id'] in used or inch<=0 or load+inch>weld:
                    continue
                used.add(target['id']);load+=inch
                assigned.append({'day':day,'crew':crew,'weldId':target['id'],'label':target['label'],'pipelineId':target.get('pipelineId',''),'inch':inch})
    return crane, crews, fitup, weld, days, planned, assigned


def main():
    build_materials()
    source = json.loads(subprocess.check_output(['node','scripts/export-review-input.mjs'],cwd=ROOT).decode('utf-8'))
    material = read('material-items.json')
    atlases = {key:read(f'{key}-atlas.json')['views'] for key in ['support','plan-layout','hatched-iso','pid','iso-material','model-screenshot']}
    lookup = {q['id']:q for q in source['pipe']+source['rivet']}
    questions = {'pipe':[], 'rivet':[]}

    def variant(key,title,reference,views=None,notes=None,**extra):
        return {'key':key,'title':title,'referenceAnswer':reference,'views':views or [],'reviewNotes':notes or [],**extra}

    for trade, rows in [('pipe',PIPE),('rivet',RIVET)]:
        for number,(key,points,title,answer,criteria) in enumerate(rows,1):
            q = lookup.get(key)
            variants = []
            if trade=='pipe' and key=='EC-EXAMINER':
                for dn,nps,a,b in [(100,4,152,64),(150,6,229,95),(200,8,305,127),(250,10,381,159),(300,12,457,190),(350,14,533,222),(400,16,610,254)]:
                    variants.append(variant(f'DN{dn}',f'DN{dn} / NPS {nps}',f'90度长半径弯头高度{a}mm；45度长半径弯头高度{b}mm。两项各3分。',answer={'height90':a,'height45':b}))
            elif trade=='pipe' and key=='OS-B1':
                for page in material['pages']:
                    view = next(v for v in atlases['iso-material'] if v['sourcePage']==page['page'])
                    variants.append(variant(f'page-{page["page"]}',f'第{page["page"]}页 · {page["drawingNumber"]}',f'本页可抽取的{len(page["items"])}个材料序号逐项答案见下表。抽中任意三项时，各项3分，合计9分。',[view],items=page['items']))
            elif trade=='pipe' and key in ['FT-07','FT-09','FT-10']:
                answer_index = {'FT-07':1,'FT-09':2,'FT-10':3}[key]
                for index,view in enumerate(atlases['model-screenshot']):
                    scene = MODEL_SCENES[index]
                    variants.append(variant(f'figure-{index+1}',f'模型截图图{index+1} · {scene[0]}',scene[answer_index]+' '+answer,[view],['截图无统一管线编号，若题目限定某一条管线，须另记录考官指定对象；试压压力和准确盲板编号不能由截图唯一推出。']))
            elif trade=='pipe' and key=='OS-S1':
                for view in atlases['support']:
                    target, detail, caution = SUPPORT[view['sourcePage']]
                    variants.append(variant(f'page-{view["sourcePage"]}',f'支架第{view["sourcePage"]}页 · {target}',detail,[view],[caution,'本页有参数化备选，定稿须固定考核型式/规格及完整材料清单；不以一个示例套用整页。']))
            elif trade=='pipe' and key=='OS-P1':
                for i,view in enumerate(atlases['plan-layout']):
                    target, detail = PLAN[i]
                    variants.append(variant(f'figure-{i+1}',f'平面图{i+1} · {target}',detail,[view],['本题仍允许考官指定管线；定稿需要圈选起终点和目标管线/分支。未固定前本段为全图识读参考，不能用它断言某条未指定线路的唯一走向。']))
            elif trade=='pipe' and key=='OS-I1':
                for view in atlases['hatched-iso']:
                    page = view['sourcePage']
                    variants.append(variant(f'page-{page}',f'ISO-2原第{page}页',ISO[page]+' 北向和升降应回到原图标注核对。',[view],['当前图纸未预先固定唯一阴影/圈选段；需在审阅时标出起终点和方位答案，不能让AI臆测考官所指范围。']))
            elif trade=='pipe' and key=='OS-PID1':
                for view in atlases['pid']:
                    name = view['drawingNumber']
                    variants.append(variant(name,name,PID[name],[view],['按图上箭头与连接位号复核流程后定稿；设备名/介质缩写看不清时保留位号，不补造工艺全称。']))
            elif trade=='pipe' and key=='prefab':
                for scenario in [q for q in source['scenarios'] if q['module']=='prefab']:
                    targets, unknown, span = prefab_example(scenario)
                    field = [t['label'] for t in targets if t['exampleChoice']=='F']
                    shops = len(targets)-len(field)
                    elevations = [t['elevationM'] for t in targets]
                    text = f"本线共{len(targets)}口，DN范围{min(t['dn'] for t in targets):g}—{max(t['dn'] for t in targets):g}，模型标高{min(elevations):g}—{max(elevations):g}m。教学候选：现场口为{'、'.join(field) or '无'}，其余{shops}口为预制口。下表保留每口ID、显示号、标高和候选S/F。此候选按可见组件包络贪心合并，假设运输包络6×2.5×2.5m，合并后最长包络约{span:.2f}m；还需核对闭合、焊接可达和超长单件，不是经过施工审定的唯一分段。"
                    notes = ['运输限值是本稿教学假设，不是现场运输条件。审阅者必须核定逐口候选；合理替代方案按论证评分。','本题按题干不引入钢结构与设备约束。']
                    if unknown:
                        notes.append('连接信息不足，暂保留F的口：'+'、'.join(unknown))
                    variants.append(variant(scenario['id'],scenario['modelName'],text,notes=notes,targets=targets,modelAsset=scenario['asset']))
            elif trade=='pipe' and key=='schedule':
                for scenario in [q for q in source['scenarios'] if q['module']=='schedule']:
                    crane,crews,fitup,weld,days,planned,assigned = schedule_example(scenario)
                    summary = scenario['summary'];case=scenario['craneCase']
                    text = f"模型共{summary['weldCount']}口，现场口工作量{summary['fieldInch']:.2f}寸口，预制口{summary['shopInch']:.2f}寸口不重复排产。参考假设{crews}组，每组2管工+2焊工+2辅助工，8小时/天；每组组对{fitup}、焊接{weld}寸口/天，瓶颈总产能{crews*weld}寸口/天。纯作业天数ceil({summary['fieldInch']:.2f}/{crews*weld})={days}天，加20%缓冲及1天检查/收尾，候选工期{planned}天。教学吊装总重{case['liftWeightT']+case['riggingT']:.1f}t，半径{case['radiusM']}m，钩高{case['hookHeightM']}m：{crane}。前三天候选分配{len(assigned)}口见表；它按同管线、高处优先及每天每组80寸口限制生成，需考官进一步核对实际安装依赖。"
                    variants.append(variant(scenario['id'],scenario['modelName'],text,notes=[f"材料不明口数{summary['unclassifiedMaterial']}，教学推定S/F口数{summary['assumedSF']}；日定额只是示例，合理替代资源组合按算式自洽性评分。",'教学工况卡不是厂家载荷表；前三天示例未自动校核结构/现场依赖，须人工复核。'],assignments=assigned,summary=summary,modelAsset=scenario['asset']))
            else:
                variants.append(variant('default',title,answer,q['asset'].get('views',[]) if q else []))
            stem = q['stem']['zh'] if q else ('在目标管线逐口划分S/F并说明依据。' if key=='prefab' else '完成单元资源、产量、吊车、工期及前三天任务策划。')
            if key=='EC-EXAMINER':stem='系统随机抽取一个DN规格，请分别回答90度、45度长半径弯头的高度（mm）。'
            if key=='OS-B1':stem='系统随机抽取图纸及其三个材料序号，请分别解释名称、规格、材质、连接形式和数量。'
            item = {'id':key,'number':number,'title':title,'points':points,'question':stem,'referenceAnswer':answer,'criteria':[{'points':p,'description':d} for p,d in criteria],'variants':variants,'status':'draft_for_review'}
            questions[trade].append(item)
    catalog = {'version':'review-2026-11-10-v1','status':'draft_for_review','gradingEnabled':False,'trades':questions,'sources':[{'title':t,'location':u,'purpose':p} for t,u,p in SOURCES]}
    for trade in questions:
        if sum(q['points'] for q in questions[trade])!=100:
            raise ValueError('Score total is not 100: '+trade)
        for q in questions[trade]:
            if sum(c['points'] for c in q['criteria'])!=q['points']:
                raise ValueError('Rubric total mismatch: '+q['id'])
    (DATA/'assessment-reference-draft.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    write_word(catalog)


def write_word(catalog):
    document = Document()
    section=document.sections[0]
    section.page_width=Cm(21);section.page_height=Cm(29.7)
    section.top_margin=Cm(1.8);section.bottom_margin=Cm(1.7);section.left_margin=Cm(1.8);section.right_margin=Cm(1.8)
    for style in ['Normal','Body Text','Heading 1','Heading 2','Heading 3','Title']:
        s=document.styles[style];s.font.name='Microsoft YaHei';s._element.rPr.rFonts.set(qn('w:eastAsia'),'微软雅黑')
        s.font.size=Pt(10 if style in ['Normal','Body Text'] else {'Heading 1':18,'Heading 2':14,'Heading 3':11,'Title':24}[style])
    normal=document.styles['Normal'];normal.paragraph_format.space_after=Pt(5);normal.paragraph_format.line_spacing=1.15
    document.core_properties.title=TITLE
    document.core_properties.subject='两套考试各100分；逐图逐规格答案；待考官审阅，未启用自动评分'
    footer=section.footer.paragraphs[0];footer.alignment=2
    footer.add_run('人工审阅稿 · ')
    field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)

    def para(text):
        return document.add_paragraph(text)
    def table(headers, rows, widths=None):
        t=document.add_table(rows=1,cols=len(headers));t.style='Light Shading Accent 1'
        if widths is None:
            if headers[0]=='材料序号':widths=[1.4,3.2,12.6]
            elif headers[0]=='日期/班组':widths=[2.5,1.8,12.9]
            elif len(headers)==2:widths=[14.7,2.5]
            elif headers[0]=='题号':widths=[1.3,10.2,1.5,4.2]
            elif headers[0]=='显示口号':widths=[3.2,3.2,5.4,5.4]
            else:widths=[3.2,6,8]
        t.autofit=False
        for column,width in zip(t.columns,widths):column.width=Cm(width)
        for cell,text in zip(t.rows[0].cells,headers):cell.text=str(text)
        repeat=OxmlElement('w:tblHeader');t.rows[0]._tr.get_or_add_trPr().append(repeat)
        for row in rows:
            cells=t.add_row().cells
            for cell,text in zip(cells,row):cell.text=str(text)
        for row in t.rows:
            for cell,width in zip(row.cells,widths):
                cell.width=Cm(width)
                for p in cell.paragraphs:
                    for r in p.runs:
                        r.font.size=Pt(8.5);r.font.color.rgb=RGBColor(26,43,55)
        return t
    def picture(view):
        source=ROOT/'public'/view['url'].split('?')[0].lstrip('/')
        with Image.open(source) as img:
            img=img.convert('RGB');img.thumbnail((1700,1300))
            stream=io.BytesIO();img.save(stream,'PNG');stream.seek(0)
            document.add_picture(stream,width=Cm(min(17.2,17.2*img.width/max(img.width,img.height*1.25))))
        para('配图：'+view['label']['zh']+'；素材路径：'+view['url'])
    def review_box():
        para('考官修订（可直接改上文，也可填写此处）：________________________________________________')
        para('批准结论 / 固定目标或参数：____________________________________________________________')

    document.add_heading('管工与铆工考试\n参考答案及评分标准',0)
    para('人工审阅稿｜各100分｜'+str(date.today()))
    para('本稿供考官校订，不是已批准答案库。系统目前只展示题目分值、记录并保存作答；尚不自动计分，不调用DeepSeek，不上传氚云。参考答案与评分规则仅在服务端和本Word中保存，答题接口不返回。')
    para('分值方案：管工前5题各5分，第6题6分，第7题9分，第8题8分，第9—13题各6分，第14、15题各8分，第16题6分；铆工理论10题各6分，实操图1/2/3依次14/13/13分。')
    para('第6题从DN100/150/200/250/300/350/400抽一个，回答90度、45度两项高度。第7题先抽图，再从真实材料表中不重复抽3项，按原序号显示，每项3分。抽选结果随试卷固定。')
    document.add_heading('审阅和判分通则',1)
    for text in [
        '按分项累计到本题上限；空白0分。不因措辞、方言或中英文差异扣分；专业意思等价可给分，每个要点部分正确可酌给0.5分。相互矛盾的表述不能同时得分，同一错误不跨多个相同要点重复扣分。',
        '理论题判技术含义，不要求背诵整段。数字题按公制标准尺寸、mm判；90度和45度分别评分，不按两项全对才得分。标准表来源见文末。',
        '安全/质量错误在对应分项扣分，是否整题封顶或否决由考官定稿时明确；本稿未设置跨题扣分、总分否决或自动处罚。',
        '图纸允许的多个型式、管线或阴影范围目前仍有考官现场指定环节。必须记录指定对象，才能把答案与参考一一对应。图上未给的数据不能由AI臆补；Word的“审阅关注”逐项说明缺失条件。',
        '预制题24条线和排产题18个单元逐个列参考。分段S/F及前三天任务表是明确假设下的教学候选，尚未施工审定。它们用于讨论和修改，不应在审核前开启自动匹配判分；不同合理方案依据约束和论证评分。',
        '现场画图/演示的质量不能只靠文字接口识别。未来AI评分需要考官录入观察记录，或另行采集答卷图片；本轮没有增加文件上传、图像评分或现场行为自动识别。',
        '建议在Word中直接修改答案/分项分值，并保留题目ID、变体ID及合计100分；你修改后再同步到结构化答案库。当前Word编辑不会自动回写服务器JSON。',
    ]:para('• '+text)
    document.add_heading('优先核定的缺失条件',2)
    table(['题目','为什么还不能直接自动判唯一答案','建议审阅内容'],[
      ('管工11：支架10页','图集含参数化型式、关联详图和承载表，未固定DN/L/H。','选定型式/规格，核定每块板、型钢、管夹及紧固件数量；113页建议改读载荷或绑定详图。'),
      ('管工12/13：平面/阴影图','仍由考官现场指定管线/阴影段，现图没有统一起终点。','圈选目标段和起终点，标明转弯、升降；本稿提供每图全图识读参考。'),
      ('管工14/15：42个模型','运输条件、生产率和现场依赖有假设，示例未施工审定。','复核24条线逐口S/F和18个单元的工况、定额及前三天任务；接受合理替代方案。'),
      ('铆工5/6及11—13','柱脚缺NOTE-13，鞍座和实操未固定所有型式、DN或罐容。','补齐原图说明；记录所选型式/节点/DN/系列/罐容，确定完整数值清单。'),
    ])

    for trade,label in [('pipe','管工考试'),('rivet','铆工考试')]:
        document.add_page_break();document.add_heading(label+'（满分100分）',1)
        table(['题号','题目','分值','素材/规格变体数'],[(q['number'],q['title'],q['points'],len(q['variants'])) for q in catalog['trades'][trade]])
        for q in catalog['trades'][trade]:
            document.add_page_break();document.add_heading(f"第{q['number']}题　{q['title']}（{q['points']}分）",1)
            para(f"题目ID：{q['id']}　状态：待人工审阅　版本：{catalog['version']}")
            para('题目：'+q['question'])
            document.add_heading('参考答案与判分原则',2);para(q['referenceAnswer'])
            table(['评分要点','分值'],[(c['description'],c['points']) for c in q['criteria']])
            for i,v in enumerate(q['variants']):
                if len(q['variants'])>1:
                    document.add_heading(f"变体 {i+1}：{v['title']}",2)
                para(f"变体ID：{v['key']}")
                for view in v['views']:picture(view)
                if v['referenceAnswer'] != q['referenceAnswer'] or len(q['variants'])>1:
                    para('本变体答案：'+v['referenceAnswer'])
                for note in v['reviewNotes']:para('审阅关注：'+note)
                if 'items' in v:
                    table(['材料序号','中文名称 / NPD / 数量','条目参考答案（每项3分）'],[(item['itemNo'],f"{item['nameZh']}\n{item['npd']}英寸\n数量{item['quantity']}",item['referenceAnswer']+'\n材料代码：'+item['itemCode']) for item in v['items']])
                if 'targets' in v:
                    table(['显示口号','DN','模型标高m','候选S/F'],[(t['label'],f"{t['dn']:g}",f"{t['elevationM']:g}",t['exampleChoice']) for t in v['targets']])
                if 'assignments' in v:
                    groups=[]
                    for day in [1,2,3]:
                        for crew in [1,2,3,4]:
                            tasks=[t for t in v['assignments'] if t['day']==day and t['crew']==crew]
                            # Catalog labels Lxxxx-Wn are unique within this unit;
                            # full weld/pipeline IDs remain in the structured JSON.
                            groups.append((f'第{day}天 / {crew}组',f"{sum(t['inch'] for t in tasks):.2f}",'、'.join(t['label'] for t in tasks) or '无可安排现场口，需解释剩余工作/准备任务'))
                    table(['日期/班组','寸口','具体任务（不重复）'],groups)
                review_box()
    document.add_page_break();document.add_heading('来源与定稿检查',1)
    for i,source in enumerate(catalog['sources'],1):para(f"[{i}] {source['title']}\n{source['location']}\n用途：{source['purpose']}")
    para('外部资料仅辅助核对通用原则，不能替代项目采用的规范、施工方案、设备说明及图纸修订版本。以上在线资料于本稿编制时核对；项目专有图纸以本地文件为准。')
    para('定稿检查：□两套各100分　□7个DN尺寸确认　□10页材料序号/数量确认　□每张图目标范围固定　□24条线逐口候选复核　□18个单元产能和任务复核　□实操指定条件记录　□同义答案/部分分/危险错误处理确认')
    para('后续接入建议（本轮未实现）：人工批准答案版本→冻结试卷与抽选条件→提交文字/模型结构化回答及观察记录→AI按分项输出得分、证据及待复核项→服务端校验分数上限→保存评分记录→按确认后的字段写氚云。')
    output=ROOT/'docs'/f'{TITLE}.docx';document.save(output)
    total_variants=sum(len(q['variants']) for group in catalog['trades'].values() for q in group)
    print(json.dumps({'document':str(output),'questionTemplates':sum(len(g) for g in catalog['trades'].values()),'variants':total_variants,'bytes':output.stat().st_size},ensure_ascii=False))


if __name__=='__main__':
    main()
