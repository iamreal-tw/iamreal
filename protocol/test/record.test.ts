// The record's line, its hash and the proof log fingerprint (spec/record.md)
// against spec/vectors/record.json, the file the Go tests read.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { sha256Hex } from "../src/bytes.ts";
import { encodeBase32 } from "../src/base32.ts";
import { parseDay } from "../src/date.ts";
import { EMPTY_FINGERPRINT, FINGERPRINT_VERSION, FINGERPRINT_FILE_NAME, LINES_PER_FILE, type RecordAccount, accountsText, fieldsProblem, fingerprintLine, hashList, hashListName, nextFingerprint, registeredProof, readRecordLine, recordHash, recordLine, proofLogFileName } from "../src/record.ts";
import { vectors } from "./vectors.ts";

const v = vectors("record.json");

/** A text of the vectors with its tokens (`@PROOF1@`, …) replaced by the strings they stand for. */
function filled(text: string): string {
  for (const [token, value] of Object.entries(v.tokens as Record<string, string>)) text = text.split(token).join(value);
  return text;
}

/** A record of the vectors, its keys as the specification spells them, as this implementation takes it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const recordOf = (r: any) => ({ seq: r.seq, scopeString: r.scope_string, scopedId: r.scoped_id, accounts: r.accounts, challenge: r.challenge, issuer: r.issuer, smtRoot: r.smt_root, circuit: r.circuit, proof: filled(r.proof) });

const circom = vectors("record-circom.json") as { records: {
  label: string; scope_string: string; scoped_id: string; accounts: RecordAccount[]; challenge: string;
  issuer: string; smt_root: string; circuit: string; proof_length: number;
}[] };
const g3 = circom.records.find(row => row.issuer === "G3")!;
const proof = Buffer.alloc(g3.proof_length).toString("base64");
const oldId = v.proof_logs[0].records[0].record.scoped_id as string;

// Exercise the shared JSON spelling cases with fields accepted by the current log.
// The byte-for-byte hash and fingerprint tests below still use the original tokens.
const tokens: Record<string, string> = {
  "@PROOF1@": proof, "@PROOF2@": proof, "@PROOF3@": proof,
  "@PROOF_BADPAD@": proof.slice(0, -2) + "B=",
  "@PROOF_LINEBREAK@": proof.slice(0, 80) + "\\n" + proof.slice(80),
  "@PROOF_NOPAD@": proof.replace(/=+$/, ""),
  "@PROOF_SHORT@": Buffer.alloc(g3.proof_length - 1).toString("base64"),
};

function v2Line(template: string): string {
  return template.replaceAll(oldId, g3.scoped_id).replace(/@PROOF\w+@/g, token => tokens[token]!);
}

describe("record.json", () => {
  test("the version of the fingerprint and the fingerprint of the empty proof log", () => {
    assert.equal(FINGERPRINT_VERSION, v.fingerprint_version);
    assert.equal(EMPTY_FINGERPRINT, v.empty_fingerprint);
  });

  for (const proofLog of v.proof_logs) {
    test(`the ${proofLog.proof_log} log: each record's list, line, hash, and the fingerprint once it is added`, async () => {
      let fingerprint = EMPTY_FINGERPRINT;
      for (const r of proofLog.records) {
        const record = recordOf(r.record);
        assert.equal(accountsText(record.accounts), r.accounts_text);
        assert.equal(recordLine(record), filled(r.line));
        assert.equal(await recordHash(record), r.record_hash);
        fingerprint = await nextFingerprint(fingerprint, r.record_hash);
        assert.equal(fingerprint, r.fingerprint);
        assert.equal(readRecordLine(proofLog.proof_log, filled(r.line)), null);
      }
      assert.equal(fingerprint, proofLog.fingerprint);
    });
  }

  test("every well-formed line is read, and written again it is the same bytes", () => {
    assert.ok(v.well_formed_lines.length > 0);
    for (const c of v.well_formed_lines) {
      const line = v2Line(c.line);
      const record = readRecordLine(c.proof_log, line);
      assert.notEqual(record, null, line.slice(0, 200));
      assert.equal(recordLine(record!), line);
    }
  });

  test("Tom-256 root boundaries on an otherwise well-formed v2 record", () => {
    const log = v.proof_logs[0];
    const fields = readRecordLine(log.proof_log, v2Line(log.records[0].line))!;
    assert.ok(fields);
    for (const c of v.smt_root_format) {
      assert.equal(fieldsProblem(log.proof_log, { ...fields, smtRoot: c.smt_root }), c.well_formed ? null : "smt_root", c.name);
    }
  });

  test("v2 records reject the shared 2^248 boundary in both fields and complete lines", () => {
    const scoped = vectors("scoped-id.json") as { encoding: { label: string; scoped_id: string }[]; invalid_encoding: { label: string; field_element: string }[] };
    const maximum = scoped.encoding.find((row) => row.label === "2^248 - 1")!.scoped_id;
    const first = v.proof_logs[0];
    const base = readRecordLine(first.proof_log, v2Line(first.records[0].line))!;
    const proofLog = first.proof_log;
    assert.equal(fieldsProblem(proofLog, { ...base, scopedId: maximum }), null);
    const validLine = recordLine({ ...base, scopedId: maximum });
    assert.ok(readRecordLine(proofLog, validLine));
    for (const invalid of scoped.invalid_encoding) {
      const value = BigInt(invalid.field_element);
      const bytes = new Uint8Array(32);
      let rest = value;
      for (let i = 31; i >= 0; i--) { bytes[i] = Number(rest & 0xffn); rest >>= 8n; }
      const tooLarge = encodeBase32(bytes.reverse());
      assert.equal(fieldsProblem(proofLog, { ...base, scopedId: tooLarge }), "scoped_id", invalid.label);
      assert.equal(readRecordLine(proofLog, recordLine({ ...base, scopedId: tooLarge })), null, invalid.label);
    }
  });

  test("circuit registration keeps both lines readable and assigns proof failures per record", () => {
    const registration = v.circuit_registration;
    const proofLog = registration.proof_log;
    const initial = registration.initial_table;
    const added = registration.added_row;
    for (const rows of [initial, [...initial, added]]) {
      const lengths = [...new Set<number>(rows.map((row: { proof_bytes: number }) => row.proof_bytes))];
      const records = registration.lines.map((line: string) => readRecordLine(proofLog, line, lengths));
      assert.equal(records.every(Boolean), registration.expected.file_well_formed);
      const calls: number[] = [];
      const results = records.map((record: NonNullable<typeof records[number]>, index: number) => {
        if (registeredProof(record, rows.map((row: { circuit: string; issuer: string; proof_bytes: number }) => ({ verificationKeySha256: row.circuit, issuer: row.issuer, proofLength: row.proof_bytes }))) === null) return "proof";
        calls.push(index + 1);
        return "valid";
      });
      assert.deepEqual(results, registration.expected.record_results);
      assert.deepEqual(calls, registration.expected.verifier_calls);
    }
  });

  for (const c of v.malformed_lines) {
    test(`malformed (${c.reason}), ${c.proof_log} log`, () => assert.equal(readRecordLine(c.proof_log, v2Line(c.line)), null));
  }
});

describe("record-circom.json", () => {
  for (const r of circom.records) {
    test(`${r.issuer} record uses its circuit's proof length and scoped-ID format`, () => {
      const proof = Buffer.alloc(r.proof_length).toString("base64");
      const fields = { scopeString: r.scope_string, scopedId: r.scoped_id, accounts: r.accounts, challenge: r.challenge, issuer: r.issuer, smtRoot: r.smt_root, circuit: r.circuit, proof };
      const proofLog = r.scope_string.startsWith("iamreal-test:") ? v.proof_logs.find((x: { proof_log: string }) => x.proof_log === "test")!.proof_log : v.proof_logs.find((x: { proof_log: string }) => x.proof_log === "production")!.proof_log;
      assert.equal(fieldsProblem(proofLog, fields), null, r.label);
      const record = { seq: 1, ...fields } as Parameters<typeof recordLine>[0];
      const line = recordLine(record);
      assert.deepEqual(readRecordLine(proofLog, line), record, r.label);
      const noirLength = { ...record, proof: Buffer.alloc(14656).toString("base64") };
      assert.equal(fieldsProblem(proofLog, noirLength), "proof");
      assert.equal(readRecordLine(proofLog, recordLine(noirLength)), null);
      assert.equal(fieldsProblem(proofLog, { ...fields, proof: Buffer.alloc(r.proof_length - 1).toString("base64") }), "proof");
    });
  }
});

describe("record.json, the log directory of a generated proof log", () => {
  const g = v.generated_proof_log;

  test("a full file has 1,000 lines", () => assert.equal(LINES_PER_FILE, 1000));

  for (const d of g.directories) {
    test(`${d.name}: the name and the bytes of each log file and of each record hash list`, async () => {
      // The proof log's lines, record hashes and fingerprints, from the line the vectors generate it from.
      const lines: string[] = [];
      const hashes: string[] = [];
      const fingerprints = [EMPTY_FINGERPRINT];
      for (let seq = 1; seq <= d.count; seq++) {
        const record = recordOf(JSON.parse(g.line_template.replace("@SEQ@", String(seq))));
        assert.notEqual(record, null);
        lines.push(recordLine(record!));
        hashes.push(await recordHash(record!));
        fingerprints.push(await nextFingerprint(fingerprints[seq - 1]!, hashes[seq - 1]!));
      }
      assert.equal(fingerprints[d.count], d.fingerprint);
      const files = [];
      const lists = [];
      for (let before = 0; before < d.count; before += LINES_PER_FILE) {
        const end = Math.min(before + LINES_PER_FILE, d.count);
        const file = lines.slice(before, end).join("");
        const list = hashList(fingerprints[before]!, hashes.slice(before, end));
        files.push({ name: proofLogFileName(before), first_seq: before + 1, lines: end - before, sha256: await sha256Hex(new TextEncoder().encode(file)) });
        const listLines = list.split("\n");
        assert.equal(listLines.pop(), "", "a list ends with LF");
        lists.push({ name: hashListName(before), lines: listLines.length, first_line: listLines[0], last_line: listLines.at(-1), sha256: await sha256Hex(new TextEncoder().encode(list)) });
      }
      assert.deepEqual(files, d.files);
      assert.deepEqual(lists, d.hash_lists);
    });
  }

  test("the record hash list of each proof log of three records", async () => {
    for (const proofLog of v.proof_logs) {
      assert.equal(hashList(EMPTY_FINGERPRINT, proofLog.records.map((r: { record_hash: string }) => r.record_hash)), proofLog.hash_list);
    }
  });
});

describe("record.json, the fingerprint file", () => {
  test("the line of each generated log directory, published once on 2026-11-16 with every record", () => {
    for (const d of v.generated_proof_log.directories) {
      assert.equal(d.fingerprint_file.name, FINGERPRINT_FILE_NAME);
      assert.equal(fingerprintLine({ date: parseDay("2026-11-16")!, count: d.count, fingerprint: d.fingerprint }), d.fingerprint_file.content, d.name);
    }
  });

  test("every line of every valid fingerprint file, written again from its date, count and fingerprint", () => {
    const valid = v.fingerprint_files.filter((f: { valid: boolean }) => f.valid);
    assert.ok(valid.length >= 3);
    for (const f of valid) {
      const lines = (f.content as string).split("\n").slice(0, -1);
      assert.ok(lines.length > 0);
      const again = lines.map((line) => {
        const { date, count, fingerprint } = JSON.parse(line) as { date: string; count: number; fingerprint: string };
        return fingerprintLine({ date: parseDay(date)!, count, fingerprint });
      });
      assert.equal(again.join(""), f.content, f.name);
    }
  });

  test("a count or a fingerprint outside its format is not written", () => {
    const date = parseDay("2026-11-16")!;
    assert.throws(() => fingerprintLine({ date, count: -1, fingerprint: EMPTY_FINGERPRINT }));
    assert.throws(() => fingerprintLine({ date, count: 1.5, fingerprint: EMPTY_FINGERPRINT }));
    assert.throws(() => fingerprintLine({ date, count: 1, fingerprint: EMPTY_FINGERPRINT.toUpperCase().replace("0", "A") }));
  });
});

describe("redactions.json", () => {
  for (const form of vectors("redactions.json").record_forms) {
    test(`the ${form.proof_log} record keeps its hash and fingerprint`, async () => {
      for (const line of [form.full, form.redacted]) {
        const record = recordOf(JSON.parse(line));
        assert.ok(record);
        assert.equal(await recordHash(record), form.record_hash);
        assert.equal(await nextFingerprint(EMPTY_FINGERPRINT, form.record_hash), form.fingerprint);
      }
    });
  }
});
