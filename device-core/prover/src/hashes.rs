//! SHA-256 for the device checks that take it from their caller.

use iamreal_device_checks::hash::Sha256;
use sha2::Digest;

pub struct Sha2;

impl Sha256 for Sha2 {
    fn sha256(&mut self, data: &[u8]) -> [u8; 32] {
        sha2::Sha256::digest(data).into()
    }
}
