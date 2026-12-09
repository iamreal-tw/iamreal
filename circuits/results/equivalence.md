# Case-by-case comparison

115 cases; 113 run on both sides, 0 with a verdict other than the expected one.

Each case is made into a whole card proof (its own part as the case says, the rest honest)
and given to both card proof circuits, the same bytes on both sides:

- `Noir`: the frozen Noir card proof (`noir/card_proof_rs2048`, `noir/card_proof_rs4096`).
- `circom`: the circom card proof (`card-proof/card_proof_rs2048`, `card-proof/card_proof_rs4096`).
- `n/a`: the case cannot be put into that card proof (see note). `not run`: the circom
  witness generators were not found (`CARD_PROOF_BUILD`).
- `reject` is a constraint that fails, or a value the circuit's inputs cannot hold. An error
  of the executor (noir_js, the witness generator) is not a verdict: it fails the comparison.

"Same behaviour" (ADR-0012) is the same accept or reject. The three intended differences,
the scoped ID, the revocation tree's hash and the field, are in the values each side is
given and outputs, not in the verdicts: the Noir side gets and returns the Poseidon2 values
over BN254's scalar field, the circom side the v2 SHA-256 scoped ID and the Poseidon x^7
tree over Tom-256's scalar field, each computed outside the circuit from its specification.

