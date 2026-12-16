//! The text format of scoped IDs from the frozen Noir circuit.

use iamreal_device_checks::base32;
use iamreal_device_checks::field::Fe;

/// The BN254 scalar field modulus.
pub(super) const MODULUS: Fe = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

/// Whether the 32 big-endian bytes are an integer below the modulus.
pub(super) fn is_field_element(x: &Fe) -> bool {
    *x < MODULUS
}

/// The text form: the 32 bytes little-endian, base32, 52 characters.
/// `None` if `id` is not a field element.
pub(super) fn scoped_id_text(id: &Fe) -> Option<String> {
    if !is_field_element(id) {
        return None;
    }
    let mut le = *id;
    le.reverse();
    Some(base32::encode(&le))
}

/// The strict reading: 52 characters, one spelling, below the field modulus.
pub(super) fn parse_scoped_id(text: &[u8]) -> Option<Fe> {
    let mut id: Fe = base32::decode_strict(text, 32)?.try_into().ok()?;
    id.reverse();
    is_field_element(&id).then_some(id)
}
