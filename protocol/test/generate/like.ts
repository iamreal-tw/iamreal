// Writes spec/vectors/like.json (spec/like.md) and the face IDs and like
// scope strings of spec/vectors/scope.json (spec/scope.md, "Like scopes").
// Run in protocol/:
//   node --experimental-strip-types test/generate/like.ts
// What a case says is written here by hand: whether a face ID, a scope
// string or a line is accepted and why not, the result of each like, the
// order of a like log file, the two numbers on each date. The hashes, the
// codes and the lines are computed. Before writing, every hand-written
// answer is compared with what src/ gives; if one differs, nothing is
// written.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { encodeBase32 } from "../../src/base32.ts";
import { hexOf, sha256, sha256Hex } from "../../src/bytes.ts";
import { parseChallenge } from "../../src/challenge.ts";
import { formatDay, parseDay } from "../../src/date.ts";
import { declarationCode } from "../../src/declaration-code.ts";
import { pack31 } from "../../src/field.ts";
import { type FaceLikes, LIKE_VERSION, type Like, RECENT_DAYS, countLikes, inLikeLogOrder, isLikeLogDirectory, likeCode, likeCountsFile, likeLine, likeLogFiles, likePreimage, likeProblem, readLikeLine, readLikeLogFile } from "../../src/like.ts";
import { type LikeLog, isFaceId, likeScopeFace, likeScopeOf } from "../../src/like-scope.ts";
import { lookupScope } from "../../src/scope.ts";
import { parseScopedId } from "../../src/scoped-id.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const file = (name: string) => new URL(`../../../spec/vectors/${name}`, import.meta.url);
const read = (name: string): Json => JSON.parse(readFileSync(file(name), "utf8"));
const utf8 = (text: string) => new TextEncoder().encode(text);
const packed = (bytes: Uint8Array) => "0x" + pack31(bytes).toString(16).padStart(64, "0");
const ascii = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

// The placeholder proof of spec/vectors/record.json, under the same token.
const PROOF = "@PROOF1@";
const tokens = { [PROOF]: read("record.json").tokens[PROOF] as string };
const filled = (text: string) => text.split(PROOF).join(tokens[PROOF]);

const PROD = "iamreal:like-blue-magpie:0_____";
const PROD_CAT = "iamreal:like-leopard-cat:0_____";
const PROD_BEAR = "iamreal:like-black-bear:0______";
const PROD_A = "iamreal:like-a:0_______________";
const PROD_CAT1 = "iamreal:like-cat:0_____________";
const PROD_CAT2 = "iamreal:like-cat-2:0___________";
const TEST = "iamreal-test:like-blue-magpie:0";
const PUBLIC = "iamreal:public:0_______________";
const ROOT = "12b47395d98620576c5a8c714a9407c9b2d3a7ff91661f67ffb79c2b03b7ea32";
const G3 = "bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2";
const G2 = "816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8";
const EXAMPLE_CHALLENGE = "2026-12-10.000G40R40M30E209185GR38E1W";

/** A challenge of `date`: its random part is the first 16 bytes of SHA-256("like vectors " + k). */
async function challenge(date: string, k: number): Promise<string> {
  const c = `${date}.${encodeBase32((await sha256(utf8(`like vectors ${k}`))).slice(0, 16))}`;
  assert.notEqual(parseChallenge(c), null);
  return c;
}

/** The scoped IDs of the cards of these vectors. In the text form the first character orders them: B, A, C, D, E. */
const CARD = { A: "2", B: "1", C: "3", D: "4", E: "5" } as const;
const scopedIdOf = (card: keyof typeof CARD) => CARD[card] + "0".repeat(51);
for (const card of Object.keys(CARD)) assert.notEqual(parseScopedId(scopedIdOf(card as keyof typeof CARD)), null);

const like = (scope_string: string, scoped_id: string, challenge: string, issuer = "G3"): Json => ({ scope_string, scoped_id, challenge, issuer, smt_root: ROOT, circuit: issuer === "G3" ? G3 : G2, proof: PROOF });
const likeOf = (l: Json): Like => ({ scopeString: l.scope_string, scopedId: l.scoped_id, challenge: l.challenge, issuer: l.issuer, smtRoot: l.smt_root, circuit: l.circuit, proof: filled(l.proof) });
/** The line of a like with the proof as its token. */
const lineOf = (l: Json): string => likeLine({ ...likeOf(l), proof: l.proof });
const logOf = (scopeString: string): LikeLog => (scopeString.startsWith("iamreal-test:") ? "test" : "production");

// ---- Face IDs (written to scope.json) ----

