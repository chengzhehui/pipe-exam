"""Read the audited native PDF BOM text; preserve printed item numbers and quantities."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
START = re.compile(r'^(?:PIPE|ECCENTRIC|CONCENTRIC|REDUCING|TEE|90 DEG|45 DEG|FLANGE|GASKET|STUD BOLT|BALL VALVE|GATE VALVE|GLOBE VALVE|CHECK VALVE|BLIND|FIGURE 8|CAP|WELDOLET|SOCKOLET|COUPLING)\b')
NAMES = [('PIPE NIPPLE', '短管'), ('PIPE', '管子'), ('ECCENTRIC REDUCER', '偏心异径管'), ('CONCENTRIC REDUCER', '同心异径管'), ('REDUCING TEE', '异径三通'), ('TEE', '三通'), ('90 DEG ELBOW', '90度弯头'), ('45 DEG ELBOW', '45度弯头'), ('FLANGE', '法兰'), ('GASKET', '垫片'), ('STUD BOLTS', '双头螺柱及配套螺母'), ('BALL VALVE', '球阀'), ('GATE VALVE', '闸阀'), ('GLOBE VALVE', '截止阀'), ('CHECK VALVE', '止回阀'), ('BLIND FLANGE', '盲法兰'), ('FIGURE 8', '八字盲板'), ('CAP', '管帽')]
TERMS = [('SMLS', '无缝'), ('B.E.', '坡口端'), ('B.W.', '对焊'), ('W.N.', '带颈对焊'), ('RF', '突面'), ('SPW', '缠绕式'), ('SS316/GRAPHITE', '316不锈钢/石墨'), ('C.S. O.R.', '碳钢外环'), ('SS316 I.R.', '316不锈钢内环'), ('LR', '长半径'), ('RB', '缩径'), ('FB', '全通径'), ('SOUR', '含硫工况'), ('THDD', '螺纹连接'), ('LEVER', '手柄操作'), ('HANDWHEEL', '手轮操作'), ('GEAR', '齿轮操作'), ('TRUNNION', '固定球'), ('FLOATING', '浮动球'), ('NUTS', '螺母'), ('FLUOROCARBON', '氟碳涂层')]


NAMES.extend([('WELDOLET', '对焊支管台'), ('SOCKOLET', '承插焊支管台'), ('COUPLING', '管箍'), ('EQUAL TEE', '等径三通')])
START = re.compile(START.pattern.replace('REDUCING|', 'REDUCING|EQUAL TEE|').replace('STUD BOLT|', 'STUD BOLTS?|'))
ALL_START = re.compile(START.pattern[:-3] + r'|GUIDE|SHOES|REINFORCED|DUMMY|FRAMES|CANTILEVER|AXIAL|VALVE MECHANICAL)\b')


def build():
    pages = []
    for audit in json.loads((ROOT / 'data/iso-material-audit.json').read_text(encoding='utf-8')):
        text = audit['bomText']
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        starts = []
        for i in range(len(lines)-1):
            if re.fullmatch(r'\d{1,2}', lines[i]) and int(lines[i]) > (int(lines[starts[-1]]) if starts else 0) and ALL_START.match(lines[i+1]):
                starts.append(i)
        items = []
        for n, start in enumerate(starts):
            if not START.match(lines[start+1]):
                continue
            row = lines[start+1:starts[n+1] if n+1 < len(starts) else len(lines)]
            # Tables repeat headings between fabrication and erection sections.
            end = next((i for i, line in enumerate(row) if line in ['ERECTION MATERIALS', 'FABRICATION MATERIALS', 'SUPPORTS', 'MISCELLANEOUS COMPONENTS']), len(row))
            row = row[:end]
            code_at = next((i for i, line in enumerate(row) if re.fullmatch(r'[A-Z0-9][A-Z0-9.]*-[A-Z0-9.]+-[A-Z0-9]+', line)), None)
            if code_at is None or code_at < 2 or code_at+1 >= len(row):
                raise ValueError(f'Cannot parse page {audit["page"]} item {lines[start]}: {row}')
            size, code, quantity = row[code_at-1:code_at+2]
            if not re.fullmatch(r'[\d./Xx]+', size) or not re.fullmatch(r'\d+(?:\.\d+)?(?:\s*M)?', quantity):
                raise ValueError(f'Invalid size/quantity at page {audit["page"]} item {lines[start]}')
            description = ' '.join(row[:code_at-1]+row[code_at+2:])
            description = re.sub(r'\s+', ' ', description).strip()
            name = next((zh for en, zh in NAMES if description.startswith(en)), None)
            if name is None:
                raise ValueError('Untranslated material: '+description)
            meanings = [f'{en}＝{zh}' for en, zh in TERMS if re.search(r'(?<![A-Z0-9])'+re.escape(en)+r'(?![A-Z0-9])',description)]
            unit = 'm（长度）' if quantity.endswith('M') else '件/组（按材料表数量栏）'
            reference = f'{name}；图示规格{size}英寸（螺柱项为螺纹直径，管件为NPS）；图示数量{quantity}，单位{unit}。完整技术要求：{description}。'
            if meanings:
                reference += ' 主要缩写：'+'；'.join(meanings)+'。'
            items.append({'itemNo':int(lines[start]),'nameZh':name,'npd':size,'itemCode':code,'quantity':quantity,'description':description,'referenceAnswer':reference})
        if len(items) < 8 or len({i['itemNo'] for i in items}) != len(items):
            raise ValueError(f'Insufficient or duplicate BOM items on page {audit["page"]}: {[i["itemNo"] for i in items]}')
        pages.append({'page':audit['page'],'drawingNumber':audit['drawingNumber'],'items':items})
    result = {'version':1,'status':'draft_for_review','source':'iso-material-audit.json / original PDF BOM','pages':pages}
    (ROOT/'data/material-items.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'pages':len(pages),'itemsPerPage':[len(p['items']) for p in pages]}))


if __name__ == '__main__':
    build()
