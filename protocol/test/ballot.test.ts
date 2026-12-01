// The ballot (spec/ballot.md) and the vote scope strings (spec/scope.md,
// "Vote scopes") against spec/vectors/ballot.json and scope.json.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Ballot, BALLOT_VERSION, MAX_FACE_ID_LENGTH, RESULT_FILE_NAME, ballotCode, ballotLine, ballotLogFileName, ballotLogFiles, ballotPreimage, ballotProblem, ballotResult, countBallots, inBallotLogOrder, isFaceId, readBallotLine, readBallotLogFile } from "../src/ballot.ts";
import { bytesOfHex, sha256Hex } from "../src/bytes.ts";
import { parseChallenge } from "../src/challenge.ts";
import { formatDay, parseDay } from "../src/date.ts";
import { declarationCode } from "../src/declaration-code.ts";
import { pack31 } from "../src/field.ts";
import { lookupScope } from "../src/scope.ts";
import { FIRST_VOTE_MONTH, LAST_VOTE_MONTH, isVoteMonth, voteScopeMonth, voteScopeOf } from "../src/vote-scope.ts";
import { repoFile, vectors } from "./vectors.ts";

const v = vectors("ballot.json");
const utf8 = (text: string) => new TextEncoder().encode(text);
const ascii = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const packed = (bytes: Uint8Array) => "0x" + pack31(bytes).toString(16).padStart(64, "0");

/** A text of the vectors with its tokens replaced by the strings they stand for. */
function filled(text: string): string {
  for (const [token, value] of Object.entries(v.tokens as Record<string, string>)) text = text.split(token).join(value);
  return text;
}

