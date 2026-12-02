//! A like (spec/like.md, ADR-0042) through the C functions, the way an app
//! calls them: the like scope string, the like code, and the proof of the
//! like, made with the circuits and verification keys of a card proof. The
//! test cards are those of spec/vectors/like-inputs.json.
//!
//! The common reference string is not in the repository:
//! `./fetch-crs.sh` downloads it to `vendor/crs/` and checks it.
//!
//! With `IAMREAL_BB` naming a bb 6.0.0 executable, each proof is also
//! verified by `bb verify` under the key in `verifier/vk/`.

mod common;

use std::path::{Path, PathBuf};
use std::process::Command;

use base64::Engine;
use common::{TestSha256, cases, hex, repo_file, text, unhex, vectors};
use iamreal_device_checks::declaration_code::declaration_code;
use iamreal_device_checks::field::pack31;
use iamreal_device_checks::issuers::IssuerName;
use iamreal_device_checks::like::like_code;
use iamreal_device_checks::scope::{ProofLog, scope_string};
use iamreal_device_checks::scoped_id::scoped_id_text;
use iamreal_device_core::artifacts;
use iamreal_device_core::session::{self, Trust};
use iamreal_device_core::{
    IDC_ERR_ARGUMENT, IDC_ERR_INPUT, IDC_ERR_REFUSED, IDC_OK, IDC_PROOF_LOG_PRODUCTION,
    IDC_PROOF_LOG_TEST, IdcBuf, idc_buf_free, idc_like_code, idc_like_scope_string,
    idc_session_add_certificate, idc_session_build_tree, idc_session_check_artifacts,
    idc_session_check_certificates, idc_session_check_challenge, idc_session_check_crl,
    idc_session_choose_crl, idc_session_close, idc_session_like_request,
    idc_session_records_request, proof,
};
use serde_json::{Value, json};
use sha2::Digest;

fn sha256(bytes: &[u8]) -> [u8; 32] {
    sha2::Sha256::digest(bytes).into()
}

/// Noon in Taiwan on a date `YYYY-MM-DD`, in seconds since 1970.
fn noon(date: &str) -> i64 {
    let number = |range: std::ops::Range<usize>| date[range].parse::<i64>().unwrap();
    let days =
        iamreal_device_checks::date::days_from_civil(number(0..4), number(5..7), number(8..10));
    days * 86_400 + 4 * 3_600
}

fn empty() -> IdcBuf {
    IdcBuf {
        ptr: std::ptr::null_mut(),
        len: 0,
    }
}

/// The bytes a function gave, and the buffer given back; with any code
/// but `IDC_OK` there are no bytes.
fn bytes(code: i32, mut out: IdcBuf) -> Result<Vec<u8>, i32> {
    if code != IDC_OK {
        assert!(out.ptr.is_null() && out.len == 0, "no bytes with an error");
        return Err(code);
    }
    let bytes = unsafe { std::slice::from_raw_parts(out.ptr, out.len) }.to_vec();
    unsafe { idc_buf_free(&mut out) };
    Ok(bytes)
}

fn finish(code: i32, out: IdcBuf) -> Result<Value, i32> {
    bytes(code, out).map(|b| serde_json::from_slice(&b).expect("JSON"))
}

fn like_scope_string(proof_log: u32, face: &str) -> Result<Vec<u8>, i32> {
    let mut out = empty();
    let code = unsafe { idc_like_scope_string(proof_log, face.as_ptr(), face.len(), &mut out) };
    bytes(code, out)
}

fn like_code_of(proof_log: u32, scope: &str, challenge: &str) -> Result<Vec<u8>, i32> {
    let mut out = empty();
    let code = unsafe {
        idc_like_code(
            proof_log,
            scope.as_ptr(),
            scope.len(),
            challenge.as_ptr(),
            challenge.len(),
            &mut out,
        )
    };
    bytes(code, out)
}

/// The four files an app carries.
struct Files {
    circuit: Vec<u8>,
    verification_key: Vec<u8>,
    crs_g1: Vec<u8>,
    crs_g2: Vec<u8>,
}

