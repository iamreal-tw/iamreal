//! The ballot code (spec/ballot.md, ADR-0042): the 31 bytes a card signs
//! the second time when it votes, in place of a declaration code. It states
//! "this card votes for this card face in this vote scope". The first
//! message is the vote scope string (spec/scope.md, "Vote scopes").

use crate::base32;
use crate::challenge::parse_challenge;
use crate::date::Date;
use crate::hash::Sha256;
use crate::scope::{ProofLog, vote_scope_month};

pub const BALLOT_CODE_LENGTH: usize = 31;
pub const MAX_FACE_ID_LENGTH: usize = 32;

const VERSION_TAG: &[u8] = b"iamreal-ballot-v1";

/// Whether `face` is a face ID: 1 to 32 characters of a-z, 0-9, `-`.
pub fn is_face_id(face: &[u8]) -> bool {
    (1..=MAX_FACE_ID_LENGTH).contains(&face.len())
        && face
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// The text hashed: the tag, the scope string, the face ID and the
/// challenge, separated by LF, without a trailing LF. `None` when a part
/// contains a line feed, so that the text would have another reading.
pub fn ballot_preimage(scope_string: &[u8], face: &[u8], challenge: &[u8]) -> Option<Vec<u8>> {
    let parts = [scope_string, face, challenge];
    if parts.iter().any(|part| part.contains(&b'\n')) {
        return None;
    }
    Some(join(scope_string, face, challenge))
}

/// The four lines, as they are.
fn join(scope_string: &[u8], face: &[u8], challenge: &[u8]) -> Vec<u8> {
    [VERSION_TAG, scope_string, face, challenge].join(&b'\n')
}

/// `V` followed by the first 30 base32 characters of `digest`.
fn code_of(digest: [u8; 32]) -> [u8; BALLOT_CODE_LENGTH] {
    let mut code = [b'V'; BALLOT_CODE_LENGTH];
    code[1..].copy_from_slice(&base32::encode(&digest).as_bytes()[..30]);
    code
}

/// `V` followed by the first 30 base32 characters of SHA-256(preimage).
/// It reads no format: [`check_ballot`] does.
pub fn ballot_code(
    scope_string: &[u8],
    face: &[u8],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Option<[u8; BALLOT_CODE_LENGTH]> {
    Some(code_of(hash.sha256(&ballot_preimage(
        scope_string,
        face,
        challenge,
    )?)))
}

/// Why the device makes no ballot of these values.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BallotProblem {
    /// Not a vote scope string of the site the app is built for.
    ScopeString,
    /// Not a face ID.
    Face,
    /// Not a challenge in its one spelling.
    Challenge,
    /// The challenge's date is not in the month of the vote scope string.
    Month,
}

/// The device's check of what a ballot is made of, before the card signs
/// its ballot code and before the proof: the values are in their formats
/// (spec/ballot.md, "Fields"), the vote scope string is one of `log`'s, and
/// the challenge's date is in its month (check 3 of "Verifying a ballot"),
/// so that the ballot can be valid. Gives the challenge's date, the date of
/// the ballot. Whether the face is in the list of card faces, and whether
/// the month is the current one, are for the server.
pub fn check_ballot(
    log: ProofLog,
    scope_string: &[u8],
    face: &[u8],
    challenge: &[u8],
) -> Result<Date, BallotProblem> {
    let month = vote_scope_month(log, scope_string).ok_or(BallotProblem::ScopeString)?;
    if !is_face_id(face) {
        return Err(BallotProblem::Face);
    }
    let date = parse_challenge(challenge).ok_or(BallotProblem::Challenge)?;
    if month.contains(date) {
        Ok(date)
    } else {
        Err(BallotProblem::Month)
    }
}

/// What the device makes for the card to sign as a ballot's second
/// message: [`check_ballot`], then the ballot code. Gives the ballot's date
/// and its code. The C function that gives the code and the one that makes
/// the proof both call this, so they refuse the same values.
pub fn device_ballot_code(
    log: ProofLog,
    scope_string: &[u8],
    face: &[u8],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Result<(Date, [u8; BALLOT_CODE_LENGTH]), BallotProblem> {
    let date = check_ballot(log, scope_string, face, challenge)?;
    // The formats checked leave no line feed in any of the three.
    let digest = hash.sha256(&join(scope_string, face, challenge));
    Ok((date, code_of(digest)))
}
