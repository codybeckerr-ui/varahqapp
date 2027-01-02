"""Opt-in, in-memory compiler. No database, storage, or publication operations."""
from collections import Counter
from copy import deepcopy
import hashlib
import json
import math

import fitz

from . import engine
from .engine import TemplateError
from .production import preflight, settings


def _area(field):
    x, y = field['x'], field['y']
    return fitz.Rect(x, y, x + field['width'], y + field['height'])


def _chars(page):
    for block in page.get_text('rawdict', flags=0)['blocks']:
        for line in block.get('lines', []):
            yield line, [(c, span) for span in line['spans'] for c in span['chars']]


def _key(char):
    return (char['c'], *(round(n, 2) for n in char['origin']))


def _read_page(page):
    """Use character ranges instead of searching the whole span for each match."""
    found, fixed = [], Counter()
    for line, runs in _chars(page):
        text = ''.join(c['c'] for c, _ in runs)
        used = set()
        for match in engine.PLACEHOLDER.finditer(text):
            if not match.group(0).endswith("}}"):
                raise TemplateError(f"Page {page.number+1}: incomplete placeholder braces.")
            if tuple(line['dir']) != (1, 0):
                raise TemplateError('Page %d: rotated variables require horizontal text.' % (page.number + 1))
            part = runs[match.start():match.end()]
            first, span = part[0]
            rect = fitz.Rect(first['bbox'])
            for char, style in part:
                rect.include_rect(char['bbox'])
                if any(span.get(k) != style.get(k) for k in ('font', 'size', 'color', 'alpha')):
                    raise TemplateError(f'Page {page.number+1}: use one text style for {match.group(0)}.')
            name = match.group(1).strip().upper().replace(' ', '_')
            found.append(dict(name=name, page=page.number+1, box=rect,
                              id=f'p{page.number+1}-{len(found)+1}-{name}',
                              ratio=(first['origin'][1]-rect.y0)/span['size'],
                              effect=span.get('alpha', 255) != 255))
            used.update(range(*match.span()))
            if len(found) > 40:
                raise TemplateError('Use at most 40 variable areas.')
        remaining = ''.join(' ' if i in used else c for i, c in enumerate(text))
        if '{{' in remaining or '}}' in remaining:
            raise TemplateError(f'Page {page.number+1}: check unresolved placeholder braces.')
        fixed.update(_key(c) for i, (c, _) in enumerate(runs) if i not in used and not c['c'].isspace())
    return found, fixed


def _match(fields, sources):
    """Bind saved rules to authoritative occurrences, even after reordering or moving."""
    by_id = {}
    manual = []
    for field in fields:
        meta = field['style_metadata']
        page, name = field['page_number'], field['variable_name']
        if meta.get('manual'):
            meta['baseline_ratio'] = 1.0
            meta['occurrence_id'] = f'p{page}-manual-{len(manual)+1}-{name}'
            manual.append(field)
            continue
        if meta.get('auto_id'):
            source = next((s for s in sources if s['id']==meta['auto_id']), None)
            if not source or source['id'] in by_id or source['page']!=page or source['name']!=name:
                raise TemplateError('Detected text changed. Scan the PDF again.')
            by_id[source['id']] = field
            continue
        options = [s for s in sources if s['name']==name and s['page']==page]
        hint = meta.get('source_bbox')
        if len(options)>1 and hint is not None:
            if not isinstance(hint,list) or len(hint)!=4 or not all(type(v) in (float,int) and math.isfinite(v) for v in hint):
                raise TemplateError('Invalid source coordinates.')
            options = [s for s in options if max(abs(a-b) for a,b in zip(s['box'],hint)) < .25]
        if len(options)!=1 or options[0]['id'] in by_id:
            raise TemplateError(f'Page {page}: cannot uniquely match {name}. Check the original placeholders.')
        by_id[options[0]['id']] = field
    result, notices = [], []
    for source in sources:
        name, page, box = source['name'], source['page'], source['box']
        field = by_id.get(source['id'])
        if field is None:
            # V1 sometimes retained only the first occurrence on a line.
            peers = [f for f in by_id.values() if f['variable_name']==name and f['page_number']==page]
            if len(peers)!=1:
                raise TemplateError(f'Page {page}: configure the missing occurrence of {name}.')
            field = deepcopy(peers[0])
            field.update(x=box.x0, y=box.y0, width=box.width, height=box.height)
            notices.append(f'Page {page}: recovered another {name} using the same value and font. Check its fit.')
        meta = field['style_metadata']
        if source['effect'] and not meta.get('effect_approved'):
            raise TemplateError(f'{name}: confirm the replacement text color.')
        ratio = source['ratio']
        if meta.get('auto_id') and 'leading_inset' in meta:
            inset = meta['leading_inset']
            if type(inset) not in (int,float) or not 0 <= inset <= field['font_size']*.5:
                raise TemplateError('Check the detected line spacing.')
            ratio -= inset/field['font_size']
        meta.update(source_bbox=list(box), baseline_ratio=ratio, occurrence_id=source['id'])
        result.append(field)
    return result + manual, notices