const faces: Json[] = [
  { face: "blue-magpie", valid: true, note: "11 characters, the longest" },
  { face: "leopard-cat", valid: true },
  { face: "a", valid: true },
  { face: "0", valid: true },
  { face: "face-2", valid: true },
  { face: "2-face", valid: true },
  { face: "a--b", valid: true, note: "two `-` in a row, not at an end" },
  { face: "01234567890", valid: true },
  { face: "", valid: false, reason: "empty" },
  { face: "blue-magpies", valid: false, reason: "12 characters" },
  { face: "-", valid: false, reason: "`-` alone: the first and the last character are a letter or a digit" },
  { face: "-magpie", valid: false, reason: "starts with `-`" },
  { face: "magpie-", valid: false, reason: "ends with `-`" },
  { face: "Blue-magpie", valid: false, reason: "uppercase" },
  { face: "blue_magpie", valid: false, reason: "`_`" },
  { face: "blue.magpie", valid: false, reason: "`.`" },
  { face: "blue magpie", valid: false, reason: "space" },
  { face: "magpie\n", valid: false, reason: "trailing line feed" },
  { face: "like:blue", valid: false, reason: "`:`" },
  { face: "藍鵲", valid: false, reason: "not ASCII" },
];
for (const f of faces) assert.equal(isFaceId(f.face), f.valid, JSON.stringify(f.face));

// ---- Like scope strings (written to scope.json) ----

