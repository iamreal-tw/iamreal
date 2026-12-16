"""Write one public test card's witness input and expected verifier input."""

import argparse
import hashlib
import json
from pathlib import Path

VECTORS = Path(__file__).resolve().parents[2] / "spec/vectors"


def read(name):
    return json.loads((VECTORS / name).read_text())


def make_inputs(crl):
    fixtures = read("circuit-inputs.json")
    card, = (c for c in fixtures["cases"] if c["crl"] == crl)
    issuer, = (i for i in fixtures["issuers"] if i["issuer"] == card["issuer"])
    original = card["inputs"]
    raw = bytes.fromhex(original["tbs"])[:original["tbs_len"]]
    serial = int.from_bytes(raw[11:11 + raw[10]], "big")
    path, = (c["path"] for c in read("revocation-tree-poseidon7.json")["cases"]
             if c["crl"] == crl and int(c["serial"], 16) == serial and not c["in_tree"])
    signature = bytes.fromhex(card["scope_signature"])
    answer, = {c["field_element"] for c in read("scoped-id.json")["computation"]
               if c["signature"] == signature.hex()}
    scoped_id = int.from_bytes(hashlib.sha256(b"iamreal/scoped-id/v2\0" + signature).digest()[:31], "big")
    if len(signature) != 256 or scoped_id != int(answer, 16):
        raise ValueError("scoped ID disagrees with the shared vector")
    count = (issuer["modulus_bits"] + 119) // 120
    modulus = int(issuer["modulus"], 16)
    limbs = [(modulus >> (120 * i)) & ((1 << 120) - 1) for i in range(count)]
    scope = int.from_bytes(card["scope_string"].encode("ascii"), "little")
    code = int.from_bytes(card["declaration_code"].encode("ascii"), "little")
    values = [*limbs, int(path["smt_root"], 16), card["current_time"], scoped_id, scope, code]
    witness = {
        "issuer_modulus": list(map(str, limbs)),
        "smt_root": str(values[count]), "current_time": str(card["current_time"]),
        "nullifier": str(scoped_id), "scope_packed": str(scope), "declaration_code_packed": str(code),
        "serial": str(serial), "smt_is_old0": int(path["smt_is_old0"]),
        "smt_old_key": str(int(path["smt_old_key"], 16)), "smt_old_value": str(int(path["smt_old_value"], 16)),
        "smt_siblings": [str(int(v, 16)) for v in path["smt_siblings"]],
        "tbs": list(raw.ljust(1536, b"\0")),
    }
    for name in ("issuer_signature", "scope_signature", "declaration_code_signature"):
        witness[name] = [str(int(v, 16)) for v in original[name]]
    expected = b"".join(v.to_bytes(32, "big") for v in values)
    vector, = (c for c in read("circuit-inputs-circom.json")["cases"] if c["crl"] == crl)
    if vector["public_inputs"] != ["0x" + v.to_bytes(32, "big").hex() for v in values]:
        raise ValueError(f"public input mismatch for {crl}")
    return witness, expected


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("crl", choices=["g2-empty", "g2-leaf", "g3-empty", "g3-leaf"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    inputs, expected = make_inputs(args.crl)
    args.directory.mkdir(parents=True, exist_ok=True)
    (args.directory / "input.json").write_text(json.dumps(inputs) + "\n")
    (args.directory / "expected.bin").write_bytes(expected)
