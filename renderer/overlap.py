"""Overlap rules for newly edited placements. Existing bundles opt out."""
import fitz


def area(f):
    return fitz.Rect(f['x'], f['y'], f['x']+f['width'], f['y']+f['height'])


def key(f):
    return f['style_metadata'].get('auto_id') or f['variable_name']


def kind(f):
    return f['style_metadata'].get('box_kind','text')


def enabled(f):
    return f['style_metadata'].get('smart_overlap') is True


def pairs(fields):
    from .engine import TemplateError
    for i,f in enumerate(fields):
        for j in range(i):
            g=fields[j]
            if f['page_number']!=g['page_number']:
                continue
            hit=area(f)&area(g)
            if hit.width<=.01 or hit.height<=.01:
                continue
            pair=((f,g),(g,f))
            if any(a['style_metadata'].get('verified_panel') and a['style_metadata']['verified_panel']==b['style_metadata'].get('auto_id') for a,b in pair):
                continue
            message=f"Page {f['page_number']}: {f['label']} overlaps {g['label']}. "
            if not (enabled(f) or enabled(g)):
                raise TemplateError(message+'Move or resize one field.')
            kinds={kind(f),kind(g)}
            if kinds=={'text'}:
                if any(a['style_metadata'].get('white_back') for a in (f,g)):
                    raise TemplateError(message+'Turn off the white cover or separate the boxes.')
                yield i,j,hit
                continue
            if len(kinds)==1:
                raise TemplateError(message+'Separate the pictures or use a logo over a photo.')
            if not any(enabled(a) and isinstance(a['style_metadata'].get('layer_with'),list)
                       and key(b) in a['style_metadata']['layer_with'] for a,b in pair):
                raise TemplateError(message+'Open the box and confirm the intended layers.')
            if any(a['style_metadata'].get('white_back') and kind(a)!='image' for a in (f,g)):
                raise TemplateError(message+'Turn off the white cover before layering.')


def paint_order(fields):
    # Sort only when a user explicitly opted into layering.
    layered=any(enabled(f) and f['style_metadata'].get('layer_with') for f in fields)
    def rank(item):
        meta=item[1]['style_metadata']
        if layered:
            return {'image':0,'graphic':1}.get(meta.get('box_kind'),2)
        return not meta.get('verified_panel')
    return sorted(enumerate(fields),key=rank)


class InkCheck:
    """Replay fitted text on transparent pages only for intersecting pairs."""
    def __init__(self,fields):
        self.fields=fields
        self.pairs=list(pairs(fields)) if any(map(enabled,fields)) else []
        self.runs={i:[] for a,b,_ in self.pairs for i in (a,b)}

    def add(self,index,xy,text,size,font,alias):
        if index in self.runs and text.strip():
            self.runs[index].append((xy,text,size,font,alias))

    def check(self):
        from .engine import TemplateError
        if not self.pairs:return
        with fitz.open() as masks:
            pages={}
            for i,runs in self.runs.items():
                if not runs:continue
                bounds=area(self.fields[i])
                page=masks.new_page(width=bounds.x1+4,height=bounds.y1+4)
                pages[i]=page.number
                for xy,text,size,data,alias in runs:
                    page.insert_font(fontname=alias,fontbuffer=data)
                    page.insert_text(xy,text,fontname=alias,fontsize=size)
            for i,j,hit in self.pairs:
                if i not in pages or j not in pages:continue
                # A small inset beyond the shared rectangle includes italic overhangs.
                clip=hit+(-1,-1,1,1)
                scale=min(4,1024/max(clip.width,clip.height))
                matrix=fitz.Matrix(scale,scale)
                a,b=[masks[pages[k]].get_pixmap(matrix=matrix,clip=clip,
                     colorspace=fitz.csGRAY,alpha=True).samples[1::2] for k in (i,j)]
                # Ignore faint antialiasing fringes. Compare coverage, not ink colour.
                if any(x>=96 and y>=96 for x,y in zip(a,b)):
                    f,g=self.fields[i],self.fields[j]
                    raise TemplateError(f"Page {f['page_number']}: the text in {f['label']} touches {g['label']}. Shorten the text or move one box.")


def fixed_ink(page,regions):
    """Check only disputed edges against a temporary copy with text removed."""
    if not regions:return []
    matrix=fitz.Matrix(min(4,2600/max(page.rect.width,page.rect.height)),
                      min(4,2600/max(page.rect.width,page.rect.height)))
    with fitz.open() as copy:
        copy.insert_pdf(page.parent,from_page=page.number,to_page=page.number,annots=False)
        empty=copy[0]
        empty.add_redact_annot(empty.rect,fill=False,cross_out=False)
        empty.apply_redactions(images=0,graphics=0,text=0)
        if empty.get_text('words'):
            return [True]*len(regions)
        before,after=[p.get_pixmap(matrix=matrix,alpha=False,annots=False) for p in (page,empty)]
        a,b=before.samples_mv,after.samples_mv
        def occupied(box):
            rect=(box*matrix).irect & before.irect
            if rect.is_empty:return True
            for y in range(rect.y0,rect.y1):
                start=y*before.stride+rect.x0*3
                end=start+rect.width*3
                # Allow the same tiny channel rounding as the clipping-path audit.
                if any(abs(u-v)>3 for u,v in zip(a[start:end],b[start:end])):
                    return True
            return False
        return [occupied(box) for box in regions]
