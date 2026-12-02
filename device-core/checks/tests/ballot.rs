//! Vote scope strings and the ballot code (spec/scope.md, "Vote scopes";
//! spec/ballot.md, both retired; ADR-0042) against device-core/retired-vectors/,
//! copies of the vectors the Go tests also keep. The proof of a ballot is in prover/tests/.

use iamreal_device_checks::ballot::{
    BallotProblem, ballot_code, ballot_preimage, check_ballot, device_ballot_code, is_face_id,
};
use iamreal_device_checks::date::Date;
use iamreal_device_checks::declaration_code::{Account, declaration_code};
use iamreal_device_checks::field::pack31;
use iamreal_device_checks::hash::Sha256;
use iamreal_device_checks::scope::{
    ProofLog, VoteMonth, accepts, scope_string, vote_scope_month, vote_scope_string,
};
use serde_json::Value;

mod common;
use common::{TestSha256, hex, list, text, vectors};

fn cases<'a>(v: &'a Value, key: &str) -> &'a Vec<Value> {
    list(&v[key], key)
}

/// The ballot logs of a site are those of its proof log: an app is built
/// for one of the two (ADR-0036).
fn ballot_log(v: &Value) -> ProofLog {
    match text(v, "ballot_log") {
        "production" => ProofLog::Production,
        "test" => ProofLog::Test,
        other => panic!("ballot log {other}"),
    }
}

fn month(text: &str) -> VoteMonth {
    let year = text[..4].parse().unwrap();
    let month = text[5..].parse().unwrap();
    VoteMonth::new(year, month).unwrap_or_else(|| panic!("{text} has a vote scope"))
}

#[test]
fn scope_json_vote_scopes() {
    let v = vectors("../../device-core/retired-vectors/vote-scopes.json");
    for s in cases(&v, "vote_scopes") {
        let string = text(s, "scope_string");
        let log = ballot_log(s);
        let reason = s["reason"].as_str().unwrap_or("accepted");
        if s["accepted"].as_bool().unwrap() {
            // No proof log accepts a vote scope string.
            assert!(!accepts(ProofLog::Production, string.as_bytes()));
            assert!(!accepts(ProofLog::Test, string.as_bytes()));
            let m = month(text(s, "month"));
            assert_eq!(
                vote_scope_month(log, string.as_bytes()),
                Some(m),
                "{string}"
            );
            assert_eq!(&vote_scope_string(log, m), string.as_bytes());
            assert_eq!(m.to_string(), text(s, "month"));
            assert_eq!(
                format!("0x{}", hex(&pack31(&vote_scope_string(log, m)))),
                text(s, "scope_packed")
            );
        } else {
            assert_eq!(vote_scope_month(log, string.as_bytes()), None, "{reason}");
        }
    }
}

#[test]
fn the_months_with_a_vote_scope() {
    assert_eq!(VoteMonth::new(2026, 11), None);
    assert!(VoteMonth::new(2026, 12).is_some());
    assert!(VoteMonth::new(2049, 12).is_some());
    assert_eq!(VoteMonth::new(2050, 1), None);
    assert_eq!(VoteMonth::new(2027, 0), None);
    assert_eq!(VoteMonth::new(2027, 13), None);
}

#[test]
fn ballot_json_faces() {
    let v = vectors("../../device-core/retired-vectors/ballot.json");
    for f in cases(&v, "faces") {
        let face = text(f, "face");
        assert_eq!(
            is_face_id(face.as_bytes()),
            f["valid"].as_bool().unwrap(),
            "{face:?}"
        );
    }
}

#[test]
fn ballot_json_codes() {
    let v = vectors("../../device-core/retired-vectors/ballot.json");
    for c in cases(&v, "codes") {
        let label = text(c, "label");
        let (scope, face, challenge) = (
            text(c, "scope_string").as_bytes(),
            text(c, "face").as_bytes(),
            text(c, "challenge").as_bytes(),
        );
        let preimage = ballot_preimage(scope, face, challenge).expect(label);
        assert_eq!(
            String::from_utf8(preimage.clone()).unwrap(),
            text(c, "preimage"),
            "{label}"
        );
        assert_eq!(
            hex(&TestSha256.sha256(&preimage)),
            text(c, "preimage_sha256"),
            "{label}"
        );
        let code = ballot_code(scope, face, challenge, &mut TestSha256).expect(label);
        assert_eq!(
            std::str::from_utf8(&code).unwrap(),
            text(c, "ballot_code"),
            "{label}"
        );
        assert_eq!(
            format!("0x{}", hex(&pack31(&code))),
            text(c, "ballot_code_packed"),
            "{label}"
        );
    }
}

