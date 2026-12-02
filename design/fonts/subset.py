# Writes the subsets of GenRyuMin2 TW Bold that charset.txt lists; subset.sh
# downloads what it reads and runs it (README.md).
#
#   python subset.py <source .otf> <slicing strategy> <design/fonts/>
#
# - GenRyuMin2TW-B.otf: every character of charset.txt in one OpenType file,
#   as the source is, for the apps (Android's text stack reads no WOFF2).
# - web/GenRyuMin2TW-B.NNN.woff2: the same characters cut into slices for
#   the pages, and web/GenRyuMin2TW-B.css, one @font-face per slice with its
#   unicode-range: a page downloads only the slices of the characters it
#   shows. The slices are Google Fonts' for Traditional Chinese (the
#   slicing strategy, a text proto of googlefonts/nam-files), each cut down
#   to the characters of charset.txt: NNN is its priority there, 001 the
#   characters used most; 000 holds what that strategy has in no slice.
#   A slice none of charset.txt is in is not written.
# - Each keeps the name table's records 0 to 6 (fonttools' default), 13
#   (the licence) and 14 (the licence's URL): the OFL asks that every copy
#   of the font carries its copyright notice and licence.
# - The same charset.txt gives the same bytes: the source's timestamps are kept
#   (as pyftsubset keeps them), and brotli compresses the same input the same way.
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

FAMILY = "GenRyuMin2 TW"
STEM = "GenRyuMin2TW-B"
LINE = re.compile(r"U\+([0-9A-F]{4,6})(?: (.))?")


def charset(path: Path) -> list[int]:
    """The code points of charset.txt, in its order; a line that is not one exits."""
    out: list[int] = []
    for n, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if line == "" or line.startswith("#"):
            continue
        m = LINE.fullmatch(line)
        bare_ok = m is not None and (m[2] is not None or chr(int(m[1], 16)).isspace())
        if m is None or not bare_ok or (m[2] is not None and ord(m[2]) != int(m[1], 16)):
            sys.exit(f"{path}:{n}: not a line of U+<code point> <character>: {line!r}")
        out.append(int(m[1], 16))
    if len(set(out)) != len(out):
        sys.exit(f"{path}: a code point is listed twice")
    return out


def slices(strategy: Path) -> list[list[int]]:
    """The slicing strategy's subsets, most used first: the file lists them least used first."""
    text = strategy.read_text(encoding="utf-8")
    blocks = text.split("subsets {")[1:]
    return [[int(c) for c in re.findall(r"codepoints:\s*(\d+)", b)] for b in reversed(blocks)]


def unicode_range(points: list[int]) -> str:
    """The code points as CSS unicode-range, runs written as ranges."""
    parts: list[str] = []
    points = sorted(points)
    i = 0
    while i < len(points):
        j = i
        while j + 1 < len(points) and points[j + 1] == points[j] + 1:
            j += 1
        parts.append(f"U+{points[i]:X}" if i == j else f"U+{points[i]:X}-{points[j]:X}")
        i = j + 1
    return ", ".join(parts)


def write(source: Path, points: set[int], out: Path, flavor: str | None) -> None:
    font = TTFont(source, recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    # Not the mirror image of a character asked for (< for >, 》 for 《): each
    # file has the characters it is given and no other, so that a slice
    # has the characters of its unicode-range only.
    options.bidi_closure = False
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=points)
    subsetter.subset(font)
    font.flavor = flavor
    font.save(out)


def main() -> None:
    source, strategy, fonts_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    chars = charset(fonts_dir / "charset.txt")
    have = TTFont(source).getBestCmap()
    absent = [c for c in chars if c not in have]
    if absent:
        sys.exit("charset.txt lists characters GenRyuMin2 TW does not have: " + " ".join(f"U+{c:04X}" for c in absent))
    wanted = set(chars)

    write(source, wanted, fonts_dir / f"{STEM}.otf", None)

    web = fonts_dir / "web"
    web.mkdir(exist_ok=True)
    for old in web.glob(f"{STEM}.*.woff2"):
        old.unlink()
    placed: set[int] = set()
    # (the slice's number, its code points), the number as the file names it
    kept_slices: list[tuple[str, list[int]]] = []
    for priority, points in enumerate(slices(strategy), 1):
        ours = [c for c in points if c in wanted and c not in placed]
        placed.update(ours)
        if ours:
            kept_slices.append((f"{priority:03d}", ours))
    rest = [c for c in chars if c not in placed]
    if rest:
        kept_slices.insert(0, ("000", rest))

    rules = ["/* Written by design/fonts/subset.sh from charset.txt: change that and run it, not this file. */\n"]
    for name, points in kept_slices:
        file = f"{STEM}.{name}.woff2"
        write(source, set(points), web / file, "woff2")
        rules.append(
            "@font-face {\n"
            f'  font-family: "{FAMILY}";\n'
            "  font-weight: 700;\n"
            "  font-style: normal;\n"
            "  font-display: swap;\n"
            f'  src: url("{file}") format("woff2");\n'
            f"  unicode-range: {unicode_range(points)};\n"
            "}\n"
        )
    (web / f"{STEM}.css").write_text("".join(rules), encoding="utf-8")
    print(f"{len(wanted)} characters: {STEM}.otf, and {len(kept_slices)} slices in web/")


main()