fn files_of(circuit: &str) -> Files {
    let crs = |name: &str| {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../vendor/crs")
            .join(name);
        std::fs::read(path).expect("the common reference string: run ./fetch-crs.sh first")
    };
    Files {
        circuit: repo_file(&format!("web/circuits/{circuit}.json")),
        verification_key: repo_file(&format!("verifier/vk/{circuit}.vk")),
        crs_g1: crs("bn254_g1_compressed_2p18.dat"),
        crs_g2: crs("bn254_g2.dat"),
    }
}

/// What a like gives the last step.
#[derive(Clone, Copy)]
struct Like<'a> {
    scope_string: &'a str,
    challenge: &'a str,
    scope_signature: &'a [u8],
    like_code_signature: &'a [u8],
}

/// A session, closed when the test is done with it.
struct Session(u64);

impl Drop for Session {
    fn drop(&mut self) {
        idc_session_close(self.0);
    }
}

impl Session {
    fn check_challenge(&self, now: i64, challenge: &str) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_check_challenge(self.0, now, challenge.as_ptr(), challenge.len(), &mut out)
        };
        finish(code, out)
    }

    fn like_request(&self, files: &Files, l: Like<'_>) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_like_request(
                self.0,
                files.circuit.as_ptr(),
                files.circuit.len(),
                files.verification_key.as_ptr(),
                files.verification_key.len(),
                files.crs_g1.as_ptr(),
                files.crs_g1.len(),
                files.crs_g2.as_ptr(),
                files.crs_g2.len(),
                l.scope_string.as_ptr(),
                l.scope_string.len(),
                l.challenge.as_ptr(),
                l.challenge.len(),
                l.scope_signature.as_ptr(),
                l.scope_signature.len(),
                l.like_code_signature.as_ptr(),
                l.like_code_signature.len(),
                &mut out,
            )
        };
        finish(code, out)
    }
}

/// One case of like-inputs.json.
struct Card {
    label: String,
    proof_log: ProofLog,
    issuers: Vec<(IssuerName, Vec<u8>)>,
    issuer: String,
    certificate: Vec<u8>,
    crl: Vec<u8>,
    smt_root: String,
    now: i64,
    face: String,
    scope_string: String,
    challenge: String,
    scope_signature: Vec<u8>,
    like_code: String,
    like_code_signature: Vec<u8>,
    public_inputs: Vec<[u8; 32]>,
    files: Files,
}

/// The face ID in a like scope string: between `:like-` and the next `:`.
fn face_of(scope_string: &str) -> String {
    let rest = &scope_string[scope_string.find(":like-").expect("a like scope string") + 6..];
    rest[..rest.find(':').unwrap()].to_string()
}

fn cards() -> Vec<Card> {
    let v = vectors("like-inputs.json");
    let issuers: Vec<(IssuerName, Vec<u8>)> = cases(&v, "issuers")
        .iter()
        .map(|k| {
            (
                IssuerName::parse(text(k, "issuer")).expect("G2 or G3"),
                unhex(text(k, "modulus")),
            )
        })
        .collect();
    cases(&v, "cases")
        .iter()
        .map(|case| {
            let challenge = text(case, "challenge");
            Card {
                label: text(case, "label").to_string(),
                proof_log: match text(case, "like_log") {
                    "production" => ProofLog::Production,
                    _ => ProofLog::Test,
                },
                issuers: issuers.clone(),
                issuer: text(case, "issuer").to_string(),
                certificate: unhex(text(case, "certificate")),
                crl: unhex(text(case, "crl")),
                smt_root: text(case, "smt_root")[2..].to_string(),
                now: noon(&challenge[..10]),
                face: face_of(text(case, "scope_string")),
                scope_string: text(case, "scope_string").to_string(),
                challenge: challenge.to_string(),
                scope_signature: unhex(text(case, "scope_signature")),
                like_code: text(case, "like_code").to_string(),
                like_code_signature: unhex(text(case, "like_code_signature")),
                public_inputs: case["public_inputs"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|x| common::fe(x.as_str().unwrap()))
                    .collect(),
                files: files_of(text(case, "circuit")),
            }
        })
        .collect()
}