/** A ballot of the vectors, its keys as the specification spells them, as this implementation takes it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ballotOf = (b: any): Ballot => ({ scopeString: b.scope_string, scopedId: b.scoped_id, face: b.face, challenge: b.challenge, issuer: b.issuer, smtRoot: b.smt_root, circuit: b.circuit, proof: filled(b.proof) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resultOf = (c: any) => {
  const reason = ballotProblem(c.ballot_log ?? "production", ballotOf(c.ballot), { verifies: c.verifies, crlDates: c.crl_dates.map((d: string) => parseDay(d)!) });
  return reason === null ? { valid: true } : { valid: false, reason };
};

describe("scope.json: vote scope strings", () => {
  const s = vectors("scope.json");
  for (const c of s.vote_scopes) {
    test(`${c.ballot_log} ${JSON.stringify(c.scope_string)}${c.accepted ? "" : ` (${c.reason})`}`, () => {
      assert.equal(voteScopeMonth(c.ballot_log, c.scope_string), c.accepted ? c.month : null);
      if (!c.accepted) return;
      assert.equal(voteScopeOf(c.ballot_log, c.month), c.scope_string);
      assert.equal(packed(utf8(c.scope_string)), c.scope_packed);
    });
  }
  test("no proof log accepts a vote scope string, and the vectors say so", () => {
    for (const c of s.vote_scopes) for (const proofLog of ["production", "test"] as const) assert.equal(lookupScope(proofLog, c.scope_string) && c.accepted, false, c.scope_string);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed = s.scopes.filter((c: any) => voteScopeMonth("production", c.scope_string) !== null || voteScopeMonth("test", c.scope_string) !== null);
    assert.ok(listed.length >= 2);
    for (const c of listed) assert.equal(c.accepted, false, c.scope_string);
  });
  test("every month from the first to the last has a vote scope string of 31 bytes, and no other month", () => {
    assert.deepEqual([FIRST_VOTE_MONTH, LAST_VOTE_MONTH], ["2026-12", "2049-12"]);
    let months = 0;
    for (let year = 2025; year <= 2051; year++) {
      for (let m = 0; m <= 13; m++) {
        const month = `${year}-${String(m).padStart(2, "0")}`;
        const has = m >= 1 && m <= 12 && month >= "2026-12" && month <= "2049-12";
        assert.equal(isVoteMonth(month), has, month);
        for (const log of ["production", "test"] as const) {
          if (!has) assert.throws(() => voteScopeOf(log, month), month);
          else assert.equal(voteScopeOf(log, month).length, 31);
        }
        if (has) months++;
      }
    }
    assert.equal(months, 1 + 23 * 12);
  });
  test("the vote scope strings spec/scope.md writes out are the ones computed here", () => {
    const md = new TextDecoder().decode(repoFile("spec/scope.md"));
    const section = md.slice(md.indexOf("## Vote scopes"), md.indexOf("## Platforms"));
    assert.ok(section.includes(`| Production | \`${voteScopeOf("production", "2026-12")}\` |`));
    assert.ok(section.includes(`| Test | \`${voteScopeOf("test", "2026-12")}\` |`));
  });
});

describe("ballot.json", () => {
  test("the version tag, the longest face ID and the name of the result file are the ones of spec/ballot.md", () => {
    const md = new TextDecoder().decode(repoFile("spec/ballot.md"));
    assert.equal(BALLOT_VERSION, v.version);
    assert.ok(md.includes(`Version tag: \`${BALLOT_VERSION}\``));
    assert.ok(md.includes(`[a-z0-9-]{1,${MAX_FACE_ID_LENGTH}}`));
    assert.ok(md.includes(`\`${RESULT_FILE_NAME}\``));
  });

  for (const c of v.faces) {
    test(`face ID ${JSON.stringify(c.face)}: ${c.valid ? "valid" : c.reason}`, () => assert.equal(isFaceId(c.face), c.valid));
  }

  for (const c of v.codes) {
    test(`ballot code: ${c.label}`, async () => {
      const preimage = ballotPreimage(c.scope_string, c.face, c.challenge);
      assert.equal(ascii(preimage), c.preimage);
      assert.equal(await sha256Hex(preimage), c.preimage_sha256);
      const code = await ballotCode(c.scope_string, c.face, c.challenge);
      assert.equal(ascii(code), c.ballot_code);
      assert.equal(code.length, 31);
      assert.equal(packed(code), c.ballot_code_packed);
    });
  }
  test("cases that differ by the face only, the month only and the challenge only give different codes", () => {
    const [example, face, month, challenge] = v.codes;
    assert.deepEqual([face.scope_string, face.challenge], [example.scope_string, example.challenge]);
    assert.deepEqual([month.face, month.challenge], [example.face, example.challenge]);
    assert.deepEqual([challenge.scope_string, challenge.face], [example.scope_string, example.face]);
    assert.notEqual(face.face, example.face);
    assert.notEqual(voteScopeMonth("production", month.scope_string), voteScopeMonth("production", example.scope_string));
    assert.notEqual(challenge.challenge, example.challenge);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal(new Set(v.codes.map((c: any) => c.ballot_code)).size, v.codes.length);
  });
  test("the example of spec/ballot.md is the first case", () => {
    const md = new TextDecoder().decode(repoFile("spec/ballot.md"));
    const c = v.codes[0];
    assert.ok(md.includes("```\n" + c.preimage + "\n```"));
    assert.ok(md.includes(`gives \`${c.ballot_code}\` (SHA-256 of the preimage: \`${c.preimage_sha256.slice(0, 8)}…${c.preimage_sha256.slice(-8)}\`)`));
  });
  test("a ballot code is not the declaration code of the same scope string and challenge", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = v.codes.find((x: any) => x.face === "alice");
    assert.equal(v.declaration_codes.length, 2);
    for (const d of v.declaration_codes) {
      const declaration = ascii(await declarationCode(c.scope_string, d.accounts, c.challenge));
      assert.equal(declaration, d.declaration_code);
      assert.equal(declaration[0], "D");
      assert.equal(c.ballot_code[0], "V");
      assert.notEqual(declaration.slice(1), c.ballot_code.slice(1));
    }
  });
  test("a value with a line feed gives no preimage", () => {
    assert.throws(() => ballotPreimage("iamreal:faces-2026-12:0________", "a\nb", "2026-12-10.000G40R40M30E209185GR38E1W"));
  });

  for (const [i, c] of v.well_formed_lines.entries()) {
    test(`well-formed line ${i + 1} (${c.ballot_log})`, () => {
      assert.notEqual(voteScopeMonth(c.ballot_log, c.scope_string), null);
      const line = filled(c.line);
      const ballot = readBallotLine(c.scope_string, line);
      assert.notEqual(ballot, null);
      assert.equal(ballotLine(ballot!), line);
    });
  }
  for (const c of v.malformed_lines) {
    test(`malformed line (${c.ballot_log}): ${c.reason}`, () => {
      assert.notEqual(voteScopeMonth(c.ballot_log, c.scope_string), null);
      assert.equal(readBallotLine(c.scope_string, filled(c.line)), null);
    });
  }

  for (const c of v.verification) {
    test(`verifying a ballot: ${c.name}`, () => {
      assert.equal(formatDay(parseChallenge(c.ballot.challenge)!), c.date);
      assert.deepEqual(resultOf(c), c.result);
    });
  }
  test("a ballot that is not well formed for the ballot log has no result", () => {
    const c = v.verification[0];
    assert.throws(() => ballotProblem("test", ballotOf(c.ballot), { verifies: true, crlDates: [] }));
    assert.throws(() => ballotProblem("production", { ...ballotOf(c.ballot), challenge: "2026-12-10" }, { verifies: true, crlDates: [] }));
  });

  for (const log of v.ballot_logs) {
    test(`ballot log: ${log.name}`, async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const received: (Ballot & { n: number; valid: boolean })[] = log.received.map((r: any, i: number) => {
        assert.deepEqual(resultOf({ ...r, ballot_log: log.ballot_log }), r.result, `ballot ${i + 1}`);
        return { ...ballotOf(r.ballot), n: i + 1, valid: r.result.valid as boolean };
      });
      const frozen = JSON.stringify(received);
      const ordered = inBallotLogOrder(received);
      assert.equal(JSON.stringify(received), frozen);
      assert.deepEqual(ordered.map((b) => b.n), log.order);
      const lines = ordered.map((b) => ballotLine(b));
      const content = filled(log.content);
      assert.equal(lines.join(""), content);

      const read = readBallotLogFile(log.scope_string, utf8(content));
      assert.equal(read.valid, true);
      if (read.valid) assert.deepEqual(read.ballots, ordered.map(({ n: _n, valid: _valid, ...b }) => b));

      const files = await ballotLogFiles(lines);
      assert.deepEqual(files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })), log.files);
      assert.equal(files.map((f) => f.content).join(""), content);

      const count = countBallots(ordered);
      assert.deepEqual(count, log.count);
      assert.equal(ballotResult(log.ballot_log, { scopeString: log.scope_string, ballots: received.length, count, files }), log.result_file);
    });
  }

  test("the generated ballot log: the files of its directory, the count and the result file", async () => {
    const g = v.generated_ballot_log;
    const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const lines: string[] = [];
    for (let n = 1; n <= g.count; n++) {
      const id = [15, 10, 5, 0].map((shift) => ALPHABET[(n >> shift) & 31]).join("") + "0".repeat(48);
      lines.push(filled(g.line_template.replace("@SCOPED_ID@", id).replace("@FACE@", g.faces[(n - 1) % 3])));
    }
    assert.ok(lines[0]!.includes(`"scoped_id":"${g.first_scoped_id}"`) && lines[g.count - 1]!.includes(`"scoped_id":"${g.last_scoped_id}"`));
    const read = readBallotLogFile(g.scope_string, utf8(lines.join("")));
    assert.equal(read.valid, true);
    if (!read.valid) return;
    assert.deepEqual(inBallotLogOrder([...read.ballots].reverse()).map((b) => b.scopedId), read.ballots.map((b) => b.scopedId));
    const files = await ballotLogFiles(lines);
    assert.deepEqual(files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })), g.files);
    assert.deepEqual(g.files.map((f: { name: string }, i: number) => [f.name, ballotLogFileName(i * 1000)]), g.files.map((f: { name: string }) => [f.name, f.name]));
    const count = countBallots(read.ballots.map((b) => ({ ...b, valid: true })));
    assert.deepEqual(count, g.count_of_ballots);
    assert.equal(ballotResult(g.ballot_log, { scopeString: g.scope_string, ballots: g.count, count, files }), g.result_file);
  });

  for (const c of v.files) {
    test(`file: ${c.name}`, () => {
      const bytes = c.content_hex === undefined ? utf8(filled(c.content)) : bytesOfHex(c.content_hex);
      const read = readBallotLogFile(c.scope_string, bytes);
      if (c.valid) assert.equal(read.valid, true);
      else assert.deepEqual(read, { valid: false, line: c.line, code: c.code });
    });
  }
});

describe("counting and the result file", () => {
  const A = "2" + "0".repeat(51);
  const B = "1" + "0".repeat(51);
  test("each scoped ID counts once, for its last valid ballot, wherever its ballots are", () => {
    const count = countBallots([
      { scopedId: A, face: "x", valid: true },
      { scopedId: B, face: "x", valid: true },
      { scopedId: A, face: "y", valid: true },
      { scopedId: A, face: "z", valid: false },
    ]);
    assert.deepEqual(count, { cards: 2, faces: [{ face: "x", votes: 1 }, { face: "y", votes: 1 }] });
  });
  test("a result that cannot be is not written", () => {
    const scopeString = voteScopeOf("production", "2026-12");
    const file = { name: "0000000000000000.jsonl", sha256: "0".repeat(64) };
    const good = { scopeString, ballots: 2, count: { cards: 2, faces: [{ face: "a", votes: 1 }, { face: "b", votes: 1 }] }, files: [file] };
    assert.equal(ballotResult("production", good), `{"scope_string":"${scopeString}","ballots":2,"cards":2,"faces":[{"face":"a","votes":1},{"face":"b","votes":1}],"files":[{"name":"0000000000000000.jsonl","sha256":"${"0".repeat(64)}"}]}\n`);
    const bad = [
      { ...good, scopeString: voteScopeOf("test", "2026-12") },
      { ...good, scopeString: "iamreal:public:0_______________" },
      { ...good, ballots: 1 },
      { ...good, ballots: 1.5 },
      { ...good, count: { cards: 2, faces: [{ face: "b", votes: 1 }, { face: "a", votes: 1 }] } },
      { ...good, count: { cards: 2, faces: [{ face: "a", votes: 1 }, { face: "a", votes: 1 }] } },
      { ...good, count: { cards: 2, faces: [{ face: "a", votes: 2 }, { face: "b", votes: 0 }] } },
      { ...good, count: { cards: 2, faces: [{ face: "A", votes: 2 }] } },
      { ...good, count: { cards: 1, faces: [{ face: "a", votes: 1 }, { face: "b", votes: 1 }] } },
      { ...good, files: [] },
      { ...good, files: [file, { ...file, name: "0000000000001000.jsonl" }] },
      { ...good, files: [{ ...file, name: "0000000000001000.jsonl" }] },
      { ...good, files: [{ ...file, sha256: "0".repeat(63) }] },
    ];
    for (const [i, r] of bad.entries()) assert.throws(() => ballotResult("production", r), `case ${i + 1}`);
  });
});
