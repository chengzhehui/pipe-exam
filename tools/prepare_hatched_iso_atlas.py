"""Extract the twelve specified original PDF pages for the shaded-route question."""
import hashlib
import json
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/ISO-2.pdf'
PAGES = [6, 14, 16, 19, 27, 53, 81, 95, 180, 293, 344, 491]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    output = ROOT / 'public/hatched-iso-atlas'
    output.mkdir(parents=True, exist_ok=True)
    with SOURCE.open('rb') as stream:
        source_hash = hashlib.file_digest(stream, 'sha256').hexdigest()
    views, audit = [], []
    with fitz.open(SOURCE) as source:
        if len(source) != 996:
            raise ValueError('Expected the supplied 996-page ISO-2.pdf')
        for number in PAGES:
            page = source[number - 1]  # Keep the original one-based PDF page order.
            scale = 3600 / page.rect.width
            source_render = page.get_pixmap(matrix=fitz.Matrix(.5, .5), alpha=False)
            fitz.TOOLS.set_graphics_min_line_width(1)
            try:
                pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            finally:
                fitz.TOOLS.set_graphics_min_line_width(0)
            temporary = output / f'page-{number}.webp'
            Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(temporary, 'WEBP', quality=95, method=6)
            image_hash = digest(temporary.read_bytes())
            image = output / f'page-{number}-{image_hash[:10]}.webp'
            temporary.replace(image)
            temporary_pdf = output / f'page-{number}.pdf'
            with fitz.open() as single:
                single.insert_pdf(source, from_page=number - 1, to_page=number - 1)
                single.save(temporary_pdf, garbage=4, deflate=True)
            with fitz.open(temporary_pdf) as extracted:
                exported_render = extracted[0].get_pixmap(matrix=fitz.Matrix(.5, .5), alpha=False)
                if len(extracted) != 1 or exported_render.samples != source_render.samples:
                    raise ValueError(f'Extracted page does not match source PDF page {number}')
            pdf_hash = digest(temporary_pdf.read_bytes())
            pdf = output / f'page-{number}-{pdf_hash[:10]}.pdf'
            temporary_pdf.replace(pdf)
            views.append({
                'sourcePage': number,
                'label': {'zh': f'第{number}页', 'en': f'Page {number}'},
                'drawingRef': f'ISO-2.pdf第{number}页 / ISO-2.pdf page {number}',
                'url': f'/hatched-iso-atlas/{image.name}',
                'pdfUrl': f'/hatched-iso-atlas/{pdf.name}',
                'width': pix.width, 'height': pix.height,
            })
            audit.append({
                'sourcePage': number, 'sourceRenderSha256': digest(source_render.samples),
                'sourceContentsSha256': digest(page.read_contents()),
                'imageSha256': image_hash, 'pdfSha256': pdf_hash,
            })
        manifest = {'sourceFile': SOURCE.name, 'sourcePageCount': len(source), 'sourceSha256': source_hash,
                    'pageNumbering': 'one-based original PDF page order', 'views': views, 'audit': audit}
    (ROOT / 'data/hatched-iso-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'pages': PAGES, 'sourcePageCount': manifest['sourcePageCount'],
                      'imageBytes': sum((ROOT / 'public' / v['url'].lstrip('/')).stat().st_size for v in views),
                      'pdfBytes': sum((ROOT / 'public' / v['pdfUrl'].lstrip('/')).stat().st_size for v in views)}))


if __name__ == '__main__':
    main()
