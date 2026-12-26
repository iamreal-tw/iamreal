//! Verifies a Spartan2 card proof while reading the verification key's
//! three matrices once, in order, without holding them as field elements.
//! Everything except the matrices' evaluations at (r_x, r_y) runs in
//! Spartan2. README.md says what must hold and where each rule is tested.

pub mod compact;
mod eval;
pub mod pins;
#[cfg(not(target_arch = "wasm32"))]
pub mod published;
#[cfg(not(target_arch = "wasm32"))]
pub mod serve;
mod verify;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use eval::Evaluator;
pub use verify::{Verdict, Verifier};

use spartan2::{provider::T256HyraxEngine, traits::Engine};

pub type E = T256HyraxEngine;
pub type Scalar = <E as Engine>::Scalar;

pub const FIELD_BYTES: usize = 32;

pub type Error = Box<dyn std::error::Error + Send + Sync>;
pub type Result<T> = std::result::Result<T, Error>;

/// Fixed-width little-endian bincode, as the pinned key writer uses.
pub fn scalar_from_bytes(bytes: &[u8; FIELD_BYTES]) -> Result<Scalar> {
    use bincode::Options;
    let value: Scalar = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .reject_trailing_bytes()
        .deserialize(bytes)?;
    // The key's SHA-256 covers these bytes, so a second spelling of the
    // same value would be a different key.
    let again = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .serialize(&value)?;
    if again != bytes {
        return Err("field element is not in its one serialized form".into());
    }
    Ok(value)
}
