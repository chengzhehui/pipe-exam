"""Prepare ten model screenshots in numeric filename order without pixel loss."""
import hashlib
import io
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/模型截图'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    expected = {f'{n}.png' for n in range(1, 11)}
    if {p.name for p in SOURCE.iterdir() if p.is_file() and p.suffix.lower() == '.png'} != expected:
        raise ValueError('Expected exactly 1.png through 10.png')
    output = ROOT / 'public/model-screenshot-atlas'
    output.mkdir(parents=True, exist_ok=True)
    views, audit = [], []
    for number in range(1, 11):
        file = SOURCE / f'{number}.png'
        raw = file.read_bytes()
        with Image.open(io.BytesIO(raw)) as embedded:
            rgba = embedded.convert('RGBA')
            image = Image.new('RGB', rgba.size, 'white')
            image.paste(rgba, mask=rgba.getchannel('A'))
            stream = io.BytesIO()
            image.save(stream, 'WEBP', lossless=True, method=6)
            data = stream.getvalue()
            image_hash = digest(data)
            name = f'figure-{number}-{image_hash[:10]}.webp'
            (output / name).write_bytes(data)
            with Image.open(io.BytesIO(data)) as decoded:
                if decoded.convert('RGB').tobytes() != image.tobytes():
                    raise ValueError('Screenshot pixels changed during compression')
            views.append({
                'figureNumber': number,
                'label': {'zh': f'图{number}', 'en': f'Figure {number}'},
                'drawingRef': f'模型截图图{number} / Model screenshot {number}',
                'url': f'/model-screenshot-atlas/{name}',
                'width': image.width, 'height': image.height,
            })
            audit.append({'figureNumber': number, 'sourceFile': file.name,
                          'sourceSha256': digest(raw), 'sourcePixelSha256': digest(image.tobytes()),
                          'imageSha256': image_hash})
    manifest = {'sourceDirectory': 'docs/模型截图', 'numbering': 'numeric filenames 1.png through 10.png',
                'views': views, 'audit': audit}
    (ROOT / 'data/model-screenshot-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'figures': len(views), 'bytes': sum((output / Path(v['url']).name).stat().st_size for v in views)}))


if __name__ == '__main__':
    main()