const likeScopes: Json[] = [
  { like_log: "production", scope_string: PROD, accepted: true, face: "blue-magpie" },
  { like_log: "test", scope_string: TEST, accepted: true, face: "blue-magpie", note: "the longest face ID under the test name: exactly 31 bytes, no padding" },
  { like_log: "production", scope_string: PROD_CAT, accepted: true, face: "leopard-cat" },
  { like_log: "production", scope_string: PROD_A, accepted: true, face: "a" },
  { like_log: "test", scope_string: "iamreal-test:like-a:0__________", accepted: true, face: "a" },
  { like_log: "production", scope_string: "iamreal:like-0:0_______________", accepted: true, face: "0" },
  { like_log: "production", scope_string: "iamreal:like-a--b:0____________", accepted: true, face: "a--b" },
  { like_log: "test", scope_string: "iamreal-test:like-face-2:0_____", accepted: true, face: "face-2" },
  { like_log: "production", scope_string: TEST, accepted: false, reason: "test like scope string in a production like log" },
  { like_log: "test", scope_string: PROD, accepted: false, reason: "production like scope string in a test like log" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpies:0____", accepted: false, reason: "a face ID of 12 characters" },
  { like_log: "production", scope_string: "iamreal:like-:0________________", accepted: false, reason: "no face ID" },
  { like_log: "production", scope_string: "iamreal:like--magpie:0_________", accepted: false, reason: "a face ID that starts with `-`" },
  { like_log: "production", scope_string: "iamreal:like-magpie-:0_________", accepted: false, reason: "a face ID that ends with `-`" },
  { like_log: "production", scope_string: "iamreal:like-Blue-magpie:0_____", accepted: false, reason: "uppercase in the face ID" },
  { like_log: "production", scope_string: "iamreal:like-blue_magpie:0_____", accepted: false, reason: "`_` in the face ID" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie_:0____", accepted: false, reason: "padding before the version" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie:1_____", accepted: false, reason: "another version" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie:00____", accepted: false, reason: "another spelling of the version" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie:0____", accepted: false, reason: "30 bytes" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie:0______", accepted: false, reason: "32 bytes" },
  { like_log: "test", scope_string: "iamreal-test:like-blue-magpie:0_", accepted: false, reason: "32 bytes" },
  { like_log: "production", scope_string: "iamreal:like-blue-magpie:0 ____", accepted: false, reason: "space" },
  { like_log: "production", scope_string: "iamreal:Like-blue-magpie:0_____", accepted: false, reason: "uppercase range" },
  { like_log: "production", scope_string: "iamreal:likes-blue-magpie:0____", accepted: false, reason: "another range" },
  { like_log: "production", scope_string: "iamreal:like:0_________________", accepted: false, reason: "no `-` and no face ID" },
  { like_log: "production", scope_string: "iamreal:blue-magpie:0__________", accepted: false, reason: "a face ID without `like-`" },
  { like_log: "production", scope_string: "iamreal:faces-2026-12:0________", accepted: false, reason: "a scope string of the monthly vote, from a draft before ADR-0042 was rewritten" },
  { like_log: "production", scope_string: PUBLIC, accepted: false, reason: "the scope string of the production proof log" },
  { like_log: "test", scope_string: "iamreal-test:public:0__________", accepted: false, reason: "the scope string of a test proof log" },
];
for (const s of likeScopes) {
  assert.equal(likeScopeFace(s.like_log, s.scope_string), s.accepted ? s.face : null, s.scope_string);
  if (s.accepted) {
    assert.equal(likeScopeOf(s.like_log, s.face), s.scope_string);
    assert.equal(utf8(s.scope_string).length, 31);
    s.scope_packed = packed(utf8(s.scope_string));
  }
}
assert.equal(new Set(likeScopes.map((s) => s.like_log + s.scope_string)).size, likeScopes.length);
/** No proof log accepts a like scope string: these go to `scopes` of scope.json. */
const LIKE_REASON = 'a like scope string (spec/scope.md, "Like scopes")';
const notProofLogScopes: Json[] = [
  { proof_log: "production", scope_string: PROD, accepted: false, reason: LIKE_REASON },
  { proof_log: "test", scope_string: TEST, accepted: false, reason: LIKE_REASON },
  { proof_log: "test", scope_string: PROD, accepted: false, reason: LIKE_REASON },
  { proof_log: "production", scope_string: TEST, accepted: false, reason: LIKE_REASON },
];
for (const s of notProofLogScopes) assert.equal(lookupScope(s.proof_log, s.scope_string), false);

// ---- Like codes ----

async function codeCase(label: string, scope_string: string, challenge: string): Promise<Json> {
  const preimage = ascii(likePreimage(scope_string, challenge));
  const code = await likeCode(scope_string, challenge);
  return { label, scope_string, challenge, preimage, preimage_sha256: await sha256Hex(utf8(preimage)), like_code: ascii(code), like_code_packed: packed(code) };
}
const codes = [
  await codeCase("the example of like.md", PROD, EXAMPLE_CHALLENGE),
  await codeCase("another face", PROD_CAT, EXAMPLE_CHALLENGE),
  await codeCase("another challenge", PROD, "2026-12-10.ZZZZZZZZZZZZZZZZZZZZZZZZZW"),
  await codeCase("the same face in a test like scope", TEST, EXAMPLE_CHALLENGE),
  await codeCase("the shortest face ID", PROD_A, EXAMPLE_CHALLENGE),
  await codeCase("another date", PROD, "2027-01-20.000G40R40M30E209185GR38E1W"),
];
assert.equal(new Set(codes.map((c) => c.like_code)).size, codes.length, "every case gives a different code");
for (const c of codes) assert.match(c.like_code, /^L[0-9A-HJKMNP-TV-Z]{30}$/);

/** For the scope string and challenge of the example: what a card proof would sign. None is the like code. */
const EXAMPLE = codes[0]!;
const declarationCodes: Json[] = [];
for (const accounts of [[], [{ platform: "threads", username: "alice" }]]) {
  const code = ascii(await declarationCode(EXAMPLE.scope_string, accounts, EXAMPLE.challenge));
  assert.notEqual(code, EXAMPLE.like_code);
  assert.notEqual(code.slice(1), EXAMPLE.like_code.slice(1));
  declarationCodes.push({ accounts, declaration_code: code });
}

// ---- Lines ----

const GOOD = like(PROD, scopedIdOf("A"), EXAMPLE_CHALLENGE);
const GOOD_LINE = lineOf(GOOD);
const wellFormed: Json[] = [
  { scope_string: PROD, line: GOOD_LINE },
  { scope_string: PROD, line: lineOf(like(PROD, scopedIdOf("B"), "2049-12-31.ZZZZZZZZZZZZZZZZZZZZZZZZZW", "G2")), note: "a G2 card, and the last date a challenge can have" },
  { scope_string: TEST, line: lineOf(like(TEST, scopedIdOf("A"), EXAMPLE_CHALLENGE)) },
  { scope_string: PROD_A, line: lineOf(like(PROD_A, scopedIdOf("A"), EXAMPLE_CHALLENGE)) },
];
const swap = (from: string, to: string) => {
  assert.ok(GOOD_LINE.includes(from), from);
  return GOOD_LINE.replace(from, to);
};
const withField = (field: string, value: string) => lineOf({ ...GOOD, [field]: value });
const CHALLENGE_PART = `"challenge":"${EXAMPLE_CHALLENGE}"`;
const malformed: Json[] = [
  { line: swap('{"scope_string":', '{ "scope_string":'), reason: "whitespace" },
  { line: swap(`"scoped_id":"${GOOD.scoped_id}",${CHALLENGE_PART}`, `${CHALLENGE_PART},"scoped_id":"${GOOD.scoped_id}"`), reason: "keys in another order" },
  { line: swap(`,${CHALLENGE_PART}`, ""), reason: "no `challenge`" },
  { line: swap('{"scope_string":', '{"seq":1,"scope_string":'), reason: "a key that is not in the template (`seq`)" },
  { line: swap(`,${CHALLENGE_PART}`, `,"face":"blue-magpie",${CHALLENGE_PART}`), reason: "a key that is not in the template (`face`): the face is in the scope string only" },
  { line: swap(`,${CHALLENGE_PART}`, `,"accounts":[],${CHALLENGE_PART}`), reason: "a record's `accounts`" },
  { line: swap(`,${CHALLENGE_PART}`, `,${CHALLENGE_PART},${CHALLENGE_PART}`), reason: "a key twice" },
  { line: swap(CHALLENGE_PART, `"challenge":["${EXAMPLE_CHALLENGE}"]`), reason: "`challenge` is a list" },
  { line: swap('"issuer":"G3"', '"issuer":null'), reason: "`issuer` is null" },
  { line: swap('"issuer":"G3"', '"issuer":"G\\u0033"'), reason: "an escape sequence" },
  { line: swap('"issuer":', '"Issuer":'), reason: "a key in another case" },
  { line: GOOD_LINE.replace(/\n$/, "\r\n"), reason: "CR LF" },
  { line: GOOD_LINE.replace(/\n$/, ""), reason: "no LF" },
  { line: GOOD_LINE + "\n", reason: "two LF" },
  { line: withField("scope_string", PROD_CAT), reason: "the like scope string of another face" },
  { line: withField("scope_string", TEST), reason: "a test like scope string in a production like log" },
  { line: withField("scope_string", PUBLIC), reason: "the scope string of the proof log" },
  { line: withField("scope_string", "iamreal:like-blue-magpie:0____"), reason: "the scope string with other padding" },
  { line: withField("scoped_id", GOOD.scoped_id.toLowerCase().replace("2", "a")), reason: "`scoped_id` in lowercase" },
  { line: withField("scoped_id", GOOD.scoped_id.slice(0, 51)), reason: "`scoped_id` of 51 characters" },
  { line: withField("scoped_id", "Z".repeat(52)), reason: "`scoped_id` not below the field modulus, and padding bits that are not zero" },
  { line: withField("challenge", "2026-12-10.000G40R40M30E209185GR38E1"), reason: "`challenge` with 25 random characters" },
  { line: withField("challenge", "2026-12-32.000G40R40M30E209185GR38E1W"), reason: "`challenge` with a date that does not exist" },
  { line: withField("challenge", "2026-12-10"), reason: "`challenge` that is a date only" },
  { line: withField("issuer", "G1"), reason: "`issuer` that is not `G2` or `G3`" },
  { line: withField("smt_root", ROOT.toUpperCase()), reason: "`smt_root` in uppercase" },
  { line: withField("smt_root", "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001"), reason: "`smt_root` equal to the field modulus" },
  { line: withField("circuit", G3.slice(0, 63)), reason: "`circuit` of 63 digits" },
  { line: withField("proof", "AAAA"), reason: "`proof` of another length" },
].map((c) => ({ scope_string: PROD, ...c }));
malformed.push({ scope_string: PROD_CAT, line: GOOD_LINE, reason: "a like of one face in the like log of another" });
malformed.push({ scope_string: TEST, line: GOOD_LINE, reason: "a production like in a test like log" });
malformed.push({ scope_string: PROD, line: read("record.json").well_formed_lines[0].line, reason: "a record of the proof log" });
for (const c of wellFormed) assert.notEqual(readLikeLine(c.scope_string, filled(c.line)), null, c.line.slice(0, 120));
for (const c of malformed) assert.equal(readLikeLine(c.scope_string, filled(c.line)), null, c.reason);
assert.equal(new Set(malformed.map((c) => c.scope_string + c.line)).size, malformed.length);

// ---- Verifying a like ----

const valid = { valid: true };
const invalid = (reason: string) => ({ valid: false, reason });
/** A like with the facts its checks read and the result, by hand. `date` repeats the date in the challenge. */
async function checked(k: number, scope: string, card: keyof typeof CARD, date: string, verifies: boolean, crl_dates: string[], result: Json, name?: string): Promise<Json> {
  const l = like(scope, scopedIdOf(card), await challenge(date, k));
  const got = likeProblem(logOf(scope), likeOf(l), { verifies, crlDates: crl_dates.map((d) => parseDay(d)!) });
  assert.deepEqual(got === null ? valid : invalid(got), result, `like ${k}`);
  assert.equal(formatDay(parseChallenge(l.challenge)!), date);
  return { ...(name === undefined ? {} : { name }), like: l, date, verifies, crl_dates, result };
}
const verification = [
  await checked(101, PROD, "A", "2026-12-10", true, ["2026-12-10"], valid, "a valid like"),
  await checked(102, PROD, "A", "2026-12-10", false, ["2026-12-10"], invalid("proof"), "the proof does not verify"),
  await checked(103, PROD, "A", "2026-12-10", false, [], invalid("proof"), "the proof does not verify and no CRL has the root: the first check gives the code"),
  await checked(104, PROD, "A", "2026-12-10", true, [], invalid("root"), "no usable CRL has the root"),
  await checked(105, PROD, "A", "2026-12-10", true, ["2026-12-12"], invalid("root"), "the date is 2 days before the CRL date"),
  await checked(106, PROD, "A", "2026-12-10", true, ["2026-12-11"], valid, "the date is 1 day before the CRL date"),
  await checked(107, PROD, "A", "2026-12-10", true, ["2026-12-07"], valid, "the date is 3 days after the CRL date"),
  await checked(108, PROD, "A", "2026-12-10", true, ["2026-12-06"], invalid("root"), "the date is 4 days after the CRL date"),
  await checked(109, PROD, "A", "2026-12-10", true, ["2026-12-01", "2026-12-09"], valid, "one of two CRLs with the root fits"),
  await checked(110, PROD, "A", "2027-01-01", true, ["2026-12-31"], valid, "a date in another month and year than the CRL date: no check reads the month"),
  await checked(111, TEST, "A", "2026-12-10", true, ["2026-12-10"], valid, "a test like"),
  await checked(112, "iamreal:like-not-listed:0______", "A", "2026-12-10", true, ["2026-12-10"], valid, "the list of card faces is not read"),
];

// ---- Like logs ----

/** A like log: the likes as received, and by hand the order of the file (numbers into `received`, from 1) and the two numbers on each date. */
async function likeLog(name: string, scope_string: string, received: Json[], order: number[], counts: [string, number, number][]): Promise<Json> {
  const like_log = logOf(scope_string);
  assert.notEqual(likeScopeFace(like_log, scope_string), null);
  const sorted = inLikeLogOrder(received.map((r, i) => ({ scopedId: r.like.scoped_id as string, n: i + 1 })));
  assert.deepEqual(sorted.map((s) => s.n), order, name);
  const inOrder = order.map((n) => received[n - 1]!);
  const lines = inOrder.map((r) => lineOf(r.like));
  const content = lines.join("");
  const readBack = readLikeLogFile(scope_string, utf8(filled(content)));
  assert.equal(readBack.valid, true, name);
  const likes = inOrder.map((r) => ({ scopedId: r.like.scoped_id as string, date: parseDay(r.date)!, valid: r.result.valid as boolean }));
  for (const [date, cards, recent] of counts) assert.deepEqual(countLikes(likes, parseDay(date)!), { cards, recent }, `${name}, on ${date}`);
  const files = await likeLogFiles(lines.map(filled));
  return {
    name,
    like_log,
    scope_string,
    received,
    order,
    content,
    files: files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })),
    counts: counts.map(([date, cards, recent]) => ({ date, cards, recent })),
  };
}
const crl = (date: string) => [date];
const mainLog = [
  await checked(1, PROD, "A", "2026-12-10", true, crl("2026-12-10"), valid),
  await checked(2, PROD, "B", "2026-12-10", true, crl("2026-12-10"), valid),
  await checked(3, PROD, "A", "2027-01-20", true, crl("2027-01-20"), valid),
  await checked(4, PROD, "C", "2026-12-11", false, crl("2026-12-11"), invalid("proof")),
  await checked(5, PROD, "D", "2026-12-12", true, crl("2026-12-12"), valid),
  await checked(6, PROD, "D", "2027-01-25", true, [], invalid("root")),
  await checked(7, PROD, "B", "2026-12-10", true, crl("2026-12-10"), valid),
  await checked(8, PROD, "E", "2027-01-03", true, crl("2027-01-03"), valid),
];
const likeLogs = [
  await likeLog(
    "likes again and invalid likes: card A likes on 2026-12-10 and again on 2027-01-20; card B likes twice on 2026-12-10; card C has no valid like; card D's later like is invalid, so only its like of 2026-12-12 counts; card E likes once, on 2027-01-03",
    PROD,
    mainLog,
    [2, 7, 1, 3, 4, 5, 6, 8],
    [
      ["2027-01-08", 4, 4],
      ["2027-01-09", 4, 3],
      ["2027-01-10", 4, 3],
      ["2027-01-11", 4, 2],
      ["2027-01-25", 4, 2],
      ["2027-02-01", 4, 2],
      ["2027-02-02", 4, 1],
      ["2027-02-18", 4, 1],
      ["2027-02-19", 4, 0],
      ["2026-12-12", 4, 4],
    ],
  ),
  await likeLog("the empty like log: no file, and the like counts file does not list it", PROD_A, [], [], [["2027-02-01", 0, 0]]),
  await likeLog("one like of a test like log", TEST, [await checked(21, TEST, "A", "2026-12-10", true, crl("2026-12-10"), valid)], [1], [["2026-12-10", 1, 1], ["2027-01-08", 1, 1], ["2027-01-09", 1, 0]]),
  await likeLog(
    "a second face: card B likes three times, card A once; the same cards have other scoped IDs here in fact, the vectors reuse the texts",
    PROD_CAT,
    [
      await checked(31, PROD_CAT, "B", "2026-12-20", true, crl("2026-12-20"), valid),
      await checked(32, PROD_CAT, "B", "2026-12-21", true, crl("2026-12-21"), valid),
      await checked(33, PROD_CAT, "A", "2027-01-31", true, crl("2027-01-31"), valid),
      await checked(34, PROD_CAT, "B", "2027-01-02", true, crl("2027-01-02"), valid),
    ],
    [1, 2, 4, 3],
    [["2027-01-31", 2, 2], ["2027-02-01", 2, 1], ["2027-03-02", 2, 0]],
  ),
  await likeLog(
    "every like invalid: lines, no cards",
    PROD_BEAR,
    [await checked(41, PROD_BEAR, "A", "2027-01-30", false, crl("2027-01-30"), invalid("proof")), await checked(42, PROD_BEAR, "A", "2027-01-30", true, [], invalid("root"))],
    [1, 2],
    [["2027-02-01", 0, 0]],
  ),
  await likeLog("the face `cat`, one like", PROD_CAT1, [await checked(51, PROD_CAT1, "A", "2027-01-30", true, crl("2027-01-30"), valid)], [1], [["2027-02-01", 1, 1]]),
  await likeLog("the face `cat-2`, one like", PROD_CAT2, [await checked(52, PROD_CAT2, "B", "2026-12-01", true, crl("2026-12-01"), valid)], [1], [["2027-02-01", 1, 0]]),
];
// The boundary of "recent", in the main log: on 2027-01-08 the likes of 2026-12-10 are in the 30 dates, on 2027-01-09 they are not.
assert.equal(parseDay("2027-01-08")! - parseDay("2026-12-10")!, RECENT_DAYS - 1);

