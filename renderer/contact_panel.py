"""Detect framed photos behind name labels, then verify the caption by local OCR."""
import fitz


def find(page,field):
    meta=field['style_metadata']
    name=meta['source_text'].split()
    if len(name)<2 or page.rotation:return
    x,y,r,b=meta['source_bbox']
    w=r-x
    if w<48 or w>page.rect.width*.45 or not any(fitz.Rect(i['bbox']).contains(fitz.Point((x+r)/2,y)) for i in page.get_image_info()):return
    scale=min(2,1800/max(page.rect.width,page.rect.height))
    pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False)
    def white(u,v):
        return 0<=u<pix.width and 0<=v<pix.height and min(pix.pixel(u,v))>196
    def border(start,stop,step,fraction):
        return next((i for i in range(start,stop,step) if fraction(i)>=8),None)
    left,right,base,size=round(x*scale),round(r*scale),round(y*scale),round(w*scale)
    def vertical(i):
        return sum(white(i,base-int(size*k/10)) for k in range(1,11))
    def horizontal(j):
        return sum(white(left+int(size*k/11),j) for k in range(1,11))
    l=border(left,left-size//2,-1,vertical)
    h=border(right,right+size//2,1,vertical)
    if l is None or h is None:return
    top=border(base-size,base-3*size,-1,horizontal)
    bottom=border(round(b*scale),round(b*scale)+size//2,1,horizontal)
    if top is None or bottom is None or not 1.05<(bottom-top)/(h-l)<2:return
    frame=fitz.Rect(l+1,top+1,h,bottom)*(fitz.Matrix(1/scale,1/scale))
    if not frame.contains(fitz.Rect(x,y,r,b)):return
    result={'frame':list(frame)}
    clip=(fitz.Rect(frame.x0-.03*frame.width,frame.y0-.23*frame.width,
                    frame.x1+.03*frame.width,frame.y0-3)&page.rect)
    if clip.is_empty or page.get_text('words',clip=clip):return result
    try:
        from .visual import language
        crop=page.get_pixmap(clip=clip,dpi=max(72,min(300,int(920/clip.width))))
        with fitz.open(stream=crop.pdfocr_tobytes(tessdata=language()),filetype='pdf') as ocr:
            words=ocr[0].get_text('words')
            if [a[4].casefold().strip('!.') for a in words]!=['contact',name[0].casefold(),'today']:return result
            box=fitz.Rect(words[1][:4])*ocr[0].rect.torect(clip)
            result['caption']=list(box+(-2,-1,2,1))
    except Exception:
        pass  # A missing model must not prevent the original design from opening.
    return result


def caption(page,coords,value):
    from .engine import TemplateError,BUILTIN_FONTS
    if not value.strip():raise TemplateError('Enter a name for the contact line.')
    first=value.split()[0]
    rect=fitz.Rect(coords)
    # Fill just the first word with a narrow texture sample from the same background.
    strip=fitz.Rect(rect.x0,rect.y0-4,rect.x1,rect.y0)
    pix=page.get_pixmap(clip=strip,matrix=fitz.Matrix(4,4))
    page.insert_image(rect,stream=pix.tobytes('png'),keep_proportion=False)
    path=str(BUILTIN_FONTS['LiberationSerif-BoldItalic'])
    font=fitz.Font(fontfile=path)
    size=min(rect.height*.89,(rect.width-1)/max(.01,font.text_length(first,fontsize=1)))
    if size<rect.height*.57 or any(not font.has_glyph(ord(c),fallback=False) for c in first):
        raise TemplateError('The first name does not fit the contact line. Use a shorter name or change the artwork.')
    page.insert_text((rect.x0+(rect.width-font.text_length(first,fontsize=size))/2,rect.y1-rect.height*.28),
                     first,fontname='DittoCaption',fontfile=path,fontsize=size,color=(1,1,1))
