"""Tenant-scoped font resolution and raster comparisons. No font bytes in browser responses."""
import hashlib
import io
import re
import statistics
from functools import lru_cache

import fitz
from fontTools.ttLib import TTFont
from . import engine, google_fonts, pdf_fonts, open_fonts


def library(db,org,op='list',**args):
    return db.request('POST','/rest/v1/rpc/ditto_fonts',json={'company':org,'op':op,'args':args}).json()


def read_library(db,org,fid):
    rows=library(db,org,'read',font=fid)
    if not rows:
        raise engine.TemplateError('This font is no longer available to this company.')
    data=engine.unb64(rows[0]['data'])
    upload_name(data)
    return data


def upload_name(data):
    name=engine.validate_font(data)
    with TTFont(io.BytesIO(data)) as font:
        if 'OS/2' in font and font['OS/2'].fsType & 4:
            raise engine.TemplateError('This font permits preview and print only. Choose an editable font.')
    return name


def resolve_file(db,org,master,fonts,fid):
    if fid in engine.BUILTIN_FONTS:
        return engine.BUILTIN_FONTS[fid].read_bytes()
    if fid.startswith(('google:', 'open:')):
        return google_fonts.download_font(fid)
    if fid.startswith('library:'):
        return read_library(db,org,fid)
    if fid.startswith('pdf:'):
        files,_,_=pdf_fonts.embedded(master)
        if fid in files:
            return files[fid]
    else:
        for font in fonts:
            if font['id']==fid:
                return db.file('brand-fonts',font['file_path'])
    raise engine.TemplateError('Choose a font from this template or company.')


def style(name):
    name=re.sub(r'^[A-Z]{6}\+','',name or '')
    token=re.sub('[^a-z0-9]','',name.lower())
    weight=next((value for key,value in [('extrabold',800),('ultrabold',800),('demibold',600),
        ('semibold',600),('extralight',200),('ultralight',200),('thin',100),('light',300),
        ('medium',500),('black',900),('heavy',900),('bold',700)] if key in token),400)
    return dict(weight=weight,italic=any(x in token for x in ('italic','oblique')))


def apply_choice(meta,library_data,fonts):
    source=meta.get('source_font','')
    key=meta.get('visual_key') or pdf_fonts.key(source)
    fid=meta.get('font_id','')
    preferred=library_data.get('choices',{}).get(key)
    allowed={f['id'] for f in fonts}|set(engine.BUILTIN_FONTS)
    if preferred and (preferred in allowed or preferred.startswith(('google:', 'open:'))):
        meta.update(font_id=preferred,font_match='approved')
    elif fid and (fid.startswith('pdf:') or any(f['id']==fid and pdf_fonts.key(f['name'])==key for f in fonts)
                  or source and pdf_fonts.key(source)==pdf_fonts.key(fid)):
        meta['font_match']='exact'
    elif not fid and source:
        try:
            match=google_fonts.match_source_font(source)
            if match:
                meta.update(font_id=match['id'],font_match='exact')
        except engine.TemplateError:
            pass


def metrics(page,bounds,spans):
    """Measure only supported horizontal lines. Leave uncertain values unset."""
    span=max(spans,key=lambda s:len(s['text']))
    size=span['size']
    lines=sorted({round(s['origin'][1],1) for s in spans})
    leading=[b-a for a,b in zip(lines,lines[1:]) if b-a>size*.55]
    result=style(span['font'])
    if leading:
        result['leading']=round(statistics.median(leading),3)
    positions=[s['bbox'] for s in spans]
    if leading and len(positions)>1:
        spreads=[max(v)-min(v) for v in zip(*[(x,(x+r)/2,r) for x,y,r,b in positions])]
        if min(spreads)<1 and max(spreads)>2:
            result['alignment']=['left','center','right'][spreads.index(min(spreads))]
    elif abs(bounds.x0-(page.rect.width-bounds.x1))<1:
        result['alignment']='center'
    try:
        raw=page.get_text('rawdict',flags=0,clip=bounds+(-.5,-.5,.5,.5))
        chars=next(s['chars'] for b in raw['blocks'] for line in b['lines'] for s in line['spans']
                   if s['font']==span['font'] and len(s['chars'])>=4)
        gaps=[b['origin'][0]-a['bbox'][2] for a,b in zip(chars,chars[1:]) if a['c']!=' ']
        if len(gaps)>=3 and abs(statistics.median(gaps))<size*.3:
            result['tracking']=round(statistics.median(gaps),3)
    except (StopIteration,ValueError,KeyError):
        pass
    return result


