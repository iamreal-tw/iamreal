//! Face IDs, like scope strings and the like code (spec/scope.md, "Face ID"
//! and "Like scopes"; spec/like.md, "Like code"; ADR-0042) against
//! spec/vectors/scope.json and like.json. The proof of a like is in
//! prover/tests/like.rs.

use iamreal_device_checks::date::Date;
use iamreal_device_checks::declaration_code::{Account, declaration_code};
use iamreal_device_checks::field::pack31;
use iamreal_device_checks::hash::Sha256;
use iamreal_device_checks::like::{
    LikeProblem, check_like, device_like_code, like_code, like_preimage,
};
use iamreal_device_checks::scope::{
    ProofLog, accepts, is_face_id, like_scope_face, like_scope_string, scope_string,
};
use serde_json::Value;

mod common;
use common::{TestSha256, hex, list, text, vectors};

fn cases<'a>(v: &'a Value, key: &str) -> &'a Vec<Value> {
    list(&v[key], key)
}

/// The like logs of a site are production ones or test ones like its
/// proof log: an app is built for one of the two (ADR-0036).
fn like_log(v: &Value) -> ProofLog {
    match text(v, "like_log") {
        "production" => ProofLog::Production,
        "test" => ProofLog::Test,
        other => panic!("like log {other}"),
    }
}

const BOTH: [ProofLog; 2] = [ProofLog::Production, ProofLog::Test];

#[test]
fn scope_json_faces() {
    let v = vectors("scope.json");
    for f in cases(&v, "faces") {
        let face = text(f, "face");
        let valid = f["valid"].as_bool().unwrap();
        assert_eq!(is_face_id(face.as_bytes()), valid, "{face:?}");
        // A face ID has a like scope string in both kinds of like log, and
        // anything else has none: the card is never asked to sign it.
        for log in BOTH {
            let string = like_scope_string(log, face.as_bytes());
            assert_eq!(string.is_some(), valid, "{face:?}");
            if let Some(string) = string {
                assert_eq!(like_scope_face(log, &string), Some(face.as_bytes()));
            }
        }
    }
    // 11 characters under the test name fill the 31 bytes, without padding.
    assert_eq!(
        &like_scope_string(ProofLog::Test, b"blue-magpie").unwrap(),
        b"iamreal-test:like-blue-magpie:0"
    );
}

#[test]
fn scope_json_like_scopes() {
    let v = vectors("scope.json");
    for s in cases(&v, "like_scopes") {
        let string = text(s, "scope_string");
        let log = like_log(s);
        if s["accepted"].as_bool().unwrap() {
            let face = text(s, "face");
            assert_eq!(
                like_scope_face(log, string.as_bytes()),
                Some(face.as_bytes()),
                "{string}"
            );
            assert_eq!(
                &like_scope_string(log, face.as_bytes()).unwrap(),
                string.as_bytes()
            );
            assert_eq!(
                format!("0x{}", hex(&pack31(string.as_bytes().try_into().unwrap()))),
                text(s, "scope_packed")
            );
            // No proof log accepts a like scope string, and the like logs
            // of the other kind do not either.
            assert!(!accepts(ProofLog::Production, string.as_bytes()));
            assert!(!accepts(ProofLog::Test, string.as_bytes()));
            let other = match log {
                ProofLog::Production => ProofLog::Test,
                ProofLog::Test => ProofLog::Production,
            };
            assert_eq!(like_scope_face(other, string.as_bytes()), None);
        } else {
            let reason = text(s, "reason");
            assert_eq!(like_scope_face(log, string.as_bytes()), None, "{reason}");
        }
    }
}

#[test]
fn like_json_codes() {
    let v = vectors("like.json");
    for c in cases(&v, "codes") {
        let label = text(c, "label");
        let (scope, challenge) = (
            text(c, "scope_string").as_bytes(),
            text(c, "challenge").as_bytes(),
        );
        let preimage = like_preimage(scope, challenge).expect(label);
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
        let code = like_code(scope, challenge, &mut TestSha256).expect(label);
        assert_eq!(
            std::str::from_utf8(&code).unwrap(),
            text(c, "like_code"),
            "{label}"
        );
        assert_eq!(
            format!("0x{}", hex(&pack31(&code))),
            text(c, "like_code_packed"),
            "{label}"
        );
        // What the device would make of the case: the same code.
        let log = if scope.starts_with(b"iamreal-test:") {
            ProofLog::Test
        } else {
            ProofLog::Production
        };
        assert_eq!(
            device_like_code(log, scope, challenge, &mut TestSha256).map(|(_, code)| code),
            Ok(code),
            "{label}"
        );
    }
}

