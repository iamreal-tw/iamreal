"""Build the small redacted directory from the three existing test proofs."""
import hashlib
import json
from pathlib import Path


def digest(text):
    return hashlib.sha256(text.encode("ascii")).hexdigest()


def line(obj):
    return json.dumps(obj, separators=(",", ":")) + "\n"


root = Path(__file__).resolve().parent
out = root / "redacted"
(out / "hashes").mkdir(parents=True, exist_ok=True)
(out / "card-state").mkdir(exist_ok=True)
records = [json.loads(row) for row in (root / "proof-log.jsonl").read_text().splitlines()]
fingerprint = "0" * 64
hashes = [fingerprint]
actions = []
for record in records:
    committed = []
    for account in record["accounts"]:
        platform = account["platform"]
        value = digest(f"iamreal-account-v1\n{platform}:{account['username']}\n{account['salt']}")
        committed.append({"platform": platform, "commitment": value})
        if platform == "threads":
            account.clear()
            account.update(committed[-1])
            actions.append(line(dict(date="2026-11-24", action="redact", seq=record["seq"],
                                     platform=platform, reason="law",
                                     kind="refresh" if record["seq"] == 3 else "first")))
    fields = dict(record, accounts=line(committed).rstrip("\n"))
    hashes.append(digest("iamreal-record-v1\n" + "\n".join(map(str, fields.values()))))
    fingerprint = digest(f"iamreal-fingerprint-v1\n{fingerprint}\n{hashes[-1]}")

(out / "0000000000000000.jsonl").write_text("".join(map(line, records)))
(out / "hashes/0000000000000000.txt").write_text("\n".join(hashes) + "\n")
history = "".join(actions)
(out / "redactions.jsonl").write_text(history)
(out / "fingerprints.jsonl").write_text(line(dict(date="2026-11-24", count=3, fingerprint=fingerprint,
                                                 redactions=3, redactions_hash=digest(history))))
rows = []
for last in [records[0], records[2]]:
    slots = {}
    if last["seq"] == 3:
        slots["test-example"] = dict(current=None, last_declared="a-b", switch_count=0)
    value = {"commitment": last["accounts"][0]["commitment"]}
    slots["threads"] = dict(current=value, last_declared=value, switch_count=0)
    rows.append(dict(scope_string=last["scope_string"], scoped_id=last["scoped_id"],
                     last_seq=last["seq"], last_card_proof=last["challenge"][:10], slots=slots))
(out / "card-state/2026-11-24.jsonl").write_text("".join(line(r) for r in sorted(rows, key=lambda r: r["scoped_id"])))
