"""Suggest variable text from PDF characters. Never infer removal boxes from the client."""
import re
import fitz
from . import engine

PATTERNS = [
    ('EMAIL', re.compile(r"[\w.+'-]+@[\w.-]+\.[a-z]{2,24}\b", re.I)),
    ('WEBSITE', re.compile(r'\b(?:https?://|www\.)[^\s|,;]+[\w/]|(?:\b[\w-]+\.)+(?:com|net|org|io|co|us|biz|realty)\b(?:/[^\s|,;]*)?', re.I)),
    ('PHONE', re.compile(r'(?<!\w)(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?:\s*(?:ext\.?|x)\s*\d+)?\b', re.I)),
    ('ADDRESS', re.compile(r'\b\d{1,6} (?:[\w.-]+ ){1,5}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Blvd|Boulevard|Court|Ct|Way|Parkway|Pkwy)\b\.?(?:, [^|;]+)?', re.I)),
    ('TITLE', re.compile(r'^(?:senior |licensed |associate )?(?:real estate agent|agent|realtor®?|broker|sales (?:associate|representative|manager|specialist)|account (?:manager|executive)|owner|president|director|manager|consultant|loan officer)$', re.I))
]
LABEL = re.compile(r'^(?P<label>full name|name|agent|title|position|address|company|license(?: #)?|price|date|city|state|zip|department|employee id|listing id)\s*:\s*(?P<value>[^|;]+)$', re.I)
NAME = re.compile(r"[A-ZÀ-Þ][^\W\d_]*(?:['’-][^\W\d_]+)*(?: [A-ZÀ-Þ][^\W\d_.'’-]*){1,3}")
EXCLUDE = re.compile(r'\b(?:realty|group|inc|llc|team|real|estate|homes|company|services|insurance|bank|office|contact|call|visit|sale|open|house|sold|your|our|the|design|logo|fixed|brand|address|website|email|phone|mobile|sales|properties|mortgage|solutions|marketing)\b', re.I)


JOB = re.compile(
    r'(?:(?:senior|assistant|associate|regional|district|area|executive|deputy)\s+)*'
    r'(?:(?:general|operations|marketing|sales|office|property|store|restaurant|business|'
    r'project|product|branch|service|finance|human resources|customer success|account|'
    r'business development|creative|food and beverage|event|retail|production)\s+)?'
    r'(?:manager|director|coordinator|supervisor|specialist|administrator|representative|'
    r'executive|president|vice president|partner|owner|founder|broker|consultant)'
    r'(?:\s+of\s+[\w &-]+)?|chief\s+[\w ]+\s+officer|ceo|cfo|coo|cto|cmo|vp', re.I)


def approved_face(page, span):
    name = engine.pdf_font_name(page, span['font'])
    return {'BebasNeueBold':'BebasNeue-Bold','BebasNeueBook':'BebasNeue-Book',
            'OpenSans':'OpenSans-Regular'}.get(name, name)


