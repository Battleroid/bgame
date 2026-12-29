"""Writes fonts_tests.blood: two small fonts, and what has to come out of them, worked out by others.

    python pkg/bgame/src/assets/fixtures/font.py DejaVuSans.ttf [FOLDER]

Needs fontTools, and on Linux (or in WSL) FreeType and HarfBuzz, for font_known.py. FOLDER gets the fonts as files.

LETTERS is a part of DejaVu Sans, whose license is in font-license.txt. ODD is ours, with one of everything that fonts do rarely.
"""
import base64, io, json, math, os, subprocess, sys, tempfile
from fontTools import subset
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent
from fontTools.ttLib.tables._k_e_r_n import KernTable_format_0

here = os.path.dirname(os.path.abspath(__file__))
TEXT = ''.join(map(chr, range(32, 127))) + 'ÄÖÜäöüßéñçÅ—’“”€АВГТУатуΑΤΥοα'


def letters(path):
    o = subset.Options()
    o.hinting, o.layout_features, o.legacy_kern, o.notdef_outline, o.name_IDs, o.glyph_names = False, ['kern'], True, True, [], False
    f = TTFont(path)
    s = subset.Subsetter(o); s.populate(text=TEXT); s.subset(f)
    for tag in ('FFTM', 'GDEF', 'MATH', 'gasp', 'GlyphOrder', 'GSUB'):
        if tag in f: del f[tag]
    f['name'] = newTable('name'); f['name'].names = []
    for i, n in enumerate(['', 'bgame test letters', 'Regular', 'bgame test letters', 'bgame test letters', '1', 'bgame-test-letters']):
        if n: f['name'].setName(n, i, 3, 1, 0x409)
    f['head'].modified = f['head'].created
    return saved(f)


def saved(f):
    f.recalcTimestamp = False
    b = io.BytesIO(); f.save(b); return b.getvalue()


def contour(pen, points):
    """Points as (x, y) on the curve or (x, y, 0) beside it."""
    on = [p for p in points if len(p) == 2]
    if not on: pen.qCurveTo(*[p[:2] for p in points], None); pen.closePath(); return
    k = points.index(on[0]); points = points[k:] + points[:k]; off = []
    pen.moveTo(points[0])
    for p in points[1:] + points[:1]:
        if len(p) == 3: off.append(p[:2]); continue
        if off: pen.qCurveTo(*off, p)
        else: pen.lineTo(p)
        off = []
    pen.closePath()