def _check_fields(fields):
    rules = {}
    for field in fields:
        name = field['variable_name']
        rule = (field['data_source'],field['user_editable'],field['required'],
                field['style_metadata'].get('default_value',''))
        if rules.setdefault(name,rule)!=rule:
            raise TemplateError(f'{name}: repeated fields must share source, permissions, required status and default.')
    from .overlap import pairs
    # Validate layer permissions now. Text ink depends on the eventual values.
    list(pairs(fields))


def _pixels(page, masks):
    # Bound memory on banners. Ignore only server-located text during cleanup.
    scale = min(2, 1800 / max(page.rect.width, page.rect.height))
    matrix = fitz.Matrix(scale,scale)
    pix = page.get_pixmap(matrix=matrix,alpha=False)
    for rect in masks:
        pix.clear_with(255, (rect * matrix).irect + (-1,-1,1,1))
    return pix.digest


def _clipped_ink(samples,field):
    # Mode 7 text paints through a clipping path rather than a solid fill.
    a,b=[pix.samples for pix in samples]
    ink=Counter(a[i:i+3] for i in range(0,len(a),3)
                if max(abs(a[i+k]-b[i+k]) for k in range(3))>32)
    if not ink or sum(ink.values())<10:
        raise TemplateError(f"{field['label']}: check the original text effect before replacing it.")
    if not field['style_metadata'].get('effect_approved'):
        field['text_color']='#'+ink.most_common(1)[0][0].hex()
    field['style_metadata']['native_metrics']=True



