// Writes spec/vectors/ballot.json (spec/ballot.md) and the vote scope
// strings of spec/vectors/scope.json (spec/scope.md, "Vote scopes"). Run in
// protocol/:
//   node --experimental-strip-types test/generate/ballot.ts
// What a case says is written here by hand: whether a face ID, a scope
// string or a line is accepted and why not, the result of each ballot, the
// order of a ballot log file, the count. The hashes, the codes and the
// lines are computed. Before writing, every hand-written answer is compared
// with what src/ gives; if one differs, nothing is written.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { type Ballot, BALLOT_VERSION, ballotCode, ballotLine, ballotLogFiles, ballotPreimage, ballotProblem, ballotResult, countBallots, inBallotLogOrder, isFaceId, readBallotLine, readBallotLogFile } from "../../src/ballot.ts";
import { encodeBase32 } from "../../src/base32.ts";
import { hexOf, sha256, sha256Hex } from "../../src/bytes.ts";
import { parseChallenge } from "../../src/challenge.ts";
import { formatDay, parseDay } from "../../src/date.ts";
import { declarationCode } from "../../src/declaration-code.ts";
import { pack31 } from "../../src/field.ts";
import { lookupScope } from "../../src/scope.ts";
import { parseScopedId } from "../../src/scoped-id.ts";
import { type BallotLog, voteScopeMonth, voteScopeOf } from "../../src/vote-scope.ts";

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

const PROD = "iamreal:faces-2026-12:0________";
const PROD_JAN = "iamreal:faces-2027-01:0________";
const TEST = "iamreal-test:faces-2026-12:0___";
const ROOT = "12b47395d98620576c5a8c714a9407c9b2d3a7ff91661f67ffb79c2b03b7ea32";
const G3 = "bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2";
const G2 = "816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8";
const EXAMPLE_CHALLENGE = "2026-12-10.000G40R40M30E209185GR38E1W";

/** A challenge of `date`: its random part is the first 16 bytes of SHA-256("ballot vectors " + k). */
async function challenge(date: string, k: number): Promise<string> {
  const c = `${date}.${encodeBase32((await sha256(utf8(`ballot vectors ${k}`))).slice(0, 16))}`;
  assert.notEqual(parseChallenge(c), null);
  return c;
}

/** The scoped IDs of the cards of these vectors. In the text form the first character orders them: B, A, C, D, E. */
const CARD = { A: "2", B: "1", C: "3", D: "4", E: "5" } as const;
const scopedIdOf = (card: keyof typeof CARD) => CARD[card] + "0".repeat(51);
for (const card of Object.keys(CARD)) assert.notEqual(parseScopedId(scopedIdOf(card as keyof typeof CARD)), null);

const ballot = (scope_string: string, scoped_id: string, face: string, challenge: string, issuer = "G3"): Json => ({ scope_string, scoped_id, face, challenge, issuer, smt_root: ROOT, circuit: issuer === "G3" ? G3 : G2, proof: PROOF });
const ballotOf = (b: Json): Ballot => ({ scopeString: b.scope_string, scopedId: b.scoped_id, face: b.face, challenge: b.challenge, issuer: b.issuer, smtRoot: b.smt_root, circuit: b.circuit, proof: filled(b.proof) });
/** The line of a ballot with the proof as its token. */
const lineOf = (b: Json): string => ballotLine({ ...ballotOf(b), proof: b.proof });
const logOf = (scopeString: string): BallotLog => (scopeString.startsWith("iamreal-test:") ? "test" : "production");

// ---- Face IDs ----

const faces: Json[] = [
  { face: "blue-magpie", valid: true },
  { face: "a", valid: true },
  { face: "0", valid: true },
  { face: "-", valid: true },
  { face: "face-2", valid: true },
  { face: "a".repeat(32), valid: true },
  { face: "", valid: false, reason: "empty" },
  { face: "a".repeat(33), valid: false, reason: "33 characters" },
  { face: "Blue-magpie", valid: false, reason: "uppercase" },
  { face: "blue_magpie", valid: false, reason: "`_`" },
  { face: "blue.magpie", valid: false, reason: "`.`" },
  { face: "blue magpie", valid: false, reason: "space" },
  { face: "blue-magpie\n", valid: false, reason: "trailing line feed" },
  { face: "faces:blue", valid: false, reason: "`:`" },
  { face: "藍鵲", valid: false, reason: "not ASCII" },
];
for (const f of faces) assert.equal(isFaceId(f.face), f.valid, JSON.stringify(f.face));

