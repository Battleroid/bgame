"""What FreeType and HarfBuzz make of the test fonts. font.py starts it, on Linux: a job on stdin, the answer on stdout."""
import ctypes as c, json, sys

job = json.load(sys.stdin)
ft, hb = c.CDLL('libfreetype.so.6'), c.CDLL('libharfbuzz.so.0')
L, I, P, S = c.c_long, c.c_int, c.c_void_p, c.c_short
rec = lambda name, *f: type(name, (c.Structure,), {'_fields_': [(f'f{i}' if not isinstance(x, tuple) else x[0], x if not isinstance(x, tuple) else x[1]) for i, x in enumerate(f)]})
Bitmap = rec('Bitmap', ('rows', c.c_uint), ('width', c.c_uint), ('pitch', I), ('buffer', c.POINTER(c.c_ubyte)), c.c_ushort, c.c_ubyte, c.c_ubyte, P)
Slot = rec('Slot', P, P, P, c.c_uint, P, P, L * 8, L, L, L * 2, I, ('bitmap', Bitmap), ('left', I), ('top', I), ('outline', c.c_byte * 40))
Face = rec('Face', L, L, L, L, L, P, P, I, P, I, P, P, P, L * 4, c.c_ushort, S, S, S, S, S, S, S, ('glyph', c.POINTER(Slot)))
library = P(); assert ft.FT_Init_FreeType(c.byref(library)) == 0
ft.FT_New_Face.argtypes = [P, c.c_char_p, L, c.POINTER(c.POINTER(Face))]; ft.FT_Get_Char_Index.argtypes = [P, c.c_ulong]
ft.FT_Outline_Translate.argtypes = [P, L, L]; ft.FT_Render_Glyph.argtypes = [P, I]


def drawing(name, letter, px, shift, fine=16):
    """Drawn `fine` times as large, and the mean of each square: at the size itself FreeType puts points on 64ths of a pixel and lines
    for curves up to a 16th beside them, which is off by up to 20 of 255."""
    (left, top, width, height), gray = drawn(name, letter, px * fine, shift * fine)
    x0, x1, y0, y1 = left // fine, -(-(left + width) // fine), -top // fine, -(-(height - top) // fine)
    sums = [0] * ((x1 - x0) * (y1 - y0))
    for y in range(height):
        for x in range(width): sums[((y - top) // fine - y0) * (x1 - x0) + (x + left) // fine - x0] += gray[y * width + x]
    return [x0, -y0, x1 - x0, y1 - y0], [int(s / fine ** 2 + 0.5) for s in sums]


def drawn(name, letter, px, shift):
    f = c.POINTER(Face)(); assert ft.FT_New_Face(library, f'{job["folder"]}/{name.lower()}.ttf'.encode(), 0, c.byref(f)) == 0
    assert ft.FT_Set_Pixel_Sizes(f, 0, px) == 0
    # Without hinting and without the pictures some fonts have.
    assert ft.FT_Load_Glyph(f, ft.FT_Get_Char_Index(f, ord(letter)), 2 | 8) == 0
    g = f.contents.glyph
    ft.FT_Outline_Translate(c.byref(g.contents.outline), round(shift * 64), 0)
    assert ft.FT_Render_Glyph(g, 0) == 0
    b = g.contents.bitmap
    return [g.contents.left, g.contents.top, b.width, b.rows], [b.buffer[y * b.pitch + x] for y in range(b.rows) for x in range(b.width)]


for n, r in (('hb_blob_create', P), ('hb_face_create', P), ('hb_font_create', P), ('hb_buffer_create', P), ('hb_buffer_get_glyph_positions', P)): getattr(hb, n).restype = r


def places(name, gpos, text):
    data = open(f'{job["folder"]}/{name.lower()}.ttf', 'rb').read()
    if not gpos: data = data.replace(b'GPOS', b'XPOS', 1)
    font = P(hb.hb_font_create(P(hb.hb_face_create(P(hb.hb_blob_create(data, len(data), 0, None, None)), 0))))
    b = P(hb.hb_buffer_create()); raw = text.encode()
    hb.hb_buffer_add_utf8(b, raw, len(raw), 0, len(raw)); hb.hb_buffer_guess_segment_properties(b); hb.hb_shape(font, b, None, 0)
    n = c.c_uint(); at = hb.hb_buffer_get_glyph_positions(b, c.byref(n)); assert n.value == len(text)
    p = c.cast(P(at), c.POINTER(c.c_int32 * 5)); out, pen = [], 0
    # An advance and an offset: `kern` is shared between both letters, half as either.
    for i in range(n.value): out.append(pen + p[i][2]); pen += p[i][0]
    return [*out, pen]


json.dump({'drawings': [drawing(*d) for d in job['drawings']], 'lines': [(n, g, t, places(n, g, t)) for n, all in job['lines'].items() for g in (True, False) for t in all]}, sys.stdout)
