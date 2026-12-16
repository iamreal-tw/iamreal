"""Prepare a sparse-MDS build in a disposable copy of the checkout."""

import json
import sys
from pathlib import Path


def identity(size):
    return [[int(i == j) for j in range(size)] for i in range(size)]


def multiply(left, right, modulus):
    columns = list(zip(*right))
    return [
        [sum(a * b for a, b in zip(row, column)) % modulus for column in columns]
        for row in left
    ]


def inverse(matrix, modulus):
    size = len(matrix)
    rows = [row + unit for row, unit in zip(matrix, identity(size))]
    for i in range(size):
        pivot = next(j for j in range(i, size) if rows[j][i])
        rows[i], rows[pivot] = rows[pivot], rows[i]
        factor = pow(rows[i][i], -1, modulus)
        rows[i] = [(value * factor) % modulus for value in rows[i]]
        for j, row in enumerate(rows):
            if j != i:
                rows[j] = [(a - row[i] * b) % modulus for a, b in zip(row, rows[i])]
    return [row[size:] for row in rows]


def with_first_coordinate(matrix):
    size = len(matrix)
    return [[1] + [0] * size, *([0] + row for row in matrix)]


def sparse_parameters(words, width, modulus):
    constants = [words[i * width : (i + 1) * width] for i in range(54)]
    matrix = [words[i * width : (i + 1) * width] for i in range(54, 54 + width)]
    # T_j = diag(1, bottom^-j) commutes with the partial S-box. The
    # transformed MDS T_(j+1) * matrix * T_j^-1 has an identity bottom block.
    bottom = [row[1:] for row in matrix[1:]]
    bottom_inverse = inverse(bottom, modulus)
    basis = basis_inverse = identity(width - 1)
    output = []
    for round_index in range(4, 50):
        start = with_first_coordinate(basis)
        start_inverse = with_first_coordinate(basis_inverse)
        basis = multiply(basis, bottom_inverse, modulus)
        basis_inverse = multiply(bottom, basis_inverse, modulus)
        end = with_first_coordinate(basis)
        sparse = multiply(multiply(end, matrix, modulus), start_inverse, modulus)
        assert [row[1:] for row in sparse[1:]] == identity(width - 1)
        transformed = multiply(start, [[c] for c in constants[round_index]], modulus)
        output.extend(c[0] for c in transformed)
        output.extend(sparse[0])
        output.extend(row[0] for row in sparse[1:])
    output.extend(value for row in basis_inverse for value in row)
    return "".join(f"{value:064x}\n" for value in output)


if __name__ == "__main__":
    worktree = Path(sys.argv[1]).resolve()
    if (worktree / ".git").exists():
        sys.exit("use a git archive or other disposable copy without .git")
    vectors = worktree / "spec/vectors"
    modulus = int(json.loads((vectors / "poseidon7.json").read_text())["field_modulus"], 16)
    for width in (3, 4):
        dense = (vectors / f"poseidon7-t{width}.txt").read_text()
        sparse = sparse_parameters([int(line, 16) for line in dense.splitlines()], width, modulus)
        (vectors / f"poseidon7-sparse-t{width}.txt").write_text(sparse)

    source = worktree / "device-core/checks/src/poseidon7.rs"
    tests = source.read_text().split("#[cfg(test)]", 1)[1]
    template = Path(__file__).with_name("sparse-poseidon7.rs").read_text()
    source.write_text(template + "\n#[cfg(test)]" + tests)