const CONFIG: &[u8] = br#"{"crl_max_age_days":7,"platforms":[]}"#;

impl Card {
    fn c_proof_log(&self) -> u32 {
        match self.proof_log {
            ProofLog::Production => IDC_PROOF_LOG_PRODUCTION,
            ProofLog::Test => IDC_PROOF_LOG_TEST,
        }
    }

    /// A session that trusts the vectors' test keys, after every check,
    /// with the card's challenge taken.
    fn passed(&self) -> Session {
        let session = Session(session::open(
            self.proof_log,
            Trust {
                issuers: self.issuers.clone(),
                artifacts: artifacts::BUILT_IN,
            },
        ));
        let ok = |code: i32, out: IdcBuf| {
            let result = finish(code, out).expect(&self.label);
            assert_eq!(result["ok"], true, "{}: {result}", self.label);
        };
        let der = &self.certificate;
        let code = unsafe { idc_session_add_certificate(session.0, der.as_ptr(), der.len()) };
        assert_eq!(code, IDC_OK);
        let mut out = empty();
        let code = unsafe { idc_session_check_certificates(session.0, self.now, &mut out) };
        ok(code, out);
        let index = format!(
            "{{\"issuer\":\"{}\",\"crl_number\":\"1\",\"sha256\":\"{}\",\"root\":\"{}\"}}\n",
            self.issuer,
            hex(&sha256(&self.crl)),
            "0".repeat(64),
        );
        let mut out = empty();
        let code =
            unsafe { idc_session_choose_crl(session.0, index.as_ptr(), index.len(), &mut out) };
        ok(code, out);
        let mut out = empty();
        let code = unsafe {
            idc_session_check_crl(
                session.0,
                self.crl.as_ptr(),
                self.crl.len(),
                CONFIG.as_ptr(),
                CONFIG.len(),
                std::ptr::null(),
                0,
                &mut out,
            )
        };
        ok(code, out);
        assert_eq!(idc_session_build_tree(session.0), IDC_OK);
        let f = &self.files;
        let code = unsafe {
            idc_session_check_artifacts(
                session.0,
                f.circuit.as_ptr(),
                f.circuit.len(),
                f.verification_key.as_ptr(),
                f.verification_key.len(),
                f.crs_g1.as_ptr(),
                f.crs_g1.len(),
                f.crs_g2.as_ptr(),
                f.crs_g2.len(),
            )
        };
        assert_eq!(code, IDC_OK);
        assert_eq!(
            session.check_challenge(self.now, &self.challenge),
            Ok(json!({ "ok": true })),
            "{}",
            self.label
        );
        session
    }

    fn like(&self) -> Like<'_> {
        Like {
            scope_string: &self.scope_string,
            challenge: &self.challenge,
            scope_signature: &self.scope_signature,
            like_code_signature: &self.like_code_signature,
        }
    }
}

/// Runs `bb verify` the way the Go verifier does (verifier/verify.go).
fn bb_verifies(bb: &str, dir: &Path, vk: &[u8], proof: &[u8], public_inputs: &[[u8; 32]]) -> bool {
    let crs = dir.join("crs");
    std::fs::create_dir_all(&crs).unwrap();
    // The one point of G1 a verifier needs: (1, 2).
    let mut point = [0u8; 64];
    (point[31], point[63]) = (1, 2);
    std::fs::write(crs.join("bn254_g1.dat"), point).unwrap();
    std::fs::write(dir.join("vk"), vk).unwrap();
    std::fs::write(dir.join("proof"), proof).unwrap();
    std::fs::write(dir.join("public_inputs"), public_inputs.concat()).unwrap();
    let output = Command::new(bb)
        .arg("verify")
        .args([Path::new("-k"), &dir.join("vk")])
        .args([Path::new("-p"), &dir.join("proof")])
        .args([Path::new("-i"), &dir.join("public_inputs")])
        .args([Path::new("-c"), &crs])
        .args(["-t", "noir-recursive"])
        .current_dir(dir)
        .output()
        .expect("IAMREAL_BB names an executable");
    output.status.success()
}