def scan(doc, reserved=(), *, visual=False, legacy=False, linked_v1=False, grouped=False, quick=False):
    enhanced = not (legacy or linked_v1 or grouped)
    names = set(reserved)
    keys = {}
    results = {}
    notes = []
    for page in doc:
        lines = []
        for block in page.get_text('rawdict', flags=0)['blocks']:
            for line in block.get('lines', []):
                if tuple(line['dir']) != (1, 0):
                    continue
                runs = [(c, s) for s in line['spans'] for c in s['chars']]
                text = ''.join(c['c'] for c, _ in runs)
                if text.strip():
                    lines.append((text, runs))
        if not lines:
            notes.append(f'Page {page.number+1}: no selectable horizontal text. Export with live text to detect fields.')
        contact = any(pattern.search(text) for text, _ in lines for _, pattern in PATTERNS[:3])
        for text, runs in lines:
            used = [m.span() for m in engine.PLACEHOLDER.finditer(text)]
            candidates = []
            title_label = re.fullmatch(r'\s*job\s+title\s*:\s*(.+?)\s*', text, re.I)
            if not legacy and title_label and not used:
                candidates.append(('TITLE', *title_label.span(1)))
            if not legacy and JOB.fullmatch(text.strip()):
                candidates.append(('TITLE', len(text)-len(text.lstrip()), len(text.rstrip())))
            label = LABEL.fullmatch(text.strip())
            if label and not used:
                key = label['label'].upper().replace(' #', '').replace(' ', '_')
                key = {'NAME':'FULL_NAME', 'AGENT':'FULL_NAME', 'POSITION':'TITLE'}.get(key,key)
                candidates.append((key, text.index(label['value'], label.start('value')), len(text.rstrip())))
            for key, pattern in PATTERNS:
                candidates.extend((key, *m.span()) for m in pattern.finditer(text))
            if quick and contact:
                # PDF drawing order can put the suite and locality before the street.
                # Keep individual runs so editing one never erases adjacent text.
                value = text.strip()
                if re.fullmatch(r'(?:#|Suite\s*|Ste\.?\s*)[\w-]+,?', value, re.I):
                    candidates.append(('SUITE', len(text)-len(text.lstrip()), len(text.rstrip())))
                if re.fullmatch(r"[A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?", value):
                    candidates.append(('LOCALITY', len(text)-len(text.lstrip()), len(text.rstrip())))
                for i,(kind,a,b) in enumerate(candidates):
                    if kind=='ADDRESS' and re.fullmatch(r'\s+(?:#|Suite\s*|Ste\.?\s*)[\w-]+,?',text[b:],re.I):
                        candidates[i]=(kind,a,len(text.rstrip()))
            if enhanced:
                if re.fullmatch(r'(?:(?:senior|assistant|regional)\s+)?(?:leasing|property|community|real estate|marketing|sales|operations)\s+(?:professional|agent|consultant|specialist|associate|manager|director|coordinator)', text.strip(), re.I):
                    candidates.insert(0, ('TITLE',len(text)-len(text.lstrip()),len(text.rstrip())))
                if re.fullmatch(r'@[\w.]{2,60}',text.strip()):
                    candidates.append(('SOCIAL_HANDLE',len(text)-len(text.lstrip()),len(text.rstrip())))
                for i,(kind,a,b) in enumerate(candidates):
                    if kind=='ADDRESS' and re.fullmatch(r'(?:\s+(?:#|Suite\s*|Ste\.?\s*)[\w-]+,?)?\s*[•·|–-]\s*[\w .\x27-]+,\s*[A-Za-z]{2}\s+\d{5}(?:-\d{4})?\s*',text[b:],re.I):
                        candidates[i]=(kind,a,len(text.rstrip()))
            if contact and (NAME.fullmatch(text.strip()) or (enhanced and NAME.fullmatch(text.strip().rstrip('.')))) and not EXCLUDE.search(text):
                candidates.append(('FULL_NAME', len(text)-len(text.lstrip()), len(text.rstrip())))
            for key, start, end in candidates:
                if any(start < b and end > a for a,b in used):
                    continue
                used.append((start,end))
                if quick and key=='ADDRESS' and re.fullmatch(r'\s*(?:#|Suite\s*|Ste\.?\s*)[\w-]+,\s*[\w .\x27-]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\s*',text[end:],re.I):
                    end=len(text.rstrip())
                    if re.fullmatch(r"[A-Z][A-Z .'-]+(?:CENTER|CENTRE|BUILDING|PLAZA),\s*",text[:start],re.I):
                        start=0
                part = runs[start:end]
                first, span = part[0]
                secondary = None
                mixed = any(s is not span for _,s in part)
                if enhanced and mixed and key=='FULL_NAME' and not visual:
                    styles = [approved_face(page,s) for _,s in part]
                    split = next((i for i,n in enumerate(styles) if n!=styles[0]),len(part))
                    if (all(n in engine.BUILTIN_FONTS for n in styles)
                        and all(abs(s['size']-span['size'])<.05 and s['color']==span['color']
                                and abs(c['origin'][1]-first['origin'][1])<.2 for c,s in part)
                        and (split==len(part) or (len(set(styles[split:]))==1 and
                             (part[split-1][0]['c'].isspace() or part[split][0]['c'].isspace())))):
                        mixed = False
                        secondary = styles[-1] if split<len(part) else None
                if not visual and (mixed or not 3 <= span["size"] <= 200):
                    notes.append(f'Page {page.number+1}: review mixed or unsupported {key} styling manually.')
                    continue
                value = text[start:end]
                normalized = value
                if not legacy and not linked_v1:
                    normalized = ' '.join(value.split())
                    if key in ('EMAIL', 'FULL_NAME', 'TITLE', 'ADDRESS'):
                        normalized = normalized.casefold()
                    if key == 'PHONE':
                        normalized = re.sub(r'[().\s-]', '', normalized)
                face = approved_face(page,span) if enhanced else engine.pdf_font_name(page,span['font'])
                identity = (key, normalized)
                if identity not in keys:
                    name = key
                    i = 1
                    while name in names:
                        i += 1
                        name = f'{key}_{i}'
                    names.add(name)
                    keys[identity] = name
                name = keys[identity]
                box = fitz.Rect(first['bbox'])
                for char, _ in part:
                    box.include_rect(char['bbox'])
                if box.is_empty or not page.rect.contains(box):
                    continue
                # Multiple paint passes at the same location are one physical placement.
                # Keep all source characters for the compiler's fixed-artwork audit.
                if not legacy:
                    for prior, chars in results.values():
                        if prior['page_number'] != page.number+1 or prior['variable_name'] != name:
                            continue
                        anchor = fitz.Rect(prior['x'], prior['y'], prior['x']+prior['width'], prior['y']+prior['height'])
                        if (anchor & box).get_area() < (.75 if linked_v1 else .55) * max(anchor.get_area(), box.get_area()):
                            continue
                        chars.extend(c for c,_ in part)
                        meta = prior['style_metadata']
                        if span.get('alpha',255)==0:
                            meta['hidden_pass'] = True
                        if meta['source_effect'] and span.get('alpha',255)==255:
                            prior.update(text_color=f"#{span['color']:06x}", font_family=face,
                                         font_size=span['size'], min_font_size=max(3,span['size']*.8),
                                         x=box.x0, y=box.y0, width=box.width, height=box.height)
                            meta.update(source_origin=list(first['origin']), source_effect=False,
                                        source_font=face, source_size=span['size'],
                                        font_id=face if face in engine.BUILTIN_FONTS else '')
                        bounds = fitz.Rect(meta['source_bbox']) | box
                        meta['source_bbox'] = list(bounds)
                        meta['baseline_ratio'] = (meta['source_origin'][1]-bounds.y0)/prior['font_size']
                        break
                    else:
                        prior = None
                    if prior is not None:
                        continue
                if len(results) >= 40:
                    return results, notes + ['Detection stopped at 40 placements. Review remaining artwork.']
                prefix = 'auto' if legacy else ('linked' if linked_v1 else ('group' if grouped else 'smart'))
                if quick:
                    prefix = 'quick'
                token = f'{prefix}-{page.number+1}-{len(results)+1}'
                font = face
                meta = dict(auto_id=token, source_text=value, source_bbox=list(box),
                            source_font=font, source_size=span['size'], source_origin=list(first['origin']),
                            baseline_ratio=(first['origin'][1]-box.y0)/span['size'],
                            hidden_pass=span.get('alpha',255)==0, source_effect=span.get('alpha',255)!=255, effect_approved=False,
                            font_id=font if font in engine.BUILTIN_FONTS else '', default_value='')
                if secondary:
                    meta['surname_font'] = secondary
                field = dict(variable_name=name, label=('Job Title' if name=='TITLE' and not legacy else name.replace('_',' ').title()), field_type='text',
                             data_source=engine.SOURCES.get(name,'custom'), page_number=page.number+1,
                             x=box.x0,y=box.y0,width=box.width,height=box.height,
                             font_family=font,font_weight='Regular',font_size=span['size'],
                             min_font_size=max(3,span['size']*.8),text_color=f"#{span['color']:06x}",
                             alignment='left',overflow_rule='shrink',max_lines=1,required=True,
                             user_editable=True,style_metadata=meta)
                if quick:
                    if key == 'PHONE':
                        labels = [text[:start]] + [s for s,r in lines if r and
                            abs(r[-1][0]['origin'][1]-first['origin'][1]) < 1.5 and
                            -1 <= box.x0-r[-1][0]['bbox'][2] <= span['size']*2]
                        if any(re.search(r'\b(cell|mobile|mob|m|c)\s*[:.]?\s*$',s,re.I) for s in labels):
                            field['label']='Mobile phone'
                        elif any(re.search(r'\b(office|main|work|o)\s*[:.]?\s*$',s,re.I) for s in labels):
                            field['label']='Office phone'
                    elif key=='LOCALITY':
                        field['label']='City, state and ZIP'
                results[token] = (field, [c for c,_ in part])
    return results, notes


