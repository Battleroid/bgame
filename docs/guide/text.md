# Text

Letters from a TrueType file: `pkg/bgame/src/assets/`, pure like the rest there.

```blood
let face = Typeface.from_ttf(bytes, FontLimits {})?
if face.has(letter) {
    let b = face.cover(letter, 24.0)                // whole pixels from the pen's place on the baseline, y down
    face.draw(letter, 24.0, mut pixels[at..], stride)   // b.width by b.height bytes, 0 to 255
    x += face.advance(letter, 24.0)                 // not rounded
}
```

| File | What |
|---|---|
| `font.blood` | `Typeface.from_ttf`, `has`, `advance`, `ascent`, `descent`, `metrics`; `FontError`, `FontLimits` |
| `glyph.blood` | `cover` and `draw`: one letter at a size in pixels, as gray coverage |

- **Only `from_ttf` can fail.** It reads and checks the outline of every letter, so the rest neither fails nor allocates. `FontError` says which table is wrong and at which byte of it. One bad letter refuses the font.
- **A letter that the font lacks** is as wide as the font's sign for that, and drawn as it. Ask `has` first to do something else.
- **Coverage** is the area within each pixel, worked out and not sampled, of the outline with its curves cut into lines that are at most 0.002 pixels off. Winding is nonzero. In a pixel that the edges of two contours cross, their areas are added, up to 1. Where contours lie over each other (a ring on an A, variable fonts) that is too much, by up to 110 of 255 in single pixels. FreeType does the same, unless the font marks the glyph as overlapping.

## What is taken from the font

- **Tables:** `head`, `maxp`, `hhea`, `hmtx`, `loca`, `glyf` and `cmap` (Unicode in format 12, else 4) have to be there. `OS/2` is read if it is.
- **`Unsupported`:** outlines in `CFF` (most `.otf`), WOFF, collections, and fonts of symbols whose `cmap` isn't Unicode (Wingdings).
- **Ignored:** instructions for hinting, axes of variable fonts, and contours of one point, which many fonts use to put marks on.

## Beside a browser's canvas

Measured in Chrome 159 on Windows with the fonts of the tests, `fillText` and `measureText`.

| | Chrome | Here |
|---|---|---|
| size | `font: 24px` is an em of 24 pixels | the same: `units * size / units_per_em` |
| width of a letter | the advance, not rounded | the same |
| place, across | each letter is drawn at the nearest quarter of a pixel, a middle to the right | `draw` puts the pen on a whole pixel |
| place, down | the baseline to the nearest whole pixel, a middle down | the caller's: `floor(y + 0.5)` |
| `fontBoundingBoxAscent`, `Descent` | of `hhea`, or `OS/2` if it has USE_TYPO_METRICS, each rounded | the same, not rounded: round `ascent` and `descent` |
| `line-height: normal` in CSS | both of these plus the gap, rounded by itself | from `metrics` in the same way |
| `actualBoundingBox…` | whole pixels, up to one or two more than the ink | `cover`: the pixels that the ink touches |
| pairs (kerning), ligatures | applied, where the font has them | not yet |
| a letter that the font lacks | from another font | the font's sign for it |

- **Chrome's letters are heavier.** On Windows it smears edges sideways by about a tenth of a pixel, then changes gray by the color of the text. Black text is close to ours: 7 of 255 off on average over the pixels of a letter. White text is much bolder: 26 on average, and half covered is drawn as 187. `pow(coverage, 0.42)` in the shader brings that to 10. The curve is for white alone; other colors lie between. Other systems weren't measured.
- **Blending:** a canvas mixes the bytes of sRGB. A target in an sRGB format mixes in linear light, where light text on dark looks bolder and dark text thinner.

## Speed

`blood bench -k bench_text`, on one core: reading a font of 129 letters 67 µs, drawing the 95 letters of ASCII at 24 pixels 334 µs, so 3.5 µs each. Both took about twice as long while the PC was busy with other builds. A letter whose box has more than about 8,000 pixels (90 by 90) is drawn in pieces, and each piece looks at all points: an @ of Arial takes 1.5 ms at a size of 1000 and 31 ms at 4000. For fonts from strangers lower `glyph_points`: 10,000 of them, all zigzag, take a second at 1000.

## Tests

- `python pkg/bgame/src/assets/fixtures/font.py DejaVuSans.ttf` writes `fonts_tests.blood`: a part of DejaVu Sans (its license lies beside), a font of our own with everything rare, and what must come out. Grays are from pixels cut out of the outlines in double precision, equal to 1 of 255, and from FreeType drawing 16 times as large, equal to 2, but where contours lie over each other.
- `blood test -k "mangled font" --fuzz 60s`.
