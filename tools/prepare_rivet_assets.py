"""Extract Word figures in body order and prepare the three practical drawings."""
import argparse
import hashlib
import io
import json
import posixpath
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/铆工考试/铆工考试内容结构和储罐.doc'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--converted-docx', type=Path)
    args = parser.parse_args()
    output = ROOT / 'public/rivet-assets'
    output.mkdir(parents=True, exist_ok=True)
    manifest = {'sourceFile': SOURCE.name, 'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(), 'theory': [], 'practical': []}

    def picture(image, name, zh, en, source, raw):
        rgba = image.convert('RGBA')
        rgb = Image.new('RGB', image.size, 'white')
        rgb.paste(rgba, mask=rgba.getchannel('A'))
        buffer = io.BytesIO()
        rgb.save(buffer, 'WEBP', lossless=True, method=6)
        content = buffer.getvalue()
        digest = hashlib.sha256(content).hexdigest()
        filename = f'{name}-{digest[:10]}.webp'
        (output / filename).write_bytes(content)
        with Image.open(io.BytesIO(content)) as check:
            if check.convert('RGB').tobytes() != rgb.tobytes():
                raise ValueError('Lossless image conversion failed')
        return {'url': f'/rivet-assets/{filename}', 'label': {'zh': zh, 'en': en}, 'drawingRef': f'{zh} / {en}', 'width': rgb.width, 'height': rgb.height, 'source': source, 'sourceSha256': hashlib.sha256(raw).hexdigest(), 'imageSha256': digest}

    with tempfile.TemporaryDirectory(prefix='rivet-word-') as temp:
        docx = args.converted_docx or Path(temp) / 'source.docx'
        if not args.converted_docx:
            import win32com.client
            app = win32com.client.DispatchEx('Word.Application')
            doc = None
            try:
                app.Visible = False
                app.DisplayAlerts = 0
                app.AutomationSecurity = 3
                doc = app.Documents.Open(str(SOURCE), ReadOnly=True, AddToRecentFiles=False, Visible=False)
                doc.SaveAs2(str(docx), FileFormat=16, AddToRecentFiles=False)
            finally:
                if doc is not None:
                    doc.Close(False)
                app.Quit()
        with zipfile.ZipFile(docx) as archive:
            body = ET.fromstring(archive.read('word/document.xml'))
            relations = {r.attrib['Id']: r.attrib for r in ET.fromstring(archive.read('word/_rels/document.xml.rels'))}
            pictures = [e for e in body.iter() if e.tag in ('{urn:schemas-microsoft-com:vml}imagedata', '{http://schemas.openxmlformats.org/drawingml/2006/main}blip')]
            if len(pictures) != 5:
                raise ValueError('Expected five Word body images')
            for index, element in enumerate(pictures, 1):
                relation = relations[element.get(f'{{{REL}}}id') or element.get(f'{{{REL}}}embed')]
                if relation.get('TargetMode') == 'External':
                    raise ValueError('External images unsupported')
                part = posixpath.normpath('word/' + relation['Target'])
                if not part.startswith('word/media/'):
                    raise ValueError('Unexpected image path')
                raw = archive.read(part)
                manifest['theory'].append(picture(Image.open(io.BytesIO(raw)), f'theory-{index}', f'文档图{index}', f'Document figure {index}', part, raw))
    directory = ROOT / 'docs/铆工考试/实操题'
    for name in ('2.png', '3.png'):
        source = directory / name
        raw = source.read_bytes()
        manifest['practical'].append(picture(Image.open(io.BytesIO(raw)), f'practical-{source.stem}', f'实操图{source.stem}', f'Practical figure {source.stem}', source.name, raw))
    pdf = next(directory.glob('*.pdf'))
    with fitz.open(pdf) as document:
        if len(document) != 1:
            raise ValueError('Expected one practical PDF page')
        fitz.TOOLS.set_graphics_min_line_width(1)
        page = document[0]
        pixmap = page.get_pixmap(matrix=fitz.Matrix(3600 / page.rect.width, 3600 / page.rect.width), alpha=False)
        view = picture(Image.frombytes('RGB', (pixmap.width, pixmap.height), pixmap.samples), 'practical-drain', '实操图1（带放水管排污孔详图）', 'Practical figure 1 (drain cleanout detail)', pdf.name, pdf.read_bytes())
        pdf_name = 'SD19EQ5902A0.pdf'
        (output / pdf_name).write_bytes(pdf.read_bytes())
        view['pdfUrl'] = f'/rivet-assets/{pdf_name}'
        manifest['practical'].insert(0, view)
    (ROOT / 'data/rivet-exam-assets.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'theoryFigures': len(manifest['theory']), 'practicalDrawings': len(manifest['practical'])}))


if __name__ == '__main__':
    main()
