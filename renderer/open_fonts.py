"""Shared public fonts only. Company uploads and artwork never go to a provider."""
import hashlib
import io
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import httpx
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from .engine import TemplateError, validate_font

API = 'https://api.fontsource.org/v1'
LIMIT = 5 * 1024 * 1024
EREWHON = 'https://ctan.math.illinois.edu/fonts/erewhon/opentype/Erewhon-Bold.otf'
# OFL specimens. Pin original files so comparison and print use identical bytes.
PINS = {
    ('Erewhon', '700'): 'e5a43c7a572f6820da7672c4d06c1a877f17d0730aff4f78d0774267e111d42e',
    ('PT Serif', 'regular'): 'a4951fade06ff8f09b7673aa81ffb65a8cd409e24d3289a6dc670bc4dda2557a',
    ('PT Serif', '700'): '038ba7336bd7ea14f12ad155bed51a4345cac5153275d521dec3ba04021c526e',
    ('Crimson Text', 'regular'): '48e6c5d5ad1d01599d374ecb817e15890d1feb3b8a3a88e527d44c90389e1f06',
    ('Crimson Text', '700'): 'a3a0765fc5e8d0b49b540a23aefe0184887dd79f06a0bdf4db7035cea6befa93',
    ('Lato', 'regular'): 'd636e4683231f931eda222d588e944d082bfd3bdba02f928bee461c0f185b251',
    ('Lato', '700'): '8a0aace75d33794eece4b28187bfc1df0bbd2888b5d8a56e01788c8d65d16be1',
    ('Carlito', 'regular'): 'f6418f708baede9789daef5d458c0f53d2a888af9820e8062934e504fedc6595',
    ('Carlito', '700'): 'bb5d20f79b82599ec72983597437373a80f2d2085fa91fc144fd74e876a594db',
}
_cache = []
_expires = 0


def fetch(url, limit=LIMIT):
    try:
        with httpx.stream('GET', url, timeout=8, follow_redirects=False) as response:
            response.raise_for_status()
            data = bytearray()
            for chunk in response.iter_bytes(65536):
                data.extend(chunk)
                if len(data) > limit:
                    raise TemplateError('Font library response exceeds the size limit.')
            return bytes(data)
    except httpx.HTTPError as exc:
        raise TemplateError('Open font library unavailable. Retry or upload a licensed font.') from exc


def catalog():
    global _cache, _expires
    if time.monotonic() >= _expires:
        try:
            rows = json.loads(fetch(API + '/fonts'))
            items = []
            for row in rows:
                if (row.get('license') != 'OFL-1.1' or 'latin' not in row['subsets']
                        or not re.fullmatch('[a-z0-9-]+', row['id'])
                        or not re.fullmatch(r"[\w .'-]{1,96}", row['family'])):
                    continue
                variants = [('regular' if w == 400 and s == 'normal' else
                             (str(w) if w != 400 else '') + ('italic' if s == 'italic' else ''))
                            for w in row['weights'] if w in range(100,1000,100)
                            for s in row['styles'] if s in ('normal','italic')]
                if variants:
                    items.append(dict(family=row['family'], slug=row['id'], category=row['category'],
                                      variants=variants, files=dict.fromkeys(variants), source='open'))
            if items:
                _cache = items
            _expires = time.monotonic() + (21600 if items else 60)
        except (TemplateError, ValueError, KeyError, TypeError, AttributeError):
            _expires = time.monotonic() + 60
    return _cache


@lru_cache(maxsize=64)
def distribution(slug, family, epoch):
    record = json.loads(fetch(f'{API}/families/{slug}'))
    if (record['id'] != slug or record['family'] != family or record['status'] != 'active'
            or record['license']['id'] != 'OFL-1.1'):
        raise TemplateError('The font license or family could not be verified.')
    return record['distribution']['static']


def available_styles(row):
    # Summary metadata lists weights and slopes separately. Verify pairs on family lookup.
    try:
        styles = distribution(row['slug'], row['family'], int(time.time()//21600))
        return [variant for variant in row['variants'] if any(
            s['weight']==int(variant.removesuffix('italic').replace('regular','400') or 400)
            and (s['style']=='italic')==variant.endswith('italic') for s in styles)]
    except (TemplateError, ValueError, KeyError, TypeError):
        return []


def original(family, variant):
    weight = int(variant.removesuffix('italic').replace('regular','400') or 400)
    style = 'italic' if variant.endswith('italic') else 'normal'
    digest = PINS.get((family, variant))
    if not digest:
        row = next((r for r in catalog() if r['family']==family and variant in r['files']), None)
        if not row:
            raise TemplateError('Unknown font family or style.')
        styles = distribution(row['slug'], family, int(time.time()//21600))
        digest, = {s['source'] for s in styles if s['weight']==weight and s['style']==style}
    if not re.fullmatch('[a-f0-9]{64}', digest):
        raise TemplateError('Invalid font source.')
    url = EREWHON if family=='Erewhon' and variant=='700' else f'{API}/sources/{digest}/download'
    data = fetch(url)
    if hashlib.sha256(data).hexdigest() != digest:
        raise TemplateError('The font download could not be verified.')
    return data, weight, style


@lru_cache(maxsize=24)
def _prepare(family, variant):
    data, weight, style = original(family, variant)
    with TTFont(io.BytesIO(data)) as font:
        if 'fvar' in font:
            axes = {a.axisTag:a.defaultValue for a in font['fvar'].axes}
            if 'wght' in axes:
                axes['wght'] = weight
            if 'ital' in axes:
                axes['ital'] = int(style=='italic')
            instantiateVariableFont(font, axes, inplace=True, updateFontNames=True)
            out = io.BytesIO()
            font.save(out)
            data = out.getvalue()
        table = font['OS/2']
        if (len(data)>LIMIT or table.fsType & (2|4|512) or table.usWeightClass != weight
                or bool(table.fsSelection & 1) != (style=='italic')):
            raise TemplateError('The selected style could not be verified for editing.')
    return data


def download(family, variant):
    try:
        data = _prepare(family, variant)
        validate_font(data)
        return data
    except TemplateError:
        raise
    except Exception as exc:
        raise TemplateError('This style is unavailable. Try another style or upload a font.') from exc


_retry_after = {}


def candidates(source, traits):
    # Bound downloads per comparison. Only network and fontTools work runs in threads.
    if traits.get('italic'):
        return {}
    variant = '700' if traits.get('weight',400)>=600 else 'regular'
    families = ['PT Serif','Crimson Text','Lato','Carlito']
    if variant=='700' and re.search('utopia|heuristica|erewhon', source or '', re.I):
        families.insert(0,'Erewhon')
    families = [f for f in families if _retry_after.get((f,variant),0) <= time.monotonic()]
    result = {}
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = {f:pool.submit(_prepare,f,variant) for f in families}
        for family, job in jobs.items():
            try:
                data = job.result()
                validate_font(data)
                result[f'open:{family}:{variant}'] = data
            except Exception:
                _retry_after[family,variant] = time.monotonic() + 120
    return result
