"""Extract seven inline Word pictures in document order, preserving pixels."""
import argparse
import hashlib
import io
import json
import posixpath
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/平面布置图.doc'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
VML_IMAGE = '{urn:schemas-microsoft-com:vml}imagedata'
DML_IMAGE = '{http://schemas.openxmlformats.org/drawingml/2006/main}blip'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def convert_readonly(destination):
    # Only regeneration requires desktop Word. The deployed exam reads assets.
    import win32com.client
    application = win32com.client.DispatchEx('Word.Application')
    document = None
    try:
        application.Visible = False
        application.DisplayAlerts = 0
        application.AutomationSecurity = 3  # Force-disable document macros.
        document = application.Documents.Open(str(SOURCE), ConfirmConversions=False,
                                              ReadOnly=True, AddToRecentFiles=False, Visible=False)
        if document.InlineShapes.Count != 7 or document.Shapes.Count != 0:
            raise ValueError('Expected seven inline pictures and no floating shapes')
        positions = [picture.Range.Start for picture in document.InlineShapes]
        document.SaveAs2(str(destination), FileFormat=16, AddToRecentFiles=False)
        return positions
    finally:
        if document is not None:
            document.Close(False)
        application.Quit()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--converted-docx', type=Path, help='Use an existing read-only conversion of the source Word document')
    args = parser.parse_args()
    before = digest(SOURCE.read_bytes())
    output = ROOT / 'public/plan-layout-atlas'
    output.mkdir(parents=True, exist_ok=True)
    views, audit = [], []
    with tempfile.TemporaryDirectory(prefix='pipe-plan-layout-') as temporary:
        docx = args.converted_docx or Path(temporary) / 'source.docx'
        positions = None if args.converted_docx else convert_readonly(docx)
        with zipfile.ZipFile(docx) as archive:
            xml = archive.read('word/document.xml')
            root = ET.fromstring(xml)
            relationships = {r.attrib['Id']: r.attrib for r in ET.fromstring(archive.read('word/_rels/document.xml.rels'))}
            # Traverse body XML, never ZIP/media names or relationship ID order.
            pictures = [element for element in root.iter() if element.tag in (VML_IMAGE, DML_IMAGE)]
            if len(pictures) != 7:
                raise ValueError('Word body must contain exactly seven pictures')
            for number, element in enumerate(pictures, 1):
                relation_id = element.attrib.get(f'{{{REL}}}id') or element.attrib.get(f'{{{REL}}}embed')
                relationship = relationships[relation_id]
                if relationship.get('TargetMode') == 'External':
                    raise ValueError('External linked images are not supported')
                part = posixpath.normpath('word/' + relationship['Target'])
                if not part.startswith('word/media/'):
                    raise ValueError('Unexpected image relationship target')
                raw = archive.read(part)
                with Image.open(io.BytesIO(raw)) as embedded:
                    rgba = embedded.convert('RGBA')
                    image = Image.new('RGB', rgba.size, 'white')
                    image.paste(rgba, mask=rgba.getchannel('A'))
                    original_pixels = digest(image.tobytes())
                    stream = io.BytesIO()
                    image.save(stream, 'WEBP', lossless=True, method=6)
                    data = stream.getvalue()
                    image_hash = digest(data)
                    name = f'figure-{number}-{image_hash[:10]}.webp'
                    (output / name).write_bytes(data)
                    with Image.open(io.BytesIO(data)) as decoded:
                        if digest(decoded.convert('RGB').tobytes()) != original_pixels:
                            raise ValueError('Image pixels changed during lossless conversion')
                    views.append({
                        'figureNumber': number,
                        'label': {'zh': f'图{number}', 'en': f'Figure {number}'},
                        'drawingRef': f'平面布置图图{number} / Plan layout figure {number}',
                        'url': f'/plan-layout-atlas/{name}',
                        'width': image.width, 'height': image.height,
                    })
                    audit.append({
                        'figureNumber': number, 'documentPictureIndex': number,
                        'wordRangeStart': positions[number - 1] if positions else None,
                        'relationshipId': relation_id, 'sourceImagePart': part,
                        'sourceImageSha256': digest(raw), 'sourcePixelSha256': original_pixels,
                        'imageSha256': image_hash,
                    })
    if digest(SOURCE.read_bytes()) != before:
        raise ValueError('The source Word document unexpectedly changed')
    manifest = {
        'sourceFile': SOURCE.name, 'sourceSha256': before,
        'numbering': 'Word body inline-picture order, not Word page numbers or ZIP member order',
        'documentXmlSha256': digest(xml), 'views': views, 'audit': audit,
    }
    (ROOT / 'data/plan-layout-atlas.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'figures': len(views), 'sourceUnchanged': True,
                      'bytes': sum((output / v['url'].split('/')[-1]).stat().st_size for v in views)}))


if __name__ == '__main__':
    main()