// ---- A generated like log: 2,001 likes, three files ----

const GENERATED_COUNT = 2001;
const GENERATED_CHALLENGES = [await challenge("2026-12-10", 201), await challenge("2027-01-20", 202)];
const BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** The scoped ID of line n: n as 4 base32 digits, most significant first, then 48 `0`. */
const generatedId = (n: number) => [15, 10, 5, 0].map((shift) => BASE32[(n >> shift) & 31]).join("") + "0".repeat(48);
const lineTemplate = lineOf(like(PROD, "@SCOPED_ID@", "@CHALLENGE@"));
const generatedLines: string[] = [];
for (let n = 1; n <= GENERATED_COUNT; n++) generatedLines.push(filled(lineTemplate.replace("@SCOPED_ID@", generatedId(n)).replace("@CHALLENGE@", GENERATED_CHALLENGES[(n - 1) % 2]!)));
const generatedRead = readLikeLogFile(PROD, utf8(generatedLines.join("")));
assert.ok(generatedRead.valid && generatedRead.likes.length === GENERATED_COUNT);
const generatedFiles = await likeLogFiles(generatedLines);
assert.deepEqual(generatedFiles.map((f) => f.name), ["0000000000000000.jsonl", "0000000000001000.jsonl", "0000000000002000.jsonl"]);
const GENERATED_DATE = "2027-02-01";
const generatedCount = { cards: 2001, recent: 1000 };
assert.deepEqual(countLikes(generatedRead.likes.map((l) => ({ scopedId: l.scopedId, date: parseChallenge(l.challenge)!, valid: true })), parseDay(GENERATED_DATE)!), generatedCount);
const generatedFace: FaceLikes = { scopeString: PROD, likes: GENERATED_COUNT, count: generatedCount, files: generatedFiles };
const generatedLikeLog = {
  like_log: "production",
  scope_string: PROD,
  line_template: lineTemplate,
  count: GENERATED_COUNT,
  challenges: GENERATED_CHALLENGES,
  first_scoped_id: generatedId(1),
  last_scoped_id: generatedId(GENERATED_COUNT),
  files: generatedFiles.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })),
  date: GENERATED_DATE,
  count_of_likes: generatedCount,
  like_counts_file: likeCountsFile("production", { date: parseDay(GENERATED_DATE)!, faces: [generatedFace] }),
};

