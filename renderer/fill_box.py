"""Size a single line by its painted glyphs, including accents and italic overhangs."""
import io
import math

import fitz
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

from .engine import TemplateError


def measure(value, face, data, label):
    """Return ink bounds and advance at one point. Cache outlines only within this run."""
    bounds = fitz.Rect()
    advance = 0.
    with TTFont(io.BytesIO(data)) as font:
        glyphs = font.getGlyphSet()
        cmap = font.getBestCmap()
        unit = 1 / font['head'].unitsPerEm
        cache = {}
        for char in value:
            code = ord(char)
            if code not in cmap or not face.has_glyph(code, fallback=False):
                raise TemplateError(f'{label}: the approved font does not include {char!r}.')
            if code not in cache:
                pen = BoundsPen(glyphs)
                glyphs[cmap[code]].draw(pen)
                cache[code] = pen.bounds
            if cache[code]:
                left, bottom, right, top = cache[code]
                bounds |= fitz.Rect(advance+left*unit, -top*unit, advance+right*unit, -bottom*unit)
            advance += face.glyph_advance(code)
    return bounds, advance


def fit(field, runs):
    """Calculate one size and baseline for all runs without changing the saved rules."""
    bounds = fitz.Rect()
    advance = 0.
    for value, face, data, _ in runs:
        ink, width = measure(value, face, data, field['label'])
        if not ink.is_empty:
            bounds |= ink + (advance, 0, advance, 0)
        advance += width
    if bounds.is_empty:
        raise TemplateError(f"{field['label']}: enter visible text.")
    # Leave a fraction of a point for PDF rounding and antialiasing.
    pad = min(.5, field['height']*.02, field['width']*.02)
    width, height = field['width']-2*pad, field['height']-2*pad
    limit = min(200, width/bounds.width, height/bounds.height)
    minimum = field['min_font_size']
    if limit < minimum:
        raise TemplateError(f"{field['label']} does not fit at {minimum:g} pt. Shorten the text or enlarge the box.")
    size = max(minimum, math.floor(limit*100)/100)
    align = {'left':0,'center':.5,'right':1}[field['alignment']]
    x = field['x'] + pad + (width-size*bounds.width)*align - size*bounds.x0
    y = field['y'] + (field['height']-size*(bounds.y0+bounds.y1))/2
    return size, x, y
