//! Tests with the rebuilt card verification keys of the circuit table. Set
//! IAMREAL_SPARTAN_KEY_DIR to the directory of `<sha256>.vk` files that
//! verifier/spartan-verify/rebuild-keys.sh writes.

#[cfg(not(feature = "test-entries"))]
compile_error!("run these tests with --features test-entries");

use bincode::Options;
use ff::Field;
use sha2::{Digest, Sha256};
use spartan_verify_stream::{
    E, Scalar, Verdict, Verifier, compact,
    pins::{PINS, Pin},
};
use spartan2::{
    traits::snark::{DigestHelperTrait, R1CSSNARKTrait},
    zk_spartan::{R1CSSNARK, SpartanVerifierKey},
};
use std::{env, fs, path::PathBuf, sync::OnceLock};

// Indices into PINS: the first row of each issuer, then its second.
const G2: usize = 0;
const G3: usize = 1;
const G2_V2: usize = 2;
const G3_V2: usize = 3;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn published_path(pin: &Pin) -> Option<PathBuf> {
    let Some(dir) = env::var_os("IAMREAL_SPARTAN_KEY_DIR") else {
        // On a developer's machine the tests that need the keys are
        // skipped; in a workflow that would be a check that checks nothing.
        assert!(
            env::var_os("CI").is_none(),
            "IAMREAL_SPARTAN_KEY_DIR is not set"
        );
        eprintln!("skipping: set IAMREAL_SPARTAN_KEY_DIR to the rebuilt keys");
        return None;
    };
    Some(PathBuf::from(dir).join(format!("{}.vk", hex(&pin.published_sha256))))
}

/// The compact keys, made once from the published ones.
fn compact_keys() -> Option<&'static [Vec<u8>; 4]> {
    static KEYS: OnceLock<Option<[Vec<u8>; 4]>> = OnceLock::new();
    KEYS.get_or_init(|| {
        let made = |pin| Some(compact::from_published(&published_path(pin)?).unwrap());
        Some([
            made(&PINS[G2])?,
            made(&PINS[G3])?,
            made(&PINS[G2_V2])?,
            made(&PINS[G3_V2])?,
        ])
    })
    .as_ref()
}

fn vector(name: &str) -> Vec<u8> {
    fs::read(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../spec/vectors/spartan-verify")
            .join(name),
    )
    .unwrap()
}

/// A valid proof and its public inputs. The two rows of an issuer have the
/// same public inputs.
fn valid(generation: usize) -> (Vec<u8>, Vec<u8>) {
    let (proof, inputs) = [
        ("valid.proof", "public-inputs.bin"),
        ("g3-valid.proof", "g3-public-inputs.bin"),
        ("v2-valid.proof", "public-inputs.bin"),
        ("g3-v2-valid.proof", "g3-public-inputs.bin"),
    ][generation];
    (vector(proof), vector(inputs))
}

/// A pin for bytes that are not a card circuit's compact key: their own
/// length and SHA-256, and the digests their header states.
fn own_pin(generation: usize, blob: &[u8]) -> Pin {
    let pin = &PINS[generation];
    Pin::stated_by(blob, pin.proof_len, pin.input_count).unwrap()
}

/// Offsets into a compact key: (the stated SHA-256, the stated transcript
/// digest, the head, the value table, the first matrix's body).
fn offsets(blob: &[u8]) -> (usize, usize, usize, usize, usize) {
    let at = |part: &[u8]| part.as_ptr() as usize - blob.as_ptr() as usize;
    let key = compact::parse(blob).unwrap();
    (
        8,
        40,
        at(key.head),
        at(key.values),
        at(key.matrices[0].body),
    )
}

fn scalars(seed: u64, len: usize) -> Vec<Scalar> {
    let mut state = seed;
    (0..len)
        .map(|_| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (Scalar::from(state) + Scalar::from(7u64)).invert().unwrap()
        })
        .collect()
}

#[test]
fn the_pinned_values_are_those_of_the_published_keys() {
    let Some(keys) = compact_keys() else { return };
    for (pin, blob) in PINS.iter().zip(keys) {
        // Compacting again gives the same bytes.
        assert_eq!(
            &compact::from_published(&published_path(pin).unwrap()).unwrap(),
            blob
        );
        assert_eq!(blob.len(), pin.compact_len);
        assert_eq!(<[u8; 32]>::from(Sha256::digest(blob)), pin.compact_sha256);
        // The compact key writes back bytes with the published key's two
        // digests, and so the published key itself.
        let key = compact::parse(blob).unwrap();
        assert_eq!(
            key.published_digests().unwrap(),
            (pin.published_sha256, pin.transcript_digest)
        );
        assert_eq!(key.sha256, pin.published_sha256);
        assert_eq!(key.transcript_digest, pin.transcript_digest);
    }
}