/// A directory for this test's files, under the build's own directory.
fn scratch(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn c_proof_log_of(scope_string: &str) -> u32 {
    if scope_string.starts_with("iamreal-test:") {
        IDC_PROOF_LOG_TEST
    } else {
        IDC_PROOF_LOG_PRODUCTION
    }
}

#[test]
fn the_like_scope_string_is_the_one_of_the_face() {
    let v = vectors("scope.json");
    for s in cases(&v, "like_scopes") {
        if !s["accepted"].as_bool().unwrap() {
            continue;
        }
        let string = text(s, "scope_string");
        assert_eq!(
            like_scope_string(c_proof_log_of(string), text(s, "face")).unwrap(),
            string.as_bytes()
        );
    }
    // What is not a face ID gets no like scope string: the card does not
    // sign it.
    for f in cases(&v, "faces") {
        if f["valid"].as_bool().unwrap() {
            continue;
        }
        let face = text(f, "face");
        for log in [IDC_PROOF_LOG_PRODUCTION, IDC_PROOF_LOG_TEST] {
            assert_eq!(like_scope_string(log, face), Err(IDC_ERR_INPUT), "{face:?}");
        }
    }
    assert_eq!(like_scope_string(2, "blue-magpie"), Err(IDC_ERR_ARGUMENT));
    assert_eq!(
        unsafe { idc_like_scope_string(IDC_PROOF_LOG_TEST, "a".as_ptr(), 1, std::ptr::null_mut()) },
        IDC_ERR_ARGUMENT
    );
}

#[test]
fn the_like_code_is_the_one_of_the_vectors() {
    let v = vectors("like.json");
    for c in cases(&v, "codes") {
        let scope = text(c, "scope_string");
        assert_eq!(
            like_code_of(c_proof_log_of(scope), scope, text(c, "challenge")).unwrap(),
            text(c, "like_code").as_bytes(),
            "{}",
            text(c, "label")
        );
    }
    let challenge = "2026-12-10.000G40R40M30E209185GR38E1W";
    let production = "iamreal:like-blue-magpie:0_____";
    let test = "iamreal-test:like-blue-magpie:0";
    for (log, scope, challenge) in [
        // A like scope string of the other site.
        (IDC_PROOF_LOG_PRODUCTION, test, challenge),
        (IDC_PROOF_LOG_TEST, production, challenge),
        // The scope string of a proof log, and the vote scope string of a
        // draft before likes.
        (
            IDC_PROOF_LOG_PRODUCTION,
            "iamreal:public:0_______________",
            challenge,
        ),
        (
            IDC_PROOF_LOG_PRODUCTION,
            "iamreal:faces-2026-12:0________",
            challenge,
        ),
        // Not a face ID, and another spelling.
        (
            IDC_PROOF_LOG_PRODUCTION,
            "iamreal:like-blue_magpie:0_____",
            challenge,
        ),
        (
            IDC_PROOF_LOG_PRODUCTION,
            "iamreal:like-blue-magpie:0____",
            challenge,
        ),
        // A challenge that is not in its one spelling.
        (
            IDC_PROOF_LOG_PRODUCTION,
            production,
            "2026-12-10.000G40R40M30E209185GR38E1W\n",
        ),
    ] {
        assert_eq!(
            like_code_of(log, scope, challenge),
            Err(IDC_ERR_INPUT),
            "{scope} {challenge}"
        );
    }
    assert_eq!(
        like_code_of(2, production, challenge),
        Err(IDC_ERR_ARGUMENT)
    );
}

#[test]
fn a_session_that_passed_every_check_gives_the_like_with_a_proof_that_verifies() {
    let cards = cards();
    assert!(cards.iter().any(|c| c.issuer == "G2"));
    assert!(cards.iter().any(|c| c.issuer == "G3"));
    let bb = std::env::var("IAMREAL_BB").ok().filter(|bb| !bb.is_empty());
    let dir = scratch("like");
    for (i, card) in cards.iter().enumerate() {
        let label = &card.label;
        // What the app asks the core for the card to sign.
        assert_eq!(
            like_scope_string(card.c_proof_log(), &card.face).unwrap(),
            card.scope_string.as_bytes()
        );
        assert_eq!(
            like_code_of(card.c_proof_log(), &card.scope_string, &card.challenge).unwrap(),
            card.like_code.as_bytes()
        );

        let session = card.passed();
        let started = std::time::Instant::now();
        let like = session
            .like_request(&card.files, card.like())
            .unwrap_or_else(|code| panic!("{label}: {code}"));
        println!("{label}: {:?}", started.elapsed());

        // The fields of a like (spec/like.md, "Fields"), and no other.
        let mut keys: Vec<&str> = like
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "challenge",
                "circuit",
                "issuer",
                "proof",
                "scope_string",
                "scoped_id",
                "smt_root"
            ]
        );
        let limbs = card.public_inputs.len() - 5;
        assert_eq!(text(&like, "scope_string"), card.scope_string);
        assert_eq!(
            text(&like, "scoped_id"),
            scoped_id_text(&card.public_inputs[limbs + 2]).unwrap(),
            "{label}"
        );
        assert_eq!(text(&like, "challenge"), card.challenge);
        assert_eq!(text(&like, "issuer"), card.issuer);
        assert_eq!(text(&like, "smt_root"), card.smt_root, "{label}");
        assert_eq!(
            text(&like, "circuit"),
            hex(&sha256(&card.files.verification_key))
        );
        let encoded = text(&like, "proof");
        assert_eq!(encoded.len(), 19_544);
        let made = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .expect("standard base64");
        assert_eq!(made.len(), 14_656);

        // The first message of the public inputs is the like scope string,
        // and the second the like code.
        assert_eq!(
            card.public_inputs[limbs + 3],
            pack31(card.scope_string.as_bytes().try_into().unwrap())
        );
        assert_eq!(
            card.public_inputs[limbs + 4],
            pack31(card.like_code.as_bytes().try_into().unwrap())
        );
        // The verification key of a card proof accepts the proof with the
        // vectors' public inputs, and with no other.
        let vk = &card.files.verification_key;
        assert_eq!(
            proof::verify(vk, &card.public_inputs, &made),
            Ok(true),
            "{label}"
        );
        for changed in [limbs, limbs + 1, limbs + 2, limbs + 3, limbs + 4] {
            let mut other = card.public_inputs.clone();
            other[changed][31] ^= 1;
            assert_eq!(
                proof::verify(vk, &other, &made),
                Ok(false),
                "{label}: input {changed}"
            );
        }
        // Nor as a declaration (spec/like.md, "A like is not a
        // declaration"): the scope string of the site's proof log and the
        // declaration code of an empty list with the same challenge; nor
        // with the like scope string kept and the declaration code in it
        // (tests/proof.rs has the other way round).
        let challenge = card.challenge.as_bytes();
        let public = scope_string(card.proof_log);
        let like_scope: &[u8; 31] = card.scope_string.as_bytes().try_into().unwrap();
        for scope in [public, like_scope] {
            let declared = declaration_code(scope, &[], challenge, &mut TestSha256).unwrap();
            assert_ne!(declared[0], card.like_code.as_bytes()[0]);
            let mut as_declaration = card.public_inputs.clone();
            as_declaration[limbs + 3] = pack31(scope);
            as_declaration[limbs + 4] = pack31(&declared);
            assert_eq!(
                proof::verify(vk, &as_declaration, &made),
                Ok(false),
                "{label}"
            );
        }
        // The like code it states is the one of its own scope string.
        assert_eq!(
            &like_code(like_scope, challenge, &mut TestSha256).unwrap(),
            card.like_code.as_bytes()
        );
        if let Some(bb) = &bb {
            let dir = dir.join(i.to_string());
            assert!(
                bb_verifies(bb, &dir, vk, &made, &card.public_inputs),
                "{label}: bb verify"
            );
        }

        // One proof for the card's signatures (spec/device-checks.md).
        assert_eq!(
            session.like_request(&card.files, card.like()),
            Err(IDC_ERR_REFUSED)
        );
        assert_eq!(
            session.check_challenge(card.now, &card.challenge),
            Err(IDC_ERR_REFUSED)
        );
        // Nor a declaration's: the challenge is spent whatever the proof
        // was for (tests/proof.rs has the other way round).
        let accounts = "[]";
        let mut out = empty();
        let code = unsafe {
            idc_session_records_request(
                session.0,
                card.files.circuit.as_ptr(),
                card.files.circuit.len(),
                card.files.verification_key.as_ptr(),
                card.files.verification_key.len(),
                card.files.crs_g1.as_ptr(),
                card.files.crs_g1.len(),
                card.files.crs_g2.as_ptr(),
                card.files.crs_g2.len(),
                accounts.as_ptr(),
                accounts.len(),
                card.challenge.as_ptr(),
                card.challenge.len(),
                card.scope_signature.as_ptr(),
                card.scope_signature.len(),
                card.like_code_signature.as_ptr(),
                card.like_code_signature.len(),
                &mut out,
            )
        };
        assert_eq!(finish(code, out), Err(IDC_ERR_REFUSED));
    }
    if bb.is_none() {
        println!("IAMREAL_BB is not set: bb verify was not run");
    }
}