def _audit(original, cleaned, masks, fixed, fields):
    n=original.number+1
    remaining=Counter(_key(c) for _,runs in _chars(cleaned) for c,_ in runs if not c['c'].isspace())
    if remaining!=fixed:
        raise TemplateError(f'Page {n}: cleanup changed fixed text or left placeholder characters.')
    clipped=[f for f in fields if f['page_number']==n and f['style_metadata'].get('clip_ink')]
    recovered=[]
    if clipped:
        matrix=fitz.Matrix(min(2,1800/max(original.rect.width,original.rect.height)),min(2,1800/max(original.rect.width,original.rect.height)))
        pixmaps=[p.get_pixmap(matrix=matrix,alpha=False) for p in (original,cleaned)]
        for f in clipped:
            clip=(fitz.Rect(f['style_metadata']['source_bbox'])*matrix).irect
            regions=[]
            for pix in pixmaps:
                region=fitz.Pixmap(fitz.csRGB,clip,False)
                region.copy(pix,clip)
                regions.append(region)
            _clipped_ink(regions,f)
        for pix in pixmaps:
            for rect in masks:
                pix.clear_with(255,(rect*matrix).irect+(-1,-1,1,1))
        if any(abs(a-b)>3 for a,b in zip(*(pix.samples for pix in pixmaps))):
            raise TemplateError(f'Page {n}: artwork changed outside the placeholders.')
    elif _pixels(original,masks)!=_pixels(cleaned,masks):
        from .text_fit import recover_edges
        recovered=recover_edges(original,cleaned,masks,fields)
        if not recovered or _pixels(original,masks)!=_pixels(cleaned,masks):
            raise TemplateError(f'Page {n}: artwork changed outside the placeholders.')
        _check_fields(fields)
    from .overlap import enabled, fixed_ink
    disputed=[]
    words=cleaned.get_text('words')
    images=cleaned.get_image_info()
    notices=[f'{label}: adjusted the edges to fit the original lettering.' for label in recovered]
    for field in fields:
        if field['page_number']!=n:
            continue
        area=_area(field)
        # A detected line can share empty font padding with a fixed label.
        # Check that edge like a resized field, without enabling layering or
        # changing the rules for overlapping editable fields.
        meta=field['style_metadata']
        detected_text=(meta.get('auto_id') and not meta.get('manual')
                       and not meta.get('white_back')
                       and meta.get('box_kind','text')=='text')
        for word in words:
            hit=area & fitz.Rect(word[:4])
            if enabled(field) and hit.width>.25 and hit.height>.25:
                if hit.height>.35*(word[3]-word[1]) and hit.width>.35*(word[2]-word[0]):
                    raise TemplateError(f"Page {n}: {field['label']} overlaps fixed text. Move the box clear of the lettering.")
                disputed.append((field,hit))
                continue
            # Adjacent lines can share font padding even when the ink is separate.
            if (field['style_metadata'].get('box_kind')=='text' and
                    field['style_metadata'].get('replace_text') and
                    hit.height < .4*(word[3]-word[1])):
                continue
            if hit.width>.25 and hit.height>.25:
                if (field["style_metadata"].get("clip_ink") and word[3]<=area.y0+.25*(word[3]-word[1])
                        and hit.height<.22*area.height):
                    # A descender box on the preceding line may extend into blank leading.
                    field["style_metadata"]["leading_guard"]=hit.height
                    continue
                if detected_text and (hit.height<=.35*(word[3]-word[1]) or hit.width<=.35*(word[2]-word[0])):
                    disputed.append((field,hit))
                    continue
                raise TemplateError(f"Page {n}: {field['label']} overlaps fixed text. Check the field bounds.")
        if any(area.intersects(fitz.Rect(img['bbox'])) for img in images):
            notices.append(f"Page {n}: check {field['label']} over an image or background.")
    for (field,_),occupied in zip(disputed,fixed_ink(cleaned,[r for _,r in disputed])):
        if occupied:
            raise TemplateError(f"Page {n}: {field['label']} covers fixed lettering. Move or resize the box.")
    return notices


def _remove_shadows(doc, scans, notices):
    """Only target unique, faint black masks tightly aligned to duplicated PDF text."""
    if not any(s.get('shadow') for items,_ in scans for s in items):
        return
    images = [page.get_image_info(xrefs=True) for page in doc]
    counts = Counter(im['xref'] for group in images for im in group)
    for page in doc:
        for im in images[page.number]:
            ref = im['xref']
            if not ref or counts[ref]!=1 or im['width']*im['height']>1500000:
                continue
            box = fitz.Rect(im['bbox'])
            for source in scans[page.number][0]:
                area = source['box']
                if not source.get('shadow') or max(abs(a-b) for a,b in zip(area,box))>4:
                    continue
                if (area & box).get_area() < .6*max(area.get_area(),box.get_area()):
                    continue
                kind, mask = doc.xref_get_key(ref,'SMask')
                if kind!='xref' or doc.xref_get_key(ref,'ColorSpace')[1]!='/DeviceRGB':
                    continue
                alpha = doc.xref_stream(int(mask.split()[0]))
                if len(alpha)!=im['width']*im['height'] or not 0<max(alpha)<=40:
                    continue
                if any(doc.xref_stream(ref)):
                    continue
                page.delete_image(ref)
                source['mask'] = area | box
                notices.append(f"Page {page.number+1}: removed a faint shadow behind {source['name']}. Check the proof.")
                break


def _recover_legacy_fit(field, data):
    """Repair impossible pre-Fill Box defaults on the compilation copy only."""
    meta = field['style_metadata']
    if ('fill_box' in meta or meta.get('size_override') or meta.get('native_metrics')
            or field['overflow_rule'] != 'shrink' or field['max_lines'] != 1
            or meta.get('box_kind','text') != 'text'
            or not (meta.get('auto_id') or meta.get('auto_size'))
            or not isinstance(meta.get('source_size'), (int,float))
            or abs(field['font_size'] - meta['source_size']) > .01):
        return False
    # Legacy layout reserves a whole font descender below the source baseline.
    # If even the minimum fails, no string can pass that test, regardless of width.
    descent = max(0, -fitz.Font(fontbuffer=data).descender)
    if field['min_font_size'] * (meta['baseline_ratio'] + descent) <= field['height'] + .15:
        return False
    meta['fill_box'] = True
    return True


