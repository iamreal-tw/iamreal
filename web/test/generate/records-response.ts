// Writes spec/vectors/records-response.json. Run from web/:
//
//   node --experimental-strip-types test/generate/records-response.ts
//
// The result of every case is written here by hand; if web/'s code
// (test/records-response.ts) gives a different one, this stops and writes
// nothing.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { type RecordsResponseResult, type ShownRow, recordsResponseResult } from "../records-response.ts";

const out = new URL("../../../spec/vectors/records-response.json", import.meta.url);

interface Case {
  name: string;
  /** The body's text, or a value to write as JSON. */
  body: string | Record<string, unknown> | unknown[];
  /** What the confirmation screen showed; a first declaration of alice on threads unless the case says otherwise. */
  rows?: (ShownRow & Record<string, unknown>)[];
  result: RecordsResponseResult;
}

const HASH = "3f".repeat(32);
type Kind = { platform: string; kind: string; username: string | null; account_cards: number | null };
const kind = (platform: string, k: string, username: string, accountCards: number | null = 1): Kind => ({ platform, kind: k, username, account_cards: accountCards });
const shown = (platform: string, k: ShownRow["kind"], username: string): ShownRow => ({ platform, kind: k, username });

const FIRST = [kind("threads", "first", "alice")];
const SHOWN_FIRST = [shown("threads", "first", "alice")];
const VERSION = "5e3d92c8bbb9";
/** A permit to choose a face as the server makes one (worker/src/face-permits.ts): when it expires, a `.`, 32 bytes in hex. */
const PERMIT = `1795321800.${"6a".repeat(32)}`;
/** The moment the permit expires, as the answer says it (`face_permit_expires`). */
const EXPIRES = 1795321800;
const answer = (kinds: unknown, more: Record<string, unknown> = {}) => ({ seq: 138, record_hash: HASH, ordinal: 42, card_image_version: VERSION, kinds, face_permit: PERMIT, face_permit_expires: EXPIRES, ...more });

/** The answer is read: `seq`, `record_hash`, the ordinal 42, the version, the permit, the moment it expires (none without a permit) and these kinds. */
const read = (kinds: Kind[] | null, mismatches: string[] = [], seq = 138, ordinal: number | null = 42, version: string | null = VERSION, permit: string | null = PERMIT, expires: number | null = permit === null ? null : EXPIRES): RecordsResponseResult => ({
  seq,
  record_hash: HASH,
  ordinal,
  card_image_version: version,
  face_permit: permit,
  face_permit_expires: expires,
  kinds,
  mismatches,
});
/** The answer is read, the ordinal not. */
const noOrdinal = (kinds: Kind[] | null = FIRST): RecordsResponseResult => read(kinds, [], 138, null);
/** The answer is read, the version not. */
const noVersion = (kinds: Kind[] | null = FIRST): RecordsResponseResult => read(kinds, [], 138, 42, null);
/** The answer is read, the permit not. */
const noPermit = (kinds: Kind[] | null = FIRST): RecordsResponseResult => read(kinds, [], 138, 42, VERSION, null);
/** The answer is read, the moment the permit expires not. */
const noMoment = (kinds: Kind[] | null = FIRST): RecordsResponseResult => read(kinds, [], 138, 42, VERSION, PERMIT, null);
/** Nothing of the answer is told. */
const NOTHING: RecordsResponseResult = { seq: null, record_hash: null, ordinal: null, card_image_version: null, face_permit: null, face_permit_expires: null, kinds: null, mismatches: [] };

// The screen said threads' account is switched to bob and test-example's is
// not touched.
const SHOWN_TWO = [shown("test-example", "refresh", "a-b"), shown("threads", "switch", "bob")];
const TWO = [kind("test-example", "refresh", "a-b"), kind("threads", "switch", "bob")];

