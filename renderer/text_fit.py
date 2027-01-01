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

