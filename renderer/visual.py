"""Read-only artwork inspection. Visual guesses never enter the publication bundle."""
import hashlib
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import fitz
import httpx

from . import engine
from .auto_fields import scan

MODEL = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/eng.traineddata'
DIGEST = '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'


def language():
    root = Path('/tmp/ditto-ocr')
    target = root / 'eng.traineddata'
    if not target.exists():
        response = httpx.get(MODEL, timeout=12)
        response.raise_for_status()
        if hashlib.sha256(response.content).hexdigest() != DIGEST:
            raise engine.TemplateError('Language data could not be verified.')
        root.mkdir(exist_ok=True)
        with TemporaryDirectory(dir=root) as tmp:
            staged = Path(tmp) / target.name
            staged.write_bytes(response.content)
            os.replace(staged, target)
    return str(root)


def estimate(page,rect,text):
    from .typefaces import compare
    ranked,_=compare(page,rect,text)
    return ranked[0]['id'] if ranked else None


def inspect(master, index):
    with engine.document(master) as doc:
        if type(index) is not int or not 0 <= index < len(doc):
            raise engine.TemplateError('Choose a valid artwork page.')
        page = doc[index]
        images = [list(r) for im in page.get_image_info() for r in [fitz.Rect(im['bbox']) & page.rect]
                  if not r.is_empty and .002 < r.get_area()/page.rect.get_area() < .7][:80]
        native = [fitz.Rect(w[:4]) for w in page.get_text('words')]
        result = dict(lines=[], images=images, preview=engine.preview(master,index))
        dpi = max(1,min(400,int(2100*72/max(page.rect.width,page.rect.height))))
        try:
            pix = page.get_pixmap(dpi=dpi,colorspace=fitz.csRGB)
            raw = pix.pdfocr_tobytes(language='eng',tessdata=language())
        except Exception:
            result['warning'] = 'Text scan unavailable. Retry or use a PDF with selectable text.'
            return result
        with fitz.open(stream=raw,filetype='pdf') as ocr:
            layer = ocr[0]
            transform = layer.rect.torect(page.rect)
            matches, _ = scan(ocr, visual=True)
            candidates = [(fitz.Rect(f['style_metadata']['source_bbox']), f['label']) for f,_ in matches.values()]
            for block in layer.get_text('dict',flags=0)['blocks']:
                for line in block.get('lines',[]):
                    box = fitz.Rect(line['bbox'])
                    rect = box * transform & page.rect
                    text = ''.join(s['text'] for s in line['spans']).strip()
                    if rect.is_empty or len(text)<2 or not any(c.isalnum() for c in text):
                        continue
                    if any(rect.contains(r.tl + (r.br-r.tl)*.5) for r in native):
                        continue
                    labels = sorted({label for r,label in candidates if box.intersects(r)})
                    result['lines'].append(dict(text=text[:200],box=list(rect),labels=labels,
                        font=estimate(page,rect,text) if len(result['lines'])<12 else None))
                    if len(result['lines'])>=40:
                        result['warning']='Showing the first 40 lines. Review the rest manually.'
                        return result
        return result


def region(master, index, coords):
    """Suggest a type and optional snap rectangle. The user confirms the placement."""
    import math
    with engine.document(master) as doc:
        if type(index) is not int or not 0 <= index < len(doc):
            raise engine.TemplateError('Choose a valid artwork page.')
        page = doc[index]
        if not isinstance(coords, list) or len(coords) != 4 or not all(
                type(n) in (float, int) and math.isfinite(n) for n in coords):
            raise engine.TemplateError('Draw a box on the page.')
        box = fitz.Rect(coords)
        if box.is_empty or not page.rect.contains(box):
            raise engine.TemplateError('Keep the box inside the page.')
        def score(r):
            return (r & box).get_area() / max(0.01, r.get_area(), box.get_area())
        spans = [s for b in page.get_text('dict', flags=0, clip=box)['blocks']
                 for line in b.get('lines', []) for s in line['spans'] if s['text'].strip()]
        unique = []
        for span in spans:
            r = fitz.Rect(span['bbox'])
            if not box.contains((r.tl+r.br)*.5):
                continue
            if any(t['text'].strip()==span['text'].strip() and
                   (fitz.Rect(t['bbox']) & r).get_area() > .7*r.get_area() for t in unique):
                continue
            unique.append(span)
            if len(unique)>=80:
                break
        spans = unique
        images = [fitz.Rect(im['bbox']) & page.rect for im in page.get_image_info()]
        best = max(images, key=score, default=fitz.Rect())
        if spans and score(best) < .8:
            bounds = fitz.Rect(spans[0]['bbox'])
            for span in spans[1:]:
                bounds |= fitz.Rect(span['bbox'])
            s = max(spans, key=lambda item: len(item['text']))
            from .typefaces import metrics
            return dict(metrics=metrics(page,bounds,spans),kind='text', text=' '.join(t['text'] for t in spans)[:250],
                        box=list(bounds & page.rect), font=engine.pdf_font_name(page, s['font']),
                        size=s['size'], color=f"#{s['color']:06x}")
        if score(best) > .25 and best.get_area() < .90*page.rect.get_area():
            return dict(kind='image', box=list(best))
        drawings = [fitz.Rect(r) & page.rect for kind, r in page.get_bboxlog()
                    if kind in ('fill-path','stroke-path') and box.intersects(fitz.Rect(r))]
        # Try OCR only on the selected area for scans or outlined lettering.
        if drawings or any(box.intersects(r) for r in images):
            try:
                scale = min(5, 1300 / max(box.width, box.height))
                pix = page.get_pixmap(clip=box, matrix=fitz.Matrix(scale, scale))
                raw = pix.pdfocr_tobytes(language='eng', tessdata=language())
                with fitz.open(stream=raw, filetype='pdf') as ocr:
                    text = ocr[0].get_text().strip()
                    if sum(c.isalnum() for c in text) >= 3:
                        words=ocr[0].get_text('words')
                        scale_y=box.height/ocr[0].rect.height
                        height=max((w[3]-w[1] for w in words),default=0)*scale_y
                        return dict(kind='text', text=text[:250], scanned=True,
                                    size=round(max(3,min(height*1.25,200)),2),
                                    metrics={'estimated':True})
            except Exception:
                pass
            if drawings:
                r = max(drawings, key=score)
                return dict(kind='graphic', box=list(r) if score(r)>.25 else None)
            return dict(kind='image')
        return dict(kind='empty')
