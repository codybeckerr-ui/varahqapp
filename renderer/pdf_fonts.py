"""Resolve fonts only within the current master. Never expose raw font files in inspect."""
import hashlib
import io
import re
from collections import defaultdict

from fontTools.ttLib import TTFont
from . import engine

SUBSET = re.compile(r'^[A-Z]{6}\+')


def key(name):
    normalized = re.sub('[^a-z0-9]', '', SUBSET.sub('', name or '').casefold())
    return normalized.removesuffix('regular')


def embedded(master):
    files, choices = {}, {}
    by_page = defaultdict(set)
    seen = {}
    total = 0
    with engine.document(master) as doc:
        for page in doc:
            for ref, ext, _, base, *_ in page.get_fonts():
                if not ref or SUBSET.match(base) or ext not in ('ttf','otf'):
                    continue
                if ref not in seen:
                    if len(seen) >= 48:
                        continue
                    seen[ref] = None
                    try:
                        raw = doc.extract_font(ref)[3]
                        if not raw or len(raw)>5*1024*1024:
                            continue
                        with TTFont(io.BytesIO(raw)) as face:
                            if 'OS/2' not in face or face['OS/2'].fsType & (2|4|512):
                                continue
                            names = {item.toUnicode() for item in face['name'].names if item.nameID in (4,6)}
                            if any(SUBSET.match(n) for n in names):
                                continue
                        name = engine.validate_font(raw)
                        if name=='Uploaded font' or not key(name):
                            continue
                        fid = 'pdf:'+hashlib.sha256(raw).hexdigest()
                        if fid not in files:
                            if total+len(raw)>engine.STORAGE_LIMIT:
                                continue
                            total += len(raw)
                            files[fid] = raw
                            choices[fid] = dict(id=fid, name=name, source='pdf')
                        seen[ref] = (fid,names|{base})
                    except Exception:
                        # A damaged or unsupported font must not block the rest of the PDF.
                        continue
                if seen[ref]:
                    fid,names = seen[ref]
                    for name in names:
                        if key(name):
                            by_page[page.number+1,key(name)].add(fid)
    return files, list(choices.values()), by_page


def assign(master, fields, organization, fresh):
    _, choices, by_page = embedded(master)
    for field in fields:
        meta = field['style_metadata']
        source = meta.get('source_font') or field.get('font_family')
        if not source or meta.get('box_kind') in ('image','graphic') or (meta.get('font_id') and not fresh):
            continue
        if meta.get('manual') and (not meta.get('source_font') or meta.get('font_id')):
            continue
        source_key = key(source)
        candidates = by_page.get((field['page_number'],source_key),set())
        approved = [f['id'] for f in organization if key(f['name'])==source_key]
        builtin = [name for name in engine.BUILTIN_FONTS if key(name)==source_key]
        if not source_key:
            continue
        if len(candidates)==1:
            meta['font_id'] = next(iter(candidates))
        elif len(approved)==1:
            meta['font_id'] = approved[0]
        elif len(builtin)==1:
            meta['font_id'] = builtin[0]
        else:
            continue
        meta['font_match']='exact'
    return choices


def selected(master, fields):
    ids = {f['style_metadata']['font_id'] for f in fields
           if isinstance(f,dict) and isinstance(f.get('style_metadata'),dict)
           and str(f['style_metadata'].get('font_id','')).startswith('pdf:')}
    if not ids:
        return {}
    files = embedded(master)[0]
    if not ids.issubset(files):
        raise engine.TemplateError('The selected font is unavailable in this PDF. Detect fields again.')
    return {fid:files[fid] for fid in ids}