#[test]
fn the_shared_vectors_have_their_verdicts() {
    let Some(keys) = compact_keys() else { return };
    let g2 = Verifier::open(&PINS[G2].published_sha256, keys[G2].clone()).unwrap();
    for (proof, inputs, expected) in [
        ("valid.proof", "public-inputs.bin", Verdict::Valid),
        ("changed-bit.proof", "public-inputs.bin", Verdict::Invalid),
        ("valid.proof", "changed-input.bin", Verdict::Invalid),
        ("short.proof", "public-inputs.bin", Verdict::Invalid),
        ("g3-valid.proof", "g3-public-inputs.bin", Verdict::Invalid),
        // An invalid proof leaves nothing behind for the next one.
        ("valid.proof", "public-inputs.bin", Verdict::Valid),
        ("independent.proof", "public-inputs.bin", Verdict::Valid),
        ("v2-valid.proof", "public-inputs.bin", Verdict::Invalid),
    ] {
        assert_eq!(
            g2.verify(&vector(proof), &vector(inputs)),
            expected,
            "{proof} {inputs}"
        );
    }
    let g3 = Verifier::open(&PINS[G3].published_sha256, keys[G3].clone()).unwrap();
    for (proof, inputs, expected) in [
        ("g3-valid.proof", "g3-public-inputs.bin", Verdict::Valid),
        ("valid.proof", "public-inputs.bin", Verdict::Invalid),
        (
            "g3-independent.proof",
            "g3-public-inputs.bin",
            Verdict::Valid,
        ),
        (
            "g3-v2-valid.proof",
            "g3-public-inputs.bin",
            Verdict::Invalid,
        ),
    ] {
        assert_eq!(
            g3.verify(&vector(proof), &vector(inputs)),
            expected,
            "{proof} {inputs}"
        );
    }
    // The second row of each issuer: its own proof, and not the first row's.
    for (row, earlier) in [(G2_V2, G2), (G3_V2, G3)] {
        let verifier = Verifier::open(&PINS[row].published_sha256, keys[row].clone()).unwrap();
        let (proof, inputs) = valid(row);
        assert_eq!(verifier.verify(&proof, &inputs), Verdict::Valid, "{row}");
        let (proof, inputs) = valid(earlier);
        assert_eq!(verifier.verify(&proof, &inputs), Verdict::Invalid, "{row}");
    }
}

/// The proof of one circuit under another's key (the other issuer's, and
/// the other row's of its own issuer), with the lengths set so that the
/// bytes reach Spartan2.
#[test]
fn a_proof_is_invalid_under_the_other_circuits_key() {
    let Some(keys) = compact_keys() else { return };
    for (key, other) in [
        (G2, G3),
        (G3, G2),
        (G2, G2_V2),
        (G2_V2, G2),
        (G3, G3_V2),
        (G3_V2, G3),
    ] {
        let pin = Pin {
            proof_len: PINS[other].proof_len,
            input_count: PINS[other].input_count,
            ..PINS[key]
        };
        let (proof, inputs) = valid(other);
        let verifier = Verifier::open_with_pin(&pin, keys[key].clone()).unwrap();
        assert_eq!(verifier.verify(&proof, &inputs), Verdict::Invalid);
    }
}

#[test]
fn only_the_pinned_bytes_open() {
    let Some(keys) = compact_keys() else { return };
    let blob = &keys[G2];
    let pin = &PINS[G2];
    let (stated_sha256, stated_digest, head, values, body) = offsets(blob);
    let refused = |label: &str, bytes: Vec<u8>| {
        assert!(
            Verifier::open(&pin.published_sha256, bytes).is_err(),
            "{label}"
        );
    };
    for (label, at) in [
        ("the magic", 0),
        ("the stated SHA-256", stated_sha256),
        ("the stated transcript digest", stated_digest),
        ("a generator", head + 5000),
        ("a size", values - 4 - 80),
        ("the value table", values + 40),
        ("a matrix", body + 1_000_000),
        ("the last byte", blob.len() - 1),
    ] {
        let mut changed = blob.clone();
        changed[at] ^= 1;
        refused(label, changed);
    }
    refused("one byte fewer", blob[..blob.len() - 1].to_vec());
    refused("one byte more", [blob.as_slice(), &[0]].concat());
    refused("nothing", Vec::new());
    refused("the other circuit's key", keys[G3].clone());
    refused("the key of the issuer's other row", keys[G2_V2].clone());
    assert!(Verifier::open(&[0; 32], blob.clone()).is_err());
    // The pin of one circuit with the other's lengths or hashes swapped in.
    for swapped in [
        Pin {
            compact_len: PINS[G3].compact_len,
            ..*pin
        },
        Pin {
            compact_sha256: PINS[G3].compact_sha256,
            ..*pin
        },
        Pin {
            published_sha256: PINS[G3].published_sha256,
            ..*pin
        },
        Pin {
            transcript_digest: PINS[G3].transcript_digest,
            ..*pin
        },
    ] {
        assert!(Verifier::open_with_pin(&swapped, blob.clone()).is_err());
    }
}

