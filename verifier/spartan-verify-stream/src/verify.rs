//! A verifier exists only for a compact key whose bytes match a pin, and
//! says "valid" by one path only.

use crate::{E, FIELD_BYTES, Result, Scalar, compact, pins::Pin};
use bincode::Options;
use ff::PrimeField;
use sha2::{Digest, Sha256};
use spartan2::{
    errors::SpartanError,
    zk_spartan::{R1CSSNARK, SpartanVerifierKey},
};
use std::{
    cell::Cell,
    io::Cursor,
    panic::{AssertUnwindSafe, catch_unwind},
};

type Proof = R1CSSNARK<E>;
type Key = SpartanVerifierKey<E>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Valid,
    Invalid,
    /// Reading the key failed after it had been checked. Not a statement
    /// about the proof: the verifier must be discarded.
    Fault,
}

pub struct Verifier {
    /// The compact key. Checked against the pin in `open` and never
    /// written afterwards.
    blob: Box<[u8]>,
    /// The published key's head with three empty matrices, carrying the
    /// pinned transcript digest.
    head: Key,
    proof_len: usize,
    input_count: usize,
    faulted: Cell<bool>,
}

/// A key with the published head and three empty matrices. Spartan2 reads
/// the generators and the sizes from it, and absorbs `transcript_digest`.
fn head_key(head: &[u8], transcript_digest: [u8; 32]) -> Result<Key> {
    let mut bytes = head.to_vec();
    for _ in 0..3 {
        // data: none; indices: none; indptr: [0]; cols: 0
        for word in [0u64, 0, 1, 0, 0] {
            bytes.extend_from_slice(&word.to_le_bytes());
        }
    }
    let key: Key = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .reject_trailing_bytes()
        .deserialize(&bytes)?;
    // Never `key.digest()` before this: it would compute and keep the
    // digest of the key with empty matrices.
    key.restore_digest_unchecked(transcript_digest)?;
    Ok(key)
}

/// As `spartan-verify` decodes it: one spelling, no bytes left over.
fn decode_proof(proof: &[u8]) -> Option<Proof> {
    let mut input = Cursor::new(proof);
    let decoded: Proof = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(proof.len() as u64)
        .deserialize_from(&mut input)
        .ok()?;
    (input.position() == proof.len() as u64).then_some(decoded)
}

fn values_match(values: &[Scalar], expected: &[u8]) -> bool {
    values.len() * FIELD_BYTES == expected.len()
        && values
            .iter()
            .zip(expected.as_chunks::<FIELD_BYTES>().0)
            .all(|(value, bytes)| value.to_repr().as_ref().iter().rev().eq(bytes))
}

impl Verifier {
    /// Takes the compact key's bytes. Returns a verifier only when their
    /// length and SHA-256 are the pinned ones and the two digests the
    /// header states are the pinned ones. The transcript digest comes from
    /// the pin, never from the bytes.
    pub fn open(pin: &Pin, blob: Vec<u8>) -> Result<Verifier> {
        let blob = blob.into_boxed_slice();
        if blob.len() != pin.compact_len {
            return Err("compact key is not of the pinned length".into());
        }
        if <[u8; 32]>::from(Sha256::digest(&blob)) != pin.compact_sha256 {
            return Err("compact key SHA-256 mismatch".into());
        }
        let key = compact::parse(&blob)?;
        if key.sha256 != pin.published_sha256 || key.transcript_digest != pin.transcript_digest {
            return Err("compact key is of another verification key".into());
        }
        let head = head_key(key.head, pin.transcript_digest)?;
        Ok(Verifier {
            blob,
            head,
            proof_len: pin.proof_len,
            input_count: pin.input_count,
            faulted: Cell::new(false),
        })
    }

    /// `Valid` only when the proof decodes in its one spelling, all three
    /// matrices were read to the end without an error, Spartan2 accepted
    /// with their evaluations, and the public values it returned are
    /// `inputs` byte for byte.
    pub fn verify(&self, proof: &[u8], inputs: &[u8]) -> Verdict {
        if self.faulted.get() {
            return Verdict::Fault;
        }
        let verdict = self.verify_once(proof, inputs);
        if verdict == Verdict::Fault {
            self.faulted.set(true);
        }
        verdict
    }

    fn verify_once(&self, proof: &[u8], inputs: &[u8]) -> Verdict {
        if proof.len() != self.proof_len || inputs.len() != self.input_count * FIELD_BYTES {
            return Verdict::Invalid;
        }
        let Ok(key) = compact::parse(&self.blob) else {
            return Verdict::Fault;
        };
        // Some(true): the matrices were read to the end. Some(false):
        // reading them failed.
        let mut read = None;
        // Upstream can panic when the proof does not have the expected
        // shape; `spartan-verify` answers invalid then, and so does this
        // (where panics unwind: in the wasm build a panic ends the
        // instance). A panic while reading the key is a fault instead.
        let accepted = catch_unwind(AssertUnwindSafe(|| {
            let proof = decode_proof(proof)?;
            let values = proof
                .verify_with_matrix_evals(&self.head, |r_x, r_y| {
                    let evals = catch_unwind(AssertUnwindSafe(|| key.evaluate(r_x, r_y)));
                    match evals {
                        Ok(Ok(evals)) => {
                            read = Some(true);
                            Ok(evals)
                        }
                        _ => {
                            read = Some(false);
                            Err(SpartanError::InvalidIndex)
                        }
                    }
                })
                .ok()?;
            Some(values_match(&values, inputs))
        }));
        match (read, accepted) {
            (Some(false), _) => Verdict::Fault,
            (Some(true), Ok(Some(true))) => Verdict::Valid,
            // Spartan2 accepted without asking for the matrices.
            (None, Ok(Some(true))) => Verdict::Fault,
            _ => Verdict::Invalid,
        }
    }
}
