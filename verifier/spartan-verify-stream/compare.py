#!/usr/bin/env python3
"""Sends the same proofs to the unmodified spartan-verify, to this package's
native build and to its wasm build, and requires the same reply to every
one, except the changes README.md lists as the known difference, where the
wasm build alone must say invalid. Then gives the two builds keys that are
not the pinned ones, which they must refuse.

usage: compare.py [--vectors-only] [--flips N] [--seed N]
                  SPARTAN_VERIFY STREAM HELPER WASM KEY_DIR COMPACT_DIR OUT_DIR

SPARTAN_VERIFY and STREAM are the two binaries, HELPER is
spartan-verify-stream-compare (built with --features test-entries), WASM
is the module build-wasm.sh wrote (the one it writes with --test-entries
has to be beside it, for the keys that are not pinned), KEY_DIR holds <sha256>.vk for every circuit and
COMPACT_DIR the <sha256>.irvk that build-keys.sh made from them. OUT_DIR
receives cases.tsv, each server's stderr and temporary keys. `node` is
taken from PATH.

Without --vectors-only every base proof is also changed bit by bit, cut,
lengthened and given other public inputs.
"""

import argparse
import base64
import hashlib
import json
import os
import random
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
VECTORS = ROOT / "spec/vectors/spartan-verify"
CARD_PROOFS = ROOT / "cmd/iamreal-verify/testdata/card-proofs/card-proofs.json"
VALID, INVALID = b"valid\n", b"invalid\n"
P = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF

# The rows of the circuit table, in its order:
# label: (the published key's SHA-256, proof bytes, public inputs)
CIRCUITS = {
    "G2": ("0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1", 112459, 23),
    "G3": ("fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35", 113003, 40),
    "G2-v2": ("c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46", 112459, 23),
    "G3-v2": ("dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a", 113003, 40),
}


