"""Extract the examiner-selected support atlas pages without shipping the full PDF."""
import hashlib
import json
from pathlib import Path

import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs' / '30201_50150_LT_HE-ADD-DW-09-001 PIPING SUPPORT STD. DWG.pdf'
PAGES = [21, 84, 100, 106, 107, 111, 112, 113, 116, 135]


def main():
    output = ROOT / 'public' / 'support-atlas'
    output.mkdir(parents=True, exist_ok=True)
    views = []
    with fitz.open(SOURCE) as source:
        if len(source) != 151:
            raise ValueError('Expected the 151-page support atlas; check the source PDF.')
        for number in PAGES:
            page = source[number - 1]  # User-facing page numbers are one-based PDF pages.
            # Page 21 uses zero-width CAD strokes. MuPDF's default hairline
            # coverage makes them almost invisible in a downscaled preview.
            # Give only this page a 1-pixel rendering floor; retain the PDF.
            fitz.TOOLS.set_graphics_min_line_width(1 if number == 21 else 0)
            try:
                pix = page.get_pixmap(matrix=fitz.Matrix(2.5, 2.5), alpha=False)
            finally:
                fitz.TOOLS.set_graphics_min_line_width(0)
            image_path = output / f'page-{number}.webp'
            Image.frombytes('RGB', [pix.width, pix.height], pix.samples).save(image_path, 'WEBP', quality=95, method=6)
            pdf_path = output / f'page-{number}.pdf'
            with fitz.open() as single:
                single.insert_pdf(source, from_page=number - 1, to_page=number - 1)
                single.save(pdf_path, garbage=4, deflate=True)
            views.append({
                'sourcePage': number,
                'label': {'zh': f'第{number}页', 'en': f'Page {number}'},
                'drawingRef': f'支架图集第{number}页 / Support atlas page {number}',
                'url': f'/support-atlas/{image_path.name}' + ('?v=hairline-2' if number == 21 else ''),
                'pdfUrl': f'/support-atlas/{pdf_path.name}',
                'width': pix.width, 'height': pix.height,
            })
    manifest = {
        'sourceFile': SOURCE.name,
        'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        'pageNumbering': 'one-based PDF page order',
        'views': views,
    }
    (ROOT / 'data' / 'support-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'pages': PAGES, 'imageBytes': sum(p.stat().st_size for p in output.glob('*.webp')), 'pdfBytes': sum(p.stat().st_size for p in output.glob('*.pdf'))}))


if __name__ == '__main__':
    main()