// ---- Vote scope strings (written to scope.json) ----

const voteScopes: Json[] = [
  { ballot_log: "production", scope_string: PROD, accepted: true, month: "2026-12" },
  { ballot_log: "test", scope_string: TEST, accepted: true, month: "2026-12" },
  { ballot_log: "production", scope_string: PROD_JAN, accepted: true, month: "2027-01" },
  { ballot_log: "production", scope_string: "iamreal:faces-2049-12:0________", accepted: true, month: "2049-12" },
  { ballot_log: "test", scope_string: "iamreal-test:faces-2031-10:0___", accepted: true, month: "2031-10" },
  { ballot_log: "production", scope_string: TEST, accepted: false, reason: "test vote scope string in a production ballot log" },
  { ballot_log: "test", scope_string: PROD, accepted: false, reason: "production vote scope string in a test ballot log" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-11:0________", accepted: false, reason: "a month before 2026-12" },
  { ballot_log: "production", scope_string: "iamreal:faces-2050-01:0________", accepted: false, reason: "a month after 2049-12" },
  { ballot_log: "production", scope_string: "iamreal:faces-2027-13:0________", accepted: false, reason: "month 13" },
  { ballot_log: "production", scope_string: "iamreal:faces-2027-00:0________", accepted: false, reason: "month 00" },
  { ballot_log: "production", scope_string: "iamreal:faces-2027-1:0_________", accepted: false, reason: "month in one digit" },
  { ballot_log: "production", scope_string: "iamreal:faces-202612:0_________", accepted: false, reason: "no `-` between year and month" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-12:1________", accepted: false, reason: "another version" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-12:00_______", accepted: false, reason: "another spelling of the version" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-12:0_______", accepted: false, reason: "30 bytes" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-12:0_________", accepted: false, reason: "32 bytes" },
  { ballot_log: "production", scope_string: "iamreal:Faces-2026-12:0________", accepted: false, reason: "uppercase range" },
  { ballot_log: "production", scope_string: "iamreal:vote-2026-12:0_________", accepted: false, reason: "another range" },
  { ballot_log: "production", scope_string: "iamreal:faces-2026-12-01:0_____", accepted: false, reason: "a date, not a month" },
  { ballot_log: "production", scope_string: "iamreal:public:0_______________", accepted: false, reason: "the scope string of the production proof log" },
  { ballot_log: "test", scope_string: "iamreal-test:public:0__________", accepted: false, reason: "the scope string of a test proof log" },
];
for (const s of voteScopes) {
  assert.equal(voteScopeMonth(s.ballot_log, s.scope_string), s.accepted ? s.month : null, s.scope_string);
  if (s.accepted) {
    assert.equal(voteScopeOf(s.ballot_log, s.month), s.scope_string);
    assert.equal(utf8(s.scope_string).length, 31);
    s.scope_packed = packed(utf8(s.scope_string));
  }
}
/** No proof log accepts a vote scope string: these go to `scopes` of scope.json. */
const notProofLogScopes: Json[] = [
  { proof_log: "production", scope_string: PROD, accepted: false, reason: "a vote scope string (spec/scope.md, \"Vote scopes\")" },
  { proof_log: "test", scope_string: TEST, accepted: false, reason: "a vote scope string (spec/scope.md, \"Vote scopes\")" },
  { proof_log: "test", scope_string: PROD, accepted: false, reason: "a vote scope string (spec/scope.md, \"Vote scopes\")" },
];
for (const s of notProofLogScopes) assert.equal(lookupScope(s.proof_log, s.scope_string), false);

// ---- Ballot codes ----

async function codeCase(label: string, scope_string: string, face: string, challenge: string): Promise<Json> {
  const preimage = ascii(ballotPreimage(scope_string, face, challenge));
  const code = await ballotCode(scope_string, face, challenge);
  return { label, scope_string, face, challenge, preimage, preimage_sha256: await sha256Hex(utf8(preimage)), ballot_code: ascii(code), ballot_code_packed: packed(code) };
}
const codes = [
  await codeCase("the example of ballot.md", PROD, "blue-magpie", EXAMPLE_CHALLENGE),
  await codeCase("another face", PROD, "leopard-cat", EXAMPLE_CHALLENGE),
  await codeCase("another month", PROD_JAN, "blue-magpie", EXAMPLE_CHALLENGE),
  await codeCase("another challenge", PROD, "blue-magpie", "2026-12-10.ZZZZZZZZZZZZZZZZZZZZZZZZZW"),
  await codeCase("a test vote scope", TEST, "blue-magpie", EXAMPLE_CHALLENGE),
  await codeCase("the shortest face ID", PROD, "a", EXAMPLE_CHALLENGE),
  await codeCase("the longest face ID", PROD, "a".repeat(32), EXAMPLE_CHALLENGE),
  await codeCase("a face ID that is also a username", PROD, "alice", EXAMPLE_CHALLENGE),
];
assert.equal(new Set(codes.map((c) => c.ballot_code)).size, codes.length, "every case gives a different code");
for (const c of codes) assert.match(c.ballot_code, /^V[0-9A-HJKMNP-TV-Z]{30}$/);

/** For the scope string and challenge of `alice` above: what a card proof would sign. None is the ballot code. */
const ALICE = codes[codes.length - 1]!;
const declarationCodes: Json[] = [];
for (const accounts of [[], [{ platform: "threads", username: "alice" }]]) {
  const code = ascii(await declarationCode(ALICE.scope_string, accounts, ALICE.challenge));
  assert.notEqual(code, ALICE.ballot_code);
  assert.notEqual(code.slice(1), ALICE.ballot_code.slice(1));
  declarationCodes.push({ accounts, declaration_code: code });
}

// ---- Lines ----

const GOOD = ballot(PROD, scopedIdOf("A"), "blue-magpie", EXAMPLE_CHALLENGE);
const GOOD_LINE = lineOf(GOOD);
const wellFormed: Json[] = [
  { scope_string: PROD, line: GOOD_LINE },
  { scope_string: PROD, line: lineOf(ballot(PROD, scopedIdOf("B"), "a".repeat(32), EXAMPLE_CHALLENGE, "G2")) },
  { scope_string: PROD, line: lineOf(ballot(PROD, scopedIdOf("A"), "-", "2027-01-01.ZZZZZZZZZZZZZZZZZZZZZZZZZW")), note: "a date outside the month: the line is well formed, the ballot is invalid" },
  { scope_string: TEST, line: lineOf(ballot(TEST, scopedIdOf("A"), "blue-magpie", EXAMPLE_CHALLENGE)) },
  { scope_string: PROD_JAN, line: lineOf(ballot(PROD_JAN, scopedIdOf("A"), "0", "2027-01-31.ZZZZZZZZZZZZZZZZZZZZZZZZZW")) },
];
const swap = (from: string, to: string) => {
  assert.ok(GOOD_LINE.includes(from), from);
  return GOOD_LINE.replace(from, to);
};
const withField = (field: string, value: string) => lineOf({ ...GOOD, [field]: value });
const malformed: Json[] = [
  { line: swap('{"scope_string":', '{ "scope_string":'), reason: "whitespace" },
  { line: swap(`"scoped_id":"${GOOD.scoped_id}","face":"blue-magpie"`, `"face":"blue-magpie","scoped_id":"${GOOD.scoped_id}"`), reason: "keys in another order" },
  { line: swap(',"face":"blue-magpie"', ""), reason: "no `face`" },
  { line: swap('{"scope_string":', '{"seq":1,"scope_string":'), reason: "a key that is not in the template (`seq`)" },
  { line: swap(',"face":"blue-magpie"', ',"face":"blue-magpie","face":"blue-magpie"'), reason: "a key twice" },
  { line: swap('"face":"blue-magpie"', '"accounts":[]'), reason: "a record's `accounts` in place of `face`" },
  { line: swap('"face":"blue-magpie"', '"face":["blue-magpie"]'), reason: "`face` is a list" },
  { line: swap('"face":"blue-magpie"', '"face":null'), reason: "`face` is null" },
  { line: swap('"face":"blue-magpie"', '"face":"blue-\\u006dagpie"'), reason: "an escape sequence" },
  { line: swap('"face":', '"Face":'), reason: "a key in another case" },
  { line: GOOD_LINE.replace(/\n$/, "\r\n"), reason: "CR LF" },
  { line: GOOD_LINE.replace(/\n$/, ""), reason: "no LF" },
  { line: GOOD_LINE + "\n", reason: "two LF" },
  { line: withField("scope_string", PROD_JAN), reason: "the vote scope string of another month" },
  { line: withField("scope_string", TEST), reason: "a test vote scope string in a production ballot log" },
  { line: withField("scope_string", "iamreal:public:0_______________"), reason: "the scope string of the proof log" },
  { line: withField("scope_string", "iamreal:faces-2026-12:0_______"), reason: "the scope string with other padding" },
  { line: withField("scoped_id", GOOD.scoped_id.toLowerCase().replace("2", "a")), reason: "`scoped_id` in lowercase" },
  { line: withField("scoped_id", GOOD.scoped_id.slice(0, 51)), reason: "`scoped_id` of 51 characters" },
  { line: withField("scoped_id", "Z".repeat(52)), reason: "`scoped_id` not below the field modulus, and padding bits that are not zero" },
  { line: withField("face", ""), reason: "empty `face`" },
  { line: withField("face", "a".repeat(33)), reason: "`face` of 33 characters" },
  { line: withField("face", "Blue-magpie"), reason: "uppercase in `face`" },
  { line: withField("face", "blue_magpie"), reason: "`_` in `face`" },
  { line: withField("challenge", "2026-12-10.000G40R40M30E209185GR38E1"), reason: "`challenge` with 25 random characters" },
  { line: withField("challenge", "2026-12-32.000G40R40M30E209185GR38E1W"), reason: "`challenge` with a date that does not exist" },
  { line: withField("issuer", "G1"), reason: "`issuer` that is not `G2` or `G3`" },
  { line: withField("smt_root", ROOT.toUpperCase()), reason: "`smt_root` in uppercase" },
  { line: withField("smt_root", "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001"), reason: "`smt_root` equal to the field modulus" },
  { line: withField("circuit", G3.slice(0, 63)), reason: "`circuit` of 63 digits" },
  { line: withField("proof", "AAAA"), reason: "`proof` of another length" },
].map((c) => ({ scope_string: PROD, ...c }));
malformed.push({ scope_string: PROD_JAN, line: GOOD_LINE, reason: "a ballot of 2026-12 in the ballot log of 2027-01" });
malformed.push({ scope_string: TEST, line: GOOD_LINE, reason: "a production ballot in a test ballot log" });
for (const c of wellFormed) assert.notEqual(readBallotLine(c.scope_string, filled(c.line)), null, c.line.slice(0, 120));
for (const c of malformed) assert.equal(readBallotLine(c.scope_string, filled(c.line)), null, c.reason);
assert.equal(new Set(malformed.map((c) => c.scope_string + c.line)).size, malformed.length);

// ---- Verifying a ballot ----

const valid = { valid: true };
const invalid = (reason: string) => ({ valid: false, reason });
/** A ballot with the facts its checks read and the result, by hand. `date` repeats the date in the challenge. */
async function checked(k: number, scope: string, card: keyof typeof CARD, face: string, date: string, verifies: boolean, crl_dates: string[], result: Json, name?: string): Promise<Json> {
  const b = ballot(scope, scopedIdOf(card), face, await challenge(date, k));
  const got = ballotProblem(logOf(scope), ballotOf(b), { verifies, crlDates: crl_dates.map((d) => parseDay(d)!) });
  assert.deepEqual(got === null ? valid : invalid(got), result, `ballot ${k}`);
  assert.equal(formatDay(parseChallenge(b.challenge)!), date);
  return { ...(name === undefined ? {} : { name }), ballot: b, date, verifies, crl_dates, result };
}
const verification = [
  await checked(101, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-10"], valid, "a valid ballot"),
  await checked(102, PROD, "A", "blue-magpie", "2026-12-10", false, ["2026-12-10"], invalid("proof"), "the proof does not verify"),
  await checked(103, PROD, "A", "blue-magpie", "2027-01-01", false, [], invalid("proof"), "the proof does not verify, no CRL has the root and the date is outside the month: the first check gives the code"),
  await checked(104, PROD, "A", "blue-magpie", "2026-12-10", true, [], invalid("root"), "no usable CRL has the root"),
  await checked(105, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-12"], invalid("root"), "the date is 2 days before the CRL date"),
  await checked(106, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-11"], valid, "the date is 1 day before the CRL date"),
  await checked(107, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-07"], valid, "the date is 3 days after the CRL date"),
  await checked(108, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-06"], invalid("root"), "the date is 4 days after the CRL date"),
  await checked(109, PROD, "A", "blue-magpie", "2026-12-10", true, ["2026-12-01", "2026-12-09"], valid, "one of two CRLs with the root fits"),
  await checked(110, PROD, "A", "blue-magpie", "2026-12-01", true, ["2026-11-30"], valid, "the first day of the month, with a CRL of the month before"),
  await checked(111, PROD, "A", "blue-magpie", "2026-12-31", true, ["2027-01-01"], valid, "the last day of the month, with a CRL of the month after"),
  await checked(112, PROD, "A", "blue-magpie", "2027-01-01", true, ["2027-01-01"], invalid("month"), "the day after the month"),
  await checked(113, PROD, "A", "blue-magpie", "2026-11-30", true, ["2026-11-30"], invalid("month"), "the day before the month"),
  await checked(114, PROD, "A", "blue-magpie", "2027-12-10", true, ["2027-12-10"], invalid("month"), "the same month of another year"),
  await checked(115, PROD, "A", "blue-magpie", "2027-01-01", true, ["2026-12-01"], invalid("root"), "the root is not recognized and the date is outside the month: the root check comes first"),
  await checked(116, PROD_JAN, "A", "blue-magpie", "2027-01-01", true, ["2027-01-01"], valid, "the first day of 2027-01 in the vote scope of 2027-01"),
  await checked(117, TEST, "A", "blue-magpie", "2026-12-10", true, ["2026-12-10"], valid, "a test ballot"),
  await checked(118, PROD, "A", "not-in-any-list", "2026-12-10", true, ["2026-12-10"], valid, "the list of card faces is not read"),
];

// ---- Ballot logs ----

/** A ballot log: the ballots as received, and by hand the order of the file (numbers into `received`, from 1) and the count. */
async function ballotLog(name: string, scope_string: string, received: Json[], order: number[], cards: number, faceVotes: [string, number][]): Promise<Json> {
  const ballot_log = logOf(scope_string);
  const sorted = inBallotLogOrder(received.map((r, i) => ({ scopedId: r.ballot.scoped_id as string, n: i + 1 })));
  assert.deepEqual(sorted.map((s) => s.n), order, name);
  const inOrder = order.map((n) => received[n - 1]!);
  const lines = inOrder.map((r) => lineOf(r.ballot));
  const content = lines.join("");
  const readBack = readBallotLogFile(scope_string, utf8(filled(content)));
  assert.equal(readBack.valid, true, name);
  const count = { cards, faces: faceVotes.map(([face, votes]) => ({ face, votes })) };
  assert.deepEqual(countBallots(inOrder.map((r) => ({ scopedId: r.ballot.scoped_id, face: r.ballot.face, valid: r.result.valid }))), count, name);
  const files = await ballotLogFiles(lines.map(filled));
  const result_file = ballotResult(ballot_log, { scopeString: scope_string, ballots: received.length, count, files });
  return { name, ballot_log, scope_string, received, order, content, files: files.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })), count, result_file };
}
const crl = (date: string) => [date];
const mainLog = [
  await checked(1, PROD, "A", "blue-magpie", "2026-12-10", true, crl("2026-12-10"), valid),
  await checked(2, PROD, "B", "leopard-cat", "2026-12-10", true, crl("2026-12-10"), valid),
  await checked(3, PROD, "A", "leopard-cat", "2026-12-11", true, crl("2026-12-11"), valid),
  await checked(4, PROD, "C", "blue-magpie", "2026-12-11", false, crl("2026-12-11"), invalid("proof")),
  await checked(5, PROD, "D", "blue-magpie", "2026-12-12", true, crl("2026-12-12"), valid),
  await checked(6, PROD, "D", "leopard-cat", "2026-12-13", true, [], invalid("root")),
  await checked(7, PROD, "B", "leopard-cat", "2026-12-14", true, crl("2026-12-14"), valid),
  await checked(8, PROD, "E", "formosan-bear", "2027-01-01", true, crl("2027-01-01"), invalid("month")),
];
const ballotLogs = [
  await ballotLog(
    "new ballots, a change of mind, the same face again, and invalid ballots: card A changes from blue-magpie to leopard-cat; card B votes leopard-cat twice; card C has no valid ballot; card D's last ballot is invalid, so its earlier one counts; card E's only ballot is dated outside the month",
    PROD,
    mainLog,
    [2, 7, 1, 3, 4, 5, 6, 8],
    3,
    [["blue-magpie", 1], ["leopard-cat", 2]],
  ),
  await ballotLog("the empty ballot log: no file, a result without faces and files", PROD_JAN, [], [], 0, []),
  await ballotLog("one ballot of a test ballot log", TEST, [await checked(21, TEST, "A", "blue-magpie", "2026-12-10", true, crl("2026-12-10"), valid)], [1], 1, [["blue-magpie", 1]]),
  await ballotLog(
    "a card that goes back to its first face: three ballots, one vote; and a face ID that sorts before a letter",
    PROD,
    [
      await checked(31, PROD, "B", "blue-magpie", "2026-12-20", true, crl("2026-12-20"), valid),
      await checked(32, PROD, "B", "leopard-cat", "2026-12-20", true, crl("2026-12-20"), valid),
      await checked(33, PROD, "A", "0-first", "2026-12-21", true, crl("2026-12-21"), valid),
      await checked(34, PROD, "B", "blue-magpie", "2026-12-22", true, crl("2026-12-22"), valid),
    ],
    [1, 2, 4, 3],
    2,
    [["0-first", 1], ["blue-magpie", 1]],
  ),
  await ballotLog(
    "every ballot invalid: ballots, no cards",
    PROD,
    [await checked(41, PROD, "A", "blue-magpie", "2026-12-10", false, crl("2026-12-10"), invalid("proof")), await checked(42, PROD, "A", "blue-magpie", "2026-12-10", true, [], invalid("root"))],
    [1, 2],
    0,
    [],
  ),
];

// ---- A generated ballot log: 2,001 ballots, three files ----

const GENERATED_COUNT = 2001;
const GENERATED_FACES = ["blue-magpie", "leopard-cat", "formosan-bear"];
const BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** The scoped ID of line n: n as 4 base32 digits, most significant first, then 48 `0`. */
const generatedId = (n: number) => [15, 10, 5, 0].map((shift) => BASE32[(n >> shift) & 31]).join("") + "0".repeat(48);
const lineTemplate = lineOf(ballot(PROD, "@SCOPED_ID@", "@FACE@", EXAMPLE_CHALLENGE));
const generatedLines: string[] = [];
for (let n = 1; n <= GENERATED_COUNT; n++) {
  const line = filled(lineTemplate.replace("@SCOPED_ID@", generatedId(n)).replace("@FACE@", GENERATED_FACES[(n - 1) % 3]!));
  generatedLines.push(line);
}
const generatedRead = readBallotLogFile(PROD, utf8(generatedLines.join("")));
assert.ok(generatedRead.valid && generatedRead.ballots.length === GENERATED_COUNT);
const generatedFiles = await ballotLogFiles(generatedLines);
assert.deepEqual(generatedFiles.map((f) => f.name), ["0000000000000000.jsonl", "0000000000001000.jsonl", "0000000000002000.jsonl"]);
const generatedCount = { cards: 2001, faces: [{ face: "blue-magpie", votes: 667 }, { face: "formosan-bear", votes: 667 }, { face: "leopard-cat", votes: 667 }] };
assert.deepEqual(countBallots(generatedRead.ballots.map((b) => ({ scopedId: b.scopedId, face: b.face, valid: true }))), generatedCount);
const generatedBallotLog = {
  ballot_log: "production",
  scope_string: PROD,
  line_template: lineTemplate,
  count: GENERATED_COUNT,
  faces: GENERATED_FACES,
  first_scoped_id: generatedId(1),
  last_scoped_id: generatedId(GENERATED_COUNT),
  files: generatedFiles.map((f) => ({ name: f.name, lines: f.content.split("\n").length - 1, sha256: f.sha256 })),
  count_of_ballots: generatedCount,
  result_file: ballotResult("production", { scopeString: PROD, ballots: GENERATED_COUNT, count: generatedCount, files: generatedFiles }),
};

// ---- Files ----

const lineA = lineOf(ballot(PROD, scopedIdOf("A"), "blue-magpie", EXAMPLE_CHALLENGE));
const lineA2 = lineOf(ballot(PROD, scopedIdOf("A"), "leopard-cat", "2026-12-11.ZZZZZZZZZZZZZZZZZZZZZZZZZW"));
const lineB = lineOf(ballot(PROD, scopedIdOf("B"), "leopard-cat", EXAMPLE_CHALLENGE));
const lineC = lineOf(ballot(PROD, scopedIdOf("C"), "leopard-cat", EXAMPLE_CHALLENGE));
const broken = (line: number, code: string) => ({ valid: false, line, code });
const files: Json[] = [
  { name: "the empty file", content: "", valid: true },
  { name: "one ballot", content: lineA, valid: true },
  { name: "three cards in ascending order of scoped_id", content: lineB + lineA + lineC, valid: true },
  { name: "two ballots of one card, then another card", content: lineA + lineA2 + lineC, valid: true },
  { name: "the same line twice: the file is valid, and the card still counts once", content: lineA + lineA, valid: true },
  { name: "a scoped_id less than the one before", content: lineA + lineB, ...broken(2, "order") },
  { name: "the ballots of one card apart", content: lineA + lineC + lineA2, ...broken(3, "order") },
  { name: "a malformed line", content: lineB + lineA.replace('"face":"blue-magpie"', '"face":"Blue-magpie"') + lineC, ...broken(2, "line") },
  { name: "a line of another month", content: lineOf(ballot(PROD_JAN, scopedIdOf("A"), "blue-magpie", EXAMPLE_CHALLENGE)), ...broken(1, "line") },
  { name: "a malformed line whose scoped_id is also out of order: the line check comes first", content: lineC + lineA.replace('"issuer":"G3"', '"issuer":"G1"'), ...broken(2, "line") },
  { name: "no LF after the last line", content: lineB + lineA.replace(/\n$/, ""), ...broken(2, "line") },
  { name: "an empty line", content: lineB + "\n" + lineA, ...broken(2, "line") },
  { name: "an empty line at the end", content: lineA + "\n", ...broken(2, "line") },
  { name: "CR LF", content: lineA.replace(/\n$/, "\r\n"), ...broken(1, "line") },
  { name: "bytes after the last LF", content: lineA + " ", ...broken(2, "line") },
  { name: "a record of the proof log", content: read("record.json").well_formed_lines[0].line, ...broken(1, "line") },
].map((c) => ({ ...c, ballot_log: "production", scope_string: PROD }));
const hexOfText = (text: string) => hexOf(utf8(filled(text)));
files.push({ name: "a byte order mark", ballot_log: "production", scope_string: PROD, content_hex: "efbbbf" + hexOfText(lineA), ...broken(1, "line"), note: "`content_hex`: the bytes of the file in hex, with the proof filled in" });
files.push({ name: "a byte that is not UTF-8", ballot_log: "production", scope_string: PROD, content_hex: hexOfText(lineB) + "ff" + hexOfText(lineA), ...broken(2, "line"), note: "`content_hex`: the bytes of the file in hex, with the proof filled in" });
const bytesOf = (c: Json): Uint8Array => (c.content_hex === undefined ? utf8(filled(c.content)) : Uint8Array.from((c.content_hex as string).match(/../g) ?? [], (h) => parseInt(h, 16)));
for (const c of files) {
  const got = readBallotLogFile(c.scope_string, bytesOf(c));
  assert.deepEqual(got.valid ? { valid: true } : got, c.valid ? { valid: true } : { valid: false, line: c.line, code: c.code }, c.name);
}

// ---- Write ----

const vectors = {
  spec: "ballot",
  version: BALLOT_VERSION,
  status: "draft",
  note: "Proofs are placeholder bytes, not real proofs. Replace every token listed in `tokens` by its value before testing. `ballot_log` says whose vote scope strings apply (spec/scope.md, \"Vote scopes\"; the vote scope strings themselves are in scope.json, `vote_scopes`); `scope_string` of a line, a file or a ballot log is the vote scope string of the ballot log it is read for. `declaration_codes`: for the scope string and the challenge of the case of `codes` whose face is `alice`, the declaration codes of the given lists (spec/declaration-code.md); none is that case's ballot code. In `verification` and `received`, `verifies` says whether the ballot passes check 1, `crl_dates` are the CRL dates of the usable CRLs whose tree has the ballot's root (empty means none), and `date` repeats the date in `challenge`. In `ballot_logs`, `received` are the ballots in the order the server received them; `order` gives the lines of the file as numbers into `received`, from 1; `content` is the ballot log file; `files` are the files of its directory; `count` is the count and `result_file` the content of result.json. In `generated_ballot_log`, line n (from 1 to `count`) is `line_template` with `@SCOPED_ID@` replaced by n written as 4 base32 digits, most significant first, followed by 48 `0`, and `@FACE@` by `faces[(n − 1) mod 3]`; every ballot is valid. In `files`, a broken file gives the first line that fails, from 1, and its code.",
  tokens,
  faces,
  codes,
  declaration_codes: declarationCodes,
  well_formed_lines: wellFormed.map((c) => ({ ballot_log: logOf(c.scope_string), ...c })),
  malformed_lines: malformed.map((c) => ({ ballot_log: logOf(c.scope_string), ...c })),
  verification: verification.map((c) => ({ name: c.name, ballot_log: logOf(c.ballot.scope_string), ballot: c.ballot, date: c.date, verifies: c.verifies, crl_dates: c.crl_dates, result: c.result })),
  ballot_logs: ballotLogs,
  generated_ballot_log: generatedBallotLog,
  files,
};
writeFileSync(file("ballot.json"), `${JSON.stringify(vectors, null, 2)}\n`);

const scope = read("scope.json");
const before = readFileSync(file("scope.json"), "utf8");
const isVote = (s: Json) => /:faces-/.test(s.scope_string);
scope.scopes = [...scope.scopes.filter((s: Json) => !isVote(s)), ...notProofLogScopes];
const VOTE_NOTE = " `vote_scopes`: vote scope strings each kind of ballot log accepts, with the month, and strings it does not (spec/scope.md, \"Vote scopes\"); no proof log accepts one.";
if (!scope.note.includes(VOTE_NOTE)) scope.note += VOTE_NOTE;
const { usernames, platforms, ...rest } = scope;
const rewritten = { ...rest, vote_scopes: voteScopes, platforms, usernames };
writeFileSync(file("scope.json"), `${JSON.stringify(rewritten, null, 2)}\n`);
console.log(`wrote ballot.json (${codes.length} codes, ${wellFormed.length + malformed.length} lines, ${verification.length} ballots, ${ballotLogs.length} ballot logs, ${files.length} files); scope.json ${before === readFileSync(file("scope.json"), "utf8") ? "unchanged" : "changed"}`);