class Server:
    def __init__(self, name, argv):
        self.name = name
        self.stderr = open(os.path.join(ARGS.out, f"{name}.stderr"), "wb")
        self.process = subprocess.Popen(
            argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.stderr,
            env={**os.environ, "RAYON_NUM_THREADS": "2"},
        )
        line = self.process.stdout.readline()
        if line != b"ready\n":
            raise SystemExit(f"{name}: did not become ready: {line!r}")

    def send(self, proof, inputs):
        self.process.stdin.write(len(proof).to_bytes(4, "big") + (len(inputs) // 32).to_bytes(4, "big") + proof + inputs)
        self.process.stdin.flush()

    def reply(self):
        return self.process.stdout.readline()

    def close(self):
        self.process.stdin.close()
        if self.process.wait() != 0:
            raise SystemExit(f"{self.name}: exited with {self.process.returncode}")
        self.stderr.close()


def published(sha256):
    return os.path.join(ARGS.keys, sha256 + ".vk")


def compact(sha256):
    return os.path.join(ARGS.compact, sha256 + ".irvk")


def servers(tag, sha256, proof_len, count):
    tail = [sha256, str(proof_len), str(count)]
    return [
        Server(f"{tag}-oracle", [ARGS.spartan_verify, published(sha256)] + tail),
        Server(f"{tag}-native", [ARGS.stream, "serve", compact(sha256)] + tail),
        Server(f"{tag}-wasm", ["node", str(HERE / "wasm/serve-node.mjs"), ARGS.wasm, compact(sha256)] + tail),
    ]


def run(tag, group, cases):
    """cases: (label, proof, inputs, expected). `expected` is the verdict
    of all the verifiers, or one verdict for each of them in the order of
    `group` where they are known to differ. Returns the counts of the
    first verifier's verdicts."""
    counts = {VALID: 0, INVALID: 0}
    started = time.time()
    differing = 0
    for label, proof, inputs, expected in cases:
        for server in group:
            server.send(proof, inputs)
        replies = [server.reply() for server in group]
        wanted = list(expected) if isinstance(expected, tuple) else [expected] * len(group)
        # A `fault` from the wasm build is never expected.
        if replies != wanted:
            kind = "DISAGREE" if len(set(replies)) != 1 and len(set(wanted)) == 1 else "UNEXPECTED"
            raise SystemExit(f"{kind} {tag} {label}: {[(s.name, r) for s, r in zip(group, replies)]}, expected {wanted}")
        counts[replies[0]] += 1
        differing += len(set(wanted)) != 1
        LOG.write(f"{tag}\t{label}\t{' '.join(r.decode().strip() for r in replies)}\n")
    LOG.flush()
    for server in group:
        server.close()
    print(f"{tag}: {len(cases)} cases, valid {counts[VALID]}, invalid {counts[INVALID]}, "
          f"{differing} where the wasm build is known to differ, all as expected ({time.time() - started:.0f}s)", flush=True)
    return counts


def flip(data, bit):
    out = bytearray(data)
    out[bit // 8] ^= 1 << (bit % 8)
    return bytes(out)


# What the three verifiers say, in the order of `servers`, to a proof that
# the wasm build cannot decode and the other two accept: see `structure`.
WASM_ONLY_INVALID = (VALID, VALID, INVALID)


def values_at(proof, inputs):
    """Where the public values are in the proof (each little-endian)."""
    values = b"".join(inputs[at:at + 32][::-1] for at in range(0, len(inputs), 32))
    at = proof.find(values)
    if at < 0 or proof.find(values, at + 1) >= 0:
        raise SystemExit("cannot place the public values in the proof")
    return at


def unread_bits(proof, inputs):
    """The bits of a proof that Spartan2's verification does not read.

    A proof carries its instance, which states three sizes (num_shared,
    num_precommitted, num_rest: 8 bytes each, little-endian) that
    verification takes from the key instead. They come right before the
    byte that says there are no blind variables and the length of the
    public values. Changing them changes neither the statement nor what
    spartan-verify and the native build say. The wasm build has a usize of
    32 bits and cannot decode a value of 2^32 or more: it says invalid.
    """
    end = values_at(proof, inputs) - 8 - 1
    return range((end - 24) * 8, end * 8)


def put(proof, at, value):
    """`proof` with the 8-byte integer at `at` replaced."""
    return proof[:at] + (value % (1 << 64)).to_bytes(8, "little") + proof[at + 8:]


def structure(name, proof, inputs):
    """Changes to the fields that give a proof its structure."""
    cases = []
    values = values_at(proof, inputs)
    sizes = unread_bits(proof, inputs)[0] // 8
    # The three sizes nothing reads.
    for field in range(3):
        at = sizes + 8 * field
        for label, value in (("1", 1), ("12345", 12345), ("2^32-1", (1 << 32) - 1)):
            cases.append((f"{name}:unread-size-{field}-is-{label}", put(proof, at, value), inputs, VALID))
        for label, value in (("2^32", 1 << 32), ("2^40+7", (1 << 40) + 7), ("2^64-1", (1 << 64) - 1)):
            cases.append((f"{name}:unread-size-{field}-is-{label}", put(proof, at, value), inputs, WASM_ONLY_INVALID))
    # The mark that says whether there are blind variables.
    for mark in (1, 2, 255):
        cases.append((f"{name}:blind-variables-mark-{mark}",
                      proof[:values - 9] + bytes([mark]) + proof[values - 8:], inputs, INVALID))
    # The two lengths around the public values: theirs and the challenges'.
    for label, at in (("public-values", values - 8), ("challenges", values + len(inputs))):
        stated = int.from_bytes(proof[at:at + 8], "little")
        for change, value in (("-1", stated - 1), ("+1", stated + 1), ("+2^32", stated + (1 << 32)), ("0", 0)):
            if value != stated:
                cases.append((f"{name}:{label}-length{change}", put(proof, at, value), inputs, INVALID))
    # A second spelling of a public value v, as v + p, where that fits: in
    # the proof, in the inputs, in both.
    for i in range(len(inputs) // 32):
        v = int.from_bytes(inputs[32 * i:32 * i + 32], "big")
        if v + P < 1 << 256:
            at = values + 32 * i
            spelled = proof[:at] + (v + P).to_bytes(32, "little") + proof[at + 32:]
            other = inputs[:32 * i] + (v + P).to_bytes(32, "big") + inputs[32 * i + 32:]
            cases += [(f"{name}:value-{i}-plus-p-in-the-proof", spelled, inputs, INVALID),
                      (f"{name}:value-{i}-plus-p-in-the-inputs", proof, other, INVALID),
                      (f"{name}:value-{i}-plus-p-in-both", spelled, other, INVALID)]
            break
    return cases


def mutations(name, proof, inputs, count, rng):
    cases = []
    bits = len(proof) * 8
    unread = unread_bits(proof, inputs)
    # One bit of the proof: the first and last 16 bytes bit by bit, then
    # random positions over the whole proof.
    positions = list(range(128)) + list(range(bits - 128, bits)) + [rng.randrange(bits) for _ in range(ARGS.flips)]
    for bit in positions:
        expected = INVALID
        if bit in unread:
            # The sizes are below 2^32: a bit in the upper half of one
            # makes it one the wasm build cannot decode.
            expected = WASM_ONLY_INVALID if (bit - unread[0]) % 64 >= 32 else VALID
        cases.append((f"{name}:proof-bit-{bit}", flip(proof, bit), inputs, expected))
    for bit in (unread[0] - 1, unread[-1] + 1):
        cases.append((f"{name}:beside-the-unread-sizes-bit-{bit}", flip(proof, bit), inputs, INVALID))
    # Public inputs: each one changed by one bit, set to zero, set to p-1.
    for i in range(count):
        at = i * 32
        for what, value in (
            ("low-bit", flip(inputs[at:at + 32], 31 * 8)),
            ("high-bit", flip(inputs[at:at + 32], 7)),
            ("zero", bytes(32)),
            ("p-1", (P - 1).to_bytes(32, "big")),
        ):
            if value != inputs[at:at + 32]:
                cases.append((f"{name}:input-{i}-{what}", proof, inputs[:at] + value + inputs[at + 32:], INVALID))
    cases.append((f"{name}:inputs-swapped", proof, inputs[32:64] + inputs[:32] + inputs[64:], INVALID))
    cases.append((f"{name}:inputs-of-p", proof, P.to_bytes(32, "big") + inputs[32:], INVALID))
    cases.append((f"{name}:one-input-fewer", proof, inputs[:-32], INVALID))
    cases.append((f"{name}:one-input-more", proof, inputs + bytes(32), INVALID))
    # Truncation and wrong lengths.
    for cut in (1, 2, 32, 33, 1000, len(proof) // 2, len(proof) - 1, len(proof)):
        cases.append((f"{name}:cut-{cut}", proof[:len(proof) - cut], inputs, INVALID))
        # Same length, so the frame is accepted and the bytes reach Spartan2.
        cases.append((f"{name}:cut-{cut}-zero-filled", proof[:len(proof) - cut] + bytes(cut), inputs, INVALID))
        cases.append((f"{name}:cut-{cut}-shifted", bytes(cut) + proof[:len(proof) - cut], inputs, INVALID))
    cases.append((f"{name}:one-byte-more", proof + b"\0", inputs, INVALID))
    cases.append((f"{name}:random-bytes", rng.randbytes(len(proof)), inputs, INVALID))
    cases.append((f"{name}:ones", b"\xff" * len(proof), inputs, INVALID))
    cases.append((f"{name}:unchanged-again", proof, inputs, VALID))
    return cases


def refuses(label, argv):
    """A server given a wrong key must end without saying ready."""
    result = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True)
    if result.returncode == 0 or result.stdout:
        raise SystemExit(f"NOT REFUSED {label}: {result.returncode} {result.stdout!r}")
    print(f"refused: {label}", flush=True)
    LOG.write(f"key\t{label}\trefused\n")


def main():
    rng = random.Random(ARGS.seed)
    print(f"seed {ARGS.seed}", flush=True)
    read = lambda name: (VECTORS / name).read_bytes()
    proofs = {
        "G2": [("spec-valid", read("valid.proof"), read("public-inputs.bin")),
               ("spec-independent", read("independent.proof"), read("public-inputs.bin"))],
        "G3": [("spec-g3-valid", read("g3-valid.proof"), read("g3-public-inputs.bin")),
               ("spec-g3-independent", read("g3-independent.proof"), read("g3-public-inputs.bin"))],
        "G2-v2": [("spec-v2-valid", read("v2-valid.proof"), read("public-inputs.bin"))],
        "G3-v2": [("spec-g3-v2-valid", read("g3-v2-valid.proof"), read("g3-public-inputs.bin"))],
    }
    rows = {sha256: row for row, (sha256, _, _) in CIRCUITS.items()}
    # The card proofs of the backend's end-to-end test. Their expected
    # inputs are the public values each proof carries under the whole key;
    # the three verifiers then have to agree that they are valid.
    for i, case in enumerate(json.loads(CARD_PROOFS.read_text()), 1):
        row = rows[case["body"]["circuit"]]
        proof = base64.b64decode(case["body"]["proof"])
        proof_path, values_path = os.path.join(ARGS.out, f"card-{i}.proof"), os.path.join(ARGS.out, f"card-{i}.inputs")
        Path(proof_path).write_bytes(proof)
        subprocess.run([ARGS.helper, "public-values", published(CIRCUITS[row][0]), proof_path, values_path], check=True)
        proofs[row].append((f"card-proof-{i}", proof, Path(values_path).read_bytes()))

    totals = {VALID: 0, INVALID: 0}

    def count(tag, group, cases):
        for verdict, n in run(tag, group, cases).items():
            totals[verdict] += n

    for row, (sha256, proof_len, inputs_count) in CIRCUITS.items():
        # The proofs of the specification, then at least one card proof.
        names = proofs[row]
        card = next(i for i, (name, _, _) in enumerate(names) if name.startswith("card-proof-"))
        cases = [(name, proof, inputs, VALID) for name, proof, inputs in names]
        if row == "G2":
            cases += [("spec-changed-bit", read("changed-bit.proof"), names[0][2], INVALID),
                      ("spec-changed-input", names[0][1], read("changed-input.bin"), INVALID),
                      ("spec-short", read("short.proof"), names[0][2], INVALID)]
        # A proof with another proof's inputs (same circuit, another card or time).
        for a, b in ((0, card), (card, card + 1), (card + 1, 0)):
            if max(a, b) < len(names) and names[a][2] != names[b][2]:
                cases.append((f"{names[a][0]}-with-inputs-of-{names[b][0]}", names[a][1], names[b][2], INVALID))
        cases += structure(*names[0])
        if not ARGS.vectors_only:
            cases += structure(*names[card])
            for name, proof, inputs in (names[0], names[card]):
                cases += mutations(name, proof, inputs, inputs_count, rng)
        cases.append((f"{names[0][0]}:at-the-end", names[0][1], names[0][2], VALID))
        count(row, servers(row, sha256, proof_len, inputs_count), cases)

    # Another circuit's key: each proof under the key of the other issuer,
    # and under the key of its issuer's other row, told the lengths of the
    # proof's own circuit so that the bytes reach Spartan2. The native build
    # and the wasm build only open a key under its own circuit's name, so
    # here both go through their entries for tests, which take the key at
    # its word.
    for row, other in (("G2", "G3"), ("G3", "G2"), ("G2", "G2-v2"), ("G2-v2", "G2"), ("G3", "G3-v2"), ("G3-v2", "G3")):
        sha256, proof_len, inputs_count = CIRCUITS[row]
        other_sha = CIRCUITS[other][0]
        tag = f"{row}-proofs-under-{other}-key"
        lengths = [str(proof_len), str(inputs_count)]
        group = [
            Server(f"{tag}-oracle", [ARGS.spartan_verify, published(other_sha), other_sha] + lengths),
            Server(f"{tag}-native", [ARGS.helper, "serve-unpinned", compact(other_sha)] + lengths),
            Server(f"{tag}-wasm", ["node", str(HERE / "wasm/serve-node.mjs"), ARGS.wasm_tests, compact(other_sha),
                                   sha256] + lengths + ["sv_test_key_open_unpinned"]),
        ]
        cases = [(name, proof, inputs, INVALID) for name, proof, inputs in proofs[row][:4]]
        count(tag, group, cases)

    # Keys that are not the pinned one.
    sha256, proof_len, inputs_count = CIRCUITS["G2"]
    tail = [sha256, str(proof_len), str(inputs_count)]
    data = Path(compact(sha256)).read_bytes()
    changed = {
        "compact key, bit in a matrix": flip(data, (len(data) // 2) * 8),
        "compact key, bit in the last byte": flip(data, len(data) * 8 - 1),
        "compact key, bit in the value table": flip(data, (8 + 64 + 4 + 33954 + 4 + 40) * 8),
        "compact key, bit in the generators": flip(data, (8 + 64 + 4 + 5000) * 8),
        "compact key, bit in the sizes": flip(data, (8 + 64 + 4 + 33954 - 80) * 8),
        "compact key, bit in the stated transcript digest": flip(data, (8 + 32) * 8),
        "compact key, bit in the stated SHA-256": flip(data, 8 * 8),
        "compact key, one byte fewer": data[:-1],
        "compact key, one byte more": data + b"\0",
        "compact key of G3 named as G2's": Path(compact(CIRCUITS["G3"][0])).read_bytes(),
        "compact key of G2's second row named as its first's": Path(compact(CIRCUITS["G2-v2"][0])).read_bytes(),
    }
    path = os.path.join(ARGS.out, "changed.irvk")
    for label, content in changed.items():
        Path(path).write_bytes(content)
        refuses(label + " (native)", [ARGS.stream, "serve", path] + tail)
        refuses(label + " (wasm)", ["node", str(HERE / "wasm/serve-node.mjs"), ARGS.wasm, path] + tail)
    os.remove(path)

    # The published key with one coefficient changed: a different key.
    # Named as the pinned one, every verifier refuses it. Under its own
    # hashes it is a well-formed key, and the unmodified verifier, the
    # native build and the wasm build (the last two told to take the key at
    # its word) must all reject the valid proofs with it. Its transcript
    # digest differs too, so the proofs are rejected in the outer
    # sum-check, before the matrices are read. The same digest with other
    # matrices is in tests/keys.rs and wasm/test.mjs, not here.
    other = bytearray(Path(published(sha256)).read_bytes())
    other[33954 + 8 + 32 * 1000] ^= 2
    other_key = os.path.join(ARGS.out, "changed.vk")
    Path(other_key).write_bytes(other)
    other_sha = hashlib.sha256(other).hexdigest()
    del other
    other_compact = os.path.join(ARGS.out, "changed-key.irvk")
    subprocess.run([ARGS.stream, "compact", other_key, other_compact], check=True, stdout=subprocess.DEVNULL)
    refuses("published key with one coefficient changed (oracle)", [ARGS.spartan_verify, other_key] + tail)
    refuses("its compact key named as the pinned one (native)", [ARGS.stream, "serve", other_compact] + tail)
    refuses("its compact key named as the pinned one (wasm)",
            ["node", str(HERE / "wasm/serve-node.mjs"), ARGS.wasm, other_compact] + tail)
    group = [
        Server("changed-key-oracle", [ARGS.spartan_verify, other_key, other_sha] + tail[1:]),
        Server("changed-key-native", [ARGS.helper, "serve-unpinned", other_compact] + tail[1:]),
        Server("changed-key-wasm", ["node", str(HERE / "wasm/serve-node.mjs"), ARGS.wasm_tests, other_compact]
               + tail + ["sv_test_key_open_unpinned"]),
    ]
    count("G2-proofs-under-changed-key", group,
          [(name, proof, inputs, INVALID) for name, proof, inputs in proofs["G2"][:4]])
    os.remove(other_key)
    os.remove(other_compact)

    print(f"total: {sum(totals.values())} proof cases, valid {totals[VALID]}, invalid {totals[INVALID]}; "
          "every reply as expected", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--vectors-only", action="store_true")
    parser.add_argument("--flips", type=int, default=200, help="random bit flips per base proof")
    parser.add_argument("--seed", type=int, default=20261226)
    for name in ("spartan_verify", "stream", "helper", "wasm", "keys", "compact", "out"):
        parser.add_argument(name)
    ARGS = parser.parse_args()
    ARGS.wasm_tests = str(Path(ARGS.wasm).with_name("spartan_verify_stream_test_entries.wasm"))
    os.makedirs(ARGS.out, exist_ok=True)
    LOG = open(os.path.join(ARGS.out, "cases.tsv"), "w")
    main()
