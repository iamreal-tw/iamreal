// The like (spec/like.md), face IDs and like scope strings (spec/scope.md,
// "Like scopes") against spec/vectors/like.json and scope.json.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bytesOfHex, sha256Hex } from "../src/bytes.ts";
import { parseChallenge } from "../src/challenge.ts";
import { formatDay, parseDay } from "../src/date.ts";
import { declarationCode } from "../src/declaration-code.ts";
import { pack31 } from "../src/field.ts";
import { type FaceLikes, LIKE_COUNTS_FILE_NAME, LIKE_VERSION, type Like, RECENT_DAYS, countLikes, inLikeLogOrder, isLikeLogDirectory, likeCode, likeCountsFile, likeFieldsProblem, likeLine, likeLogFileName, likeLogFiles, likePreimage, likeProblem, readLikeLine, readLikeLogFile } from "../src/like.ts";
import { MAX_FACE_ID_LENGTH, isFaceId, likeScopeFace, likeScopeOf } from "../src/like-scope.ts";
import { lookupScope } from "../src/scope.ts";
import { repoFile, vectors } from "./vectors.ts";

const v = vectors("like.json");
const utf8 = (text: string) => new TextEncoder().encode(text);
const ascii = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const packed = (bytes: Uint8Array) => "0x" + pack31(bytes).toString(16).padStart(64, "0");
const md = (path: string) => new TextDecoder().decode(repoFile(path));

/** A text of the vectors with its tokens replaced by the strings they stand for. */
function filled(text: string): string {
  for (const [token, value] of Object.entries(v.tokens as Record<string, string>)) text = text.split(token).join(value);
  return text;
}

