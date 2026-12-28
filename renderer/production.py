"""Validate physical and pixel-based products without modifying the master."""
import math
import fitz
from .engine import TemplateError

def settings(raw):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise TemplateError('Choose valid production settings.')
    kind = raw.get('kind')
    if kind not in ('print','large','social','digital'):
        raise TemplateError('Choose a product type.')
    physical = kind in ('print','large')
    def number(key, low, high, integer=False):
        value = raw.get(key)
        if type(value) not in (float,int) or not math.isfinite(value) or not low <= value <= high or (integer and int(value)!=value):
            raise TemplateError(f'Check {key}: expected {low}–{high}.')
        return int(value) if integer else value
    def choice(key, choices):
        v=raw.get(key)
        if v not in choices:
            raise TemplateError(f'Check {key}.')
        return v
    def flag(key):
        if type(raw.get(key,False)) is not bool:
            raise TemplateError(f'Check {key}.')
        return raw.get(key,False)
    width,height=[number(k,.25 if physical else 1,196 if physical else 12000,not physical) for k in ('width','height')]
    name=raw.get('name','Custom')
    if not isinstance(name,str) or not 1<=len(name.strip())<=80:
        raise TemplateError('Name this size using up to 80 characters.')
    s=dict(kind=kind,name=name.strip(),width=width,height=height,
           bleed=number('bleed',0,2) if physical else 0,
           safe=number('safe',0,24 if physical else 6000),
           safeY=number('safeY',0,24 if physical else 6000),
           dpi=number('dpi',36,1200,True) if physical else 0,
           pages=number('pages',1,10,True) if physical else 1,
           marks=physical and flag('marks'),review=flag('review'),
           color=choice('color',('CMYK','Preserve','Embedded')) if physical else 'sRGB',
           format='pdf' if physical else choice('format',('png','jpg')),
           quality=number('quality',40,100,True) if not physical else 95)
    if physical and raw.get('fold'):
        s['fold']=choice('fold',('half','halfY','thirds','thirdsY','gate','gateY'))
    if physical and flag('autoBleed'):
        s['autoBleed']=True
    if 2*s['safe']>=width or 2*s['safeY']>=height:
        raise TemplateError('The safe margins leave no usable area.')
    if not physical and width*height>20000000:
        raise TemplateError('Use at most 20 megapixels for digital artwork.')
    return s

def needs_bleed(page,s):
    if not s.get('autoBleed') or not s['bleed']:
        return False
    w,h=page.rect.width,page.rect.height
    if max(abs(w-72*s['width']),abs(h-72*s['height']))>.25:
        return False
    if max(abs(w-72*(s['width']+2*s['bleed'])),abs(h-72*(s['height']+2*s['bleed'])))<=.25:
        return False
    if page.trimbox!=page.cropbox or page.rotation or page.cropbox!=page.mediabox:
        raise TemplateError('This PDF has custom page boxes or rotation. Check the trim before adding bleed.')
    return True


