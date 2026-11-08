"""Build a ten-page isometric material atlas from selected ZIP members.

Each source sheet is independently checked for all eight materials inside its
bill-of-materials region. No cover page is added: web buttons 1-10 match the PDF.
"""
import argparse
import csv
import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT.parent.parent / 'PCF解析/阿联酋项目/项目文件资料/ISO'
MATERIALS = {
    'pipe': ('管子', r'\bPIPE\s*,'),
    'elbow': ('弯头', r'\bELBOW\s*,'),
    'tee': ('三通', r'\bTEE\s*,'),
    'reducer': ('异径管', r'\bREDUCER\s*,'),
    'flange': ('法兰', r'\bFLANGE\s*[,\n]'),
    'valve': ('阀门', r'\bVALVE\s*,'),
    'bolts': ('螺栓', r'\b(?:STUD\s+)?BOLTS?\s*,'),
    'gasket': ('垫片', r'\bGASKET\s*[,\n]'),
}
PDF_NAME = '单线图材料识图题库_10页.pdf'
PUBLIC_PDF_NAME = 'isometric-materials-10-pages.pdf'


def verify_bom(page):
    # The selected native A3 sheets all place their BOM in the upper-right.
    # Text extraction uses unrotated PDF coordinates, so transform the clip.
    box = fitz.Rect(page.rect.width * .69, 0, page.rect.width, page.rect.height * .82)
    text = page.get_text(clip=box * page.derotation_matrix)
    evidence = {}
    for key, (label, pattern) in MATERIALS.items():
        match = re.search(pattern, text, re.I)
        if not match:
            raise ValueError(f'Missing {label} in the sheet BOM')
        evidence[key] = {
            'label': label,
            'excerpt': text[max(0, match.start() - 25):match.end() + 130].replace('\n', ' '),
        }
    codes = set(re.findall(r'\b[A-Z][A-Z0-9.]{1,8}-\d{3}[A-Z0-9.]+-[A-Z0-9]+\b', text))
    if len(codes) < 10:
        raise ValueError('Selected sheet has too few distinct material item codes')
    return text, evidence, len(codes)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source-dir', type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args()
    entries = json.loads((ROOT / 'data/iso-material-selection.json').read_text(encoding='utf-8'))['entries']
    if len(entries) != 10:
        raise ValueError('Exactly ten source sheets are required')
    output = ROOT / 'public/iso-material-atlas'
    output.mkdir(parents=True, exist_ok=True)
    docs = ROOT / 'docs'
    views, audit, seen = [], [], set()
    merged = fitz.open()
    try:
        for number, entry in enumerate(entries, 1):
            with zipfile.ZipFile(args.source_dir / entry['archive']) as archive:
                raw = archive.read(entry['member'])
            with fitz.open(stream=raw, filetype='pdf') as source:
                index = entry['sourcePage'] - 1
                page = source[index]
                bom, evidence, code_count = verify_bom(page)
                source_text = page.get_text()
                page_hash = hashlib.sha256(source_text.encode()).hexdigest()
                if page_hash in seen:
                    raise ValueError('Duplicate isometric sheet selected')
                seen.add(page_hash)
                merged.insert_pdf(source, from_page=index, to_page=index)
                fitz.TOOLS.set_graphics_min_line_width(1)
                try:
                    pix = page.get_pixmap(matrix=fitz.Matrix(2.5, 2.5), alpha=False)
                finally:
                    fitz.TOOLS.set_graphics_min_line_width(0)
                temporary = output / f'page-{number}.webp'
                Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(temporary, 'WEBP', quality=95, method=6)
                image_hash = hashlib.sha256(temporary.read_bytes()).hexdigest()
                image = output / f'page-{number}-{image_hash[:10]}.webp'
                temporary.replace(image)
                drawing = Path(entry['member']).stem
                views.append({
                    'sourcePage': number,
                    'label': {'zh': f'第{number}页', 'en': f'Page {number}'},
                    'drawingNumber': drawing,
                    'drawingRef': f'材料识图题库第{number}页 / Material atlas page {number} · {drawing}',
                    'url': f'/iso-material-atlas/{image.name}',
                    'pdfUrl': f'/iso-material-atlas/{PUBLIC_PDF_NAME}#page={number}',
                    'width': pix.width, 'height': pix.height,
                })
                audit.append({
                    'page': number, **entry, 'sourcePdfSha256': hashlib.sha256(raw).hexdigest(),
                    'sourceTextSha256': page_hash, 'imageSha256': image_hash,
                    'drawingNumber': drawing, 'bomItemCodes': code_count,
                    'elevationLabels': len(re.findall(r'\bEL\s*\+\s*\d+', source_text)),
                    'materials': evidence, 'bomText': bom,
                })
        merged.set_metadata({'title': '单线图材料识图题库（10页）', 'subject': '考官选图；题目按钮页码与PDF第1—10页一致'})
        merged.set_toc([[1, f'第{v["sourcePage"]}页 · {v["drawingNumber"]}', v['sourcePage']] for v in views])
        merged.save(docs / PDF_NAME, garbage=4, deflate=True)
    finally:
        merged.close()
    shutil.copyfile(docs / PDF_NAME, output / PUBLIC_PDF_NAME)
    manifest = {'title': PDF_NAME, 'pageNumbering': 'merged PDF pages 1-10, no cover', 'views': views}
    (ROOT / 'data/iso-material-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (ROOT / 'data/iso-material-audit.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    with (docs / '单线图材料识图题库_选页清单.csv').open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.writer(file)
        writer.writerow(['题库PDF页码', '原图文件', '原PDF页码', '来源压缩包', '材料编码种数', '标高标注数', *[v[0] for v in MATERIALS.values()]])
        for row in audit:
            writer.writerow([row['page'], row['member'], row['sourcePage'], row['archive'], row['bomItemCodes'], row['elevationLabels'], *[row['materials'][key]['excerpt'] for key in MATERIALS]])
    print(json.dumps({'pdf': str(docs / PDF_NAME), 'pages': len(views), 'pdfBytes': (docs / PDF_NAME).stat().st_size,
                      'imageBytes': sum((ROOT / 'public' / v['url'].lstrip('/')).stat().st_size for v in views)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