// ---- Like counts files ----

/** A like counts file of the like logs above with these scope strings, by hand in the order of the file. */
async function countsFile(name: string, like_log: LikeLog, date: string, scopeStrings: string[], notListed: string[] = []): Promise<Json> {
  const faces: FaceLikes[] = [];
  for (const scopeString of scopeStrings) {
    const log = likeLogs.find((l) => l.scope_string === scopeString)!;
    const inOrder = (log.order as number[]).map((n) => log.received[n - 1]!);
    const count = countLikes(inOrder.map((r) => ({ scopedId: r.like.scoped_id as string, date: parseDay(r.date)!, valid: r.result.valid as boolean })), parseDay(date)!);
    const files = await likeLogFiles(inOrder.map((r) => filled(lineOf(r.like))));
    faces.push({ scopeString, likes: inOrder.length, count, files });
  }
  for (const scopeString of notListed) assert.equal(likeLogs.find((l) => l.scope_string === scopeString)!.received.length, 0);
  return { name, like_log, date, like_logs: [...scopeStrings, ...notListed].sort(), content: likeCountsFile(like_log, { date: parseDay(date)!, faces }) };
}
const countsFiles = [
  await countsFile("three like logs with lines, in ascending order of the scope string, and an empty one that is not listed", "production", "2027-02-01", [PROD_BEAR, PROD, PROD_CAT], [PROD_A]),
  await countsFile("the same like logs a day later: only the date and `recent` change", "production", "2027-02-02", [PROD_BEAR, PROD, PROD_CAT], [PROD_A]),
  await countsFile("a test like log", "test", "2026-12-10", [TEST]),
  await countsFile("no like log has a line", "production", "2026-12-01", [], [PROD_A]),
  await countsFile("the order is the one of the scope strings, not of the face IDs: `cat-2` comes before `cat`, because `-` is less than `:`", "production", "2027-02-01", [PROD_CAT2, PROD_CAT1]),
];
assert.ok(PROD_CAT2 < PROD_CAT1 && "cat" < "cat-2");