def extend_edges(source,target,trim,b,dpi):
    # Render narrow strips only. Mirrored repeats avoid magnifying the artwork
    # or copying inset frames into the bleed. Corners reflect along both axes.
    w,h=source.rect.width,source.rect.height
    scale=min(max(4,dpi/72),8,12000/max(w,h),math.sqrt(6000000/(2*b*(w+h+2*b))))
    strip=min(3,b,w/2,h/2)
    depth=max(1,round(b*scale))
    def axis(length,start,side):
        if side<0:
            return 0,strip,start-b,start
        if side>0:
            return length-strip,length,start+length,start+length+b
        return 0,length,start,start+length
    def reflected(n,side):
        for i in range(depth):
            k=(i if side>0 else depth-1-i)%(2*n)
            k=min(k,2*n-1-k)
            yield n-1-k if side>0 else k
    for dx,dy in ((0,-1),(0,1),(-1,0),(1,0),(-1,-1),(1,-1),(-1,1),(1,1)):
        x0,x1,left,right=axis(w,trim.x0,dx)
        y0,y1,top,bottom=axis(h,trim.y0,dy)
        pix=source.get_pixmap(matrix=fitz.Matrix(scale,scale),clip=fitz.Rect(x0,y0,x1,y1),
                              colorspace=fitz.csRGB,alpha=False,annots=False)
        data=pix.samples
        rows=[data[i:i+pix.stride] for i in range(0,len(data),pix.stride)]
        if dx:
            order=list(reflected(pix.width,dx))
            rows=[b''.join(row[3*i:3*i+3] for i in order) for row in rows]
        if dy:
            rows=[rows[i] for i in reflected(pix.height,dy)]
        edge=fitz.Pixmap(fitz.csRGB,len(rows[0])//3,len(rows),b''.join(rows),False)
        target.insert_image(fitz.Rect(left,top,right,bottom),pixmap=edge,keep_proportion=False)


def bleed_notice(page, bleed):
    """Sample rendered artwork across all four bleed bands. White may be intentional."""
    prefix=f'Page {page.number+1}: '
    try:
        scale=min(4,1600/max(page.rect.width,page.rect.height))
        pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale),colorspace=fitz.csRGB,alpha=False)
        depth=round(bleed*72*scale)
        if depth<2:
            return prefix+'Bleed too narrow for a reliable scan. Check all edges manually.'
        pixels=pix.samples_mv
        issues=[]
        for side in ('top','right','bottom','left'):
            horizontal=side in ('top','bottom')
            length=pix.width if horizontal else pix.height
            def white(i,j):
                x,y=(i,j) if horizontal else (j,i)
                if side=='bottom': y=pix.height-1-y
                if side=='right': x=pix.width-1-x
                pos=y*pix.stride+3*x
                return min(pixels[pos:pos+3])>=248
            count=min(256,length)
            blank=lost=0
            for k in range(count):
                i=int((k+.5)*length/count)
                if white(i,0) and white(i,1):
                    blank+=1
                    if not white(i,depth+1):
                        lost+=1
                elif any(white(i,j*depth//5) for j in range(1,5)):
                    lost+=1
            if lost>=max(2,count*.02):
                issues.append(side+' (possible gap)')
            elif blank>=max(2,count*.02):
                issues.append(side+' (white edge)')
        if issues:
            return prefix+'Check bleed on '+', '.join(issues)+'. White may be intentional. Extend any full-bleed backgrounds to the outer edge.'
        return prefix+'Background appears to reach all four bleed edges in the sampled artwork.'
    except Exception:
        return prefix+'Could not scan the bleed. Check all four edges manually.'


def preflight(master, raw, fields=()):
    s=settings(raw)
    if not s:
        return []
    notices=[]
    physical=s['format']=='pdf'
    with fitz.open(stream=master,filetype='pdf') as doc:
        if len(doc)!=s['pages']:
            raise TemplateError(f"Expected {s['pages']} page(s). Found {len(doc)}.")
        if s['color']=='Embedded':
            embedded_intent(doc)
            notices.append('Using the embedded CMYK output intent. Verify source colors and separations with your printer.')
        for page in doc:
            r=page.rect
            w,h=[s[k]+2*s['bleed'] for k in ('width','height')]
            extra=physical and needs_bleed(page,s)
            if physical:
                if extra:
                    w,h=s['width'],s['height']
                if max(abs(w*72-r.width),abs(h*72-r.height))>.25:
                    raise TemplateError(f'Page {page.number+1}: expected {w:g} × {h:g} in including bleed, received {r.width/72:.4g} × {r.height/72:.4g} in. Export the master with bleed and without crop marks.')
                trim=r+(s['bleed']*72,s['bleed']*72,-s['bleed']*72,-s['bleed']*72)
                if page.trimbox!=page.cropbox and max(abs(a-b) for a,b in zip(page.trimbox,trim))>.3:
                    raise TemplateError('The PDF trim box conflicts with the selected bleed.')
                if extra:
                    notices.insert(page.number,f"Page {page.number+1}: added {s['bleed']:g} in of mirrored bleed outside trim. Check the edges for repeated details.")
                elif s['bleed']:
                    notices.insert(page.number,bleed_notice(page,s['bleed']))
                for font in page.get_fonts(full=True):
                    if not font[0] or not doc.extract_font(font[0])[-1]:
                        notices.append('Check unembedded master font: '+font[3][:90])
                for image in page.get_image_info():
                    a,b,c,d,_,_=image['transform']
                    ppi=min(image['width']*72/max(.001,math.hypot(a,b)),image['height']*72/max(.001,math.hypot(c,d)))
                    if ppi+1<s['dpi']:
                        notices.append(f"Page {page.number+1}: image at {int(ppi)} PPI, target {s['dpi']} PPI.")
                if s['color']=='CMYK':
                    notices.append('DeviceCMYK conversion selected. Confirm color with your printer before production.')
            elif abs(r.width/r.height*h-w)>.5:
                raise TemplateError(f'Use a single page with the same proportions as {w} × {h} px. Artwork will not be stretched.')
            inset=0 if extra else s['bleed']
            dx=(inset+s['safe'])*r.width/w
            dy=(inset+s['safeY'])*r.height/h
            safe=fitz.Rect(dx-.05,dy-.05,r.width-dx+.05,r.height-dy+.05)
            for f in fields:
                if f['page_number']==page.number+1 and not safe.contains(fitz.Rect(f['x'],f['y'],f['x']+f['width'],f['y']+f['height'])):
                    raise TemplateError(f"{f['label']}: move the editable area inside the safe margins on page {page.number+1}.")
            if s.get('fold'):
                horizontal=s['fold'].endswith('Y')
                stops={'half':[.5],'thirds':[1/3,2/3],'gate':[.25,.75]}[s['fold'].rstrip('Y')]
                axis='y' if horizontal else 'x'
                length='height' if horizontal else 'width'
                margin=72*s['safeY' if horizontal else 'safe']
                for fraction in stops:
                    center=72*(inset+s[length]*fraction)
                    for f in fields:
                        if f['page_number']==page.number+1 and f[axis]<center+margin-.05 and f[axis]+f[length]>center-margin+.05:
                            notices.append(f"Page {page.number+1}: check {f['label']} near a fold.")
                notices.append('Confirm fold positions and panel widths with the printer. Guides do not print.')
            for block in page.get_text('blocks',flags=0):
                if not safe.contains(fitz.Rect(block[:4])):
                    notices.append(f'Page {page.number+1}: check fixed text near the edge of the safe area.')
    return list(dict.fromkeys(notices))[:30]

def embedded_intent(doc):
    """Accept an existing, indirect CMYK print intent without guessing a profile."""
    import re
    kind,raw=doc.xref_get_key(doc.pdf_catalog(),'OutputIntents')
    if kind=='array':
        for ref in re.findall(r'(\d+)\s+\d+\s+R',raw):
            obj=int(ref)
            tag,profile=doc.xref_get_key(obj,'DestOutputProfile')
            if tag!='xref':
                continue
            ident=int(profile.split()[0])
            if doc.xref_get_key(ident,'N')!=('int','4'):
                continue
            data=doc.xref_stream(ident)
            if data and 128<=len(data)<=3000000 and data[16:20]==b'CMYK' and data[36:40]==b'acsp':
                kind,name=doc.xref_get_key(obj,'OutputConditionIdentifier')
                return data,name if kind=='string' else 'Embedded CMYK'
    raise TemplateError('No supported CMYK output intent found. Embed the printer profile in your PDF or choose another color setting.')

def preserve_intent(doc,result):
    data,name=embedded_intent(doc)
    ref=result.get_new_xref()
    result.update_object(ref,'<</N 4>>')
    result.update_stream(ref,data)
    intent=result.get_new_xref()
    result.update_object(intent,f'<</Type/OutputIntent/S/GTS_PDFX/OutputConditionIdentifier {fitz.get_pdf_str(name)}/DestOutputProfile {ref} 0 R>>')
    result.xref_set_key(result.pdf_catalog(),'OutputIntents',f'[{intent} 0 R]')

def finish(doc, spec):
    """Print boxes stay in PDF points. Marks are entirely outside the bleed."""
    s=settings(spec)
    if s['format']!='pdf':
        page=doc[0]
        w,h=s['width'],s['height']
        matrix=fitz.Matrix(w/page.rect.width,h/page.rect.height)
        pix=page.get_pixmap(matrix=matrix,colorspace=fitz.csRGB,alpha=False)
        if (pix.width,pix.height)!=(w,h):
            raise TemplateError('Pixel dimensions could not be matched. Check the PDF page size.')
        return pix.tobytes('jpeg' if s['format']=='jpg' else 'png',jpg_quality=s['quality'])
    pad=18 if s['marks'] else 0
    bleed=s['bleed']*72
    result=fitz.open()
    for original in doc:
        w,h=original.rect.width,original.rect.height
        extra=needs_bleed(original,s)
        if extra:
            w+=2*bleed
            h+=2*bleed
        page=result.new_page(width=w+2*pad,height=h+2*pad)
        art=fitz.Rect(pad,pad,w+pad,h+pad)
        trim=art+(bleed,bleed,-bleed,-bleed)
        if extra:
            extend_edges(original,page,trim,bleed,s['dpi'])
        page.show_pdf_page(trim if extra else art,doc,original.number)
        page.set_bleedbox(art)
        page.set_trimbox(trim)
        if pad:
            for x in (trim.x0,trim.x1):
                for y,direction in ((art.y0,-1),(art.y1,1)):
                    page.draw_line((x,y+3*direction),(x,y+15*direction),width=.25,color=(0,0,0,1))
            for y in (trim.y0,trim.y1):
                for x,direction in ((art.x0,-1),(art.x1,1)):
                    page.draw_line((x+3*direction,y),(x+15*direction,y),width=.25,color=(0,0,0,1))
        if s['color']=='CMYK':
            page.recolor(4)
    if s['color']=='Embedded':
        preserve_intent(doc,result)
    return result.tobytes(garbage=4,deflate=True)
