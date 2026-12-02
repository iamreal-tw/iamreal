//! The scope string (spec/scope.md, ADR-0007, ADR-0017). The public proof log
//! is one scope, shared by every public platform. The device signs the
//! scope string of its proof log from the table below and never takes one
//! from a server response (ADR-0016, ADR-0035).

/// Which proof log: the production one, or a test log.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProofLog {
    Production,
    Test,
}

pub const SCOPE_STRING_LENGTH: usize = 31;

/// The open scope string of each proof log (spec/scope.md, "Accepted scopes").
const PRODUCTION: &[u8; SCOPE_STRING_LENGTH] = b"iamreal:public:0_______________";
const TEST: &[u8; SCOPE_STRING_LENGTH] = b"iamreal-test:public:0__________";

/// The scope string a card signs for `proof_log`.
pub fn scope_string(proof_log: ProofLog) -> &'static [u8; SCOPE_STRING_LENGTH] {
    match proof_log {
        ProofLog::Production => PRODUCTION,
        ProofLog::Test => TEST,
    }
}

/// Whether `proof_log` accepts `scope_string`, in its exact spelling.
pub fn accepts(proof_log: ProofLog, scope_string: &[u8]) -> bool {
    self::scope_string(proof_log) == scope_string
}

/// The longest face ID (spec/scope.md, "Face ID").
pub const MAX_FACE_ID_LENGTH: usize = 11;

/// Whether `face` is a face ID (spec/scope.md, "Face ID"): 1 to 11
/// characters of a-z, 0-9, `-`, the first and the last a-z or 0-9.
pub fn is_face_id(face: &[u8]) -> bool {
    let letter_or_digit = |c: &u8| c.is_ascii_lowercase() || c.is_ascii_digit();
    (1..=MAX_FACE_ID_LENGTH).contains(&face.len())
        && face.iter().all(|c| letter_or_digit(c) || *c == b'-')
        && face.first().is_some_and(letter_or_digit)
        && face.last().is_some_and(letter_or_digit)
}

/// The name a like scope string starts with. The like logs of a site are
/// production ones or test ones like its proof log, and an app is built for
/// one of the two (ADR-0036), so [`ProofLog`] names them too.
fn like_scope_name(log: ProofLog) -> &'static [u8] {
    match log {
        ProofLog::Production => b"iamreal",
        ProofLog::Test => b"iamreal-test",
    }
}

/// The like scope string of the card face `face` for the like logs of
/// `log` (spec/scope.md, "Like scopes"): `<name>:like-<face>:0`, padded with
/// `_` to 31 bytes. `None` when `face` is not a face ID.
pub fn like_scope_string(log: ProofLog, face: &[u8]) -> Option<[u8; SCOPE_STRING_LENGTH]> {
    if !is_face_id(face) {
        return None;
    }
    let text = [like_scope_name(log), b":like-", face, b":0"].concat();
    let mut string = [b'_'; SCOPE_STRING_LENGTH];
    // The longest, `iamreal-test:like-` with 11 characters and `:0`, is 31
    // bytes.
    string[..text.len()].copy_from_slice(&text);
    Some(string)
}

/// The face ID of `scope_string` if it is a like scope string of `log`, in
/// its exact spelling; `None` otherwise.
pub fn like_scope_face(log: ProofLog, scope_string: &[u8]) -> Option<&[u8]> {
    let rest = scope_string
        .strip_prefix(like_scope_name(log))?
        .strip_prefix(b":like-")?;
    // A face ID has no `:`, so the first one ends it.
    let face = &rest[..rest.iter().position(|c| *c == b':')?];
    (like_scope_string(log, face)? == scope_string).then_some(face)
}