/// A ballot code is never a declaration code: for the scope string and the
/// challenge of the case whose face is `alice`, the declaration codes of the
/// vectors' lists, none of them that ballot code.
#[test]
fn ballot_json_declaration_codes() {
    let v = vectors("../../device-core/retired-vectors/ballot.json");
    let alice = cases(&v, "codes")
        .iter()
        .find(|c| c["face"] == "alice")
        .expect("the case of alice");
    let (scope, challenge) = (
        text(alice, "scope_string").as_bytes(),
        text(alice, "challenge").as_bytes(),
    );
    for d in cases(&v, "declaration_codes") {
        let accounts: Vec<Account<'_>> = d["accounts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| Account {
                platform: text(a, "platform"),
                username: text(a, "username"),
            })
            .collect();
        let code = declaration_code(scope, &accounts, challenge, &mut TestSha256).unwrap();
        assert_eq!(
            std::str::from_utf8(&code).unwrap(),
            text(d, "declaration_code")
        );
        assert_ne!(
            std::str::from_utf8(&code).unwrap(),
            text(alice, "ballot_code")
        );
    }
}

#[test]
fn a_preimage_with_two_readings_is_not_built() {
    let scope = b"iamreal:faces-2026-12:0________";
    let challenge = b"2026-12-10.000G40R40M30E209185GR38E1W";
    assert!(ballot_preimage(scope, b"blue-magpie\nleopard-cat", challenge).is_none());
    assert!(
        ballot_preimage(
            scope,
            b"blue-magpie",
            b"2026-12-10.000G40R40M30E209185GR38E1W\n"
        )
        .is_none()
    );
    assert!(
        ballot_code(
            b"iamreal:faces-2026-12:0\n_______",
            b"a",
            challenge,
            &mut TestSha256
        )
        .is_none()
    );
}

/// What the device checks before a card signs a ballot code, and again
/// before it makes the proof: a ballot it would make is well formed and
/// passes check 3 of spec/ballot.md (its date is in its month).
#[test]
fn the_device_makes_only_a_ballot_that_can_be_valid() {
    let production = vote_scope_string(ProofLog::Production, VoteMonth::new(2026, 12).unwrap());
    let test = vote_scope_string(ProofLog::Test, VoteMonth::new(2026, 12).unwrap());
    let challenge = b"2026-12-10.000G40R40M30E209185GR38E1W";
    let check = |log, scope: &[u8], face: &[u8], challenge: &[u8]| {
        check_ballot(log, scope, face, challenge)
    };
    assert_eq!(
        check(ProofLog::Production, &production, b"blue-magpie", challenge),
        Ok(Date::parse(b"2026-12-10").unwrap())
    );
    assert_eq!(
        check(ProofLog::Test, &test, b"blue-magpie", challenge),
        Ok(Date::parse(b"2026-12-10").unwrap())
    );
    // With the code: the example of spec/ballot.md.
    assert_eq!(
        device_ballot_code(
            ProofLog::Production,
            &production,
            b"blue-magpie",
            challenge,
            &mut TestSha256
        ),
        Ok((
            Date::parse(b"2026-12-10").unwrap(),
            *b"V8DY50X5ZP9HE0EHDA5945P0V4FGHY4"
        ))
    );
    assert_eq!(
        device_ballot_code(
            ProofLog::Production,
            &test,
            b"blue-magpie",
            challenge,
            &mut TestSha256
        ),
        Err(BallotProblem::ScopeString)
    );
    // A vote scope string of the other site, or no vote scope string.
    assert_eq!(
        check(ProofLog::Production, &test, b"blue-magpie", challenge),
        Err(BallotProblem::ScopeString)
    );
    assert_eq!(
        check(ProofLog::Test, &production, b"blue-magpie", challenge),
        Err(BallotProblem::ScopeString)
    );
    assert_eq!(
        check(
            ProofLog::Production,
            scope_string(ProofLog::Production),
            b"blue-magpie",
            challenge
        ),
        Err(BallotProblem::ScopeString)
    );
    assert_eq!(
        check(ProofLog::Production, &production, b"Blue-magpie", challenge),
        Err(BallotProblem::Face)
    );
    assert_eq!(
        check(ProofLog::Production, &production, b"", challenge),
        Err(BallotProblem::Face)
    );
    assert_eq!(
        check(
            ProofLog::Production,
            &production,
            b"blue-magpie",
            b"2026-12-10.000g40r40m30e209185gr38e1w"
        ),
        Err(BallotProblem::Challenge)
    );
    // The last challenge of a month and the vote scope of the next one,
    // and the other way round.
    let january = vote_scope_string(ProofLog::Production, VoteMonth::new(2027, 1).unwrap());
    assert_eq!(
        check(
            ProofLog::Production,
            &january,
            b"blue-magpie",
            b"2026-12-31.000G40R40M30E209185GR38E1W"
        ),
        Err(BallotProblem::Month)
    );
    assert_eq!(
        check(
            ProofLog::Production,
            &production,
            b"blue-magpie",
            b"2027-01-01.000G40R40M30E209185GR38E1W"
        ),
        Err(BallotProblem::Month)
    );
}