const hidden = { platform: "threads", kind: "withdraw", commitment: "ab".repeat(32), account_cards: null };
const CASES: Case[] = [
  {
    name: "a withdrawal whose account has since been redacted",
    body: answer([hidden]),
    rows: [shown("threads", "withdraw", "alice")],
    result: read([{ platform: "threads", kind: "withdraw", username: null, account_cards: null }], ["threads"]),
  },
  ...[
    { name: "a withdrawal with a commitment but no account_cards field", account_cards: undefined },
    { name: "a withdrawal with a commitment and a numeric account_cards field", account_cards: 8 },
  ].map(({ name, account_cards }) => ({
    name,
    body: answer([{ ...hidden, account_cards }]),
    rows: [shown("threads", "withdraw", "alice")],
    result: read([{ platform: "threads", kind: "withdraw", username: null, account_cards: null }], ["threads"]),
  })),
  { name: "a withdrawal with both a commitment and a username", body: answer([{ ...hidden, username: "alice" }]), result: read(null) },
  { name: "a withdrawal with an uppercase commitment", body: answer([{ ...hidden, commitment: "AB".repeat(32) }]), result: read(null) },
  { name: "a withdrawal with a short commitment", body: answer([{ ...hidden, commitment: "ab".repeat(31) }]), result: read(null) },
  { name: "a switch with a commitment in place of a username", body: answer([{ ...hidden, kind: "switch" }]), result: read(null) },
  // --- An answer that is read, the same as the screen said ----------------
  { name: "the example of docs/api/card-proof.md: a first declaration", body: answer(FIRST), result: read(FIRST) },
  { name: "two platforms, in ascending order", body: answer(TWO), rows: SHOWN_TWO, result: read(TWO) },
  {
    name: "every kind",
    body: answer([kind("a", "first", "u1"), kind("b", "refresh", "u2"), kind("d", "switch", "u4"), kind("e", "withdraw", "u5", 0)]),
    rows: [shown("a", "first", "u1"), shown("b", "refresh", "u2"), shown("d", "switch", "u4"), shown("e", "withdraw", "u5")],
    result: read([kind("a", "first", "u1"), kind("b", "refresh", "u2"), kind("d", "switch", "u4"), kind("e", "withdraw", "u5", 0)]),
  },
  {
    name: "a withdrawal: the account withdrawn, which no card declares after it",
    body: answer([kind("threads", "withdraw", "alice", 0)]),
    rows: [shown("threads", "withdraw", "alice")],
    result: read([kind("threads", "withdraw", "alice", 0)]),
  },
  { name: "other cards declare the account too", body: answer([kind("threads", "first", "alice", 3)]), result: read([kind("threads", "first", "alice", 3)]) },
  {
    name: "the rows as the confirmation screen had them: their other fields are not compared",
    body: answer([kind("threads", "switch", "carol")]),
    rows: [{ platform: "threads", known: true, kind: "switch", username: "carol", current: "bob", previous: "bob", switches_left: 3 }],
    result: read([kind("threads", "switch", "carol")]),
  },
  {
    name: "fields the device does not know are ignored, in the answer and in an element",
    body: answer([{ ...kind("threads", "first", "alice"), note: "x" }], { more: [1, 2] }),
    result: read(FIRST),
  },
  { name: "the keys in another order, whitespace between the tokens", body: ` {\n "kinds" : [ { "username" : "alice", "account_cards" : 1, "kind" : "first", "platform" : "threads" } ],\n "face_permit" : "${PERMIT}", "face_permit_expires" : ${EXPIRES} , "card_image_version" : "${VERSION}" , "ordinal" : 42 , "record_hash" : "${HASH}", "seq" : 138 }\n`, result: read(FIRST) },
  { name: "numbers are read by their value: 138.0, 4.2e1 and 1e0", body: `{"seq":138.0,"record_hash":"${HASH}","ordinal":4.2e1,"card_image_version":"${VERSION}","kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":1e0}],"face_permit":"${PERMIT}","face_permit_expires":${EXPIRES}}`, result: read(FIRST) },
  { name: "the first record of a proof log: seq 1, ordinal 1", body: answer(FIRST, { seq: 1, ordinal: 1 }), result: read(FIRST, [], 1, 1) },
  { name: "the largest seq read", body: answer(FIRST, { seq: 9007199254740991 }), result: read(FIRST, [], 9007199254740991) },
  { name: "the largest ordinal read", body: answer(FIRST, { ordinal: 9007199254740991 }), result: read(FIRST, [], 138, 9007199254740991) },
  { name: "an ordinal above seq is read as it is: the device does not check it", body: answer(FIRST, { ordinal: 139 }), result: read(FIRST, [], 138, 139) },
  {
    name: "an account on a platform the device does not know: any username every format allows",
    body: answer([kind("example", "refresh", "Bob Example!")]),
    rows: [shown("example", "refresh", "Bob Example!")],
    result: read([kind("example", "refresh", "Bob Example!")]),
  },
  {
    name: "a platform ID of 21 characters, and a username with the last printable character",
    body: answer([kind("a".repeat(21), "first", "~alice~")]),
    rows: [shown("a".repeat(21), "first", "~alice~")],
    result: read([kind("a".repeat(21), "first", "~alice~")]),
  },

  // --- Nothing of the answer is told --------------------------------------
  { name: "nothing told: an empty body", body: "", result: NOTHING },
  { name: "nothing told: not JSON", body: "<html>201 Created</html>", result: NOTHING },
  { name: "nothing told: JSON cut short", body: `{"seq":138,"record_hash":"${HASH}","kinds":[`, result: NOTHING },
  { name: "nothing told: something after the value", body: JSON.stringify(answer(FIRST)) + "{}", result: NOTHING },
  { name: "nothing told: an array", body: [answer(FIRST)], result: NOTHING },
  { name: "nothing told: a string", body: '"created"', result: NOTHING },
  { name: "nothing told: null", body: "null", result: NOTHING },
  { name: "nothing told: no seq", body: { record_hash: HASH, kinds: FIRST }, result: NOTHING },
  { name: "nothing told: seq 0", body: answer(FIRST, { seq: 0 }), result: NOTHING },
  { name: "nothing told: a negative seq", body: answer(FIRST, { seq: -1 }), result: NOTHING },
  { name: "nothing told: a seq with a fraction", body: answer(FIRST, { seq: 138.5 }), result: NOTHING },
  { name: "nothing told: a seq in a string", body: answer(FIRST, { seq: "138" }), result: NOTHING },
  { name: "nothing told: seq null", body: answer(FIRST, { seq: null }), result: NOTHING },
  { name: "nothing told: a seq of 2^53", body: `{"seq":9007199254740992,"record_hash":"${HASH}","card_image_version":"${VERSION}","kinds":${JSON.stringify(FIRST)}}`, result: NOTHING },
  { name: "nothing told: no record_hash", body: { seq: 138, kinds: FIRST }, result: NOTHING },
  { name: "nothing told: a record_hash in capitals", body: answer(FIRST, { record_hash: "3F".repeat(32) }), result: NOTHING },
  { name: "nothing told: a record_hash of 63 characters", body: answer(FIRST, { record_hash: HASH.slice(1) }), result: NOTHING },
  { name: "nothing told: a record_hash of 65 characters", body: answer(FIRST, { record_hash: HASH + "3" }), result: NOTHING },
  { name: "nothing told: a record_hash not in hex", body: answer(FIRST, { record_hash: "g".repeat(64) }), result: NOTHING },
  { name: "nothing told: a record_hash with 0x", body: answer(FIRST, { record_hash: "0x" + HASH.slice(2) }), result: NOTHING },
  { name: "nothing told: a record_hash that is a number", body: answer(FIRST, { record_hash: 3 }), result: NOTHING },
  { name: "nothing told, and nothing compared: the screen's rows would differ from these kinds", body: { record_hash: HASH, ordinal: 42, kinds: [kind("threads", "switch", "bob")] }, result: NOTHING },
  { name: "nothing told, not even an ordinal or a version that could be read", body: answer(FIRST, { seq: 0 }), result: NOTHING },

  // --- seq and record_hash read, the kinds not ----------------------------
  { name: "kinds not read: none", body: { seq: 138, record_hash: HASH, ordinal: 42, card_image_version: VERSION, face_permit: PERMIT, face_permit_expires: EXPIRES }, result: read(null) },
  { name: "kinds not read: null", body: answer(null), result: read(null) },
  { name: "kinds not read: an empty list", body: answer([]), result: read(null) },
  { name: "kinds not read: an object", body: answer({ threads: "first" }), result: read(null) },
  { name: "kinds not read: an element that is not an object", body: answer(["first"]), result: read(null) },
  { name: "kinds not read: an element that is null, after one that is read", body: answer([kind("test-example", "refresh", "a-b"), null]), rows: SHOWN_TWO, result: read(null) },
  { name: "kinds not read: no platform", body: answer([{ kind: "first", username: "alice", account_cards: 1 }]), result: read(null) },
  { name: "kinds not read: a platform that is not an ID (a capital)", body: answer([kind("Threads", "first", "alice")]), result: read(null) },
  { name: "kinds not read: a platform of 22 characters", body: answer([kind("a".repeat(22), "first", "alice")]), result: read(null) },
  { name: "kinds not read: an empty platform", body: answer([kind("", "first", "alice")]), result: read(null) },
  { name: "kinds not read: a kind the device does not know", body: answer([kind("threads", "declare", "alice")]), result: read(null) },
  { name: "kinds not read: correction, a kind of an earlier version of the record rules", body: answer([kind("threads", "correction", "alice")]), result: read(null) },
  { name: "kinds not read: a kind in capitals", body: answer([kind("threads", "First", "alice")]), result: read(null) },
  { name: "kinds not read: a kind that is not a string", body: answer([{ platform: "threads", kind: 1, username: "alice", account_cards: 1 }]), result: read(null) },
  { name: "kinds not read: no kind", body: answer([{ platform: "threads", username: "alice", account_cards: 1 }]), result: read(null) },
  { name: "kinds not read: no username", body: answer([{ platform: "threads", kind: "first", account_cards: 1 }]), result: read(null) },
  { name: "kinds not read: an empty username", body: answer([kind("threads", "first", "")]), result: read(null) },
  { name: "kinds not read: a username with a quotation mark", body: answer([kind("threads", "first", 'al"ice')]), result: read(null) },
  { name: "kinds not read: a username with a backslash", body: answer([kind("threads", "first", "al\\ice")]), result: read(null) },
  { name: "kinds not read: a username with a line break", body: answer([kind("threads", "first", "alice\n")]), result: read(null) },
  { name: "kinds not read: a username with U+007F", body: answer([kind("threads", "first", "alice\u007f")]), result: read(null) },
  { name: "kinds not read: a username beyond ASCII", body: answer([kind("threads", "first", "alicé")]), result: read(null) },
  { name: "kinds not read: a username that is null", body: answer([{ platform: "threads", kind: "withdraw", username: null, account_cards: 0 }]), result: read(null) },
  { name: "kinds not read: the platforms in descending order", body: answer([TWO[1], TWO[0]]), rows: SHOWN_TWO, result: read(null) },
  { name: "kinds not read: a platform twice", body: answer([kind("threads", "first", "alice"), kind("threads", "first", "alice")]), result: read(null) },
  { name: "kinds not read, and nothing compared: the screen's rows would differ from these kinds", body: answer([kind("threads", "switch", "bob"), "x"]), result: read(null) },

  // --- An ordinal that is not a count of at least 1: that number alone is not known ---
  { name: "ordinal not known: none", body: { seq: 138, record_hash: HASH, card_image_version: VERSION, kinds: FIRST, face_permit: PERMIT, face_permit_expires: EXPIRES }, result: noOrdinal() },
  { name: "ordinal not known: null", body: answer(FIRST, { ordinal: null }), result: noOrdinal() },
  { name: "ordinal not known: 0", body: answer(FIRST, { ordinal: 0 }), result: noOrdinal() },
  { name: "ordinal not known: negative", body: answer(FIRST, { ordinal: -42 }), result: noOrdinal() },
  { name: "ordinal not known: with a fraction", body: answer(FIRST, { ordinal: 42.5 }), result: noOrdinal() },
  { name: "ordinal not known: in a string", body: answer(FIRST, { ordinal: "42" }), result: noOrdinal() },
  { name: "ordinal not known: true", body: answer(FIRST, { ordinal: true }), result: noOrdinal() },
  { name: "ordinal not known: an array", body: answer(FIRST, { ordinal: [42] }), result: noOrdinal() },
  { name: "ordinal not known: 2^53", body: `{"seq":138,"record_hash":"${HASH}","ordinal":9007199254740992,"card_image_version":"${VERSION}","kinds":${JSON.stringify(FIRST)},"face_permit":"${PERMIT}","face_permit_expires":${EXPIRES}}`, result: noOrdinal() },
  { name: "ordinal not known, and the kinds not read: seq and record_hash still told", body: answer([], { ordinal: "42" }), result: noOrdinal(null) },
  {
    name: "ordinal not known: what the screen said is still compared",
    body: answer([TWO[0], kind("threads", "refresh", "bob")], { ordinal: -1 }),
    rows: SHOWN_TWO,
    result: { ...read([TWO[0]!, kind("threads", "refresh", "bob")], ["threads"]), ordinal: null },
  },

  // --- A card_image_version that is not 1 to 64 of 0-9a-f: that version alone is not known ---
  { name: "a version of one character", body: answer(FIRST, { card_image_version: "0" }), result: read(FIRST, [], 138, 42, "0") },
  { name: "a version of 64 characters", body: answer(FIRST, { card_image_version: HASH }), result: read(FIRST, [], 138, 42, HASH) },
  { name: "version not known: none (an answer before the version was sent, and before the permit)", body: { seq: 138, record_hash: HASH, ordinal: 42, kinds: FIRST }, result: { ...noVersion(), face_permit: null, face_permit_expires: null } },
  { name: "version not known: null (the card's page has no image of its own)", body: answer(FIRST, { card_image_version: null }), result: noVersion() },
  { name: "version not known: empty", body: answer(FIRST, { card_image_version: "" }), result: noVersion() },
  { name: "version not known: 65 characters", body: answer(FIRST, { card_image_version: HASH + "0" }), result: noVersion() },
  { name: "version not known: in capitals", body: answer(FIRST, { card_image_version: VERSION.toUpperCase() }), result: noVersion() },
  { name: "version not known: a character an address would have to escape", body: answer(FIRST, { card_image_version: "5e3d&x=1" }), result: noVersion() },
  { name: "version not known: a space at the end", body: answer(FIRST, { card_image_version: `${VERSION} ` }), result: noVersion() },
  { name: "version not known: a number", body: answer(FIRST, { card_image_version: 123456 }), result: noVersion() },
  { name: "version not known, and the ordinal not: the kinds still read", body: answer(FIRST, { card_image_version: [VERSION], ordinal: null }), result: read(FIRST, [], 138, null, null) },

  // --- A face_permit that is not 1 to 128 of 0-9, a-f and `.`: that permit alone is not known ---
  { name: "a permit of one character", body: answer(FIRST, { face_permit: "." }), result: read(FIRST, [], 138, 42, VERSION, ".") },
  { name: "a permit of 128 characters", body: answer(FIRST, { face_permit: "a.".repeat(64) }), result: read(FIRST, [], 138, 42, VERSION, "a.".repeat(64)) },
  { name: "permit not known: none (an answer before the permit was sent)", body: { seq: 138, record_hash: HASH, ordinal: 42, card_image_version: VERSION, kinds: FIRST }, result: noPermit() },
  {
    name: "permit not known: null (the card's page does not draw the card: no Threads account)",
    body: answer([kind("threads", "withdraw", "alice", 0)], { card_image_version: null, face_permit: null }),
    rows: [shown("threads", "withdraw", "alice")],
    result: read([kind("threads", "withdraw", "alice", 0)], [], 138, 42, null, null),
  },
  { name: "permit not known: empty", body: answer(FIRST, { face_permit: "" }), result: noPermit() },
  { name: "permit not known: 129 characters", body: answer(FIRST, { face_permit: "a.".repeat(64) + "0" }), result: noPermit() },
  { name: "permit not known: in capitals", body: answer(FIRST, { face_permit: PERMIT.toUpperCase() }), result: noPermit() },
  { name: "permit not known: a character outside 0-9, a-f and the dot", body: answer(FIRST, { face_permit: PERMIT.replace(".", "-") }), result: noPermit() },
  { name: "permit not known: a space at the end", body: answer(FIRST, { face_permit: `${PERMIT} ` }), result: noPermit() },
  { name: "permit not known: a number", body: answer(FIRST, { face_permit: 1795321800 }), result: noPermit() },
  { name: "permit not known: an object", body: answer(FIRST, { face_permit: { permit: PERMIT } }), result: noPermit() },
  { name: "permit not known, and the kinds not read: seq, record_hash, the ordinal and the version still told", body: answer(null, { face_permit: [PERMIT] }), result: noPermit(null) },

  // --- A face_permit_expires that is not a count from 1, or with no permit: that moment alone is not known ---
  { name: "the earliest moment read", body: answer(FIRST, { face_permit_expires: 1 }), result: read(FIRST, [], 138, 42, VERSION, PERMIT, 1) },
  { name: "the latest moment read", body: answer(FIRST, { face_permit_expires: 9007199254740991 }), result: read(FIRST, [], 138, 42, VERSION, PERMIT, 9007199254740991) },
  { name: "a moment read by its value: 1.7953218e9", body: `{"seq":138,"record_hash":"${HASH}","ordinal":42,"card_image_version":"${VERSION}","kinds":${JSON.stringify(FIRST)},"face_permit":"${PERMIT}","face_permit_expires":1.7953218e9}`, result: read(FIRST) },
  { name: "moment not known: none (an answer before the moment was sent): the permit still told", body: { seq: 138, record_hash: HASH, ordinal: 42, card_image_version: VERSION, kinds: FIRST, face_permit: PERMIT }, result: noMoment() },
  { name: "moment not known: null", body: answer(FIRST, { face_permit_expires: null }), result: noMoment() },
  { name: "moment not known: 0", body: answer(FIRST, { face_permit_expires: 0 }), result: noMoment() },
  { name: "moment not known: negative", body: answer(FIRST, { face_permit_expires: -1795321800 }), result: noMoment() },
  { name: "moment not known: with a fraction", body: answer(FIRST, { face_permit_expires: 1795321800.5 }), result: noMoment() },
  { name: "moment not known: in a string", body: answer(FIRST, { face_permit_expires: "1795321800" }), result: noMoment() },
  { name: "moment not known: true", body: answer(FIRST, { face_permit_expires: true }), result: noMoment() },
  { name: "moment not known: 2^53", body: `{"seq":138,"record_hash":"${HASH}","ordinal":42,"card_image_version":"${VERSION}","kinds":${JSON.stringify(FIRST)},"face_permit":"${PERMIT}","face_permit_expires":9007199254740992}`, result: noMoment() },
  { name: "moment not known: a permit that is not known has none, whatever the answer says", body: answer(FIRST, { face_permit: PERMIT.toUpperCase() }), result: noPermit() },
  { name: "moment not known: no permit, and a moment all the same", body: answer(FIRST, { face_permit: null }), result: noPermit() },
  { name: "moment not known, and the kinds not read: the permit and the rest still told", body: answer(null, { face_permit_expires: [EXPIRES] }), result: noMoment(null) },

  // --- account_cards that is not a count: that number alone is not known ---
  { name: "account_cards not known: none", body: answer([{ platform: "threads", kind: "first", username: "alice" }]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: null", body: answer([kind("threads", "first", "alice", null)]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: in a string", body: answer([{ ...FIRST[0], account_cards: "2" }]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: negative", body: answer([kind("threads", "first", "alice", -1)]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: with a fraction", body: answer([kind("threads", "first", "alice", 1.5)]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: true", body: answer([{ ...FIRST[0], account_cards: true }]), result: read([kind("threads", "first", "alice", null)]) },
  { name: "account_cards not known: 2^53", body: `{"seq":138,"record_hash":"${HASH}","ordinal":42,"card_image_version":"${VERSION}","kinds":[{"platform":"threads","kind":"first","username":"alice","account_cards":9007199254740992}],"face_permit":"${PERMIT}","face_permit_expires":${EXPIRES}}`, result: read([kind("threads", "first", "alice", null)]) },
  {
    name: "account_cards not known on one platform: the other's is read",
    body: answer([kind("test-example", "refresh", "a-b", 2), { platform: "threads", kind: "switch", username: "bob" }]),
    rows: SHOWN_TWO,
    result: read([kind("test-example", "refresh", "a-b", 2), kind("threads", "switch", "bob", null)]),
  },

  // --- Where the answer differs from what the screen said -----------------
  {
    name: "differs: a switch, where the screen said a refresh",
    body: answer([TWO[0], kind("threads", "switch", "bob")]),
    rows: [SHOWN_TWO[0]!, shown("threads", "refresh", "bob")],
    result: read([TWO[0]!, kind("threads", "switch", "bob")], ["threads"]),
  },
  {
    name: "differs: another account",
    body: answer([TWO[0], kind("threads", "switch", "carol")]),
    rows: SHOWN_TWO,
    result: read([TWO[0]!, kind("threads", "switch", "carol")], ["threads"]),
  },
  {
    name: "differs: the account in another case",
    body: answer([kind("example", "refresh", "bob example")]),
    rows: [shown("example", "refresh", "Bob Example")],
    result: read([kind("example", "refresh", "bob example")], ["example"]),
  },
  { name: "differs: a platform the screen showed is not in the answer", body: answer([TWO[1]]), rows: SHOWN_TWO, result: read([TWO[1]!], ["test-example"]) },
  {
    name: "differs: a platform the screen did not show",
    body: answer([...TWO, kind("x-new", "withdraw", "zed", 0)]),
    rows: SHOWN_TWO,
    result: read([...TWO, kind("x-new", "withdraw", "zed", 0)], ["x-new"]),
  },
  {
    name: "differs: a withdrawal, where the screen said the account stays",
    body: answer([kind("test-example", "withdraw", "a-b", 0), TWO[1]]),
    rows: SHOWN_TWO,
    result: read([kind("test-example", "withdraw", "a-b", 0), TWO[1]!], ["test-example"]),
  },
  {
    name: "differs on two platforms: both, in ascending order",
    body: answer([kind("test-example", "first", "a-b"), kind("threads", "refresh", "bob")]),
    rows: SHOWN_TWO,
    result: read([kind("test-example", "first", "a-b"), kind("threads", "refresh", "bob")], ["test-example", "threads"]),
  },
  {
    name: "differs: another platform altogether, each on one side only",
    body: answer([kind("test-example", "first", "alice")]),
    result: read([kind("test-example", "first", "alice")], ["test-example", "threads"]),
  },
  {
    name: "account_cards is not compared: only the kind and the account",
    body: answer([kind("threads", "first", "alice", 7)]),
    result: read([kind("threads", "first", "alice", 7)]),
  },
];

const cases = [];
for (const c of CASES) {
  const input = { body: typeof c.body === "string" ? c.body : JSON.stringify(c.body), rows: c.rows ?? SHOWN_FIRST };
  assert.deepEqual(await recordsResponseResult(input), c.result, c.name);
  cases.push({ name: c.name, ...input, result: c.result });
}
assert.equal(new Set(cases.map((c) => c.name)).size, cases.length, "every case has its own name");

writeFileSync(
  out,
  JSON.stringify(
    {
      spec: "records-response",
      status: "draft",
      note: "The answer to a submission (the 201 of POST /api/v1/records) as the device reads it, and where it differs from what the confirmation screen said. Each case has the body's text as the server sent it (body), the rows the confirmation screen showed (rows) and the result: seq, record_hash, ordinal, card_image_version, face_permit, face_permit_expires, kinds and mismatches.",
      generated_by: "web/test/generate/records-response.ts",
      cases,
    },
    null,
    2,
  ) + "\n",
);
console.log(`${cases.length} cases written to spec/vectors/records-response.json`);
