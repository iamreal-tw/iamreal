# Reviewing the circuits

A guide for someone who wants to review the circuits in this directory. Most
of the documentation here is in Chinese. This page is in English so that a
reviewer can find where to start; it points to the detailed documents rather
than repeating them.

There are two circuits here. **The card proof circuit** is written in circom
and proved with Spartan2 (Hyrax, over Tom-256): [`card-proof/`](card-proof/).
**The reference** is the earlier card proof circuit, written in Noir and
proved with Barretenberg's UltraHonk, frozen together with its `nargo` and
`bb` ([`noir/`](noir/)). It is no longer in the product; it is the second,
independently written statement of the same checks that the circom circuit is
compared against, case by case and on random inputs (ADR-0012).

**The circuits have not been audited by a person, and will not be before
launch** (ADR-0012). The Noir reference had two rounds of AI-assisted review
and a check of the fixes that followed ([`noir/REVIEW.md`](noir/REVIEW.md), in
Chinese). The circuit is the foundation of the project, and a second pair of
eyes is welcome.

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
makes around `spartan-verify` are in the same document; the private inputs the
device supplies are in [`spec/circuit-inputs.md`](../spec/circuit-inputs.md).

## What would break the project

In order of how much they would hurt:

1. **Two scoped IDs for one card under one scope string.** One card would hold
   two slots. Uniqueness rests on the signature having exactly one accepted
   encoding (`CanonicalSignature` in `certificate.circom`; `canonical_signature`
   in the reference's `rsa.nr`) and on the cardholder not being able to choose
   the card's key ([`noir/REVIEW.md`](noir/REVIEW.md), item 11).
2. **A proof for a certificate the circuit should reject**: not signed by the
   issuer key, outside its validity period, the encryption certificate instead
   of the signing one (ADR-0010), not a citizen's primary card (ADR-0011), or a
   revoked certificate under a tree root that the verifier has matched to the
   issuer key and checked to be recent enough
   ([`noir/REVIEW.md`](noir/REVIEW.md), item 19).
3. **Breaking the binding between the parts**: signatures checked under a key
   other than the certificate's, or the scope string and the declaration code
   swapped. The challenge and the account list are bound to the proof only
   through the declaration code, when the verifier recomputes it (ADR-0013).
4. **A proof that reveals which certificate it came from**, or a scoped ID that
   someone other than the cardholder can compute.

[`SECURITY.md`](../SECURITY.md) lists related things from the whole project's
side.

## Where to start reading

The circom circuit is about 300 lines in [`card-proof/`](card-proof/), on top
of components from PSE zkID's circom circuits, pinned at
[`81b26d0`](https://github.com/ethereum/zkID/tree/81b26d0c899ceb5e2435714c1b6804e2bc5e0c50/wallet-unit-poc/circom/circuits).
The two entry points, `card_proof_rs2048.circom` and
`card_proof_rs4096.circom`, only differ in the issuer key size (MOICA's G2 and
G3 issuer keys).

| Order | File | What it does |
|---|---|---|
| 1 | `card.circom` | `CardProof` wires the parts together; `SignedMessage` checks one of the card's two signatures and its first-byte kind; `ScopedId` computes the v2 scoped ID |
| 2 | `certificate.circom` | `CardCertificate`: the issuer's signature, the DER checks, the card key; `CanonicalSignature`: one accepted encoding per signature; `PaddedTbs`: SHA-256 padding from the DER length |
| 3 | `revocation.circom` | `TreeHash`: Poseidon with x^7 over Tom-256's scalar field; `Absence`: non-membership in the revocation tree |

[`README.md`](README.md), "circom 過卡電路", lists which parts come from PSE
zkID and what was added here. The frozen Noir reference starts at
[`noir/lib/src/lib.nr`](noir/lib/src/lib.nr); the table "電路檢查哪些事" in
[`noir/README.md`](noir/README.md) maps each of its checks to its file and ADR.

## How the circom circuit relates to the Noir reference

The same inputs are given to both card proofs, and they must accept and reject
the same cards (ADR-0012). PSE zkID's circom circuits are where the
components come from, not a reference: a circuit built from them would mostly
agree with them, mistakes included. The Noir circuit was written separately.

- **The intended differences** are three, each in ADR-0012: the scoped ID
  (a SHA-256 of the card's signature in circom, Poseidon2 in Noir), the hash
  of the revocation tree (Poseidon with x^7 in circom, Poseidon2 in Noir) and
  the field (Tom-256's scalar field in circom, BN254's in Noir). They change
  the values, not which cards are accepted: in the comparison each side is
  given, and must output, the values its own specification computes. Since
  circom takes the scoped ID as a public input, the comparison and the
  random test also give it another value in the v2 range, which it must
  reject.
- **The case-by-case comparison**: [`results/equivalence.md`](results/equivalence.md)
  (in English). Every test case of PSE's circom tests, rebuilt on throwaway
  keys, plus the cases added here, made into a whole card proof. Its opening
  paragraph gives the number of cases, of cases run on both sides and of
  verdicts other than the expected one; its header explains how "same
  behaviour" is judged. A verdict is an accept or a reject (a constraint
  that fails, or an input the circuit cannot hold); an error of the executor
  is neither, and fails the comparison.
- **The random differential test** ([`fuzz/`](fuzz/README.md)): random
  certificates and signatures, valid and broken, made into card proofs and
  given to both circuits and to a reference judgment written from the ADRs.
- **The Noir reference is frozen**: [`noir/rebuild.sh`](noir/rebuild.sh)
  rebuilds it with the frozen `nargo` and `bb` and compares the circuit files
  and verification keys with the SHA-256 recorded at the freeze
  ([`noir/frozen.sha256`](noir/frozen.sha256)).

## Known, and left as is

In the Noir reference, [`noir/REVIEW.md`](noir/REVIEW.md) items 7 to 11. The
comparison holds the circom circuit to the same behaviour. In short:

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

- **The comparison's level.** Both circuits are run at their executor's level:
  Noir's (ACVM, through `noir_js`) and circom's witness generator, which
  checks every `===` as it goes. A rejection there means an honest prover
  cannot make a witness, not that the constraint system has no solution; a
  malicious prover who changes what circom computes with `<--`, or Noir's
  unconstrained functions, is outside it. Noir's `issuer_redc` and
  `card_redc` feed only such functions and have no circom counterpart: the
  random test runs a changed one on Noir alone, and compares the two
  circuits on the same inputs with the right one.

For the Noir reference, what [`noir/REVIEW.md`](noir/REVIEW.md) lists under
"修正之後還沒重新檢查的部分" and "沒有檢查的範圍", plus one item from
"找到的問題". The full wording is there.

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
  - the matching check added to the PSE circom circuit it was then compared
    with (`e95abdf`) was checked only by its behaviour, not read as code, and
    circom's mocha tests were not rerun;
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

[`README.md`](README.md), "測試", and [`noir/README.md`](noir/README.md) have
the commands, what each test covers, and the pinned tool and library
versions. In short, from the repository's root, on macOS on Apple silicon or Linux on
x86-64:

```
pnpm install
circuits/card-proof/rebuild.sh "$HOME/card-proof-build"   # circom, Spartan2, the keys and the witness generators
(cd circuits/noir && ./rebuild.sh)                        # the frozen Noir reference, against frozen.sha256
(cd circuits/noir && "$(./fetch-nargo.sh)" compile --workspace && "$(./fetch-nargo.sh)" test --workspace)
(cd circuits && CARD_PROOF_BUILD="$HOME/card-proof-build" pnpm test)   # every JavaScript test, the comparison among them
```

The tests use self-made keys and certificates only; no card or card reader is
needed.

## Reporting

A way to make the circuit accept what it should not, or to learn something
from a proof that it should hide: please use **Report a vulnerability** on this
repository's Security tab, not a public issue ([`SECURITY.md`](../SECURITY.md)).

Anything else (a question, something unclear, a check you would add): a
GitHub issue is fine.
