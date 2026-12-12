//! The scoped ID (spec/scoped-id.md): computed from the card's signature
//! over the scope string, written as text, and its short ID.

use crate::base32;
use crate::field::Fe;
use crate::hash::Sha256;

pub const SIGNATURE_LENGTH: usize = 256;
pub const SCOPED_ID_TEXT_LENGTH: usize = 52;
/// The length of the short ID.
pub const SHORT_ID_LENGTH: usize = 10;

/// Hash the fixed-width signature, retaining any leading zeros.
pub fn scoped_id(signature: &[u8; SIGNATURE_LENGTH], hash: &mut impl Sha256) -> Fe {
    const TAG: &[u8] = b"iamreal/scoped-id/v2\0";
    let mut preimage = [0; TAG.len() + SIGNATURE_LENGTH];
    preimage[..TAG.len()].copy_from_slice(TAG);
    preimage[TAG.len()..].copy_from_slice(signature);
    let digest = hash.sha256(&preimage);
    crate::wipe(&mut preimage);
    let mut id = [0; 32];
    id[1..].copy_from_slice(&digest[..31]);
    id
}

/// The text form: the 32 bytes little-endian, base32, 52 characters.
/// `None` if `id` is at least 2^248.
pub fn scoped_id_text(id: &Fe) -> Option<String> {
    if id[0] != 0 {
        return None;
    }
    let mut le = *id;
    le.reverse();
    Some(base32::encode(&le))
}

/// The strict reading: 52 characters, one spelling, below 2^248.
pub fn parse_scoped_id(text: &[u8]) -> Option<Fe> {
    let mut id: Fe = base32::decode_strict(text, 32)?.try_into().ok()?;
    id.reverse();
    (id[0] == 0).then_some(id)
}

/// The first 10 characters of a scoped ID's text form; `None` for a text
/// shorter than that, which is not a scoped ID (protocol/ returns the
/// shorter text as it is).
pub fn short_id(text: &str) -> Option<&str> {
    text.get(..SHORT_ID_LENGTH)
}

/// A short ID as typed in a URL: read without regard to case, with `O`
/// read as `0` and `I` and `L` as `1`. After that it must be exactly 10
/// characters of the alphabet. For URLs only, never for records.
pub fn read_short_id_in_url(typed: &[u8]) -> Option<String> {
    if typed.len() != SHORT_ID_LENGTH {
        return None;
    }
    typed
        .iter()
        .map(|c| {
            let read = match c.to_ascii_uppercase() {
                b'O' => b'0',
                b'I' | b'L' => b'1',
                upper => upper,
            };
            base32::value_of(read).map(|_| read as char)
        })
        .collect()
}