/// The digest absorbed into the transcript decides the verdict: with
/// every matrix of the right key but another digest (in the pin and, as
/// `open` requires, in the header), every challenge differs and the valid
/// proof is rejected. That a header which states another digest than the
/// pin does not open at all is in `only_the_pinned_bytes_open`.
#[test]
fn a_wrong_transcript_digest_rejects_the_valid_proof() {
    let Some(keys) = compact_keys() else { return };
    let (proof, inputs) = valid(G2);
    let mut blob = keys[G2].clone();
    let (_, stated_digest, ..) = offsets(&blob);
    blob[stated_digest] ^= 1;
    let verifier = Verifier::open_with_pin(&own_pin(G2, &blob), blob).unwrap();
    assert_eq!(verifier.verify(&proof, &inputs), Verdict::Invalid);
}

/// A well-formed key that differs from the published one in a single
/// coefficient, under its own hashes: the valid proof is invalid.
#[test]
fn a_key_with_one_coefficient_changed_rejects_the_valid_proof() {
    let Some(keys) = compact_keys() else { return };
    let (proof, inputs) = valid(G2);
    let mut blob = keys[G2].clone();
    let (.., values, _) = offsets(&blob);
    // The third most used coefficient, low byte.
    blob[values + 2 * 32] ^= 2;
    let verifier = Verifier::open_with_pin(&own_pin(G2, &blob), blob).unwrap();
    assert_eq!(verifier.verify(&proof, &inputs), Verdict::Invalid);
}

/// When reading the matrices fails after the key was opened, the answer
/// is a fault, never invalid and never valid, and stays one.
#[test]
fn a_key_that_cannot_be_read_is_a_fault_from_then_on() {
    let Some(keys) = compact_keys() else { return };
    let (proof, inputs) = valid(G2);
    let last = keys[G2].len() - 1;
    let (.., values, _) = offsets(&keys[G2]);
    for (label, range) in [
        // The last matrix now ends inside an integer.
        ("cut integer", last..last + 1),
        // A coefficient above the field's modulus (the top eight bytes of
        // its little-endian spelling).
        ("value out of range", values + 3 * 32 + 24..values + 4 * 32),
    ] {
        let mut blob = keys[G2].clone();
        for byte in &mut blob[range] {
            *byte |= 0x80;
            *byte |= 0x7f * u8::from(label == "value out of range");
        }
        // Not through assert_ne: it would print both keys.
        assert!(blob != keys[G2], "{label}");
        let verifier = Verifier::open_with_pin(&own_pin(G2, &blob), blob).unwrap();
        assert_eq!(verifier.verify(&proof, &inputs), Verdict::Fault, "{label}");
        assert_eq!(verifier.verify(&proof, &inputs), Verdict::Fault, "{label}");
        // Not even an answer that needs no key.
        assert_eq!(verifier.verify(&[], &[]), Verdict::Fault, "{label}");
    }
}

/// With the whole published key in unmodified Spartan2's own structure:
/// its transcript digest is the pinned one, `verify` of the patched
/// library still gives the vectors their verdicts, and at random points
/// its three matrix evaluations are the ones read from the compact key.
#[test]
fn spartan2_with_the_whole_key_agrees() {
    let Some(keys) = compact_keys() else { return };
    for generation in [G2, G3, G2_V2, G3_V2] {
        let pin = &PINS[generation];
        let options = || bincode::DefaultOptions::new().with_fixint_encoding();
        let key: SpartanVerifierKey<E> = options()
            .reject_trailing_bytes()
            .deserialize(&fs::read(published_path(pin).unwrap()).unwrap())
            .unwrap();
        assert_eq!(key.digest().unwrap(), pin.transcript_digest);

        let (proof, inputs) = valid(generation);
        let decoded: R1CSSNARK<E> = options().deserialize(&proof).unwrap();
        let values = decoded.verify(&key).unwrap();
        assert_eq!(values.len() * 32, inputs.len());
        let mut changed = proof.clone();
        changed[proof.len() / 2] ^= 1;
        let decoded: Option<R1CSSNARK<E>> = options().deserialize(&changed).ok();
        assert!(decoded.is_none_or(|proof| proof.verify(&key).is_err()));

        let compact = compact::parse(&keys[generation]).unwrap();
        // The ten sizes end the head: num_cons first, then four sizes
        // before padding, then num_shared, num_precommitted and num_rest.
        let size = |index: usize| {
            let at = compact.head.len() - 80 + index * 8;
            u64::from_le_bytes(compact.head[at..at + 8].try_into().unwrap())
        };
        let (num_cons, num_vars) = (size(0), size(5) + size(6) + size(7));
        let (x_len, y_len) = (num_cons.ilog2() as usize, num_vars.ilog2() as usize + 1);
        for point in 0..4 {
            let seed = 100 * generation as u64 + point;
            let (mut r_x, mut r_y) = (scalars(seed, x_len), scalars(seed + 50, y_len));
            if point == 3 {
                // A point with zeros and ones among the challenges.
                (r_x[0], r_x[x_len - 1], r_y[0], r_y[y_len - 1]) =
                    (Scalar::ZERO, Scalar::ONE, Scalar::ONE, Scalar::ZERO);
            }
            assert_eq!(
                compact.evaluate(&r_x, &r_y).unwrap(),
                R1CSSNARK::<E>::matrix_evals(&key, &r_x, &r_y),
                "generation {generation} point {point}"
            );
        }
    }
}