def odd():
    order = ['.notdef', 'space', 'square', 'ring', 'blob', 'diamond', 'pair', 'nested', 'met', 'far', 'thin']
    def drawn(*contours):
        pen = TTGlyphPen(None)
        for c in contours: contour(pen, c)
        return pen.glyph()
    def made(*parts):
        g = Glyph(); g.numberOfContours = -1; g.components = []
        for name, more in parts:
            c = GlyphComponent(); c.glyphName, c.flags = name, more.pop('flags', 0); c.__dict__.update({'x': 0, 'y': 0, **more}); g.components.append(c)
            if 'firstPt' in more: del c.x, c.y
        return g
    square = [(0, 0), (0, 500), (500, 500), (500, 0)]
    glyphs = {
        '.notdef': drawn([(50, 0), (50, 700), (450, 700), (450, 0)]), 'space': Glyph(), 'square': drawn(square),
        'ring': drawn([(0, 0), (0, 600), (600, 600), (600, 0)], [(150, 150), (450, 150), (450, 450), (150, 450)]),
        # Not one point of it is on the curve.
        'blob': drawn([(0, 0, 0), (0, 700, 0), (700, 700, 0), (700, 0, 0)]),
        'diamond': drawn([(300, -100), (0, 200), (300, 500), (600, 200)]),
        # Side by side, the second at half the size and turned by a quarter.
        'pair': made(('square', {}), ('diamond', {'x': 700, 'y': 100, 'transform': [[0, 0.5], [-0.5, 0]]})),
        'nested': made(('pair', {'transform': [[0.5, 0], [0, 0.5]], 'x': 100, 'y': 100, 'flags': 0x0800}), ('blob', {'transform': [[0.25, 0], [0, 0.75]], 'x': -40, 'y': 300})),
        # The third point of what is there, and the first of the new one. It stands as its first square does, whatever hmtx says.
        'met': made(('square', {'flags': 0x0200}), ('square', {'firstPt': 2, 'secondPt': 0})),
        # Far left and below, beside where hmtx says that it begins.
        'far': drawn([(-900, -800), (-900, -700), (-300, -700), (-300, -800)]),
        # With a point by itself, as many fonts have to put marks on, which isn't ink.
        'thin': drawn([(-300, 900)], [(0, 0), (1, 700), (2, 0)]),
    }
    fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(order)
    names = dict(zip([32, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x416, 0x1F600], order[1:]))
    # Two more letters for glyphs: one that all scripts share, and a Cyrillic one that looks like the Latin.
    fb.setupCharacterMap(names | {0x21: 'ring', 0x410: 'square'}); fb.setupGlyf(glyphs)
    glyf = fb.font['glyf']
    fb.setupHorizontalMetrics({n: ([500, 250, 550, 650, 700, 600, 1100, 900, 900, 600, 600][i], getattr(glyf[n], 'xMin', 0) if n not in ('far', 'met') else 20) for i, n in enumerate(order)})
    fb.setupHorizontalHeader(ascent=910, descent=-240, lineGap=33); fb.setupNameTable({'familyName': 'bgame test odd', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, sTypoLineGap=90, usWinAscent=1000, usWinDescent=300); fb.setupPost(keepGlyphNames=False)
    f = fb.font
    addOpenTypeFeaturesFromString(f, """
      languagesystem DFLT dflt; languagesystem latn dflt; languagesystem cyrl dflt;
      @round = [ring blob]; @flat = [square diamond];
      lookup single { pos square ring -50; pos square blob <0 12 -70 0>; pos far square -5; } single;
      lookup many useExtension { pos @flat @round -20; pos @round @flat 30; pos ring diamond 0; subtable; pos square diamond -9; } many;
      lookup other { pos far square 44; } other;
      feature kern { script latn; lookup single; lookup many; script cyrl; lookup other; } kern;""")
    f['kern'] = newTable('kern'); f['kern'].version = 0; f['kern'].kernTables = []
    for table in ({('square', 'ring'): -111, ('ring', 'square'): 12, ('far', 'square'): 7}, {('square', 'ring'): 11}):
        k = KernTable_format_0(); k.version, k.coverage, k.apple, k.tupleIndex, k.kernTable = 0, 1, False, None, table; f['kern'].kernTables.append(k)
    f['head'].created = f['head'].modified = 3000000000
    return saved(f)


# --- Exact areas, in doubles: each pixel cuts the outline, and what is left is measured --------------------------------------

def curves(font, name, shift, scale):
    points, ends, flags = font['glyf'][name].getCoordinates(font['glyf'])
    owner = next((c.glyphName for c in getattr(font['glyf'][name], 'components', []) if c.flags & 0x0200), name)
    by = font['hmtx'][owner][1] - font['glyf'][owner].xMin
    place = lambda p: ((p[0] + by) * scale + shift, -p[1] * scale)
    out, begin = [], 0
    for end in ends:
        c = [(tuple(points[i]), flags[i] & 1) for i in range(begin, end + 1)]; begin = end + 1
        if len(c) == 1: continue
        # A point on the curve between any two that aren't.
        full = [x for p, q in zip(c, c[1:] + c[:1]) for x in ([p] if p[1] or q[1] else [p, (tuple((p[0][k] + q[0][k]) / 2 for k in (0, 1)), 1)])]
        k = next(i for i, p in enumerate(full) if p[1]); full = full[k:] + full[:k] + [full[k]]
        line = []
        for i, (p, on) in enumerate(full):
            if on: line.append(place(p)); continue
            a, e = full[i - 1][0], full[i + 1][0]
            line += [place(tuple((1 - t) ** 2 * a[k] + 2 * (1 - t) * t * p[k] + t * t * e[k] for k in (0, 1))) for t in (j / 400 for j in range(1, 400))]
        out.append(line)
    return out


def cut(poly, axis, limit, keep_less):
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        ia, ib = (a[axis] <= limit) == keep_less or a[axis] == limit, (b[axis] <= limit) == keep_less or b[axis] == limit
        if ia: out.append(a)
        if ia != ib:
            t = (limit - a[axis]) / (b[axis] - a[axis]); p = [0, 0]; p[axis] = limit; p[1 - axis] = a[1 - axis] + t * (b[1 - axis] - a[1 - axis]); out.append(tuple(p))
    return out


area = lambda p: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2 if len(p) > 2 else 0


def exact(font, letter, px, shift):
    name = font.getBestCmap()[ord(letter)]
    lines = curves(font, name, shift, px / font['head'].unitsPerEm)
    xs, ys = [p[0] for c in lines for p in c], [p[1] for c in lines for p in c]
    x0, x1, y0, y1 = math.floor(min(xs)), math.ceil(max(xs)), math.floor(min(ys)), math.ceil(max(ys))
    gray = []
    for y in range(y0, y1):
        row = [cut(cut(c, 1, y, False), 1, y + 1, True) for c in lines]
        for x in range(x0, x1):
            gray.append(math.floor(min(1, abs(sum(area(cut(cut(c, 0, x, False), 0, x + 1, True)) for c in row if c))) * 255 + 0.5))
    return [x0, -y0, x1 - x0, y1 - y0], gray


# --- Writing ------------------------------------------------------------------------------------------------------------------

def main():
    fonts = {'LETTERS': letters(sys.argv[1]), 'ODD': odd()}
    folder = sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp()
    for n, b in fonts.items(): open(os.path.join(folder, f'{n.lower()}.ttf'), 'wb').write(b)
    drawings = [(n, c, px, shift) for n, all, sizes in (('LETTERS', 'aAgS&@Äi%€У', ((12, 0), (16, 0.25), (33, 0.5))), ('ODD', 'ABCDEFG😀', ((10, 0), (16, 0.75), (37, 0)))) for c in all for px, shift in sizes]
    lines = {'LETTERS': ['AVATAR To. Ty, "LT" W.', 'We’ll “Try” 11 fl.', 'Äußerst: ÖV, ÜA', 'ГА, ТАТУ. АВ', '“АУ”', 'ΑΥΤο', 'P.A.V-A/V 0123'], 'ODD': ['AB AC AD', 'BA CA BD CD', '!A!D!', '!А!', 'ЖА', 'GG  GA😀']}
    job = {'folder': folder, 'drawings': drawings, 'lines': lines}
    linux = lambda p: subprocess.run(['wsl', 'wslpath', p.replace('\\', '/')], capture_output=True, text=True).stdout.strip() if os.name == 'nt' else p
    job['folder'] = linux(folder)
    r = subprocess.run([*(['wsl'] if os.name == 'nt' else []), 'python3', linux(os.path.join(here, 'font_known.py'))], input=json.dumps(job), capture_output=True, text=True, encoding='utf8')
    if r.returncode: sys.exit(r.stderr)
    known = json.loads(r.stdout)
    out = ["/// Made by `python pkg/bgame/src/assets/fixtures/font.py`: don't edit. Two small fonts as Base64, and what has to come out of them:\n/// drawings by FreeType and by cutting pixels out of the outlines in doubles, and places by HarfBuzz.\n///\n/// `LETTERS` is a part of DejaVu Sans, changed and renamed. Its copyright and license are in `fixtures/font-license.txt`.\nnamespace bgame\n"]
    for n, b in fonts.items(): out.append(f'priv const {n}: str = "{base64.b64encode(b).decode()}"\n')
    pool, rows = [], []
    for d, (box, gray) in zip(drawings, known['drawings']):
        n, c, px, shift = d
        mine, exactly = exact(TTFont(io.BytesIO(fonts[n])), c, px, shift)
        rows.append(f"    KnownGlyph {{ odd: {'true' if n == 'ODD' else 'false'}, letter: {ord(c)}, px: {px:.1f}, shift: {shift:.2f}, exact: KnownDrawing {{ left: {mine[0]}, top: {mine[1]}, width: {mine[2]}, height: {mine[3]}, at: {len(pool)} }}, freetype: KnownDrawing {{ left: {box[0]}, top: {box[1]}, width: {box[2]}, height: {box[3]}, at: {len(pool) + len(exactly)} }} }}")
        pool += exactly + gray
    out.append(f'priv const KNOWN_GLYPHS: [KnownGlyph; {len(rows)}] = [\n' + '\n'.join(rows) + '\n]\n')
    out.append(f'/// The grays of all drawings.\npriv const KNOWN_GRAYS: str = "{base64.b64encode(bytes(pool)).decode()}"\n')
    rows = [f"    KnownLine {{ odd: {'true' if n == 'ODD' else 'false'}, gpos: {'true' if gpos else 'false'}, text: {json.dumps(t, ensure_ascii=False)}, places: \"{' '.join(map(str, p))}\" }}" for n, gpos, t, p in known['lines']]
    out.append(f'/// Where each letter begins and the last one ends, in font units.\npriv const KNOWN_LINES: [KnownLine; {len(rows)}] = [\n' + '\n'.join(rows) + '\n]')
    path = os.path.join(here, '..', 'fonts_tests.blood')
    open(path, 'w', newline='\n', encoding='utf8').write('\n'.join(out) + '\n')
    print({n: len(b) for n, b in fonts.items()}, len(pool), 'grays,', os.path.getsize(path), 'bytes in all')


main()
