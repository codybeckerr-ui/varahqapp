"""Conservative adjustments for manually marked, selectable PDF text."""
import fitz


def _area(f):
    return fitz.Rect(f['x'], f['y'], f['x']+f['width'], f['y']+f['height'])


def _page_text(page):
    lines = []
    for block in page.get_text('rawdict', flags=0)['blocks']:
        for line in block.get('lines', []):
            chars = []
            for span in line['spans']:
                for c in span['chars']:
                    if c['c'].isspace():
                        continue
                    r = fitz.Rect(c['bbox'])
                    chars.append(((r.tl+r.br)*.5, r, c['origin'][1], span['size']))
            if chars:
                lines.append((line['dir'], chars))
    ink = [fitz.Rect(r) for kind,r in page.get_bboxlog() if kind in ('fill-text','stroke-text')]
    return lines, ink


def measure(page, box, data=None):
    """Only grow around an unambiguous horizontal run. Never select another letter."""
    lines, ink = data if data is not None else _page_text(page)
    selected = [(d, [c for c in chars if box.contains(c[0])]) for d, chars in lines]
    selected = [(d, chars) for d, chars in selected if chars]
    if not selected or any(tuple(d)!=(1,0) for d,_ in selected):
        return
    chars = [c for _,line in selected for c in line]
    _, _, base, size = chars[0]
    if not 3 <= size <= 200 or any(abs(c[2]-base)>.25 or abs(c[3]-size)>.1 for c in chars):
        return
    # PDF font metrics include blank leading. Use the actual painted extent instead.
    run = fitz.Rect(chars[0][1])
    for c in chars[1:]:
        run |= c[1]
    limit = min(24, max(2, size*.15))
    around = box + (-limit,-limit,limit,limit)
    # Some design programs paint each word or glyph separately.
    painted = [r for r in ink if around.contains(r) and r.intersects(run)
               and r.intersects(box) and r.y1 >= base-.35*size and r.y0 <= base]
    if not painted:
        return
    r = fitz.Rect(painted[0])
    for part in painted[1:]:
        r |= part
    if r.height < .2*size or r.width < .55*run.width:
        return
    expanded = (box | (r+(-.5,-.5,.5,.5))) & page.rect
    if not around.contains(expanded) or not expanded.contains(r):
        return
    if any(expanded.contains(c[0]) and not box.contains(c[0]) for _,line in lines for c in line):
        return
    return expanded, size, base


def adjust(doc, fields):
    changes = []
    pages = {}
    for i, f in enumerate(fields):
        m = f['style_metadata']
        if not (m.get('manual') and m.get('box_kind')=='text' and m.get('replace_text')
                and not m.get('white_back') and m.get('auto_fit') is not False):
            continue
        n = f['page_number']
        page = doc[n-1]
        if n not in pages:
            pages[n] = _page_text(page)
        old = _area(f)
        found = measure(page, old, pages[n])
        if not found:
            continue
        rect, size, baseline = found
        if any((rect & _area(g)).get_area() > (old & _area(g)).get_area()+.001
               for g in fields if g is not f and g['page_number']==n):
            continue
        clipped = (isinstance(m.get('source_size'), (int,float)) and abs(m['source_size']-size)<.01
                   and abs(f['font_size']-f['height'])<.01
                   and f['font_size']<size and not m.get('size_override'))
        before = f['font_size']
        auto_size = (m.get('auto_size') is True or clipped) and not m.get('size_override')
        if auto_size and f['min_font_size']<=size and f['overflow_rule']=='shrink':
            f['font_size']=size
            m.update(auto_size=True, source_size=size)
            ratio = (baseline-rect.y0)/size
            if .35 <= ratio <= 1.4:
                m['baseline_ratio']=ratio
                m['native_metrics']=True
        if rect!=old or clipped or f['font_size']!=before:
            f.update(x=rect.x0,y=rect.y0,width=rect.width,height=rect.height)
            changes.append(i)
    return changes



def recover_edges(original, cleaned, masks, fields):
    """Handle PDFs where a single paint command spans multiple fields.

    Only recover pixels beside characters already removed by the text-only pass.
    Keep the normal full-page comparison and collision checks after recovery.
    """
    if not any(f['page_number']==original.number+1 and f['style_metadata'].get('replace_text') for f in fields):
        return []
    scale=min(2,1800/max(original.rect.width,original.rect.height))
    matrix=fitz.Matrix(scale,scale)
    images=[p.get_pixmap(matrix=matrix,alpha=False) for p in (original,cleaned)]
    for image in images:
        for area in masks:
            image.clear_with(255,(area*matrix).irect+(-1,-1,1,1))
    a,b=[image.samples_mv for image in images]
    stride=images[0].stride
    changes=[]
    lines,_=_page_text(original)
    for f in fields:
        m=f['style_metadata']
        if (f['page_number']!=original.number+1 or m.get('box_kind')!='text'
                or not m.get('manual') or not m.get('replace_text')
                or m.get('white_back') or m.get('auto_fit') is False):
            continue
        old=_area(f)
        selected=[c for direction,line in lines if tuple(direction)==(1,0)
                  for c in line if old.contains(c[0])]
        if not selected:
            continue
        size=max(c[3] for c in selected)
        if not 3<=size<=200 or max(c[2] for c in selected)-min(c[2] for c in selected)>1:
            continue
        pad=min(24,max(2,size*.15))
        window=(old+(-pad,-pad,pad,pad)) & original.rect
        # Restrict recovery to the original glyphs, including italic overhang.
        bounds=fitz.Rect(old)
        for _,glyph,_,_ in selected:
            region=(glyph+(-size*.06,-1,size*.06,1)) & window
            if old.contains(region) or region.is_empty:
                continue
            clip=(region*matrix).irect & images[0].irect
            for y in range(clip.y0,clip.y1):
                off=y*stride
                start,end=off+3*clip.x0,off+3*clip.x1
                if a[start:end]==b[start:end]:
                    continue
                for k in range(start,end,3):
                    if a[k:k+3]!=b[k:k+3]:
                        x=(k-off)//3
                        bounds |= fitz.Rect((x-1)/scale,(y-1)/scale,(x+2)/scale,(y+2)/scale)
        bounds &= window
        if bounds==old or any(bounds.contains(c[0]) and not old.contains(c[0]) for _,line in lines for c in line):
            continue
        if any((bounds & _area(g)).get_area()>(old & _area(g)).get_area()+.001
               for g in fields if g is not f and g['page_number']==f['page_number']):
            continue
        f.update(x=bounds.x0,y=bounds.y0,width=bounds.width,height=bounds.height)
        masks.append(bounds)
        changes.append(f['label'])
    return changes