| PSE test file | case | expected | Noir | circom | note |
| --- | --- | --- | --- | --- | --- |
| certChainValidity | a certificate inside its validity period | accept | accept | accept |  |
| certChainValidity | currentTime equal to notAfter | accept | accept | accept |  |
| certChainValidity | currentTime equal to notBefore | accept | accept | accept |  |
| certChainValidity | a 1-byte serial number | accept | accept | accept |  |
| certChainValidity | a 20-byte serial number | accept | accept | accept |  |
| certChainValidity | an issuer name of 127 content bytes | accept | accept | accept |  |
| certChainValidity | a certificate that expired one second ago | reject | reject | reject |  |
| certChainValidity | a certificate that becomes valid one second from now | reject | reject | reject |  |
| certChainValidity | a GeneralizedTime notAfter (2050 or later) | reject | reject | reject |  |
| certChainValidity | a GeneralizedTime notBefore | reject | reject | reject |  |
| certChainValidity | a notAfter in 19YY (UTCTime year 50..99) | reject | reject | reject |  |
| certChainValidity | an issuer name of 128 or more content bytes | reject | reject | reject |  |
| certChainValidity | a TBS without the v3 version block | reject | reject | reject |  |
| certChainValidity | a currentTime that does not fit in 40 bits | reject | reject | reject |  |
| certChainModulusOffset | a subject Name of 127 content bytes | accept | accept | accept |  |
| certChainModulusOffset | a subject Name of 128 content bytes | accept | accept | accept |  |
| certChainModulusOffset | a subject Name of 255 content bytes | accept | accept | accept |  |
| certChainModulusOffset | a subject Name of 256 content bytes | reject | reject | reject |  |
| certChainModulusOffset | a 4096-bit RSA subject key | reject | reject | reject |  |
| certChainModulusOffset | a decoy modulus prefix elsewhere in the TBS (the card's signatures still verify) | accept | accept | accept |  |
| certChainKeyUsage | a signing certificate (digitalSignature) | accept | accept | accept |  |
| certChainKeyUsage | an encryption certificate (keyEncipherment + dataEncipherment) | reject | reject | reject |  |
| certChainKeyUsage | digitalSignature combined with another usage | reject | reject | reject |  |
| certChainKeyUsage | a certificate with no keyUsage extension | reject | reject | reject |  |
| certChainKeyUsage | keyUsage in a different position | reject | reject | reject |  |
| certChainKeyUsage | a TBS truncated inside keyUsage, just before its last byte (0x80) | reject | reject | reject |  |
| certChainKeyUsage | a signing keyUsage placed after an encryption keyUsage | reject | reject | reject |  |
| certChainPrimaryCard | a primary-card certificate | accept | accept | accept |  |
| certChainPrimaryCard | any tailOfPersonalID value | accept | accept | accept |  |
| certChainPrimaryCard | an alien-resident primary-card certificate | reject | reject | reject |  |
| certChainPrimaryCard | another subjectType | reject | reject | reject |  |
| certChainPrimaryCard | an alien-resident certificate with cardHolderRank = mobile | reject | reject | reject |  |
| certChainPrimaryCard | a certificate with cardHolderRank = mobile | reject | reject | reject |  |
| certChainPrimaryCard | a certificate with cardHolderRank = secondary | reject | reject | reject |  |
| certChainPrimaryCard | cardHolderRank placed before the other attributes | reject | reject | reject |  |
| certChainPrimaryCard | the two attributes in the other order | reject | reject | reject |  |
| certChainPrimaryCard | a different certificate policy | reject | reject | reject |  |
| certChainPrimaryCard | no subjectDirectoryAttributes | reject | reject | reject |  |
| certChainPrimaryCard | subjectDirectoryAttributes before certificatePolicies | reject | reject | reject |  |
| certChainPrimaryCard | an unrelated extension between keyUsage and certificatePolicies | reject | reject | reject |  |
| certChainPrimaryCard | a TBS truncated inside subjectDirectoryAttributes | reject | reject | reject |  |
| certChainRS2048 | valid cert chain inputs | accept | accept | accept |  |
| certChainRS2048 | a currentTime later than any UTCTime notAfter | reject | reject | reject |  |
| certChainRS2048 | a currentTime earlier than notBefore | reject | reject | reject |  |
| certChainRS2048 | a currentTime that does not fit in 40 bits | reject | reject | reject |  |
| certChainRS4096 | valid cert chain inputs | accept | accept | accept |  |
| certChainRS4096 | a currentTime later than any UTCTime notAfter | reject | reject | reject |  |
| certChainRS4096 | a currentTime earlier than notBefore | reject | reject | reject |  |
| certChainRS4096 | a currentTime that does not fit in 40 bits | reject | reject | reject |  |
| auditV2Regression | baseline: the honest witness | accept | accept | accept |  |
| auditV2Regression | forged serialNumber = 2 (version INTEGER) | reject | n/a | reject | the Noir circuit has no serial-number input |
| auditV2Regression | forged serialNumber = 65537 (RSA exponent INTEGER) | reject | n/a | reject | the Noir circuit has no serial-number input |
| auditV2Regression | forged serialNumber = 2 (version INTEGER), the card's own serial revoked | reject | reject | reject | Noir: the serial it reads is revoked; circom: the forged serial is not the TBS's |
| auditV2Regression | forged serialNumber = 65537 (RSA exponent INTEGER), the card's own serial revoked | reject | reject | reject | Noir: the serial it reads is revoked; circom: the forged serial is not the TBS's |
| auditV2Regression | baseline: canonical 31-byte payload | accept | accept | accept |  |
| auditV2Regression | a 32-byte payload (appended tail) | reject | reject | reject | both card proofs take 31 bytes: given the first 31 with the signature over all 32 |
| userSigRS2048 | valid user signature inputs | accept | accept | accept |  |
| userSigRS2048 | any value for the per-session challenge | accept | accept | accept | neither card proof has a challenge input (ADR-0013): the same card proof as the case above |
| pk_commit_linking | the certificate part and both signature parts give the same pk_commit | accept | accept | accept |  |
| (new) | a TBS with one byte changed after signing | reject | reject | reject |  |
| (new) | a TBS of 1527 bytes, the longest that fits with SHA-256 padding | accept | accept | accept |  |
| (new) | a TBS of 1528 bytes | reject | reject | reject |  |
| (new) | a signature by a key other than the committed one | reject | reject | reject |  |
| (new) | a non-canonical signature (s + n) | reject | reject | reject |  |
| (new) | the scope string signature in a non-canonical limb encoding (same integer) | reject | reject | reject |  |
| (new) | the declaration code signature in a non-canonical limb encoding (same integer) | reject | reject | reject |  |
| (new) | the issuer signature in a non-canonical limb encoding (same integer), 2048-bit issuer key | reject | reject | reject |  |
| (new) | the issuer signature in a non-canonical limb encoding (same integer), 4096-bit issuer key | reject | reject | reject |  |
| (new) | a 2047-bit subject key written into 256 modulus bytes | reject | reject | reject |  |
| (new) | a 1024-bit subject key written into 256 modulus bytes | reject | reject | reject |  |
| (new) | a subject key whose first modulus byte is 0x80 | accept | accept | accept |  |
| (new) | a subject key whose first modulus byte is 0x7f | reject | reject | reject |  |
| (new) | a signature by a 2047-bit key | reject | reject | reject |  |
| (kind) | as the scope string: a signature over a declaration code | reject | reject | reject |  |
| (kind) | as the declaration code: a signature over a declaration code | accept | accept | accept |  |
| (kind) | as the declaration code: a signature over a scope string | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `a` | accept | accept | accept |  |
| (kind) | as the declaration code: a message starting with `a` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `i` | accept | accept | accept |  |
| (kind) | as the declaration code: a message starting with `i` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `z` | accept | accept | accept |  |
| (kind) | as the declaration code: a message starting with `z` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `S` | accept | accept | accept |  |
| (kind) | as the declaration code: a message starting with `S` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `A` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `A` | accept | accept | accept |  |
| (kind) | as the scope string: a message starting with `D` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `D` | accept | accept | accept |  |
| (kind) | as the scope string: a message starting with `R` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `R` | accept | accept | accept |  |
| (kind) | as the scope string: a message starting with `T` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `T` | accept | accept | accept |  |
| (kind) | as the scope string: a message starting with `Z` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `Z` | accept | accept | accept |  |
| (kind) | as the scope string: a message starting with 0x60 | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with 0x60 | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `{` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `{` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `@` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `@` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `[` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `[` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `0` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `0` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `9` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `9` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with `_` | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with `_` | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with 0x00 | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with 0x00 | reject | reject | reject |  |
| (kind) | as the scope string: a message starting with 0xe1 | reject | reject | reject |  |
| (kind) | as the declaration code: a message starting with 0xe1 | reject | reject | reject |  |
| (revocation tree) | a list of other serials; the card's path ends at another serial's leaf | accept | accept | accept |  |
| (revocation tree) | a list of other serials; the card's path ends at an empty subtree | accept | accept | accept |  |
| (revocation tree) | a list that holds the card's serial (the proof of the list without it) | reject | reject | reject |  |
