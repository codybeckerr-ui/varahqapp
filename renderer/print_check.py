"""Read-only checks of the actual serialized print PDF, before storage."""
import math
from collections import Counter
import fitz
from .engine import TemplateError
from .production import needs_bleed, bleed_notice


def image_ppi(image):
    if image['width']==image['height']==1:
        return None  # a constant colour, including transparent masks
    a,b,c,d,_,_=image['transform']
    return min(image['width']*72/max(.001,math.hypot(a,b)),
               image['height']*72/max(.001,math.hypot(c,d)))


def visible_text(page, box):
    return Counter(ch for word in page.get_text('words',clip=box)
                   for ch in word[4] if not ch.isspace())


def sample(page,box):
    scale=min(2,640/max(box.width,box.height))
    pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale),clip=box,colorspace=fitz.csGRAY,alpha=False)
    if not pix.width or not pix.height:
        raise TemplateError('Action required. The PDF has an empty print area.')
    pixels=pix.samples_mv
    return [pixels[min(pix.height-1,int(y*pix.height/128))*pix.stride+
                   min(pix.width-1,int(x*pix.width/128))] for y in range(128) for x in range(128)]


def inspect_export(data,s,proof):
    notes=[]
    fonts={}
    lowest=None
    pad=18 if s['marks'] else 0
    b=s['bleed']*72
    art=fitz.Rect(pad,pad,pad+s['width']*72+2*b,pad+s['height']*72+2*b)
    trim=art+(b,b,-b,-b)
    safe=trim+(72*s['safe'],72*s['safeY'],-72*s['safe'],-72*s['safeY'])
    with fitz.open(stream=data,filetype='pdf') as doc:
        if doc.is_repaired or len(doc)!=s['pages'] or len(doc)!=len(proof):
            raise TemplateError('Action required. The exported PDF is damaged or missing pages. Check the original and retry.')
        for page in doc:
            n=page.number+1
            for label,actual,target in [('page size',page.rect,fitz.Rect(0,0,art.x1+pad,art.y1+pad)),
                                        ('finished size',page.trimbox,trim),('bleed',page.bleedbox,art)]:
                if max(abs(x-y) for x,y in zip(actual,target))>.3:
                    raise TemplateError(f'Action required on page {n}. The {label} does not match the product. Check size settings.')
            if b:
                # Crop marks must not be sampled as part of the bleed.
                if pad:
                    page.set_cropbox(page.bleedbox)
                note=bleed_notice(page,s['bleed'])
                if pad:
                    page.set_cropbox(page.mediabox)
                if 'appears to reach' not in note:
                    notes.append(note)
            for item in page.get_fonts(full=True):
                ref=item[0]
                if ref not in fonts:
                    fonts[ref]=bool(ref and (item[2]=='Type3' or doc.extract_font(ref)[-1]))
                if not fonts[ref]:
                    notes.append(f'Page {n} · {item[3][:70]} is not embedded. Export again with fonts included.')
            for image in page.get_image_info():
                if (trim & fitz.Rect(image['bbox'])).get_area()<.01:continue
                ppi=image_ppi(image)
                if ppi is None:continue
                lowest=ppi if lowest is None else min(lowest,ppi)
                if ppi+1<s['dpi']:
                    notes.append(f"Page {n} · An image may print blurry ({ppi:.0f} of {s['dpi']} PPI). Use a higher-resolution image.")
            if any(not safe.contains(fitz.Rect(word[:4])) for word in page.get_text('words',clip=trim)):
                notes.append(f'Page {n} · Text is close to the cut. Move important details farther inside.')
            original=proof[page.number]
            source=original.rect if needs_bleed(original,s) else original.rect+(b,b,-b,-b)
            before,after=visible_text(original,source),visible_text(page,trim)
            if before and not after:
                raise TemplateError(f'Action required on page {n}. Text disappeared during export. Check the PDF fonts.')
            if before!=after or '\ufffd' in after:
                notes.append(f'Page {n} · Check for missing characters against the preview.')
            a,z=sample(original,source),sample(page,trim)
            if max(z)-min(z)<3:
                if max(a)-min(a)>20 and not page.get_bboxlog():
                    raise TemplateError(f'Action required on page {n}. Artwork disappeared during export.')
                notes.append(f'Page {n} · This side appears blank. Confirm it is intentional.')
            elif sum(abs(i-j)>48 for i,j in zip(a,z))>len(z)*.035:
                notes.append(f'Page {n} · The export looks different from the preview. Check positioning and contrast.')
    return dict(stage='export',pages=s['pages'],width=s['width'],height=s['height'],bleed=s['bleed'],
                dpi=s['dpi'],lowest=round(lowest) if lowest is not None else None,
                fonts=len(fonts),embedded=sum(fonts.values()),notes=list(dict.fromkeys(notes))[:30])
