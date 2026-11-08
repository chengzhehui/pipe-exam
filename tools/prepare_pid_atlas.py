"""Prepare the six examiner-selected PID PDFs, named by drawing number."""
import hashlib
import json
import re
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/PID'
EXPECTED = ['DW12', 'DW18', 'DW30', 'T22045-22-PS07-19', 'T22045-22-PS07-27', 'T22045-22-PS07-48']


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    files = {}
    for file in SOURCE.glob('*.pdf'):
        match = re.match(r'^(DW\d+|T\d+-\d+-PS\d+-\d+)(?:\s|$)', file.stem, re.I)
        if not match or match[1].upper() in files:
            raise ValueError(f'Unexpected or duplicate drawing number: {file.name}')
        files[match[1].upper()] = file
    if set(files) != set(EXPECTED):
        raise ValueError('Expected exactly the six supplied PID drawings')
    output = ROOT / 'public/pid-atlas'
    output.mkdir(parents=True, exist_ok=True)
    views, audit = [], []
    for drawing in EXPECTED:
        file = files[drawing]
        source_hash = digest(file.read_bytes())
        with fitz.open(file) as document:
            if len(document) != 1:
                raise ValueError(f'Expected one sheet per PID file: {file.name}')
            page = document[0]
            original_rotation = page.rotation
            adjustment = 270 if page.rect.height > page.rect.width else 0
            page.set_rotation((page.rotation + adjustment) % 360)
            scale = 4000 / page.rect.width
            fitz.TOOLS.set_graphics_min_line_width(1)
            try:
                pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            finally:
                fitz.TOOLS.set_graphics_min_line_width(0)
            temporary = output / f'{drawing}.webp'
            Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(temporary, 'WEBP', quality=95, method=6)
            image_hash = digest(temporary.read_bytes())
            image = output / f'{drawing}-{image_hash[:10]}.webp'
            temporary.replace(image)
            temporary_pdf = output / f'{drawing}.pdf'
            # Copy only the displayed sheet, dropping stale, unreachable xref
            # objects from the CAD export rather than copying the full catalog.
            with fitz.open() as clean:
                clean.insert_pdf(document, from_page=0, to_page=0)
                clean.save(temporary_pdf, garbage=4, deflate=True)
            pdf_hash = digest(temporary_pdf.read_bytes())
            pdf = output / f'{drawing}-{pdf_hash[:10]}.pdf'
            temporary_pdf.replace(pdf)
            views.append({
                'drawingNumber': drawing,
                'label': {'zh': drawing, 'en': drawing},
                'drawingRef': f'PID图号 {drawing} / P&ID drawing {drawing}',
                'url': f'/pid-atlas/{image.name}', 'pdfUrl': f'/pid-atlas/{pdf.name}',
                'width': pix.width, 'height': pix.height,
            })
            audit.append({
                'drawingNumber': drawing, 'sourceFile': file.name,
                'sourceSha256': source_hash, 'imageSha256': image_hash, 'pdfSha256': pdf_hash,
                'originalRotation': original_rotation, 'rotationAdjustment': adjustment,
                'displayRotation': page.rotation,
            })
        if digest(file.read_bytes()) != source_hash:
            raise ValueError('The original PDF unexpectedly changed')
    manifest = {'sourceDirectory': 'docs/PID', 'views': views, 'audit': audit}
    (ROOT / 'data/pid-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'drawings': EXPECTED, 'imageBytes': sum((output / Path(v['url']).name).stat().st_size for v in views)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
