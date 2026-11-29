# Reviewing the circuits

A guide for someone who wants to review the circuits in this directory. Most
of the documentation here is in Chinese. This page is in English so that a
reviewer can find where to start; it points to the detailed documents rather
than repeating them.

**The circuits have not been audited by a person, and will not be before
launch** (ADR-0012). They have had two rounds of AI-assisted review and a check
of the fixes that followed ([`REVIEW.md`](REVIEW.md), in Chinese). The circuit
is the foundation of the project, and a second pair of eyes is welcome.

## What the circuits are for

A cardholder proves, from a valid MOICA citizen digital certificate card, that
the card signed a scope string and a declaration code, without revealing the
card. The hash of the scope-string signature is the card's **scoped ID**
(`nullifier` in the code). It is what makes one card one slot. It must be
computable only by the cardholder: not by the server, not by MOICA, not by the
maintainer.

The statement a verifying proof makes is written in English in
[`spec/proof-verification.md`](../spec/proof-verification.md), "What a proof
guarantees". The public inputs, how they are encoded and the checks a verifier
makes around `bb verify` are in the same document; the private inputs the
device supplies are in [`spec/circuit-inputs.md`](../spec/circuit-inputs.md).

## What would break the project

In order of how much they would hurt:

1. **Two scoped IDs for one card under one scope string.** One card would hold
   two slots. Uniqueness rests on the signature having exactly one accepted
   encoding (`rsa.nr`, `canonical_signature`) and on the cardholder not being
   able to choose the card's key ([`REVIEW.md`](REVIEW.md), item 11).
2. **A proof for a certificate the circuit should reject**: not signed by the
   issuer key, outside its validity period, the encryption certificate instead
   of the signing one (ADR-0010), not a citizen's primary card (ADR-0011), or a
   revoked certificate under a tree root that the verifier has matched to the
   issuer key and checked to be recent enough ([`REVIEW.md`](REVIEW.md),
   item 19).
3. **Breaking the binding between the parts**: signatures checked under a key
   other than the certificate's, or the scope string and the declaration code
   swapped. The challenge and the account list are bound to the proof only
   through the declaration code, when the verifier recomputes it (ADR-0013).
4. **A proof that reveals which certificate it came from**, or a scoped ID that
   someone other than the cardholder can compute.

[`SECURITY.md`](../SECURITY.md) lists related things from the whole project's
side.

## Where to start reading