// ---- Directories of a published like log ----

const jsonl = (before: number, lines: number) => ({ name: `${String(before).padStart(16, "0")}.jsonl`, lines });
const directories: Json[] = [
  { name: "one file of one line", files: [jsonl(0, 1)], valid: true },
  { name: "one file of 1,000 lines", files: [jsonl(0, 1000)], valid: true },
  { name: "three files, the last of one line", files: [jsonl(0, 1000), jsonl(1000, 1000), jsonl(2000, 1)], valid: true },
  { name: "no file: a like log with no likes has no directory", files: [], valid: false },
  { name: "an empty file", files: [jsonl(0, 0)], valid: false },
  { name: "a file of 1,001 lines", files: [jsonl(0, 1001)], valid: false },
  { name: "a first file of 999 lines followed by another", files: [jsonl(0, 999), jsonl(999, 1)], valid: false },
  { name: "the middle file is missing", files: [jsonl(0, 1000), jsonl(2000, 1)], valid: false },
  { name: "the first file is missing", files: [jsonl(1000, 5)], valid: false },
  { name: "a file not named by the number of likes before it", files: [jsonl(0, 1000), jsonl(1001, 1)], valid: false },
  { name: "an empty last file", files: [jsonl(0, 1000), jsonl(1000, 0)], valid: false },
  { name: "a name of 15 digits", files: [{ name: "000000000000000.jsonl", lines: 1 }], valid: false },
];
for (const d of directories) assert.equal(isLikeLogDirectory(d.files), d.valid, d.name);
assert.equal(countsFiles[3]!.content, '{"date":"2026-12-01","days":30,"faces":[]}\n');
assert.ok(countsFiles[0]!.content.includes(`{"scope_string":"${PROD}","likes":8,"cards":4,"recent":2,"files":[{"name":"0000000000000000.jsonl","sha256":"`));
assert.ok(countsFiles[0]!.content.includes(`{"scope_string":"${PROD_BEAR}","likes":2,"cards":0,"recent":0,`));
assert.ok(countsFiles[1]!.content.includes(`{"scope_string":"${PROD}","likes":8,"cards":4,"recent":1,`));

