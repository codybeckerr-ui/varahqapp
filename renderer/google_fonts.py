"""Shared server catalog for Google Fonts and verified open fonts."""
import hashlib
import os
import re
import time
from functools import lru_cache
from urllib.parse import urlparse

import httpx

from . import open_fonts
from renderer.engine import TemplateError, validate_font

API_URL = 'https://www.googleapis.com/webfonts/v1/webfonts'
MAX_FONT_BYTES = 5 * 1024 * 1024
_catalog_cache = None
_catalog_expires = 0


def _api_key():
    key = os.getenv('GOOGLE_FONTS_API_KEY', '').strip()
    if not key:
        raise TemplateError('Google Fonts is not configured yet. Add the server-side Google Fonts API key.')
    return key


def preview_catalog():
    return os.getenv('VERCEL_ENV') == 'preview' and not os.getenv('GOOGLE_FONTS_API_KEY','').strip()


def _catalog():
    global _catalog_cache, _catalog_expires
    now = time.time()
    if _catalog_cache is not None and now < _catalog_expires:
        return _catalog_cache
    try:
        if preview_catalog():
            # Public snapshot for isolated preview deployments. Font binaries still come from Google.
            response = httpx.get('https://cdn.jsdelivr.net/npm/@expo-google-fonts/font-directory@0.4.1/fontDirectory.json', timeout=12)
            if hashlib.sha256(response.content).hexdigest() != 'eee0246ec02c52540be9c7bdf635264a9fdbc4a6e895c51947aae05335eb2758':
                raise TemplateError('Preview font catalog could not be verified.')
        else:
            response = httpx.get(API_URL, params={'key': _api_key(), 'sort': 'popularity'}, timeout=15)
        response.raise_for_status()
        items = response.json().get('items', [])
    except TemplateError:
        raise
    except Exception as exc:
        raise TemplateError('Google Fonts could not be reached. Try again shortly.') from exc
    if not isinstance(items, list):
        raise TemplateError('Google Fonts returned an invalid catalog.')
    _catalog_cache = items
    _catalog_expires = now + 6 * 60 * 60
    return items


_merged = (None, None, [])
_empty = []


def combined():
    global _merged
    try:
        google = _catalog()
    except TemplateError:
        google = _empty
    public = open_fonts.catalog()
    previous, other, rows = _merged
    if google is not previous or public is not other:
        rows = list(google)
        known = {row['family'] for row in google}
        rows.extend(row for row in public if row['family'] not in known)
        present = {row['family'] for row in rows}
        for name, _ in open_fonts.PINS:
            if name not in present:
                styles = [v for f,v in open_fonts.PINS if f==name]
                rows.append(dict(family=name, source='open', variants=styles, files=dict.fromkeys(styles)))
                present.add(name)
        _merged = google, public, rows
    return rows


def font_id(family, variant, source='google'):
    if source=='open':
        return f'open:{family}:{variant}'
    return f'google:{family}:{variant}'


def _normalized(value):
    value = re.sub(r'^[A-Z]{6}\+', '', str(value or ''))
    return re.sub(r'[^a-z0-9]', '', value.casefold())


def _variant_names(family, variant):
    weights = {
        '100':'Thin', '200':'ExtraLight', '300':'Light', '400':'Regular',
        '500':'Medium', '600':'SemiBold', '700':'Bold', '800':'ExtraBold', '900':'Black',
    }
    italic = variant.endswith('italic')
    weight = variant[:-6] if italic else variant
    if weight in ('regular',''):
        weight = '400'
    label = weights.get(weight, weight)
    suffixes = [label + ('Italic' if italic else '')]
    if weight == '400':
        suffixes.extend(['Italic','Oblique','RegularItalic'] if italic else ['', 'Regular'])
    if weight == '700':
        suffixes.append('BoldItalic' if italic else 'Bold')
    suffixes.append(weight+('Italic' if italic else ''))
    return {_normalized(family + suffix) for suffix in suffixes}


_name_index = (None, {})