The circuit is about 500 lines of Noir in [`lib/src/`](lib/src/). The two entry
points, [`card_proof_rs2048/`](card_proof_rs2048/) and
[`card_proof_rs4096/`](card_proof_rs4096/), only differ in the issuer key size
(MOICA's G2 and G3 issuer keys).

| Order | File | What it does |
|---|---|---|
| 1 | `lib.nr` | Wires the parts together. Start here for the overall shape |
| 2 | `signature.nr` | The card's two signatures: the first-byte kind check, verification, the scoped ID, packing |
| 3 | `rsa.nr` | RSASSA-PKCS1-v1_5 SHA-256 verification; one accepted encoding per signature |
| 4 | `certificate.nr` | The certificate part: the issuer's signature, the structural walk, the revocation check |
| 5 | `der.nr` | The structural walk through the certificate from its first byte. Every offset comes from the structure; none is supplied by the prover |
| 6 | `smt.nr` | Non-membership in the revocation tree |
| 7 | `hash.nr` | Poseidon2 |

The table "電路檢查哪些事" in [`README.md`](README.md) maps each check to its
file and ADR.

## How it relates to the PSE circom circuits

The PSE zkID circom circuits are kept as a reference. The same cases are fed to
both, and they must accept and reject the same certificates and signatures,
except for differences that each have an ADR (ADR-0012).

- **The reference** is [`iamreal-tw/zkID`](https://github.com/iamreal-tw/zkID)
  at the commit pinned in [`zkid-commit`](zkid-commit): `ethereum/zkID`'s
  `RSA-X.509-Cert` branch at `97210ba`, plus 7 commits. Most of them add the
  checks below; one connects `currentTime` to the input builder, the prover
  and the web client ([`README.md`](README.md), "circom 的見證產生器").
- **Checks added to the reference, and to the Noir circuit** (each is a change
  in what the circuit accepts):

  | ADR | Check |
  |---|---|
  | 0008 | The certificate is within its validity period at `current_time` |
  | 0009 | The subject key's offset is derived from the structure |
  | 0009 | The subject key is exactly 2048 bits (its first modulus byte is at least `0x80`) |
  | 0010 | keyUsage is exactly digitalSignature |
  | 0011 | A citizen's primary card only |

  The validity period, the modulus offset and keyUsage were merged upstream on
  2026-11-24, in [ethereum/zkID#117](https://github.com/ethereum/zkID/pull/117)
  (validity period and modulus offset) and
  [ethereum/zkID#118](https://github.com/ethereum/zkID/pull/118) (keyUsage).
  The 2048-bit check was added to the fork after the AI review
  ([`REVIEW.md`](REVIEW.md), item 2) and is not upstream. The primary-card
  check was not proposed upstream: PSE's mobile examples use
  the mobile certificate, which it rejects (ADR-0011).
- **Differences between the Noir circuit and the reference**: one proof instead
  of three, no challenge input, a check on the first byte of each signed
  message (ADR-0013), Poseidon2 over BN254 for the scoped ID and the revocation
  tree, so both differ from the reference's values (ADR-0012), and several
  differences in input shape. The full list is in [`README.md`](README.md),
  "和 circom 電路不同的地方".
- **The comparison**: [`results/equivalence.md`](results/equivalence.md) (in
  English). Its opening paragraph gives the number of cases and of differences; its
  header explains how "same behaviour" is judged.

## Known, and left as is

[`REVIEW.md`](REVIEW.md) items 7 to 11. In short:

- Extensions after subjectDirectoryAttributes are not looked at, and the two
  length fields of the extensions are not read, so the circuit accepts more
  than valid DER. Exploiting either needs MOICA to sign a non-conforming
  certificate.
- The serial number is read as an unsigned big-endian integer to key the
  revocation tree; the tree builder must use the same rule
  ([`spec/revocation-tree.md`](../spec/revocation-tree.md)).
- The 12 digits of the validity dates are compared as numbers, not checked to
  be dates.
- One scoped ID per card assumes the cardholder cannot choose the key
  (`gcd(65537, λ(n)) = 1`). Card keys are generated on the card; the mobile
  certificate, whose key is generated on the phone, is rejected (ADR-0011).

Items 12 to 21 are requirements on what is outside the circuit (the device,
the verifier, the revocation-tree builder, the backend), not on the circuit.

## What we are least sure about

What [`REVIEW.md`](REVIEW.md) lists under "修正之後還沒重新檢查的部分" and
"沒有檢查的範圍", plus one item from "找到的問題". The full wording is
there.

- **Method.** No review by a person. No solver or formal method; the bignum
  carry bounds were only worked out and estimated by hand; hint tampering was
  a selection of representative changes plus sampling, not exhaustive.
- **Evidence level.** Many rejections were shown only at the level of Noir's
  executor (ACVM), not `bb verify`, including every random differential test.
  A malicious prover can change hints, so this is weaker.
- **RS4096** had less testing than RS2048 (byte flips and some hint tampering
  were done on RS2048 only). The two share the same code.
- **Library lines.** Several guarantees rest on particular lines in the Noir
  libraries (`REVIEW.md` item 4). Each but one has a test that fails if the
  line disappears
  ([`tests/library-guarantees.test.mjs`](tests/library-guarantees.test.mjs));
  the exception is `noir_rsa`'s check that `sig^e` is canonical, for which no
  input exists that only that line rejects.
- **The fixes** after the two rounds were checked by one AI session of the
  same model that made them, and:
  - "the fix does not change what the circuit accepts" comes from comparing
    the ACIR before and after, trusting that `nargo compile --print-acir`
    prints what is compiled into the circuit file;
  - only one honest RS2048 proof was taken to `bb verify` after the fix;
  - the matching check added to the circom reference (`e95abdf`) was checked
    only by its behaviour, not read as code, and circom's mocha tests were
    not rerun;
  - rejection at the `bb verify` level was not redone case by case on the
    fixed circuit (the fix only adds a constraint, so what was rejected before
    is still rejected);
  - random differential testing with a new seed and the circom column was run
    by the same session that made the fix;
  - the counterfactual removal of the library lines was only rerun by script,
    not redone by hand.
- **Out of scope.** The proving system and the compiler (UltraHonk,
  Barretenberg's black-box functions, Noir's compilation to ACIR) were treated
  as black boxes; only their security advisories were checked. bb.js ran only
  as WASM in Node, not in a browser or on a phone. The Aztec Ignition ceremony
  behind the common reference string was not checked. Only self-made
  certificates were used; the format of real cards was checked separately, on
  a few cards (ADR-0009). The verifier, the revocation-tree builder, the
  backend and the device code did not exist yet and were not reviewed; items
  12 to 21 are requirements on them, not a review of them.

## Running it

[`README.md`](README.md), "重建並比對" and "測試", has the commands, what
each test covers, and the pinned tool and library versions ("工具和函式庫").
In short, from this directory, on macOS on Apple silicon or Linux on x86-64:

```
pnpm install
./rebuild.sh                                  # rebuild; compare with web/circuits/ and verifier/vk/
"$(./fetch-nargo.sh)" compile --workspace
"$(./fetch-nargo.sh)" test --workspace
./build-circom.sh                             # the circom column of the comparison; needs circom 2.2.3
pnpm test                                     # all JavaScript tests, including the comparison
```

The tests use self-made keys and certificates only; no card or card reader is
needed.

## Reporting

A way to make the circuit accept what it should not, or to learn something
from a proof that it should hide: please use **Report a vulnerability** on this
repository's Security tab, not a public issue ([`SECURITY.md`](../SECURITY.md)).

Anything else (a question, something unclear, a check you would add): a
GitHub issue is fine.