/** A like of the vectors, its keys as the specification spells them, as this implementation takes it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const likeOf = (l: any): Like => ({ scopeString: l.scope_string, scopedId: l.scoped_id, challenge: l.challenge, issuer: l.issuer, smtRoot: l.smt_root, circuit: l.circuit, proof: filled(l.proof) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resultOf = (c: any) => {
  const reason = likeProblem(c.like_log, likeOf(c.like), { verifies: c.verifies, crlDates: c.crl_dates.map((d: string) => parseDay(d)!) });
  return reason === null ? { valid: true } : { valid: false, reason };
};
/** The likes of a like log of the vectors in the order of its file, each with its number in `received`, its date and whether it is valid. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const orderedOf = (log: any) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inLikeLogOrder(log.received.map((r: any, i: number) => ({ ...likeOf(r.like), n: i + 1, date: parseDay(r.date)!, valid: r.result.valid as boolean }))) as (Like & { n: number; date: number; valid: boolean })[];

describe("scope.json: face IDs and like scope strings", () => {
  const s = vectors("scope.json");
  for (const c of s.faces) {
    test(`face ID ${JSON.stringify(c.face)}: ${c.valid ? "valid" : c.reason}`, () => {
      assert.equal(isFaceId(c.face), c.valid);
      for (const log of ["production", "test"] as const) {
        if (!c.valid) assert.throws(() => likeScopeOf(log, c.face));
        else {
          const scopeString = likeScopeOf(log, c.face);
          assert.equal(utf8(scopeString).length, 31);
          assert.equal(likeScopeFace(log, scopeString), c.face);
        }
      }
    });
  }
  test("the longest face ID under the test name is exactly 31 bytes, and the vectors have it", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const longest = s.faces.filter((c: any) => c.valid && c.face.length === MAX_FACE_ID_LENGTH);
    assert.ok(longest.length >= 1);
    for (const c of longest) assert.equal(`iamreal-test:like-${c.face}:0`, likeScopeOf("test", c.face));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.ok(s.like_scopes.some((c: any) => c.accepted && c.like_log === "test" && !c.scope_string.endsWith("_")));
    assert.equal(MAX_FACE_ID_LENGTH, 11);
  });
  for (const c of s.like_scopes) {
    test(`${c.like_log} ${JSON.stringify(c.scope_string)}${c.accepted ? "" : ` (${c.reason})`}`, () => {
      assert.equal(likeScopeFace(c.like_log, c.scope_string), c.accepted ? c.face : null);
      if (!c.accepted) return;
      assert.equal(likeScopeOf(c.like_log, c.face), c.scope_string);
      assert.equal(packed(utf8(c.scope_string)), c.scope_packed);
    });
  }
  test("no proof log accepts a like scope string, and the vectors say so", () => {
    for (const c of s.like_scopes) for (const proofLog of ["production", "test"] as const) assert.equal(lookupScope(proofLog, c.scope_string) && c.accepted, false, c.scope_string);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed = s.scopes.filter((c: any) => likeScopeFace("production", c.scope_string) !== null || likeScopeFace("test", c.scope_string) !== null);
    assert.ok(listed.length >= 4);
    for (const c of listed) assert.equal(c.accepted, false, c.scope_string);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.deepEqual(new Set(listed.map((c: any) => c.proof_log)), new Set(["production", "test"]));
  });
  test("the like scope strings and the face ID format spec/scope.md writes out are the ones computed here", () => {
    const text = md("spec/scope.md");
    const section = text.slice(text.indexOf("## Like scopes"), text.indexOf("## Platforms"));
    assert.ok(section.includes(`| Production | \`${likeScopeOf("production", "blue-magpie")}\` |`));
    assert.ok(section.includes(`| Test | \`${likeScopeOf("test", "blue-magpie")}\` |`));
    assert.ok(section.includes(`face = 1 to ${MAX_FACE_ID_LENGTH} characters of a-z, 0-9, "-"`));
  });
});

describe("like.json", () => {
  test("the version tag, the number of days and the name of the like counts file are the ones of spec/like.md", () => {
    const text = md("spec/like.md");
    assert.equal(LIKE_VERSION, v.version);
    assert.equal(RECENT_DAYS, v.recent_days);
    assert.ok(text.includes(`Version tag: \`${LIKE_VERSION}\``));
    assert.ok(text.includes(`\`DAYS\` is ${RECENT_DAYS}`));
    assert.ok(text.includes(`\`${LIKE_COUNTS_FILE_NAME}\``));
  });

  for (const c of v.codes) {
    test(`like code: ${c.label}`, async () => {
      const preimage = likePreimage(c.scope_string, c.challenge);
      assert.equal(ascii(preimage), c.preimage);
      assert.equal(await sha256Hex(preimage), c.preimage_sha256);
      const code = await likeCode(c.scope_string, c.challenge);
      assert.equal(ascii(code), c.like_code);
      assert.equal(code.length, 31);
      assert.equal(packed(code), c.like_code_packed);
    });
  }
  test("cases that differ by the face only, by the challenge only and by test or production only give different codes", () => {
    const [example, face, challenge, testScope] = v.codes;
    assert.equal(face.challenge, example.challenge);
    assert.notEqual(likeScopeFace("production", face.scope_string), likeScopeFace("production", example.scope_string));
    assert.equal(challenge.scope_string, example.scope_string);
    assert.notEqual(challenge.challenge, example.challenge);
    assert.equal(testScope.challenge, example.challenge);
    assert.equal(likeScopeFace("test", testScope.scope_string), likeScopeFace("production", example.scope_string));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal(new Set(v.codes.map((c: any) => c.like_code)).size, v.codes.length);
  });
  test("the example of spec/like.md is the first case", () => {
    const text = md("spec/like.md");
    const c = v.codes[0];
    assert.ok(text.includes("```\n" + c.preimage + "\n```"));
    assert.ok(text.includes(`gives \`${c.like_code}\` (SHA-256 of the preimage: \`${c.preimage_sha256.slice(0, 8)}…${c.preimage_sha256.slice(-8)}\`)`));
  });
  test("a like code is not the declaration code of the same scope string and challenge", async () => {
    const c = v.codes[0];
    assert.equal(v.declaration_codes.length, 2);
    for (const d of v.declaration_codes) {
      const declaration = ascii(await declarationCode(c.scope_string, d.accounts, c.challenge));
      assert.equal(declaration, d.declaration_code);
      assert.equal(declaration[0], "D");
      assert.equal(c.like_code[0], "L");
      assert.notEqual(declaration.slice(1), c.like_code.slice(1));
    }
  });
  test("a value with a line feed gives no preimage", () => {
    assert.throws(() => likePreimage("iamreal:like-blue-magpie:0_____\n", "2026-12-10.000G40R40M30E209185GR38E1W"));
    assert.throws(() => likePreimage("iamreal:like-blue-magpie:0_____", "2026-12-10.000G40R40M30E209185GR38E1W\n"));
  });

  for (const [i, c] of v.well_formed_lines.entries()) {
    test(`well-formed line ${i + 1} (${c.like_log})`, () => {
      assert.notEqual(likeScopeFace(c.like_log, c.scope_string), null);
      const line = filled(c.line);
      const like = readLikeLine(c.scope_string, line);
      assert.notEqual(like, null);
      assert.equal(likeFieldsProblem(c.scope_string, like!), null);
      assert.equal(likeLine(like!), line);
    });
  }
  for (const c of v.malformed_lines) {
    test(`malformed line (${c.like_log}): ${c.reason}`, () => {
      assert.notEqual(likeScopeFace(c.like_log, c.scope_string), null);
      assert.equal(readLikeLine(c.scope_string, filled(c.line)), null);
    });
  }

  for (const c of v.verification) {
    test(`verifying a like: ${c.name}`, () => {
      assert.equal(formatDay(parseChallenge(c.like.challenge)!), c.date);
      assert.deepEqual(resultOf(c), c.result);
    });
  }
  test("a like that is not well formed for the like log has no result", () => {
    const c = v.verification[0];
    assert.throws(() => likeProblem("test", likeOf(c.like), { verifies: true, crlDates: [] }));
    assert.throws(() => likeProblem("production", { ...likeOf(c.like), challenge: "2026-12-10" }, { verifies: true, crlDates: [] }));
    assert.throws(() => likeProblem("production", { ...likeOf(c.like), scopeString: "iamreal:public:0_______________" }, { verifies: true, crlDates: [] }));
  });

  for (const log of v.like_logs) {
    test(`like log: ${log.name}`, async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const [i, r] of log.received.entries()) assert.deepEqual(resultOf({ ...(r as any), like_log: log.like_log }), (r as any).result, `like ${i + 1}`);
      const frozen = JSON.stringify(log.received);
      const ordered = orderedOf(log);
      assert.equal(JSON.stringify(log.received), frozen);
      assert.deepEqual(ordered.map((l) => l.n), log.order);
      const lines = ordered.map((l) => likeLine(l));
      const content = filled(log.content);
      assert.equal(lines.join(""), content);

      const read = readLikeLogFile(log.scope_string, utf8(content));
      assert.equal(read.valid, true);
      if (read.valid) assert.deepEqual(read.likes, ordered.map(({ n: _n, date: _date, valid: _valid, ...l }) => l));

      const files = await likeLogFiles(lines);
      assert.deepEqual(files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })), log.files);
      assert.equal(files.map((f) => f.content).join(""), content);

      assert.ok(log.counts.length >= 1);
      for (const c of log.counts) {
        assert.deepEqual(countLikes(ordered, parseDay(c.date)!), { cards: c.cards, recent: c.recent }, c.date);
        assert.deepEqual(countLikes([...ordered].reverse(), parseDay(c.date)!), { cards: c.cards, recent: c.recent }, `${c.date}, in another order`);
      }
    });
  }
  test("the like logs have a card that liked only before the 30 dates, and one that liked before and in them", () => {
    const log = v.like_logs[0];
    const on = parseDay("2027-02-01")!;
    const valid = orderedOf(log).filter((l) => l.valid);
    const recentOf = (id: string) => valid.filter((l) => l.scopedId === id).map((l) => l.date > on - RECENT_DAYS);
    const byCard = [...new Set(valid.map((l) => l.scopedId))].map(recentOf);
    assert.ok(byCard.some((r) => r.every((x) => !x)), "only before");
    assert.ok(byCard.some((r) => r.includes(true) && r.includes(false)), "before and in");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.ok(log.counts.some((c: any) => c.date === "2027-02-01" && c.recent < c.cards));
  });

  test("the generated like log: the files of its directory, the two numbers and the like counts file", async () => {
    const g = v.generated_like_log;
    const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const lines: string[] = [];
    for (let n = 1; n <= g.count; n++) {
      const id = [15, 10, 5, 0].map((shift) => ALPHABET[(n >> shift) & 31]).join("") + "0".repeat(48);
      lines.push(filled(g.line_template.replace("@SCOPED_ID@", id).replace("@CHALLENGE@", g.challenges[(n - 1) % 2])));
    }
    assert.ok(lines[0]!.includes(`"scoped_id":"${g.first_scoped_id}"`) && lines[g.count - 1]!.includes(`"scoped_id":"${g.last_scoped_id}"`));
    const read = readLikeLogFile(g.scope_string, utf8(lines.join("")));
    assert.equal(read.valid, true);
    if (!read.valid) return;
    assert.deepEqual(inLikeLogOrder([...read.likes].reverse()).map((l) => l.scopedId), read.likes.map((l) => l.scopedId));
    const files = await likeLogFiles(lines);
    assert.deepEqual(files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })), g.files);
    assert.deepEqual(g.files.map((f: { name: string }, i: number) => [f.name, likeLogFileName(i * 1000)]), g.files.map((f: { name: string }) => [f.name, f.name]));
    const count = countLikes(read.likes.map((l) => ({ scopedId: l.scopedId, date: parseChallenge(l.challenge)!, valid: true })), parseDay(g.date)!);
    assert.deepEqual(count, g.count_of_likes);
    assert.equal(likeCountsFile(g.like_log, { date: parseDay(g.date)!, faces: [{ scopeString: g.scope_string, likes: g.count, count, files }] }), g.like_counts_file);
  });

  for (const c of v.like_counts_files) {
    test(`like counts file: ${c.name}`, async () => {
      const on = parseDay(c.date)!;
      const faces: FaceLikes[] = [];
      for (const scopeString of c.like_logs as string[]) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const log = v.like_logs.find((l: any) => l.scope_string === scopeString);
        assert.equal(log.like_log, c.like_log);
        const ordered = orderedOf(log);
        if (ordered.length === 0) continue;
        faces.push({ scopeString, likes: ordered.length, count: countLikes(ordered, on), files: await likeLogFiles(ordered.map((l) => likeLine(l))) });
      }
      assert.equal(likeCountsFile(c.like_log, { date: on, faces }), c.content);
      assert.ok(c.content.endsWith("]}\n") && JSON.parse(c.content).days === RECENT_DAYS);
    });
  }

  for (const c of v.directories) {
    test(`directory: ${c.name}`, () => assert.equal(isLikeLogDirectory(c.files), c.valid));
  }
  test("the like counts files have two like logs whose order by scope string is not the order of their face IDs", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const faces = v.like_counts_files.map((c: any) => (JSON.parse(c.content).faces as { scope_string: string }[]).map((f) => likeScopeFace(c.like_log, f.scope_string)!));
    assert.ok(faces.some((ids: string[]) => ids.some((id, i) => i > 0 && ids[i - 1]! > id)));
  });
  test("a line is of no like log whose scope string is not a like scope string", () => {
    const record = vectors("record.json").well_formed_lines[0];
    const like = likeOf(v.verification[0].like);
    assert.equal(likeFieldsProblem("iamreal:public:0_______________", { ...like, scopeString: "iamreal:public:0_______________" }), "scope_string");
    assert.equal(readLikeLine("iamreal:public:0_______________", likeLine({ ...like, scopeString: "iamreal:public:0_______________" })), null);
    assert.equal(readLikeLogFile("iamreal:public:0_______________", utf8(filled(record.line))).valid, false);
  });

  for (const c of v.files) {
    test(`file: ${c.name}`, () => {
      const bytes = c.content_hex === undefined ? utf8(filled(c.content)) : bytesOfHex(c.content_hex);
      const read = readLikeLogFile(c.scope_string, bytes);
      if (c.valid) assert.equal(read.valid, true);
      else assert.deepEqual(read, { valid: false, line: c.line, code: c.code });
    });
  }
});

describe("counting and the like counts file", () => {
  const A = "2" + "0".repeat(51);
  const B = "1" + "0".repeat(51);
  const on = parseDay("2027-02-01")!;
  test("each scoped ID counts once in each number, whatever the order and the number of its likes", () => {
    const count = countLikes(
      [
        { scopedId: A, date: on - 100, valid: true },
        { scopedId: B, date: on - 100, valid: true },
        { scopedId: A, date: on, valid: true },
        { scopedId: A, date: on, valid: true },
        { scopedId: B, date: on, valid: false },
      ],
      on,
    );
    assert.deepEqual(count, { cards: 2, recent: 1 });
  });
  test("recent: the 30 dates that end with the date of the count, and any later date", () => {
    const one = (date: number) => countLikes([{ scopedId: A, date, valid: true }], on);
    assert.deepEqual(one(on - RECENT_DAYS), { cards: 1, recent: 0 });
    assert.deepEqual(one(on - RECENT_DAYS + 1), { cards: 1, recent: 1 });
    assert.deepEqual(one(on), { cards: 1, recent: 1 });
    assert.deepEqual(one(on + 1), { cards: 1, recent: 1 });
    assert.deepEqual(countLikes([], on), { cards: 0, recent: 0 });
  });
  test("a like counts file that cannot be is not written", () => {
    const scopeString = likeScopeOf("production", "blue-magpie");
    const file = { name: "0000000000000000.jsonl", sha256: "0".repeat(64) };
    const face: FaceLikes = { scopeString, likes: 3, count: { cards: 2, recent: 1 }, files: [file] };
    const other: FaceLikes = { ...face, scopeString: likeScopeOf("production", "leopard-cat") };
    assert.equal(
      likeCountsFile("production", { date: on, faces: [face, other] }),
      `{"date":"2027-02-01","days":30,"faces":[{"scope_string":"${scopeString}","likes":3,"cards":2,"recent":1,"files":[{"name":"0000000000000000.jsonl","sha256":"${"0".repeat(64)}"}]},{"scope_string":"${other.scopeString}","likes":3,"cards":2,"recent":1,"files":[{"name":"0000000000000000.jsonl","sha256":"${"0".repeat(64)}"}]}]}\n`,
    );
    const bad: { date: number; faces: FaceLikes[] }[] = [
      { date: on + 0.5, faces: [face] },
      { date: parseDay("2049-12-31")! + 1, faces: [face] },
      { date: on, faces: [{ ...face, scopeString: likeScopeOf("test", "blue-magpie") }] },
      { date: on, faces: [{ ...face, scopeString: "iamreal:public:0_______________" }] },
      { date: on, faces: [other, face] },
      { date: on, faces: [face, face] },
      { date: on, faces: [{ ...face, likes: 0, count: { cards: 0, recent: 0 }, files: [] }] },
      { date: on, faces: [{ ...face, likes: 1 }] },
      { date: on, faces: [{ ...face, likes: 1.5 }] },
      { date: on, faces: [{ ...face, count: { cards: 1, recent: 2 } }] },
      { date: on, faces: [{ ...face, count: { cards: 2, recent: -1 } }] },
      { date: on, faces: [{ ...face, files: [] }] },
      { date: on, faces: [{ ...face, files: [file, { ...file, name: "0000000000001000.jsonl" }] }] },
      { date: on, faces: [{ ...face, files: [{ ...file, name: "0000000000001000.jsonl" }] }] },
      { date: on, faces: [{ ...face, files: [{ ...file, sha256: "0".repeat(63) }] }] },
    ];
    for (const [i, r] of bad.entries()) assert.throws(() => likeCountsFile("production", r), `case ${i + 1}`);
  });
});