// ---- Files ----

const lineA = lineOf(like(PROD, scopedIdOf("A"), EXAMPLE_CHALLENGE));
const lineA2 = lineOf(like(PROD, scopedIdOf("A"), "2026-12-11.ZZZZZZZZZZZZZZZZZZZZZZZZZW"));
const lineB = lineOf(like(PROD, scopedIdOf("B"), EXAMPLE_CHALLENGE));
const lineC = lineOf(like(PROD, scopedIdOf("C"), EXAMPLE_CHALLENGE));
const broken = (line: number, code: string) => ({ valid: false, line, code });
const files: Json[] = [
  { name: "the empty file", content: "", valid: true },
  { name: "one like", content: lineA, valid: true },
  { name: "three cards in ascending order of scoped_id", content: lineB + lineA + lineC, valid: true },
  { name: "two likes of one card, then another card", content: lineA + lineA2 + lineC, valid: true },
  { name: "two likes of one card, the later date first: the file is valid, nothing in it proves the order of two likes of one card", content: lineA2 + lineA + lineC, valid: true },
  { name: "the same line twice: the file is valid, and the card still counts once", content: lineA + lineA, valid: true },
  { name: "a scoped_id less than the one before", content: lineA + lineB, ...broken(2, "order") },
  { name: "the likes of one card apart", content: lineA + lineC + lineA2, ...broken(3, "order") },
  { name: "a malformed line", content: lineB + lineA.replace('"issuer":"G3"', '"issuer":"g3"') + lineC, ...broken(2, "line") },
  { name: "a line of another face", content: lineOf(like(PROD_CAT, scopedIdOf("A"), EXAMPLE_CHALLENGE)), ...broken(1, "line") },
  { name: "a malformed line whose scoped_id is also out of order: the line check comes first", content: lineC + lineA.replace('"issuer":"G3"', '"issuer":"G1"'), ...broken(2, "line") },
  { name: "no LF after the last line", content: lineB + lineA.replace(/\n$/, ""), ...broken(2, "line") },
  { name: "an empty line", content: lineB + "\n" + lineA, ...broken(2, "line") },
  { name: "an empty line at the end", content: lineA + "\n", ...broken(2, "line") },
  { name: "CR LF", content: lineA.replace(/\n$/, "\r\n"), ...broken(1, "line") },
  { name: "bytes after the last LF", content: lineA + " ", ...broken(2, "line") },
  { name: "a record of the proof log", content: read("record.json").well_formed_lines[0].line, ...broken(1, "line") },
].map((c) => ({ ...c, like_log: "production", scope_string: PROD }));
const hexOfText = (text: string) => hexOf(utf8(filled(text)));
files.push({ name: "a byte order mark", like_log: "production", scope_string: PROD, content_hex: "efbbbf" + hexOfText(lineA), ...broken(1, "line"), note: "`content_hex`: the bytes of the file in hex, with the proof filled in" });
files.push({ name: "a byte that is not UTF-8", like_log: "production", scope_string: PROD, content_hex: hexOfText(lineB) + "ff" + hexOfText(lineA), ...broken(2, "line"), note: "`content_hex`: the bytes of the file in hex, with the proof filled in" });
const bytesOf = (c: Json): Uint8Array => (c.content_hex === undefined ? utf8(filled(c.content)) : Uint8Array.from((c.content_hex as string).match(/../g) ?? [], (h) => parseInt(h, 16)));
for (const c of files) {
  const got = readLikeLogFile(c.scope_string, bytesOf(c));
  assert.deepEqual(got.valid ? { valid: true } : got, c.valid ? { valid: true } : { valid: false, line: c.line, code: c.code }, c.name);
}

