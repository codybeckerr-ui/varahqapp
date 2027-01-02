"""Display-only first-page references. Never populate fields or render a proof from these."""
import hashlib
import logging

import fitz
import httpx

from . import engine


def text_fields(bundle):
    return [f for f in bundle['fields'] if f['page_number']==1 and f['user_editable']
            and f['style_metadata'].get('box_kind') not in ('image','graphic')]


def rect(field):
    x,y = field['x'],field['y']
    return fitz.Rect(x,y,x+field['width'],y+field['height'])


def sample(master, bundle):
    """Restore editable text areas only, keeping the compiled master unmodified."""
    with engine.document(master) as source, engine.document(engine.unb64(bundle['master'])) as clean:
        page = clean[0]
        scale = min(3, 1000/max(page.rect.width,page.rect.height))
        matrix = fitz.Matrix(scale,scale)
        output = page.get_pixmap(matrix=matrix, alpha=False)
        original = source[0].get_pixmap(matrix=matrix, alpha=False)
        blocked = [rect(f) for f in bundle['fields'] if f['page_number']==1 and not f['user_editable']]
        for field in text_fields(bundle):
            area = rect(field)
            if any(area.intersects(other) for other in blocked):
                continue
            output.copy(original, (area * matrix).irect & output.irect)
        return engine.b64(output.tobytes('png'))


def attach(bundle, master, remaining):
    # Optional, bounded raster only. Never reject a valid print bundle for its preview.
    if remaining > 0 and text_fields(bundle):
        try:
            image = sample(master,bundle)
            if len(image) + 64 < min(remaining, 1024*1024):
                bundle['reference_png'] = image
        except Exception:
            logging.warning('Optional template reference could not be created.')


def legacy(bundle, fields):
    """Older member-visible records can have source text but no separate raster."""
    saved = {(f['variable_name'],f['page_number'],float(f['x']),float(f['y'])):
             f['style_metadata'].get('source_text') for f in fields if f['user_editable']}
    with engine.document(engine.unb64(bundle['master'])) as doc:
        page = doc[0]
        for field in text_fields(bundle):
            meta = field['style_metadata']
            key = (field['variable_name'],1,field['x'],field['y'])
            value = meta.get('source_text') or saved.get(key) or field['label']
            area = rect(field) & page.rect
            if not value or area.is_empty:
                continue
            data = engine.unb64(bundle['fonts'][meta['font_id']])
            font = fitz.Font(fontbuffer=data)
            text = ' '.join(value.split())[:1000]
            if not text or not all(font.has_glyph(ord(ch),fallback=False) for ch in text):
                continue
            size = min(field['font_size'],area.width/max(.01,font.text_length(text,fontsize=1)),
                       area.height/max(1,font.ascender-font.descender))
            offset = {'left':0,'center':.5,'right':1}[field['alignment']]
            x = area.x0 + offset*(area.width-font.text_length(text,fontsize=size))
            y = (area.y0+area.y1+size*(font.ascender+font.descender))/2
            color = tuple(int(field['text_color'][i:i+2],16)/255 for i in (1,3,5))
            writer = fitz.TextWriter(page.rect)
            writer.append((x,y),text,font=font,fontsize=size)
            writer.write_text(page,color=color)
        scale = min(3,1000/max(page.rect.width,page.rect.height))
        return engine.b64(page.get_pixmap(matrix=fitz.Matrix(scale,scale)).tobytes('png'))


def image(db, template, bundle, fields, admin):
    if bundle.get('reference_png'):
        return bundle['reference_png']
    if not text_fields(bundle):
        return engine.preview(engine.unb64(bundle['master']))
    expected = template['organization_id']+'/'+template['id']+'/master.pdf'
    if admin and template.get('master_file_path') == expected and bundle.get('master_sha256'):
        try:
            master = db.file('template-masters',expected)
            if hashlib.sha256(master).hexdigest()==bundle['master_sha256']:
                return sample(master,bundle)
        except (PermissionError,engine.TemplateError,httpx.HTTPError,RuntimeError):
            pass
    try:
        return legacy(bundle,fields)
    except Exception:
        logging.warning('Legacy template reference unavailable.')
        return engine.preview(engine.unb64(bundle['master']))


def thumbnail(image):
    pix = fitz.Pixmap(engine.unb64(image))
    scale = min(1,440/max(pix.width,pix.height))
    if scale<1:
        pix = fitz.Pixmap(pix,pix.width*scale,pix.height*scale)
    return engine.b64(pix.tobytes('png'))
