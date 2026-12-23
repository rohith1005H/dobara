# Makes src/fonts/*.woff2 (see src/fonts.css), except rupee.woff2: the Indic fonts cut down to the fixed words the site always shows
# (again-*), and each script's whole font in the weights and widths the site uses. Needed only when those words change (`npm run check` says
# so) or a style below 500, above 800 or wider than 100% appears. In a throwaway environment: pip install fonttools brotli uharfbuzz; python web/scripts/again-fonts.py
import io, re
from pathlib import Path
import uharfbuzz as hb
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

WEB = Path(__file__).resolve().parent.parent
read = lambda f: (WEB / 'src' / f).read_text()
# The same three places as in mock/assets.check.ts.
TEXT = ' '.join([re.search(r'const LINES.*?\n\]', read('Login.tsx'), re.S)[0], re.search(r'export const LANGS = \{.*?\}', read('api.ts'))[0], *re.findall(r'words: \[\[.*', read('swarm/show.ts'))]).replace('\\n', ' ')
LOOKS = [{'wght': w, 'wdth': d} for w in (500, 600, 650, 700, 750, 800) for d in (75, 80, 85, 88, 100)]      # some letters change shape when bold or narrow

def load(path):
    t = TTFont(path); t.flavor = None; o = io.BytesIO(); t.save(o)
    return hb.Font(hb.Face(o.getvalue()))

def shape(font, word, look, seen=None):
    font.set_variations(look); buf = hb.Buffer(); buf.add_str(word); buf.guess_segment_properties()
    if seen is not None:      # letters that exist only halfway, before they join, are needed too
        buf.set_message_func(lambda m: 'lookup' in str(m) and seen.update(i.codepoint for i in buf.glyph_infos) or True)
    hb.shape(font, buf); ids = [i.codepoint for i in buf.glyph_infos]; assert 0 not in ids, word
    if seen is not None: seen.update(ids)
    return [(*font.get_glyph_extents(i), p.x_advance, p.x_offset, p.y_offset) for i, p in zip(ids, buf.glyph_positions)]

everything = []
for script, chars in {'devanagari': '\u0900-\u097f', 'tamil': '\u0b80-\u0bff', 'telugu': '\u0c00-\u0c7f'}.items():
    words = sorted(set(re.findall(f'[{chars}\u200c\u200d]+', TEXT))); everything += words
    source = WEB / f'node_modules/@fontsource-variable/anek-{script}/files/anek-{script}-{script}-wdth-normal.woff2'; out = WEB / f'src/fonts/again-{script}.woff2'
    font, seen = load(source), {0}
    for w in words:
        for look in LOOKS: shape(font, w, look, seen)
    o = subset.Options(); o.layout_features = ['*']; o.layout_closure = False; o.flavor = 'woff2'; o.notdef_outline = True
    f = subset.load_font(source, o); s = subset.Subsetter(o); s.populate(gids=seen, unicodes={ord(c) for c in ''.join(words)}); s.subset(f); subset.save_font(f, out, o)
    small = load(out)
    for w in words:
        for look in LOOKS:
            for a, b in zip(shape(font, w, look), shape(small, w, look), strict=True): assert all(abs(p - q) <= 2 for p, q in zip(a, b)), (w, look)
    print(script, len(words), 'words', len(seen), 'glyphs', out.stat().st_size, 'bytes')
(WEB / 'src/fonts/again.txt').write_text('\n'.join(everything) + '\n')

for script, kind in {'latin': 'wdth', 'devanagari': 'wght', 'tamil': 'wght', 'telugu': 'wght'}.items():
    source = WEB / f'node_modules/@fontsource-variable/anek-{script}/files/anek-{script}-{script}-{kind}-normal.woff2'; out = WEB / f'src/fonts/{script}.woff2'
    f = instancer.instantiateVariableFont(TTFont(source), {'wght': (500, 800)} | ({'wdth': (75, 100)} if kind == 'wdth' else {})); f.flavor = 'woff2'; f.save(out)
    font, small, ids = load(source), load(out), range(len(f.getGlyphOrder()))
    for look in LOOKS:      # the very same letters
        font.set_variations(look); small.set_variations(look)
        for i in ids: assert font.get_glyph_h_advance(i) == small.get_glyph_h_advance(i) and all(abs(p - q) <= 1 for p, q in zip(font.get_glyph_extents(i), small.get_glyph_extents(i))), (script, i, look)
    print(script, len(ids), 'glyphs', source.stat().st_size, '->', out.stat().st_size, 'bytes')
