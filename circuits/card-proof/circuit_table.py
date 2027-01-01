"""The circuit table of spec/proof-verification.md, for the scripts of this directory.

Rows are appended: the last row of an issuer is the one these sources build,
whatever its name in the table ("Source and rebuilding").
"""

import re
from typing import NamedTuple

ROW = re.compile(
    r"\| `(card_proof_\w+)` \| `(G\d+)` \| (\d+) \| (\d+) \| `([0-9a-f]{64})` \| `([0-9a-f]{40})` \|"
)


class Row(NamedTuple):
    name: str
    issuer: str
    public_inputs: int
    proof_bytes: int
    circuit: str
    commit: str


def rows(text):
    """Every row of the table in `text`, in its order."""
    table = []
    for line in text.splitlines():
        if not line.startswith("| `card_proof_"):
            continue
        row = ROW.fullmatch(line)
        if row is None:
            raise ValueError(f"malformed row: {line}")
        name, issuer, public_inputs, proof_bytes, circuit, commit = row.groups()
        table.append(Row(name, issuer, int(public_inputs), int(proof_bytes), circuit, commit))
    return table


def current(table):
    """The last row of each issuer, by issuer."""
    return {row.issuer: row for row in table}
