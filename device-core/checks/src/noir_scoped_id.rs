//! The text range of records proved by the current Noir circuit.

use crate::base32;
use crate::field::{Fe, is_field_element};

/// The text form: the 32 bytes little-endian, base32, 52 characters.
/// `None` if `id` is not a field element.
pub fn scoped_id_text(id: &Fe) -> Option<String> {
    if !is_field_element(id) {
        return None;
    }
    let mut le = *id;
    le.reverse();
    Some(base32::encode(&le))
}

/// The strict reading: 52 characters, one spelling, below the field modulus.
pub fn parse_scoped_id(text: &[u8]) -> Option<Fe> {
    let mut id: Fe = base32::decode_strict(text, 32)?.try_into().ok()?;
    id.reverse();
    is_field_element(&id).then_some(id)
}
