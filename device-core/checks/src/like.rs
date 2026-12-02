//! The like code (spec/like.md, ADR-0042): the 31 bytes a card signs the
//! second time when it likes a card face, in place of a declaration code.
//! It states "this card likes the card face of this like scope". The first
//! message is the like scope string (spec/scope.md, "Like scopes"), which
//! names the face; the like code has no face of its own.

use crate::base32;
use crate::challenge::parse_challenge;
use crate::date::Date;
use crate::hash::Sha256;
use crate::scope::{ProofLog, like_scope_face};

pub const LIKE_CODE_LENGTH: usize = 31;

const VERSION_TAG: &[u8] = b"iamreal-like-v1";

/// The text hashed: the tag, the scope string and the challenge, separated
/// by LF, without a trailing LF. `None` when a part contains a line feed,
/// so that the text would have another reading.
pub fn like_preimage(scope_string: &[u8], challenge: &[u8]) -> Option<Vec<u8>> {
    if scope_string.contains(&b'\n') || challenge.contains(&b'\n') {
        return None;
    }
    Some(join(scope_string, challenge))
}

/// The three lines, as they are.
fn join(scope_string: &[u8], challenge: &[u8]) -> Vec<u8> {
    [VERSION_TAG, scope_string, challenge].join(&b'\n')
}

/// `L` followed by the first 30 base32 characters of `digest`.
fn code_of(digest: [u8; 32]) -> [u8; LIKE_CODE_LENGTH] {
    let mut code = [b'L'; LIKE_CODE_LENGTH];
    code[1..].copy_from_slice(&base32::encode(&digest).as_bytes()[..30]);
    code
}

/// `L` followed by the first 30 base32 characters of SHA-256(preimage).
/// It reads no format: [`check_like`] does.
pub fn like_code(
    scope_string: &[u8],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Option<[u8; LIKE_CODE_LENGTH]> {
    Some(code_of(
        hash.sha256(&like_preimage(scope_string, challenge)?),
    ))
}

/// Why the device makes no like of these values.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LikeProblem {
    /// Not a like scope string of the site the app is built for.
    ScopeString,
    /// Not a challenge in its one spelling.
    Challenge,
}

/// The device's check of what a like is made of, before the card signs its
/// like code and before the proof: the like scope string is one of `log`'s
/// and the challenge is in its one spelling (spec/like.md, "Fields"). Gives
/// the challenge's date, the date of the like. Whether the face is in the
/// list of card faces is for the server.
pub fn check_like(
    log: ProofLog,
    scope_string: &[u8],
    challenge: &[u8],
) -> Result<Date, LikeProblem> {
    like_scope_face(log, scope_string).ok_or(LikeProblem::ScopeString)?;
    parse_challenge(challenge).ok_or(LikeProblem::Challenge)
}

/// What the device makes for the card to sign as a like's second message:
/// [`check_like`], then the like code. Gives the like's date and its code.
/// The C function that gives the code and the one that makes the proof
/// both call this, so they refuse the same values.
pub fn device_like_code(
    log: ProofLog,
    scope_string: &[u8],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Result<(Date, [u8; LIKE_CODE_LENGTH]), LikeProblem> {
    let date = check_like(log, scope_string, challenge)?;
    // The formats checked leave no line feed in either.
    let digest = hash.sha256(&join(scope_string, challenge));
    Ok((date, code_of(digest)))
}
