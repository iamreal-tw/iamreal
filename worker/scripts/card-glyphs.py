# Reads the outlines of the characters the card's image draws out of the
# two typefaces (scripts/card-glyphs.ts runs it, with fonttools pinned).
#
# stdin:  {"fonts": [{"name", "path", "wght" (or null), "text"}]}
# stdout: {"<name>": {"unitsPerEm", "ascender", "descender",
#                     "glyphs": {"<character>": {"advance", "path"}}}}
#
# A path is the glyph's outline in the typeface's units, y up, as commands
# and numbers separated by spaces: M x y, L x y, Q x1 y1 x y, C x1 y1 x2 y2
# x y, Z. TrueType's implied points are made into one quadratic curve each
# (fontTools' BasePen). Numbers are rounded to a tenth of a unit. A digit
# is the one of the typeface's `tnum` feature where it has one: the page
# writes dates and ordinals with tabular figures.
import json
import sys

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont


def num(v):
    r = round(v, 1)
    return str(int(r)) if r == int(r) else str(r)


class PathPen(BasePen):
    def __init__(self, glyph_set):
        super().__init__(glyph_set)
        self.out = []

    def _moveTo(self, p):
        self.out += ["M", num(p[0]), num(p[1])]

    def _lineTo(self, p):
        self.out += ["L", num(p[0]), num(p[1])]

    def _qCurveToOne(self, p1, p2):
        self.out += ["Q", num(p1[0]), num(p1[1]), num(p2[0]), num(p2[1])]

    def _curveToOne(self, p1, p2, p3):
        self.out += ["C", num(p1[0]), num(p1[1]), num(p2[0]), num(p2[1]), num(p3[0]), num(p3[1])]

    def _closePath(self):
        self.out.append("Z")

    def _endPath(self):
        self.out.append("Z")


def tabular(font):
    """The single substitutions of the font's `tnum` feature: glyph name to glyph name."""
    if "GSUB" not in font:
        return {}
    gsub = font["GSUB"].table
    out = {}
    for record in gsub.FeatureList.FeatureRecord:
        if record.FeatureTag != "tnum":
            continue
        for index in record.Feature.LookupListIndex:
            lookup = gsub.LookupList.Lookup[index]
            for sub in lookup.SubTable:
                if lookup.LookupType == 7:
                    sub = sub.ExtSubTable
                mapping = getattr(sub, "mapping", None)
                if mapping:
                    out.update(mapping)
    return out


def read(spec):
    font = TTFont(spec["path"])
    location = None if spec["wght"] is None else {"wght": spec["wght"]}
    glyph_set = font.getGlyphSet(location=location)
    cmap = font.getBestCmap()
    tnum = tabular(font)
    hhea = font["hhea"]
    glyphs = {}
    for ch in sorted(set(spec["text"])):
        name = cmap.get(ord(ch))
        if name is None:
            raise SystemExit(f"{spec['name']}: no glyph for {ch!r}")
        if ch.isdigit() and name in tnum:
            name = tnum[name]
        glyph = glyph_set[name]
        pen = PathPen(glyph_set)
        glyph.draw(pen)
        glyphs[ch] = {"advance": round(glyph.width, 1), "path": " ".join(pen.out)}
    return {"unitsPerEm": font["head"].unitsPerEm, "ascender": hhea.ascent, "descender": hhea.descent, "glyphs": glyphs}


specs = json.load(sys.stdin)["fonts"]
json.dump({s["name"]: read(s) for s in specs}, sys.stdout, ensure_ascii=False, sort_keys=True)
