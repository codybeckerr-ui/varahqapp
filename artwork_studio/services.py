"""Print-only recipes for the local test harness; no PIOT or Mac I/O."""
import math
import fitz
from renderer.production import finish, bleed_notice
from renderer.print_check import image_ppi, sample, visible_text
from .queue import checksum, MAX_INPUT, QueueError


def pdf_document(data):
    if len(data)>MAX_INPUT or not data.startswith(b"%PDF-"):
        raise QueueError("Choose a PDF no larger than 5 MB.")
    try:
        doc=fitz.open(stream=data,filetype="pdf")
    except Exception as e:
        raise QueueError("The PDF cannot be opened.") from e
    try:
        if doc.needs_pass or doc.is_repaired or not 1<=len(doc)<=10 or doc.embfile_count():
            raise QueueError("Use a valid, unlocked PDF with 1–10 pages and no attachments.")
        # Local synthetic-fixture gate. Production needs an isolated parser,
        # file scanning and resource limits as separate release prerequisites.
        for p in doc:
            if p.rotation or min(p.rect.width,p.rect.height)<18 or max(p.rect.width,p.rect.height)>1440:
                raise QueueError("Pilot supports unrotated pages between 0.25 and 20 inches.")
            if p.first_annot or p.first_widget or p.get_links():
                raise QueueError("Interactive PDFs require manual review.")
        catalog=doc.pdf_catalog()
        for key in ("OpenAction","AA","AcroForm","Names"):
            if doc.xref_get_key(catalog,key)[0]!="null":
                raise QueueError("Interactive PDF content requires manual review.")
        return doc
    except BaseException:
        doc.close()
        raise


def number(options, name, lo, hi, default=None):
    value=options.get(name,default)
    if type(value) not in (float,int) or not math.isfinite(value) or not lo<=value<=hi:
        raise QueueError(f"Check {name}; range {lo}–{hi}.")
    return value


def normalize(service, options):
    if not isinstance(options,dict):
        raise QueueError("Invalid job settings.")
    if service not in ("preflight","bleed","vectorize"):
        raise QueueError("Unsupported service.")
    if service == "vectorize":
        return {}
    kind=options.get("kind","print")
    if kind not in ("print","large"):
        raise QueueError("Unsupported production kind.")
    expected=number(options,"ppi",36,1200,150 if kind=="large" else 300)
    safe=number(options,"safe",0,24,.5 if kind=="large" else .125)
    safe_y=number(options,"safeY",0,24,safe)
    target_bleed=number(options,"bleed",0,2,.125)
    settings={"kind":kind,"ppi":expected,"safe":safe,"safeY":safe_y,"bleed":target_bleed}
    if service == "bleed":
        if kind!="print":
            raise QueueError("Automatic large-format bleed is not enabled; use print preflight.")
        settings.update(width=number(options,"width",.25,20),height=number(options,"height",.25,20),
                        bleed=number(options,"bleed",.03125,1))
        if safe*2>=settings["width"] or safe_y*2>=settings["height"]:
            raise QueueError("Safety margins leave no usable trim area.")
    return settings


def four(rect):
    return [round(v/72,4) for v in rect]


def report_pdf(doc, ppi, safe=.125, safe_y=.125, target_bleed=.125):
    pages=[]; warnings=[]
    for page in doc:
        lowest=None; fonts=[]
        for image in page.get_image_info():
            value=image_ppi(image)
            if value is not None:
                lowest=value if lowest is None else min(lowest,value)
        if lowest is not None and lowest+1<ppi:
            warnings.append(f"Page {page.number+1}: image resolution is {lowest:.0f} PPI, below selected {ppi:g} PPI.")
        for item in page.get_fonts(full=True):
            xref=item[0]
            embedded=bool(xref and (item[2]=="Type3" or doc.extract_font(xref)[-1]))
            fonts.append({"name":item[3],"embedded":embedded})
            if not embedded:
                warnings.append(f"Page {page.number+1}: font {item[3]} is not embedded.")
        trim,bleed=page.trimbox,page.bleedbox
        margins=[(trim.x0-bleed.x0)/72,(trim.y0-bleed.y0)/72,
                 (bleed.x1-trim.x1)/72,(bleed.y1-trim.y1)/72]
        if target_bleed>0 and min(margins)+.005<target_bleed:
            warnings.append(f"Page {page.number+1}: bleed is less than the selected {target_bleed:g} in per-edge target. Check the printer's specification.")
        if max(margins)-min(margins)>.005:
            warnings.append(f"Page {page.number+1}: bleed margins vary by edge.")
        safe_rect=trim+(72*safe,72*safe_y,-72*safe,-72*safe_y)
        if safe_rect.is_empty:
            warnings.append(f"Page {page.number+1}: selected safe margins leave no usable trim area.")
        elif any(not safe_rect.contains(fitz.Rect(w[:4])) for w in page.get_text("words")):
            warnings.append(f"Page {page.number+1}: check text near trim (safe margins {safe:g} in horizontal, {safe_y:g} in vertical).")
        pages.append({"page":page.number+1,"width":round(page.rect.width/72,4),
                      "height":round(page.rect.height/72,4),"trim":four(trim),"bleed":four(bleed),
                      "bleed_margins":list(map(lambda val:round(val,4),margins)),
                      "effective_ppi":round(lowest) if lowest is not None else None,"fonts":fonts})
    return {"pages":pages,"target_ppi":ppi,"target_bleed":target_bleed,"safe_inches":{"horizontal":safe,"vertical":safe_y},"warnings":list(dict.fromkeys(warnings)),
            "scope":"Diagnostic only; not print certification. Color management and vendor tolerances need separate review."}


