# Scoped ID

Status: **Draft**.

The scoped ID identifies one card within one scope. Only the cardholder can
compute it: it is derived from the card's signature over the scope string
(ADR-0002). The same card has unrelated scoped IDs in different scopes.

The public proof log is one scope, shared by every public platform (ADR-0017):
there a card has one scoped ID, the same on every platform, and the accounts
it declares on different platforms are listed under that one ID. The
platform is not an input of the computation below. Only the scopes of other
services (scope strings starting with `S`, [`scope.md`](scope.md)) give the
card other, unrelated scoped IDs.

The proof log's state is keyed on (`scope_string`, `scoped_id`) for a card, and
on the platform within it for a slot ([`record-rules.md`](record-rules.md)).
One record states the card's accounts on all platforms at once.

The algorithm does not change after launch (ADR-0012). Changing it would
give every card a new scoped ID and void every slot already declared.

The v2 computation below belongs to the proof-system migration. Existing
Noir records use the [Noir computation and text range](#noir-records).
A record verifier selects the algorithm for its proof system.

## Computation

```
s         = card's RSASSA-PKCS1-v1_5 signature (SHA-256) over the 31 bytes
            of the scope string, encoded as I2OSP(signature, 256)
            (RFC 8017): 256 big-endian bytes, including any leading zeros
d         = SHA-256(ASCII("iamreal/scoped-id/v2") || 0x00 || s)
scoped_id = OS2IP(d[0:31])
```

The circuit checks the signature against the card's 2048-bit modulus and
requires the signature integer to be below that modulus. PKCS#1 v1.5 is
deterministic, so a given card and scope produce the same 256 bytes.

Read the first 31 bytes of the digest as an unsigned big-endian integer.
The result is below 2^248 and is used directly as a public input, without
modular reduction. Any field with a modulus of at least 249 bits can
represent every scoped ID. A generic collision search takes about 2^124
SHA-256 evaluations. The tag's `v2` distinguishes this definition from the
Poseidon2 chain in the reference Noir circuit.

## Text form

Records, URLs and screens show the scoped ID as text:

```
bytes     = scoped_id as 32 bytes, little-endian
text      = base32(bytes)          (Crockford, see README.md)
```

- Encode all 32 little-endian bytes, including the final zero byte. The
  result has 52 uppercase characters and ends in `0`.
- The first characters encode the low bits of the ID, so all 50 bits of
  the short ID come from the digest.

**Parsing** requires exactly 52 uppercase characters of the alphabet,
zero padding bits and a decoded little-endian value below 2^248.
Re-encoding that value must reproduce the original string.

## Short ID

```
short_id = first 10 characters of the text form
```

50 bits. It is used only in URLs, to point at one card among all the cards
of a proof log: the page of a card lists the accounts that card declares
(ADR-0017), and its address carries the card's short ID. A card has one
short ID, whatever the platforms of its accounts.

**Resolving.** A short ID resolves to every card of the proof log's open scope
whose text form starts with these 10 characters. It is not guaranteed to be
unique. If it matches more than one card, all of them are listed; a page
never picks one of them. If it matches none, it does not resolve.

Ten characters, not fewer, because the short ID now singles out a card
among all cards and not among the few cards of one account. With 100,000
cards, 6 characters (30 bits) would be expected to give about 5 pairs of
cards with the same short ID; 10 characters give about 0.000004, and about
0.04 with 10 million cards. Nobody can choose a card's scoped ID, so a
second card cannot be made to match a given short ID.

**Pages of an account** (which cards declare this account) do not use short
IDs: they list the cards, and each links to the page of that card.

In URLs, short IDs are read case-insensitively, with `O` read as `0` and `I`
and `L` as `1`. After this mapping a short ID is exactly 10 characters of
the alphabet; anything else, including `U`, `-` and a shorter or longer
string, does not resolve. This leniency applies to short IDs in URLs only,
never to records.

## Test vectors

[`vectors/scoped-id.json`](vectors/scoped-id.json) gives signature bytes,
the full SHA-256 digest, its first 31 bytes, and the corresponding full
and short IDs. It also gives encoding boundaries, rejected spellings and
short IDs as typed in URLs.

## Noir records

The current Noir circuit returns `nullifier` as follows.

```
s         = card's RSASSA-PKCS1-v1_5 signature (SHA-256) over the 31 bytes
            of the scope string: 256 bytes read as a big-endian integer
            (OS2IP, RFC 8017), below the card's modulus (the modulus is
            exactly 2048 bits)
limb[i]   = bits 120·i to 120·i + 119 of s, for i = 0 .. 17
            (least significant limb first)
state     = 0
for i in 0 .. 17:
    state = Poseidon2(state, limb[i])
scoped_id = state, an element of the BN254 scalar field
```

Noir encodes the resulting BN254 scalar in the same little-endian text form.
The most significant byte can be nonzero and the final text character can be
`0` or `G`. Its encoder and decoder both require a value below the field modulus below. The two encodings have the same
short-ID rule. [Noir text vectors](vectors/scoped-id-noir.json) and
[Noir hash vectors](vectors/poseidon2.json) cover this circuit.

## Poseidon2

The reference Noir circuit and its revocation tree still use this hash.
The v2 scoped ID uses SHA-256 as defined above.

`Poseidon2(x_1, …, x_n)` for `n` = 2 or 3 field elements. `n = 3` is used by
the revocation tree.

**Field.** The BN254 scalar field, modulus

```
p = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001
```

Inputs are field elements, that is, integers below `p`.

**Sponge.** This construction is Barretenberg's, not the paper's.

```
state     = [0, 0, 0, n · 2^64]
state[i]  = state[i] + x_(i+1)        for i = 0 .. n−1
state     = permutation(state)
result    = state[0]
```

One permutation, no padding. The length `n` in the last element is what
keeps `Poseidon2(a, b)` and `Poseidon2(a, b, 0)` apart.

**Permutation.** The Poseidon2 permutation of Grassi, Khovratovich and
Schofnegger ("Poseidon2: A Faster Version of the Poseidon Hash Function",
2023) with:

| Parameter | Value |
|---|---|
| State width `t` | 4 |
| S-box | `x^5` |
| Full rounds | 8: 4 before the partial rounds, 4 after |
| Partial rounds | 56 |
| External matrix `M_E` | `[[5,7,1,3],[4,6,1,1],[1,3,5,7],[1,1,4,6]]` |
| Internal matrix `M_I` | `J + diag(d_0, d_1, d_2, d_3)`, `J` the all-ones matrix: `s_i ← s_i · d_i + (s_0 + s_1 + s_2 + s_3)` |

```
state = M_E · state
4 times:  state_i = (state_i + c_i)^5 for every i;  state = M_E · state
56 times: state_0 = (state_0 + c)^5;                 state = M_I · state
4 times:  state_i = (state_i + c_i)^5 for every i;  state = M_E · state
```

The round constants (4 × 4 + 56 + 4 × 4) and `d_0 .. d_3` are in
[`vectors/poseidon2-constants.json`](vectors/poseidon2-constants.json). They
come from the paper's reference generation procedure for these parameters
(Grain LFSR) and equal the constants in Barretenberg and in gnark-crypto.
In that file, `round_constants_first_full[r][i]` and
`round_constants_last_full[r][i]` are `c_i` of full round `r` (counting from
0 within each group of 4), `round_constants_partial[r]` is `c` of partial
round `r`, and `internal_d[i]` is `d_i`.

**What pins it in the circuit.** The circuit calls Noir's built-in
`poseidon2_permutation`, which `nargo` (witness generation) and `bb` (the
proving system) implement. The versions that pin it are therefore `nargo`
1.0.0 and `bb` 6.0.0, not the version of the `poseidon` library that wraps
the sponge around it.
