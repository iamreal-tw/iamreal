//! SHA-256 provided by the caller and errors from field hashing.

/// SHA-256 of `data`.
pub trait Sha256 {
    fn sha256(&mut self, data: &[u8]) -> [u8; 32];
}

/// The field hash did not give a result.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HashFailed;
