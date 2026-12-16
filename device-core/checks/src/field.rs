//! The 32-byte form of a public input (spec/proof-verification.md).

/// A field element as a public input is written: 32 bytes, big-endian.
pub type Fe = [u8; 32];

/// A small integer as a field element.
pub fn fe_of_u64(x: u64) -> Fe {
    let mut out = [0u8; 32];
    out[24..].copy_from_slice(&x.to_be_bytes());
    out
}

/// Packs 31 bytes as `b[0] + b[1]·256 + … + b[30]·256^30` (spec/scope.md,
/// "Packing"). The packed value always fits in the Tom-256 field.
pub fn pack31(bytes: &[u8; 31]) -> Fe {
    let mut out = [0u8; 32];
    for (i, b) in bytes.iter().enumerate() {
        out[31 - i] = *b;
    }
    out
}