def compile_template(master, fields, font_data, production=None, *, preview_only=False):
    """Build a schema-2 preview bundle from copies of the current rules."""
    fields=deepcopy(fields)
    with engine.document(master) as original, engine.document(master) as work:
        pages=[dict(width=p.rect.width,height=p.rect.height) for p in original]
        engine.validate_fields(fields,pages)
        scans=[_read_page(p) for p in original]
        for f in fields:
            f['style_metadata'].pop('clip_ink',None)
        selected = {f['style_metadata'].get('auto_id') for f in fields} - {None}
        if selected:
            from .auto_fields import scan
            matches, _ = scan(original, [f['variable_name'] for f in engine.detect(master)['fields']],
                              quick=all(str(token).startswith('quick-') for token in selected),
                              legacy=all(str(token).startswith('auto-') for token in selected),
                              linked_v1=all(str(token).startswith('linked-') for token in selected),
                              grouped=all(str(token).startswith('group-') for token in selected))
            for token in sorted(selected):
                if token not in matches:
                    raise TemplateError('Unknown detected area. Scan the PDF again.')
                field, chars = matches[token]
                meta = field['style_metadata']
                page = field['page_number']
                items, fixed = scans[page-1]
                if meta.get('hidden_pass') and meta['source_effect'] and token.startswith('quick-') and b'7 Tr' in original[page-1].read_contents():
                    target=next(f for f in fields if f['style_metadata'].get('auto_id')==token)
                    target['style_metadata']['clip_ink']=True
                    meta['source_effect']=False
                items.append(dict(name=field['variable_name'], page=page, id=token,
                                  box=fitz.Rect(meta['source_bbox']), ratio=meta['baseline_ratio'],
                                  shadow=meta.get('hidden_pass') and not meta['source_effect'], effect=meta['source_effect']))
                fixed.subtract(_key(c) for c in chars if not c['c'].isspace())
        sources=[s for items,_ in scans for s in items]
        if len(sources)>40:
            raise TemplateError('Use at most 40 variable areas.')
        fields,notices=_match(fields,sources)
        from .text_fit import adjust
        for i in adjust(original,fields):
            notices.append(f"{fields[i]['label']}: fitted to the original PDF lettering.")
        engine.validate_fields(fields,pages)
        from .contact_panel import find
        for field in fields:
            meta=field['style_metadata']
            meta.pop('caption_box',None)
            meta.pop('verified_frame',None)
            if isinstance(meta.get('contact_panel'),dict) and field['variable_name']=='FULL_NAME' and meta.get('auto_id'):
                detected=matches[meta['auto_id']][0]
                panel=find(original[field['page_number']-1],detected)
                if panel:meta['verified_frame']=panel['frame']
                if meta["contact_panel"].get("caption") and not (panel and panel.get("caption")):
                    raise TemplateError("Could not verify the linked first name. Retry the preview.")
                if panel and panel.get('caption'):
                    meta['caption_box']=panel['caption']
                    notices.append('Check the linked first name above the portrait. Its lettering is approximated.')
        for photo in fields:
            pm=photo['style_metadata']
            pm.pop('verified_panel',None)
            if pm.get('panel_owner') and pm.get('box_kind')=='image':
                owner=next((f for f in fields if f['style_metadata'].get('auto_id')==pm['panel_owner'] and f['variable_name']=='FULL_NAME' and f['page_number']==photo['page_number']),None)
                if owner is None:raise TemplateError('Keep the name enabled when replacing this portrait.')
                frame=owner['style_metadata'].get('verified_frame')
                if not frame or max(abs(a-b) for a,b in zip(frame,_area(photo)))>.1:
                    raise TemplateError('Check the detected headshot frame or choose a manual box.')
                pm['verified_panel']=pm['panel_owner']
        _check_fields(fields)
        if any(f['style_metadata'].get('layer_with') for f in fields):
            notices.append('Check that text and logos are easy to see against the selected photo.')
        spec=settings(production)
        notices.extend(preflight(master,spec,fields))
        fonts={}
        for field in fields:
            fid=field['style_metadata'].get('font_id')
            if not isinstance(fid,str) or not font_data.get(fid):
                raise TemplateError(f"{field['label']}: choose a full font before checking.")
            if fid not in fonts:
                engine.validate_font(font_data[fid])
                fonts[fid]=engine.b64(font_data[fid])
            if _recover_legacy_fit(field, font_data[fid]):
                notices.append(f"{field['label']}: fitted the lettering to the box while keeping the minimum size.")
            secondary = field['style_metadata'].get('surname_font')
            if secondary:
                if secondary not in engine.BUILTIN_FONTS or not field['variable_name'].startswith('FULL_NAME'):
                    raise TemplateError('Choose an approved secondary name font.')
                fonts[secondary]=engine.b64(engine.BUILTIN_FONTS[secondary].read_bytes())
        _remove_shadows(work, scans, notices)
        for page in work:
            items,_=scans[page.number]
            if not items:
                continue
            for source in items:
                box=source['box']
                dx,dy=min(.1,box.width/8),box.height*.35
                page.add_redact_annot(box+(dx,dy,-dx,-dy),fill=False,cross_out=False)
            page.apply_redactions(images=0,graphics=0,text=0)
        engine.clear_box_text(work,fields)
        clean=work.tobytes(deflate=True,garbage=4)
        with engine.document(clean) as check:
            for i,(items,fixed) in enumerate(scans):
                masks=[s.get('mask',s['box']) for s in items]
                areas=[_area(f) for f in fields if f['page_number']==i+1 and
                       f['style_metadata'].get('manual') and f['style_metadata'].get('box_kind')=='text'
                       and f['style_metadata'].get('replace_text')]
                if areas:
                    for _,runs in _chars(original[i]):
                        for c,_ in runs:
                            r=fitz.Rect(c['bbox'])
                            if not c['c'].isspace() and any(a.contains((r.tl+r.br)*.5) for a in areas):
                                fixed[_key(c)]-=1
                    masks.extend(areas)
                notices.extend(_audit(original[i],check[i],masks,fixed,fields))
    bundle=dict(schema=2,master_sha256=hashlib.sha256(master).hexdigest(),master=engine.b64(clean),
                fields=fields,fonts=fonts,pages=pages,production=spec)
    if len(json.dumps(bundle))>engine.STORAGE_LIMIT:
        if not preview_only:
            raise TemplateError('The compiled template exceeds the 25 MB bundle limit.')
        notices.append('Preview only. This template exceeds the 25 MB publishing limit.')
    return bundle,notices