def match_source_font(source_name):
    """Require one unambiguous family and variant from the active catalog."""
    global _name_index
    source = _normalized(source_name)
    if not source:
        return None
    catalog = combined()
    previous, index = _name_index
    if previous is not catalog:
        index = {}
        for family in catalog:
            name = family.get('family', '')
            for variant in family.get('variants', []):
                if variant not in family.get('files', {}):
                    continue
                for alias in _variant_names(name, variant):
                    index[alias] = None if alias in index else {
                        'id': font_id(name, variant, family.get('source','google')), 'family': name, 'variant': variant}
        _name_index = (catalog, index)
    match = index.get(source)
    if match and match['id'].startswith('open:'):
        try:
            detected = validate_font(download_font(match['id']))
            if _normalized(detected) not in _variant_names(match['family'], match['variant']):
                return None
        except TemplateError:
            return None
    return match


def _split_id(value):
    if not isinstance(value, str) or not value.startswith('google:'):
        raise TemplateError('Choose a valid Google Font.')
    try:
        family, variant = value[7:].rsplit(':', 1)
    except ValueError as exc:
        raise TemplateError('Choose a valid Google Font.') from exc
    if not family or not variant or len(value) > 240:
        raise TemplateError('Choose a valid Google Font.')
    return family, variant


def list_fonts(query='', limit=80, selected_ids=(),offset=0):
    query = str(query or '').strip().casefold()[:80]
    limit = max(1, min(int(limit), 120))
    selected = set(selected_ids or ())
    results = []
    selected_results = []
    for family in combined():
        name = family.get('family', '')
        if not isinstance(name, str) or (query and query not in name.casefold()):
            continue
        files = family.get('files', {})
        if not isinstance(files, dict):
            continue
        variants = family.get('variants', [])
        if family.get('slug') and query == name.casefold():
            variants = open_fonts.available_styles(family)
        for variant in variants:
            if variant not in files:
                continue
            identifier = font_id(name, variant, family.get('source','google'))
            item = {
                'id': identifier,
                'name': f'{name} · {variant.replace("regular", "Regular").replace("italic", " Italic").strip()}',
                'family': name,
                'variant': variant,
                'category': family.get('category', ''),
                'source': family.get('source','google'),
            }
            if identifier in selected:
                selected_results.append(item)
            elif offset:
                offset-=1
            elif len(results) < limit:
                results.append(item)
    known = {item['id'] for item in results}
    # Keep previously selected public styles visible when Google also offers the family.
    for fid in sorted(selected - {item['id'] for item in selected_results}):
        if fid.startswith('open:'):
            selected_results.append(dict(id=fid, name=fid[5:].replace(':',' · '), source='open'))
    return results + [item for item in selected_results if item['id'] not in known]


@lru_cache(maxsize=32)
def download_font(identifier):
    if isinstance(identifier, str) and identifier.startswith('open:'):
        if not re.fullmatch(r"open:[\w .'-]{1,96}:(?:regular|italic|[1-9]00(?:italic)?)", identifier):
            raise TemplateError('Choose a valid open font.')
        return open_fonts.download(*identifier.split(':')[1:])
    family_name, variant = _split_id(identifier)
    family = next((item for item in _catalog() if item.get('family') == family_name), None)
    url = family.get('files', {}).get(variant) if family else None
    if not isinstance(url, str):
        raise TemplateError('That Google Font style is no longer available. Choose another style.')
    parsed = urlparse(url.replace('http://', 'https://', 1))
    if parsed.scheme != 'https' or parsed.hostname != 'fonts.gstatic.com':
        raise TemplateError('Google Fonts returned an unsafe font location.')
    try:
        response = httpx.get(parsed.geturl(), timeout=20, follow_redirects=False)
        response.raise_for_status()
        data = response.content
    except Exception as exc:
        raise TemplateError('The selected Google Font could not be downloaded. Try again shortly.') from exc
    if len(data) > MAX_FONT_BYTES:
        raise TemplateError('The selected Google Font is too large to embed.')
    validate_font(data)
    return data
