//! A ballot (spec/ballot.md, ADR-0042) through the C functions, the way an
//! app calls them: the vote scope string, the ballot code, and the proof of
//! the ballot, made with the circuits and verification keys of a card
//! proof. The test cards are those of spec/vectors/ballot-inputs.json.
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
use common::{cases, hex, repo_file, text, unhex, vectors};
use iamreal_device_checks::challenge::parse_challenge;
use iamreal_device_checks::field::pack31;
use iamreal_device_checks::issuers::IssuerName;
use iamreal_device_checks::scope::{ProofLog, vote_scope_month};
use iamreal_device_checks::scoped_id::scoped_id_text;
use iamreal_device_core::artifacts;
use iamreal_device_core::session::{self, Trust};
use iamreal_device_core::{
    IDC_ERR_ARGUMENT, IDC_ERR_INPUT, IDC_ERR_REFUSED, IDC_OK, IDC_PROOF_LOG_PRODUCTION,
    IDC_PROOF_LOG_TEST, IdcBuf, idc_ballot_code, idc_buf_free, idc_session_add_certificate,
    idc_session_ballot_request, idc_session_build_tree, idc_session_check_artifacts,
    idc_session_check_certificates, idc_session_check_challenge, idc_session_check_crl,
    idc_session_choose_crl, idc_session_close, idc_session_records_request, idc_vote_scope_string,
    proof,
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

fn vote_scope_string(proof_log: u32, now: i64) -> Result<Vec<u8>, i32> {
    let mut out = empty();
    let code = unsafe { idc_vote_scope_string(proof_log, now, &mut out) };
    bytes(code, out)
}

fn ballot_code(proof_log: u32, scope: &str, face: &str, challenge: &str) -> Result<Vec<u8>, i32> {
    let mut out = empty();
    let code = unsafe {
        idc_ballot_code(
            proof_log,
            scope.as_ptr(),
            scope.len(),
            face.as_ptr(),
            face.len(),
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

/// What a ballot gives the last step.
#[derive(Clone, Copy)]
struct Ballot<'a> {
    scope_string: &'a str,
    face: &'a str,
    challenge: &'a str,
    scope_signature: &'a [u8],
    ballot_code_signature: &'a [u8],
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

    fn ballot_request(&self, files: &Files, b: Ballot<'_>) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_ballot_request(
                self.0,
                files.circuit.as_ptr(),
                files.circuit.len(),
                files.verification_key.as_ptr(),
                files.verification_key.len(),
                files.crs_g1.as_ptr(),
                files.crs_g1.len(),
                files.crs_g2.as_ptr(),
                files.crs_g2.len(),
                b.scope_string.as_ptr(),
                b.scope_string.len(),
                b.face.as_ptr(),
                b.face.len(),
                b.challenge.as_ptr(),
                b.challenge.len(),
                b.scope_signature.as_ptr(),
                b.scope_signature.len(),
                b.ballot_code_signature.as_ptr(),
                b.ballot_code_signature.len(),
                &mut out,
            )
        };
        finish(code, out)
    }
}

/// One case of ballot-inputs.json.
struct Card {
    label: String,
    proof_log: ProofLog,
    issuers: Vec<(IssuerName, Vec<u8>)>,
    issuer: String,
    certificate: Vec<u8>,
    crl: Vec<u8>,
    smt_root: String,
    now: i64,
    scope_string: String,
    face: String,
    challenge: String,
    scope_signature: Vec<u8>,
    ballot_code: String,
    ballot_code_signature: Vec<u8>,
    public_inputs: Vec<[u8; 32]>,
    files: Files,
}

fn cards() -> Vec<Card> {
    let v = vectors("../../device-core/retired-vectors/ballot-inputs.json");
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
                proof_log: match text(case, "ballot_log") {
                    "production" => ProofLog::Production,
                    _ => ProofLog::Test,
                },
                issuers: issuers.clone(),
                issuer: text(case, "issuer").to_string(),
                certificate: unhex(text(case, "certificate")),
                crl: unhex(text(case, "crl")),
                smt_root: text(case, "smt_root")[2..].to_string(),
                now: noon(&challenge[..10]),
                scope_string: text(case, "scope_string").to_string(),
                face: text(case, "face").to_string(),
                challenge: challenge.to_string(),
                scope_signature: unhex(text(case, "scope_signature")),
                ballot_code: text(case, "ballot_code").to_string(),
                ballot_code_signature: unhex(text(case, "ballot_code_signature")),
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

    fn ballot(&self) -> Ballot<'_> {
        Ballot {
            scope_string: &self.scope_string,
            face: &self.face,
            challenge: &self.challenge,
            scope_signature: &self.scope_signature,
            ballot_code_signature: &self.ballot_code_signature,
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

#[test]
fn the_vote_scope_string_is_the_one_of_the_month_in_taiwan() {
    let production = |now| vote_scope_string(IDC_PROOF_LOG_PRODUCTION, now);
    let test = |now| vote_scope_string(IDC_PROOF_LOG_TEST, now);
    assert_eq!(
        production(noon("2026-12-10")).unwrap(),
        b"iamreal:faces-2026-12:0________"
    );
    assert_eq!(
        test(noon("2026-12-10")).unwrap(),
        b"iamreal-test:faces-2026-12:0___"
    );
    // 2026-12-31T16:00:00Z is 2027-01-01 at midnight in Taiwan.
    let new_year = noon("2027-01-01") - 4 * 3_600 - 8 * 3_600;
    assert_eq!(
        production(new_year - 1).unwrap(),
        b"iamreal:faces-2026-12:0________"
    );
    assert_eq!(
        production(new_year).unwrap(),
        b"iamreal:faces-2027-01:0________"
    );
    // A month without a vote scope: the phone's clock is wrong.
    assert_eq!(production(noon("2026-11-30")), Err(IDC_ERR_ARGUMENT));
    assert_eq!(production(0), Err(IDC_ERR_ARGUMENT));
    assert_eq!(production(i64::MAX), Err(IDC_ERR_ARGUMENT));
    assert_eq!(
        vote_scope_string(2, noon("2026-12-10")),
        Err(IDC_ERR_ARGUMENT)
    );
    assert_eq!(
        unsafe { idc_vote_scope_string(IDC_PROOF_LOG_TEST, 0, std::ptr::null_mut()) },
        IDC_ERR_ARGUMENT
    );
}

#[test]
fn the_ballot_code_is_the_one_of_the_vectors() {
    let v = vectors("../../device-core/retired-vectors/ballot.json");
    for c in cases(&v, "codes") {
        let scope = text(c, "scope_string");
        let log = if scope.starts_with("iamreal-test:") {
            IDC_PROOF_LOG_TEST
        } else {
            IDC_PROOF_LOG_PRODUCTION
        };
        let code = ballot_code(log, scope, text(c, "face"), text(c, "challenge"));
        let month = vote_scope_month(
            if log == IDC_PROOF_LOG_TEST {
                ProofLog::Test
            } else {
                ProofLog::Production
            },
            scope.as_bytes(),
        )
        .unwrap();
        let date = parse_challenge(text(c, "challenge").as_bytes()).unwrap();
        if !month.contains(date) {
            // A challenge dated outside the month of the vote scope
            // string: a ballot that check 3 makes invalid is not made.
            assert_eq!(code, Err(IDC_ERR_INPUT));
        } else {
            assert_eq!(
                code.unwrap(),
                text(c, "ballot_code").as_bytes(),
                "{}",
                text(c, "label")
            );
        }
    }
    let challenge = "2026-12-10.000G40R40M30E209185GR38E1W";
    let production = "iamreal:faces-2026-12:0________";
    let test = "iamreal-test:faces-2026-12:0___";
    let input = |log, scope, face, challenge| ballot_code(log, scope, face, challenge);
    assert_eq!(
        input(IDC_PROOF_LOG_PRODUCTION, test, "blue-magpie", challenge),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        input(IDC_PROOF_LOG_TEST, production, "blue-magpie", challenge),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        input(
            IDC_PROOF_LOG_PRODUCTION,
            "iamreal:public:0_______________",
            "blue-magpie",
            challenge
        ),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        input(
            IDC_PROOF_LOG_PRODUCTION,
            production,
            "blue_magpie",
            challenge
        ),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        input(
            IDC_PROOF_LOG_PRODUCTION,
            production,
            "blue-magpie",
            "2026-12-10.000G40R40M30E209185GR38E1W\n"
        ),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        input(2, production, "blue-magpie", challenge),
        Err(IDC_ERR_ARGUMENT)
    );
}

#[test]
fn a_session_that_passed_every_check_gives_the_ballot_with_a_proof_that_verifies() {
    let cards = cards();
    assert!(cards.iter().any(|c| c.issuer == "G2"));
    assert!(cards.iter().any(|c| c.issuer == "G3"));
    let bb = std::env::var("IAMREAL_BB").ok().filter(|bb| !bb.is_empty());
    let dir = scratch("ballot");
    for (i, card) in cards.iter().enumerate() {
        let label = &card.label;
        // What the app asks the core for the card to sign.
        assert_eq!(
            vote_scope_string(card.c_proof_log(), card.now).unwrap(),
            card.scope_string.as_bytes()
        );
        assert_eq!(
            ballot_code(
                card.c_proof_log(),
                &card.scope_string,
                &card.face,
                &card.challenge
            )
            .unwrap(),
            card.ballot_code.as_bytes()
        );

        let session = card.passed();
        let started = std::time::Instant::now();
        let ballot = session
            .ballot_request(&card.files, card.ballot())
            .unwrap_or_else(|code| panic!("{label}: {code}"));
        println!("{label}: {:?}", started.elapsed());

        // The fields of a ballot (spec/ballot.md, "Fields"), and no other.
        let mut keys: Vec<&str> = ballot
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
                "face",
                "issuer",
                "proof",
                "scope_string",
                "scoped_id",
                "smt_root"
            ]
        );
        let limbs = card.public_inputs.len() - 5;
        assert_eq!(text(&ballot, "scope_string"), card.scope_string);
        assert_eq!(
            text(&ballot, "scoped_id"),
            scoped_id_text(&card.public_inputs[limbs + 2]).unwrap(),
            "{label}"
        );
        assert_eq!(text(&ballot, "face"), card.face);
        assert_eq!(text(&ballot, "challenge"), card.challenge);
        assert_eq!(text(&ballot, "issuer"), card.issuer);
        assert_eq!(text(&ballot, "smt_root"), card.smt_root, "{label}");
        assert_eq!(
            text(&ballot, "circuit"),
            hex(&sha256(&card.files.verification_key))
        );
        let encoded = text(&ballot, "proof");
        assert_eq!(encoded.len(), 19_544);
        let made = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .expect("standard base64");
        assert_eq!(made.len(), 14_656);

        // The second message of the public inputs is the ballot code, and
        // the first the vote scope string.
        assert_eq!(
            card.public_inputs[limbs + 4],
            pack31(card.ballot_code.as_bytes().try_into().unwrap())
        );
        assert_eq!(
            card.public_inputs[limbs + 3],
            pack31(card.scope_string.as_bytes().try_into().unwrap())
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
        if let Some(bb) = &bb {
            let dir = dir.join(i.to_string());
            assert!(
                bb_verifies(bb, &dir, vk, &made, &card.public_inputs),
                "{label}: bb verify"
            );
        }

        // One proof for the card's signatures (spec/device-checks.md).
        assert_eq!(
            session.ballot_request(&card.files, card.ballot()),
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
                card.ballot_code_signature.as_ptr(),
                card.ballot_code_signature.len(),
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
fn what_does_not_make_a_valid_ballot_gives_no_proof() {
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
        unchecked.ballot_request(&card.files, card.ballot()),
        Err(IDC_ERR_REFUSED)
    );
    let session = card.passed();
    let another = "2026-12-10.000G40R40M30E209185GR38E20";
    assert_eq!(
        session.ballot_request(
            &card.files,
            Ballot {
                challenge: another,
                ..card.ballot()
            }
        ),
        Err(IDC_ERR_REFUSED)
    );

    let refused = |ballot: Ballot<'_>| session.ballot_request(&card.files, ballot);
    let next_month = card.scope_string.replace("2026-12", "2027-01");
    let wrong = [
        // Another face: the card signed the ballot code of its own.
        Ballot {
            face: "leopard-cat",
            ..card.ballot()
        },
        Ballot {
            face: "Blue-magpie",
            ..card.ballot()
        },
        // The vote scope string of the other site.
        Ballot {
            scope_string: &other.scope_string,
            ..card.ballot()
        },
        // The vote scope string of the next month, which is not the
        // month of the challenge.
        Ballot {
            scope_string: &next_month,
            ..card.ballot()
        },
        // The scope string of the proof log.
        Ballot {
            scope_string: if card.proof_log == ProofLog::Test {
                "iamreal-test:public:0__________"
            } else {
                "iamreal:public:0_______________"
            },
            ..card.ballot()
        },
        // The signatures the wrong way round, and another card's.
        Ballot {
            scope_signature: &card.ballot_code_signature,
            ballot_code_signature: &card.scope_signature,
            ..card.ballot()
        },
        Ballot {
            scope_signature: &other.scope_signature,
            ballot_code_signature: &other.ballot_code_signature,
            ..card.ballot()
        },
    ];
    for ballot in wrong {
        assert_eq!(
            refused(ballot),
            Err(IDC_ERR_INPUT),
            "{} {}",
            ballot.scope_string,
            ballot.face
        );
    }
    // Nothing was computed: the challenge is not spent, and the ballot the
    // card signed is made.
    assert!(refused(card.ballot()).is_ok());
}
