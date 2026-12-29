"""Read-only first-page previews for a member's published designs."""
import fitz
from .engine import b64, unb64, render, resolve_values, TemplateError


def member_art(bundle, profile, photo=None, thumbnail=True):
    fields = bundle['fields']
    defaults = {}
    portraits = set()
    for field in fields:
        key, source, style = field['variable_name'], field['data_source'], field['style_metadata']
        defaults[key] = (profile.get(source[5:]) if source.startswith('user.') else None) or style.get('default_value', '')
        if (field['user_editable'] and style.get('box_kind') == 'image'
                and key.upper() == 'HEADSHOT'):
            portraits.add(key)
            if photo:
                defaults[key] = photo
    editable = {f['variable_name']: defaults[f['variable_name']] for f in fields if f['user_editable']}
    try:
        values = resolve_values(fields, editable, profile)
        pdf, _ = render(bundle, values, 'proof')
        sample = False
    except TemplateError:
        # A missing photo, required custom input or text fit issue must not block the editor.
        pdf, sample = unb64(bundle['master']), True
    with fitz.open(stream=pdf, filetype='pdf') as doc:
        page = doc[0]
        zoom = min(3, (480 if thumbnail else 1000) / max(page.rect.width, page.rect.height))
        image = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        result = {'preview': b64(image.tobytes('png')), 'sample': sample,
                  'accepts_headshot': bool(portraits)}
    if not thumbnail:
        result['values'] = defaults
    return result