def mask(pix):
    data=pix.samples
    lo,hi=min(data),max(data)
    if hi-lo<32:
        return None
    threshold=(lo+hi)/2
    dark=sum(data)>threshold*len(data)
    w=pix.width
    pts=[i for i,b in enumerate(data) if (b<threshold)==dark]
    if not pts:return None
    xs=[i%w for i in pts]
    x0,x1=min(xs),max(xs)
    y0,y1=pts[0]//w,pts[-1]//w
    width,height=x1-x0+1,y1-y0+1
    if height<3 or width<4:return None
    bits={min(95,int(96*(x-x0)/width))+96*min(19,int(20*(i//w-y0)/height)) for x,i in zip(xs,pts)}
    return bits,width/height


def specimen(data,text):
    font=fitz.Font(fontbuffer=data)
    if not text or any(not font.has_glyph(ord(c),fallback=False) for c in text):return None
    size=min(40,720/max(1,font.text_length(text,fontsize=1)))
    with fitz.open() as doc:
        page=doc.new_page(width=font.text_length(text,fontsize=size)+16,height=74)
        page.insert_font(fontname='Face',fontbuffer=data)
        page.insert_text((8,50),text,fontsize=size,fontname='Face')
        return page.get_pixmap(colorspace=fitz.csGRAY)


@lru_cache(maxsize=256)
def indexed(name,text):
    pix=specimen(engine.BUILTIN_FONTS[name].read_bytes(),text)
    return mask(pix) if pix else None


def compare(page,rect,text,extra=None,source=None):
    text=' '.join(text.split())[:60]
    if len(text)<2 or rect.is_empty:return [],None
    scale=min(720/rect.width,96/rect.height,16)
    pix=page.get_pixmap(clip=rect,matrix=fitz.Matrix(scale,scale),colorspace=fitz.csGRAY)
    actual=mask(pix)
    if not actual:return [],None
    key='scan-'+hashlib.sha256(pix.samples).hexdigest()
    ink,ratio=actual
    ranks=[]
    extra=extra or {}
    target=style(source) if source else None
    extra = {**extra, **open_fonts.candidates(source, target or {})}
    for name in [*engine.BUILTIN_FONTS,*extra]:
        try:
            if name in extra:
                sample=specimen(extra[name],text)
                candidate=mask(sample) if sample else None
            else:
                candidate=indexed(name,text)
            if not candidate:continue
            bits,aspect=candidate
            score=len(ink&bits)/len(ink|bits)*min(aspect/ratio,ratio/aspect)**.35
            if target and name in engine.BUILTIN_FONTS:
                traits=style(name)
                if traits['italic']!=target['italic']:
                    score*=.65
                score*=max(.7,1-abs(traits['weight']-target['weight'])/1600)
            ranks.append(dict(id=name,similarity=round(100*score,1)))
        except Exception:
            continue
    ranks.sort(key=lambda item:-item['similarity'])
    return ranks[:3],key


def match_region(master,index,coords,result,fonts,saved):
    if result.get('kind')!='text':return result
    meta=dict(source_font=result.get('font',''),font_id='')
    if meta['source_font']:
        field=dict(page_number=index+1,style_metadata=meta)
        pdf_fonts.assign(master,[field],fonts,True)
        apply_choice(meta,saved,fonts)
        result['source_key']=pdf_fonts.key(meta['source_font'])
        if meta['font_id']:
            result.update(font_id=meta['font_id'],font_match=meta.get('font_match','exact'))
            return result
    extra,faces,_=pdf_fonts.embedded(master)
    # Avoid displaying the same style twice when a PDF includes an installed face.
    installed={pdf_fonts.key(n) for n in engine.BUILTIN_FONTS}
    extra={f['id']:extra[f['id']] for f in faces[:12] if pdf_fonts.key(f['name']) not in installed}
    with engine.document(master) as doc:
        bounds=fitz.Rect(result.get('box') or coords)
        ranked,key=compare(doc[index],bounds,result['text'],extra,meta['source_font'])
        if meta['source_font'] and ranked:
            try:
                result['fontGuide']=comparison(doc[index],bounds,result['text'],meta['source_font'],ranked)
            except Exception:
                pass
    if not meta['source_font'] and key:
        meta['visual_key']=key
        result['source_key']=key
        apply_choice(meta,saved,fonts)
    result.update(font_id=meta.get('font_id',''),font_match=meta.get('font_match','close' if ranked else 'review'),suggestions=ranked)
    return result


def on_art(master,field,data,text):
    # Isolated proof crop only. The original and compiled bundle are never written.
    with engine.document(master) as doc:
        pages=[dict(width=p.rect.width,height=p.rect.height) for p in doc]
        engine.validate_fields([field],pages)
        meta=field['style_metadata']
        field={**field,'style_metadata':dict(manual=True,box_kind='text',font_id='Sample',
            baseline_ratio=1.,replace_text=True,fill_box=meta.get('fill_box') is True,white_back=bool(meta.get('white_back')))}
        page=doc[field['page_number']-1]
        area=fitz.Rect(field['x'],field['y'],field['x']+field['width'],field['y']+field['height'])
        clip=(area+(-6,-5,6,5)) & page.rect
        scale=min(12,900/clip.width,300/clip.height)
        original=page.get_pixmap(clip=clip,matrix=fitz.Matrix(scale,scale))
        engine.clear_box_text(doc,[field])
        pdf,_=engine.render(dict(schema=1,master=engine.b64(doc.tobytes()),fields=[field],
            fonts={'Sample':engine.b64(data)}),{field['variable_name']:text},'proof')
    with engine.document(pdf) as proof:
        image=proof[field['page_number']-1].get_pixmap(clip=clip,matrix=fitz.Matrix(scale,scale))
        return dict(art=engine.b64(image.tobytes('png')),original=engine.b64(original.tobytes('png')))


def enrich(master,fields):
    with engine.document(master) as doc:
        for field in fields:
            meta=field['style_metadata']
            if not meta.get('source_font') or not meta.get('source_bbox'):continue
            page=doc[field['page_number']-1]
            bounds=fitz.Rect(meta['source_bbox'])
            spans=[s for b in page.get_text('dict',flags=0,clip=bounds)['blocks']
                   for line in b['lines'] for s in line['spans'] if s['text'].strip()]
            if spans:
                meta['metrics']=metrics(page,bounds,spans)
            if not meta.get('font_id') and meta.get('source_text'):
                ranked,_=compare(page,bounds,meta['source_text'],source=meta['source_font'])
                if ranked:
                    meta.update(suggestions=ranked,font_match='close')


def comparison(page, bounds, text, source, ranks=None):
    """Small raster samples only. Keep artwork and font binaries out of saved rules."""
    text = ' '.join(text.split())[:60]
    bounds = bounds & page.rect
    if not text or bounds.is_empty:
        return None
    if not ranks:
        ranks, _ = compare(page, bounds, text, source=source)
    if not ranks:
        return None
    scale = min(480/bounds.width, 96/bounds.height, 12)
    original = page.get_pixmap(clip=bounds, matrix=fitz.Matrix(scale, scale), colorspace=fitz.csGRAY)
    options = []
    for rank in ranks[:3]:
        fid = rank['id']
        if fid in engine.BUILTIN_FONTS:
            data = engine.BUILTIN_FONTS[fid].read_bytes()
        elif fid.startswith('open:'):
            try:
                data = google_fonts.download_font(fid)
            except engine.TemplateError:
                continue
        else:
            continue
        candidate = specimen(data, text)
        if candidate:
            options.append(dict(id=fid, image=engine.b64(candidate.tobytes('png'))))
    if options:
        return dict(source=source, original=engine.b64(original.tobytes('png')), options=options)


def font_guides(master, fields, originals, catalog_available):
    """Group by original face. Do not change tested fields or previously chosen fonts."""
    groups = {}
    for field in fields:
        meta = field['style_metadata']
        source = meta.get('source_font')
        if not source or meta.get('box_kind') in ('image','graphic') or meta.get('font_match') in ('approved','exact'):
            continue
        groups.setdefault(source, []).append(field)
    if not groups:
        return []
    guides = []
    with engine.document(master) as doc:
        spans = {}
        sampled = 0
        for source, group in groups.items():
            exact = originals.get(source)
            if not exact and catalog_available:
                match = google_fonts.match_source_font(source)
                if match:
                    exact = match['id']
            if exact:
                if any(f['style_metadata'].get('font_id') != exact for f in group):
                    guides.append(dict(source=source, exact=exact))
                continue
            # Bound inspection work for long documents. All other fields retain manual review.
            if sampled >= 8:
                continue
            sampled += 1
            for f in group:
                page = doc[f['page_number']-1]
                m = f['style_metadata']
                box = fitz.Rect(f['x'],f['y'],f['x']+f['width'],f['y']+f['height'])
                if page.number not in spans:
                    names = {}
                    spans[page.number] = []
                    for block in page.get_text('dict',flags=0)['blocks']:
                        for line in block.get('lines',[]):
                            for span in line['spans']:
                                if not span['text'].strip():
                                    continue
                                face = span['font']
                                if face not in names:
                                    names[face] = pdf_fonts.face_key(engine.pdf_font_name(page,face))
                                spans[page.number].append((names[face], span))
                # Manual rider boxes can be slightly smaller than the PDF font metrics.
                key = pdf_fonts.face_key(source)
                matches = [s for face, s in spans[page.number] if face==key
                           and box.contains((fitz.Rect(s['bbox']).tl+fitz.Rect(s['bbox']).br)*.5)]
                if matches:
                    span = max(matches,key=lambda s:len(s['text']))
                    box = fitz.Rect(span['bbox'])
                    text = span['text']
                elif m.get('source_text') and m.get('source_bbox'):
                    box,text = fitz.Rect(m['source_bbox']),m['source_text']
                else:
                    continue
                known = None
                if m.get('source_text')==text and not m.get('font_id'):
                    ranks = m.get('suggestions') or []
                    if any(r.get('id','').startswith('open:') for r in ranks):
                        known = ranks
                guide = comparison(page,box,text,source,known)
                if guide:
                    guides.append(guide)
                    break
    return guides