def _native_metrics(field, cache):
    """Compute real ink extents for matching built-in TrueType faces."""
    meta = field['style_metadata']
    face = meta.get('font_id')
    if face not in engine.BUILTIN_FONTS:
        return None
    if face not in cache:
        path = engine.BUILTIN_FONTS[face]
        cache[face] = (engine.TTFont(path), fitz.Font(fontfile=str(path)))
    tt, font = cache[face]
    cmap = tt.getBestCmap()
    text = meta['source_text']
    if 'glyf' not in tt or not all(ord(c) in cmap for c in text):
        return None
    glyphs = [tt['glyf'][cmap[ord(c)]] for c in text if not c.isspace()]
    if not glyphs or not all(hasattr(g,'yMin') for g in glyphs):
        return None
    unit = field['font_size']/tt['head'].unitsPerEm
    baseline = meta['source_origin'][1]
    return (baseline-max(g.yMax for g in glyphs)*unit,
            baseline-min(g.yMin for g in glyphs)*unit,
            font.text_length(text,fontsize=field['font_size']))


def suggest(master, detected, *, quick=False):
    with engine.document(master) as doc:
        matches, notes = scan(doc, [f['variable_name'] for f in detected['fields']], quick=quick)
    room = 40 - len(detected['fields'])
    if len(matches) > room:
        notes.append('Only 40 placements fit. Review remaining artwork.')
    placements = [f for f,_ in list(matches.values())[:room]]
    if quick:
        phones = [f for f in placements if f['variable_name'].startswith('PHONE')]
        mobile = {f['variable_name'] for f in phones if f['label']=='Mobile phone'}
        if len(mobile)==1:
            for f in phones:
                if f['variable_name'] in mobile:
                    f.update(label='Mobile phone',data_source='user.phone')
                elif len({p['variable_name'] for p in phones})==2:
                    f.update(label='Office phone',data_source='custom')
    cache = {}
    metrics = {id(f):_native_metrics(f, cache) for f in placements}
    for field in placements:
        sizes = metrics[id(field)]
        if sizes:
            field['style_metadata']['native_metrics'] = True
        if sizes and field['variable_name'].startswith('PHONE') and field['width'] < sizes[2] <= field['width']*1.05:
            right = field['x']+sizes[2]
            if right <= detected['pages'][field['page_number']-1]['width'] and not any(
                other is not field and other['page_number']==field['page_number'] and
                field['x'] <= other['x'] < right and
                other['y'] < field['y']+field['height'] and field['y'] < other['y']+other['height']
                for other in placements):
                field['width'] = sizes[2]
    # Reuse strong shared right edges on contact cards.
    for f in placements:
        peers = [other for other in placements if other['page_number']==f['page_number']
                 and abs(other['x']+other['width']-f['x']-f['width'])<.65
                 and abs(other['x']-f['x'])>3]
        if peers:
            f['alignment']='right'
    # Tight leading can overlap font metrics even when visible lines are distinct.
    # Trim only new suggestions. Leave stored and manually positioned bounds alone.
    for upper in placements:
        page_width = detected['pages'][upper['page_number']-1]['width']
        if abs(upper['x']+upper['width']/2-page_width/2) < .5:
            upper['alignment'] = 'center'
        for lower in placements:
            if upper['page_number'] != lower['page_number'] or lower['y'] <= upper['y']:
                continue
            if min(upper['x']+upper['width'],lower['x']+lower['width']) <= max(upper['x'],lower['x']):
                continue
            overlap = upper['y'] + upper['height'] - lower['y']
            if 0 < overlap <= .13 * (upper['height']+upper['style_metadata'].get('leading_inset',0)):
                a, b = metrics[id(upper)], metrics[id(lower)]
                if a and b and a[1] < b[0]:
                    split = min(overlap, max(0, (a[1]+b[0])/2-lower['y']))
                    lower['y'] += split
                    lower['height'] -= split
                    lower['style_metadata']['leading_inset'] = split
                    upper['height'] -= overlap-split
                else:
                    upper['height'] -= overlap
    if quick:
        for f in placements:
            if f["alignment"] != "center" or f["variable_name"] not in ("FULL_NAME","TITLE"):
                continue
            width = detected["pages"][f["page_number"]-1]["width"]
            room = min(width*.8, f["width"]*3)
            if room > f["width"] and not any(p is not f and p["page_number"]==f["page_number"] and p["y"] < f["y"]+f["height"]-.01 and f["y"] < p["y"]+p["height"]-.01 for p in placements):
                f.update(x=f["x"]-(room-f["width"])/2,width=room)
    if quick:
        from .contact_panel import find
        with engine.document(master) as doc:
            for f in placements:
                if f['variable_name']=='FULL_NAME':
                    panel=find(doc[f['page_number']-1],f)
                    if panel:
                        f['style_metadata']['contact_panel']=panel
                        frame=fitz.Rect(panel['frame'])
                        for peer in placements:
                            if f['page_number']!=peer['page_number']:continue
                            if abs(peer['x']+peer['width']/2-(frame.x0+frame.x1)/2)<frame.width*.04:
                                peer['alignment']='center'
                            elif peer['variable_name'] in ('EMAIL','PHONE','ADDRESS') and 0<frame.x0-peer['x']-peer['width']<.4*frame.width:
                                peer['alignment']='right'
        for upper in placements:
            if not upper['variable_name'].startswith('PHONE'):continue
            for lower in placements:
                if lower['page_number']!=upper['page_number'] or not lower['variable_name'].startswith('EMAIL'):continue
                overlap=upper['y']+upper['height']-lower['y']
                if 0<overlap<upper['height']*.2 and upper['style_metadata']['source_origin'][1]<lower['y']:
                    upper['height']-=overlap
                    upper['style_metadata']['native_metrics']=True
    detected['fields'].extend(placements)
    detected['warnings'].extend(notes)