/// A like code is never a declaration code: for the scope string and the
/// challenge of the first case, the declaration codes of the vectors'
/// lists, none of them that like code, and none starting with its `L`.
#[test]
fn like_json_declaration_codes() {
    let v = vectors("like.json");
    let first = &cases(&v, "codes")[0];
    let (scope, challenge) = (
        text(first, "scope_string").as_bytes(),
        text(first, "challenge").as_bytes(),
    );
    let like = text(first, "like_code");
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
        let code = std::str::from_utf8(&code).unwrap();
        assert_eq!(code, text(d, "declaration_code"));
        assert_ne!(code, like);
        assert_ne!(code.as_bytes()[0], like.as_bytes()[0]);
    }
}

#[test]
fn a_preimage_with_two_readings_is_not_built() {
    let scope = b"iamreal:like-blue-magpie:0_____";
    let challenge = b"2026-12-10.000G40R40M30E209185GR38E1W";
    assert!(like_preimage(scope, b"2026-12-10.000G40R40M30E209185GR38E1W\n").is_none());
    assert!(
        like_code(
            b"iamreal:like-blue\nmagpie:0_____",
            challenge,
            &mut TestSha256
        )
        .is_none()
    );
}

/// What the device checks before a card signs a like code, and again before
/// it makes the proof: the like scope string is one of its site's, and the
/// challenge is in its one spelling. The date of the challenge is the like's,
/// whatever it is.
#[test]
fn the_device_makes_only_a_like_of_its_site() {
    let production = like_scope_string(ProofLog::Production, b"blue-magpie").unwrap();
    let test = like_scope_string(ProofLog::Test, b"blue-magpie").unwrap();
    let challenge = b"2026-12-10.000G40R40M30E209185GR38E1W";
    let december = Date::parse(b"2026-12-10").unwrap();
    assert_eq!(
        check_like(ProofLog::Production, &production, challenge),
        Ok(december)
    );
    assert_eq!(check_like(ProofLog::Test, &test, challenge), Ok(december));
    // With the code: the example of spec/like.md.
    assert_eq!(
        device_like_code(
            ProofLog::Production,
            &production,
            challenge,
            &mut TestSha256
        ),
        Ok((december, *b"L56RQC9KS06C4Z68PFSED8PJPT0E4M1"))
    );
    // A like scope has no month: a challenge of any date makes a like.
    let january = b"2027-01-20.000G40R40M30E209185GR38E1W";
    assert_eq!(
        check_like(ProofLog::Production, &production, january),
        Ok(Date::parse(b"2027-01-20").unwrap())
    );
    // A like scope string of the other site, the scope string of a proof
    // log, another spelling, or a face that is not a face ID.
    for (log, scope) in [
        (ProofLog::Production, &test[..]),
        (ProofLog::Test, &production[..]),
        (
            ProofLog::Production,
            &scope_string(ProofLog::Production)[..],
        ),
        (ProofLog::Test, &scope_string(ProofLog::Test)[..]),
        (ProofLog::Production, b"iamreal:like-blue-magpie:0____"),
        (ProofLog::Production, b"iamreal:like-Blue-magpie:0_____"),
        (ProofLog::Production, b"iamreal:like-magpie-:0_________"),
        (ProofLog::Production, b"iamreal:faces-2026-12:0________"),
    ] {
        assert_eq!(
            check_like(log, scope, challenge),
            Err(LikeProblem::ScopeString),
            "{}",
            String::from_utf8_lossy(scope)
        );
        assert_eq!(
            device_like_code(log, scope, challenge, &mut TestSha256),
            Err(LikeProblem::ScopeString)
        );
    }
    assert_eq!(
        check_like(
            ProofLog::Production,
            &production,
            b"2026-12-10.000g40r40m30e209185gr38e1w"
        ),
        Err(LikeProblem::Challenge)
    );
    assert_eq!(
        check_like(ProofLog::Production, &production, b"2026-12-10"),
        Err(LikeProblem::Challenge)
    );
}