def preview(doc):
    p=doc[0]
    scale=min(2,800/max(p.rect.width,p.rect.height))
    return p.get_pixmap(matrix=fitz.Matrix(scale,scale),
                         colorspace=fitz.csRGB,alpha=False,annots=False).tobytes("png")


def process(job):
    """Adapter is intentionally absent until the installed Mac recipe is audited.

    A blocked job never contains an output. Even genuine vector candidates
    require separate structural/fidelity QA, not an automatic green check.
    """
    data=job["source"]
    if checksum(data)!=job["input_hash"]:
        raise QueueError("Original integrity check failed.")
    service=job["service"]; options=normalize(service,job["options"])
    if service=="vectorize":
        # An arbitrary supplied adapter is not trusted to publish actual files.
        # The contract is reserved for a verified VectorCraft adapter.
        return {"status":"blocked","report":{"reason":"VectorCraft adapter not connected. Existing Mac automation is unchanged."}}
    with pdf_document(data) as source:
        if service=="preflight":
            report=report_pdf(source,options["ppi"],options["safe"],options["safeY"],options["bleed"])
            return {"status":"review" if report["warnings"] else "ready",
                    "report":report,"preview":preview(source)}
        # Reuse Ditto's existing, unmodified production renderer. Do not
        # attempt ambiguous page sizes/boxes or add more bleed to existing art.
        b=options["bleed"]*72
        for p in source:
            if max(abs(p.rect.width-72*options["width"]),abs(p.rect.height-72*options["height"]))>.25:
                raise QueueError("Source dimensions must exactly match requested trim; no stretching.")
            if p.trimbox!=p.cropbox or p.bleedbox!=p.cropbox or p.cropbox!=p.mediabox:
                raise QueueError("Custom/previous bleed boxes require manual review.")
            if source.xref_get_key(source.pdf_catalog(),"OutputIntents")[0]!="null":
                raise QueueError("PDF with output intent requires manual color-managed review.")
        spec={"name":"Artwork Studio pilot","kind":"print","width":options["width"],
              "height":options["height"],"bleed":options["bleed"],"safe":0,"safeY":0,
              "dpi":options["ppi"],"pages":len(source),"color":"Preserve",
              "autoBleed":True,"marks":False,"review":True}
        result=finish(source,spec)
        if len(result)>20*1024*1024:
            raise QueueError("Output exceeds pilot limit.")
        with fitz.open(stream=result,filetype="pdf") as out:
            if len(out)!=len(source) or out.is_repaired:
                raise QueueError("Output page count or integrity mismatch.")
            for p,original in zip(out,source):
                target=fitz.Rect(b,b,b+original.rect.width,b+original.rect.height)
                outer=fitz.Rect(0,0,target.x1+b,target.y1+b)
                if any(max(abs(x-y) for x,y in zip(a,c))>.3 for a,c in
                       ((p.rect,outer),(p.trimbox,target),(p.bleedbox,outer))):
                    raise QueueError("Output trim/bleed boxes failed verification.")
                if visible_text(original,original.rect)!=visible_text(p,target):
                    raise QueueError("Text changed in output.")
                before=sample(original,original.rect); after=sample(p,target)
                if sum(abs(x-y)>24 for x,y in zip(before,after))>len(before)*.025:
                    raise QueueError("Trim artwork differs; send to human review.")
            report=report_pdf(out,options["ppi"],options["safe"],options["safeY"],options["bleed"])
            report["warnings"]=[f"Mirrored edge extension: inspect all edges and colors before production."]+report["warnings"]
            report["edge_checks"]=[bleed_notice(p,options["bleed"]) for p in out]
            report["source_sha256"]=job["input_hash"]
            report["result_sha256"]=checksum(result)
            return {"status":"review","report":report,"result":result,"preview":preview(out)}