def _portrait_slot(page, text_boxes):
    """Only accept one square avatar symbol with a centered head and shoulders."""
    paths = [d for d in page.get_drawings() if d.get('fill') and d['items']]
    if len(paths) > 300:
        return
    slots = []
    for path in paths:
        r = path['rect']
        if (len(path['items']) != 1 or path['items'][0][0] != 're' or
                not .35*page.rect.height < r.height < page.rect.height or
                abs(r.width-r.height) > .06*r.height or not page.rect.contains(r) or
                any(r.intersects(b) for b in text_boxes)):
            continue
        shapes = [d for d in paths if r.contains(d['rect']) and
                  abs(d['rect'].x0+d['rect'].x1-r.x0-r.x1) < .1*r.width and
                  any(item[0]=='c' for item in d['items'])]
        for head in shapes:
            h = head['rect']
            if not (.3*r.width < h.width < .7*r.width and abs(h.width-h.height)<.08*r.width
                    and h.y0 < r.y0+.32*r.height):
                continue
            if any(d['fill']==head['fill'] and d['rect'].width > .72*r.width and
                   d['rect'].y1 > r.y1-.12*r.height and
                   h.y0+h.height*.6 < d['rect'].y0 <= h.y1+.1*r.height for d in shapes):
                slots.append(r)
                break
    if len(slots)==1:
        return slots[0]