#[test]
fn what_the_card_did_not_sign_gives_no_like() {
    let cards = cards();
    let card = &cards[0];
    let other = &cards[1];
    assert_ne!(card.proof_log, other.proof_log);

    // Before every check passed, and before the challenge is taken.
    let unchecked = Session(session::open(
        card.proof_log,
        Trust {
            issuers: card.issuers.clone(),
            artifacts: artifacts::BUILT_IN,
        },
    ));
    assert_eq!(
        unchecked.like_request(&card.files, card.like()),
        Err(IDC_ERR_REFUSED)
    );
    let session = card.passed();
    let another = format!("{}20", &card.challenge[..card.challenge.len() - 2]);
    assert_ne!(another, card.challenge);
    assert_eq!(
        session.like_request(
            &card.files,
            Like {
                challenge: &another,
                ..card.like()
            }
        ),
        Err(IDC_ERR_REFUSED)
    );

    let refused = |like: Like<'_>| session.like_request(&card.files, like);
    let another_face =
        String::from_utf8(like_scope_string(card.c_proof_log(), "leopard-cat").unwrap()).unwrap();
    assert_ne!(another_face, card.scope_string);
    let not_a_face = card.scope_string.replacen("blue", "Blue", 1);
    let wrong = [
        // Another face: the card signed the like scope string of its own.
        Like {
            scope_string: &another_face,
            ..card.like()
        },
        Like {
            scope_string: &not_a_face,
            ..card.like()
        },
        // The like scope string of the other site.
        Like {
            scope_string: &other.scope_string,
            ..card.like()
        },
        // The scope string of the proof log.
        Like {
            scope_string: std::str::from_utf8(scope_string(card.proof_log)).unwrap(),
            ..card.like()
        },
        // The signatures the wrong way round, and another card's.
        Like {
            scope_signature: &card.like_code_signature,
            like_code_signature: &card.scope_signature,
            ..card.like()
        },
        Like {
            scope_signature: &other.scope_signature,
            like_code_signature: &other.like_code_signature,
            ..card.like()
        },
    ];
    for like in wrong {
        assert_eq!(refused(like), Err(IDC_ERR_INPUT), "{}", like.scope_string);
    }
    // Nothing was computed: the challenge is not spent, and the like the
    // card signed is made.
    assert!(refused(card.like()).is_ok());
}
