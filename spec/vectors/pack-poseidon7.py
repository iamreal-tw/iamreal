"""Print a width's round constants, then its MDS rows, as 32-byte hex words."""
import ast
import sys
from pathlib import Path

lines = Path(sys.argv[1]).read_text().splitlines()
constants = ast.literal_eval(lines[lines.index("Round constants for GF(p):") + 1])
matrix = ast.literal_eval(lines[lines.index("MDS matrix:") + 1])
width = len(matrix)
assert width in (3, 4) and len(constants) == 54 * width
assert all(len(row) == width for row in matrix)
for word in constants + [entry for row in matrix for entry in row]:
    print(f"{int(word, 16):064x}")
