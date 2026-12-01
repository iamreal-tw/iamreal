//! The scope string (spec/scope.md, ADR-0007, ADR-0017). The public proof log
//! is one scope, shared by every public platform. The device signs the
//! scope string of its proof log from the table below and never takes one
//! from a server response (ADR-0016, ADR-0035).

use crate::date::Date;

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

/// A month that has a vote scope: from 2026-12 to 2049-12, the last month
/// a challenge can be dated in (spec/scope.md, "Vote scopes"; ADR-0042).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct VoteMonth {
    year: u16,
    month: u8,
}

impl VoteMonth {
    /// The month, or `None` if it has no vote scope.
    pub fn new(year: u16, month: u8) -> Option<VoteMonth> {
        let m = VoteMonth { year, month };
        let first = VoteMonth {
            year: 2026,
            month: 12,
        };
        let last = VoteMonth {
            year: 2049,
            month: 12,
        };
        ((1..=12).contains(&month) && first <= m && m <= last).then_some(m)
    }

    /// The month of a date (a date in Taiwan, as every date of the
    /// specification), or `None` if that month has no vote scope.
    pub fn of(date: Date) -> Option<VoteMonth> {
        VoteMonth::new(date.year(), date.month())
    }

    /// Whether `date` is in this month.
    pub fn contains(self, date: Date) -> bool {
        date.year() == self.year && date.month() == self.month
    }
}

/// `YYYY-MM`.
impl std::fmt::Display for VoteMonth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:04}-{:02}", self.year, self.month)
    }
}

/// The name a vote scope string starts with. The ballot logs of a site
/// are those of its proof log, and an app is built for one of the two
/// (ADR-0036), so [`ProofLog`] names them too.
fn vote_scope_name(log: ProofLog) -> &'static [u8] {
    match log {
        ProofLog::Production => b"iamreal",
        ProofLog::Test => b"iamreal-test",
    }
}

/// The vote scope string a card signs for a ballot of `log` in `month`:
/// `<name>:faces-YYYY-MM:0`, padded with `_` to 31 bytes.
pub fn vote_scope_string(log: ProofLog, month: VoteMonth) -> [u8; SCOPE_STRING_LENGTH] {
    let mut text = Vec::with_capacity(SCOPE_STRING_LENGTH);
    text.extend_from_slice(vote_scope_name(log));
    text.extend_from_slice(format!(":faces-{month}:0").as_bytes());
    let mut string = [b'_'; SCOPE_STRING_LENGTH];
    // The longest, `iamreal-test:faces-YYYY-MM:0`, is 28 bytes.
    string[..text.len()].copy_from_slice(&text);
    string
}

/// The month of `scope_string` if it is a vote scope string of `log`, in
/// its exact spelling; `None` otherwise.
pub fn vote_scope_month(log: ProofLog, scope_string: &[u8]) -> Option<VoteMonth> {
    let rest = scope_string
        .strip_prefix(vote_scope_name(log))?
        .strip_prefix(b":faces-")?;
    let digits = |bytes: &[u8]| -> Option<u16> {
        bytes.iter().try_fold(0u16, |n, c| {
            c.is_ascii_digit().then(|| n * 10 + u16::from(c - b'0'))
        })
    };
    if rest.len() < 7 || rest[4] != b'-' {
        return None;
    }
    let month = VoteMonth::new(
        digits(&rest[..4])?,
        u8::try_from(digits(&rest[5..7])?).ok()?,
    )?;
    (vote_scope_string(log, month) == scope_string).then_some(month)
}
