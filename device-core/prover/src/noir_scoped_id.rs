//! The scoped ID returned by the current Noir circuit.

use iamreal_device_checks::field::Fe;
use iamreal_device_checks::hash::{HashFailed, Poseidon2};
use iamreal_device_checks::scoped_id::SIGNATURE_LENGTH;
use iamreal_device_checks::wipe;

const LIMBS: usize = 18;
/// A limb is 120 bits: 15 bytes.
const LIMB_BYTES: usize = 15;

/// The 18 limbs of 120 bits of a signature read as a big-endian integer,
/// least significant first.
pub fn signature_limbs(signature: &[u8; SIGNATURE_LENGTH]) -> [Fe; LIMBS] {
    let mut limbs = [[0u8; 32]; LIMBS];
    let mut end = SIGNATURE_LENGTH;
    for limb in &mut limbs {
        // The last limb has the one byte left: 17 × 15 = 255.
        let start = end.saturating_sub(LIMB_BYTES);
        limb[32 - (end - start)..].copy_from_slice(&signature[start..end]);
        end = start;
    }
    limbs
}

/// `state = 0; for each limb: state = Poseidon2(state, limb)`. The
/// signature must already be known to be below the card's modulus (the
/// circuit requires it; a larger one gives no proof).
pub fn scoped_id(
    signature: &[u8; SIGNATURE_LENGTH],
    hash: &mut impl Poseidon2,
) -> Result<Fe, HashFailed> {
    let mut limbs = signature_limbs(signature);
    let mut state: Result<Fe, HashFailed> = Ok([0u8; 32]);
    for limb in &limbs {
        state = state.and_then(|s| {
            let mut inputs = [s, *limb];
            let next = hash.poseidon2(&inputs);
            for input in &mut inputs {
                wipe(input);
            }
            next
        });
    }
    // The limbs are the signature, and every state before the last is
    // computed from it. What the caller's hash copied is the caller's to
    // wipe; if that hash panics, nothing here is wiped.
    for limb in &mut limbs {
        wipe(limb);
    }
    state
}
