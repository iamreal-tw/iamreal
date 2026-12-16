"""Emit circom compile-time functions for the two published parameter tables."""

from pathlib import Path

root = Path(__file__).resolve().parents[2] / "spec/vectors"
tables = {}
for width in (3, 4):
    words = (root / f"poseidon7-t{width}.txt").read_text().splitlines()
    if len(words) != 54 * width + width * width:
        raise ValueError(f"wrong parameter count for width {width}")
    tables[width] = ["0x" + word for word in words]

print("pragma circom 2.2.3;")
for name in ("RoundConstants", "MixMatrix"):
    print(f"function {name}(t) {{")
    print("    assert(t == 3 || t == 4);")
    for width, words in tables.items():
        cut = 54 * width
        selected = words[:cut] if name == "RoundConstants" else words[cut:]
        branch = "if (t == 3)" if width == 3 else "else"
        print("    " + branch + " { return [" + ", ".join(selected) + "]; }")
    print("}")