def contact_placeholders(master, detected):
    """Fallback for an unconfigured, two-line contact design. Use editable boxes
    so existing auto IDs and their compiler replay order never change.
    """
    if detected['fields'] or len(detected['pages'])!=1:
        return
    with engine.document(master) as doc:
        page = doc[0]
        if page.rotation or page.rect.width < 2*page.rect.height:
            return
        lines = [line for block in page.get_text('dict',flags=0)['blocks']
                 for line in block.get('lines',[]) if any(s['text'].strip() for s in line['spans'])]
        if len(lines)!=2 or any(tuple(l['dir'])!=(1,0) or len(l['spans'])!=1 for l in lines):
            return
        name, phone = sorted((l['spans'][0] for l in lines),key=lambda s:s['origin'][1])
        if not (re.fullmatch(r'(?:your|agent|full)\s+name',name['text'].strip(),re.I)
                and re.fullmatch(r'(?:\(xxx\)|xxx)[ .-]*xxx[ .-]*xxxx',phone['text'].strip(),re.I)):
            return
        boxes = [fitz.Rect(s['bbox']) & page.rect for s in (name,phone)]
        if any(s.get('alpha',255)!=255 or not 3<=s['size']<=200 for s in (name,phone)):
            return
        # Font line boxes may overlap. Keep both character centers on their own side.
        if boxes[0].intersects(boxes[1]):
            split = name['origin'][1]+.075*name['size']
            if not (boxes[0].y0+boxes[0].height/2 < split < boxes[1].y0+boxes[1].height/2):
                return
            boxes[0].y1 = boxes[1].y0 = split
            # Remove extra leading above an all-cap placeholder, keeping glyph centers inside.
            if name['text'].isupper():
                boxes[0].y0 = max(boxes[0].y0,min(name['origin'][1]-.75*name['size'],
                                                  boxes[0].y0+boxes[0].height*.25))
        if any(r.is_empty for r in boxes):
            return
        def placement(key, label, r, meta, size=12, color=0):
            return dict(variable_name=key,label=label,field_type='text',page_number=1,
                        data_source=engine.SOURCES.get(key,'custom'),required=True,user_editable=True,
                        x=r.x0,y=r.y0,width=r.width,height=r.height,alignment='center',
                        font_family=meta.get('source_font') or meta['font_id'],font_weight='Regular',
                        font_size=size,min_font_size=max(3,size*.30),max_lines=1,overflow_rule='shrink',
                        text_color=f'#{color:06x}',style_metadata=dict(manual=True,contact_placeholder=True,default_value='',**meta))
        fields = []
        for key,label,span,r in zip(('FULL_NAME','PHONE'),('Full Name','Phone'),(name,phone),boxes):
            face = engine.pdf_font_name(page, span['font'])
            subset = any(re.fullmatch(r'[A-Z]{6}\+'+re.escape(face),f[3]) for f in page.get_fonts())
            meta = dict(box_kind='text',replace_text=True,white_back=False,font_id='',
                        source_font=face,source_size=span['size'],source_text=span['text'],
                        source_bbox=list(r),source_subset=subset,auto_size=True)
            fields.append(placement(key,label,r,meta,span['size'],span['color']))
        slot = _portrait_slot(page, boxes)
        if slot:
            fields.append(placement('HEADSHOT','Headshot',slot,
                          dict(box_kind='image',white_back=True,replace_text=False,font_id='OpenSans-Regular')))
        detected['fields'].extend(fields)