// ---- Write ----

const vectors = {
  spec: "like",
  version: LIKE_VERSION,
  status: "draft",
  recent_days: RECENT_DAYS,
  note: "Proofs are placeholder bytes, not real proofs. Replace every token listed in `tokens` by its value before testing. `like_log` says whose like scope strings apply (spec/scope.md, \"Like scopes\"; face IDs and like scope strings themselves are in scope.json, `faces` and `like_scopes`); `scope_string` of a line, a file or a like log is the like scope string of the like log it is read for. `declaration_codes`: for the scope string and the challenge of the first case of `codes`, the declaration codes of the given lists (spec/declaration-code.md); none is that case's like code. In `verification` and `received`, `verifies` says whether the like passes check 1, `crl_dates` are the CRL dates of the usable CRLs whose tree has the like's root (empty means none), and `date` repeats the date in `challenge`. In `like_logs`, `received` are the likes in the order the server received them; `order` gives the lines of the file as numbers into `received`, from 1; `content` is the like log file; `files` are the files of its directory; `counts` gives, for each `date`, the two numbers of the like log counted on that date. In `generated_like_log`, line n (from 1 to `count`) is `line_template` with `@SCOPED_ID@` replaced by n written as 4 base32 digits, most significant first, followed by 48 `0`, and `@CHALLENGE@` by `challenges[(n − 1) mod 2]`; every like is valid; `count_of_likes` are its two numbers on `date`, and `like_counts_file` the like counts file of that date with this like log alone. In `like_counts_files`, `content` is the like counts file of `date` for the like logs of `like_logs` whose scope strings are listed under the case's `like_logs`. In `directories`, `files` are the `.jsonl` files of the directory of one published like log in name order, each with its number of lines; a directory that is not valid is broken with the code `directory`. In `files`, a broken file gives the first line that fails, from 1, and its code.",
  tokens,
  codes,
  declaration_codes: declarationCodes,
  well_formed_lines: wellFormed.map((c) => ({ like_log: logOf(c.scope_string), ...c })),
  malformed_lines: malformed.map((c) => ({ like_log: logOf(c.scope_string), ...c })),
  verification: verification.map((c) => ({ name: c.name, like_log: logOf(c.like.scope_string), like: c.like, date: c.date, verifies: c.verifies, crl_dates: c.crl_dates, result: c.result })),
  like_logs: likeLogs,
  generated_like_log: generatedLikeLog,
  like_counts_files: countsFiles,
  directories,
  files,
};
writeFileSync(file("like.json"), `${JSON.stringify(vectors, null, 2)}\n`);

const scope = read("scope.json");
const before = readFileSync(file("scope.json"), "utf8");
const isLike = (s: Json) => /:like-/.test(s.scope_string);
scope.scopes = [...scope.scopes.filter((s: Json) => !isLike(s)), ...notProofLogScopes];
const NOTE = "`platforms`: the platform IDs each proof log accepts, each with its display name and its `username` format as the table writes them, and IDs it does not. `usernames`: each against the format of its platform (spec/scope.md, \"The `username` format\"); test-example is a platform of test logs only. `faces`: face IDs in the format and not (spec/scope.md, \"Face ID\"). `like_scopes`: like scope strings each kind of like log accepts, with the face ID, and strings it does not (spec/scope.md, \"Like scopes\"); no proof log accepts one.";
const { spec, status, scopes, platforms, usernames } = scope;
const rewritten = { spec, status, note: NOTE, scopes, faces, like_scopes: likeScopes, platforms, usernames };
assert.deepEqual(Object.keys(scope).sort(), ["faces", "like_scopes", "note", "platforms", "scopes", "spec", "status", "usernames"]);
writeFileSync(file("scope.json"), `${JSON.stringify(rewritten, null, 2)}\n`);
console.log(`wrote like.json (${codes.length} codes, ${wellFormed.length + malformed.length} lines, ${verification.length} likes, ${likeLogs.length} like logs, ${countsFiles.length} like counts files, ${directories.length} directories, ${files.length} files); scope.json ${before === readFileSync(file("scope.json"), "utf8") ? "unchanged" : "changed"}`);
