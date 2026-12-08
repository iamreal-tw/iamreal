//! The declaration code (spec/declaration-code.md): the 31 bytes the card
//! signs the second time. It states the card's whole list of accounts, at
//! most one on each platform, in ascending order of the platform ID.

use crate::base32;
use crate::hash::Sha256;

pub const DECLARATION_CODE_LENGTH: usize = 31;

const VERSION_TAG: &[u8] = b"iamreal-declaration-v1";

/// One account of a record's list (spec/record.md, "The account list").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Account<'a> {
    pub platform: &'a str,
    pub username: &'a str,
    pub salt: &'a str,
}

/// Why a preimage is not built: two different inputs would give one text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreimageError {
    /// A scope string, platform ID, username or challenge contains a line feed.
    LineFeed,
    /// A platform ID contains `:`.
    ColonInPlatform,
    /// The list is not in ascending order of platform, or names one twice.
    NotAscending,
    InvalidSalt,
    InvalidCommitment,
}

/// Canonical account commitment from spec/declaration-code.md.
pub fn account_commitment(
    a: &Account<'_>,
    hash: &mut impl Sha256,
) -> Result<String, PreimageError> {
    if base32::decode_strict(a.salt.as_bytes(), 16).is_none() {
        return Err(PreimageError::InvalidSalt);
    }
    let preimage = format!(
        "iamreal-account-v1\n{}:{}\n{}",
        a.platform, a.username, a.salt
    );
    use std::fmt::Write;
    let mut commitment = String::with_capacity(64);
    for byte in hash.sha256(preimage.as_bytes()) {
        write!(commitment, "{byte:02x}").unwrap();
    }
    Ok(commitment)
}

/// A published list may keep only the commitment for an account.
#[derive(Clone, Copy)]
pub enum PublishedAccount<'a> {
    Full(Account<'a>),
    Redacted {
        platform: &'a str,
        commitment: &'a str,
    },
}

pub fn valid_commitment(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The text hashed: the tag, the scope string, one line per account, the
/// challenge, separated by LF, without a trailing LF.
pub fn declaration_preimage(
    scope_string: &[u8],
    accounts: &[Account<'_>],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Result<Vec<u8>, PreimageError> {
    let entries: Vec<_> = accounts
        .iter()
        .copied()
        .map(PublishedAccount::Full)
        .collect();
    published_preimage(scope_string, &entries, challenge, hash)
}

pub fn published_preimage(
    scope_string: &[u8],
    accounts: &[PublishedAccount<'_>],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Result<Vec<u8>, PreimageError> {
    if scope_string.contains(&b'\n') || challenge.contains(&b'\n') {
        return Err(PreimageError::LineFeed);
    }
    let mut text = Vec::from(VERSION_TAG);
    text.push(b'\n');
    text.extend_from_slice(scope_string);
    text.push(b'\n');
    let mut previous = None;
    for &account in accounts {
        let (platform, commitment) = match account {
            PublishedAccount::Full(a) => {
                if a.username.contains('\n') {
                    return Err(PreimageError::LineFeed);
                }
                (
                    a.platform,
                    std::borrow::Cow::Owned(account_commitment(&a, hash)?),
                )
            }
            PublishedAccount::Redacted {
                platform,
                commitment,
            } => {
                if !valid_commitment(commitment) {
                    return Err(PreimageError::InvalidCommitment);
                }
                (platform, std::borrow::Cow::Borrowed(commitment))
            }
        };
        if platform.contains('\n') {
            return Err(PreimageError::LineFeed);
        }
        if platform.contains(':') {
            return Err(PreimageError::ColonInPlatform);
        }
        if previous.is_some_and(|p| p >= platform) {
            return Err(PreimageError::NotAscending);
        }
        previous = Some(platform);
        text.extend_from_slice(platform.as_bytes());
        text.push(b':');
        text.extend_from_slice(commitment.as_bytes());
        text.push(b'\n');
    }
    text.extend_from_slice(challenge);
    Ok(text)
}

/// `D` followed by the first 30 base32 characters of SHA-256(preimage).
pub fn declaration_code(
    scope_string: &[u8],
    accounts: &[Account<'_>],
    challenge: &[u8],
    hash: &mut impl Sha256,
) -> Result<[u8; DECLARATION_CODE_LENGTH], PreimageError> {
    let preimage = declaration_preimage(scope_string, accounts, challenge, hash)?;
    let digest = hash.sha256(&preimage);
    let mut code = [b'D'; DECLARATION_CODE_LENGTH];
    code[1..].copy_from_slice(&base32::encode(&digest).as_bytes()[..30]);
    Ok(code)
}