def render(bundle,values,output='proof'):
    if bundle.get('schema')!=2:
        raise TemplateError('Expected a V2 preview bundle.')
    # Keep the proven layout and export primitives shared. V1 never receives a V2 bundle.
    return engine.render({**bundle,'schema':1},values,output)


def check(master, fields, fonts, production, values, profile, page=0):
    bundle, warnings = compile_template(master, fields, fonts, production, preview_only=True)
    if type(page) is not int or not 0 <= page < len(bundle['pages']):
        raise TemplateError('Choose a valid preview page.')
    resolved = engine.resolve_values(bundle['fields'], values, profile, admin_test=True)
    proof, fitted = render(bundle, resolved)
    with engine.document(engine.unb64(bundle['master'])) as clean, engine.document(proof) as filled:
        for i in range(len(clean)):
            areas = [_area(f) for f in bundle['fields'] if f['page_number']==i+1]
            areas.extend(fitz.Rect(f['style_metadata']['caption_box']) for f in bundle['fields'] if f['page_number']==i+1 and f['style_metadata'].get('caption_box'))
            if _pixels(clean[i],areas) != _pixels(filled[i],areas):
                raise TemplateError(f'Page {i+1}: personalized artwork extends outside its field bounds.')
    if bundle['production']:
        output, _ = render(bundle, resolved, bundle['production']['format'])
        if len(output)>engine.STORAGE_LIMIT:
            warnings.append('Preview only. The export exceeds the 25 MB delivery limit.')
        if bundle['production']['format']=='pdf':
            proof=output
    return dict(compiler=2, pages=len(bundle['pages']), page=page+1,
                fields=len(resolved), occurrences=len(fitted), warnings=warnings,
                preview=engine.preview(proof,page), fit=fitted)
