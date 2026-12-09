//! The fake-card flow through the C entry points and the independent verifier.

mod common;

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use base64::Engine;
use common::{cases, hex, text, unhex, vectors};
use iamreal_device_checks::issuers::IssuerName;
use iamreal_device_checks::scope::ProofLog;
use iamreal_device_core::artifacts;
use iamreal_device_core::session::{self, Trust};
use iamreal_device_core::{
    IDC_ERR_INPUT, IDC_ERR_INTERNAL, IDC_ERR_REFUSED, IDC_OK, IdcBuf, IdcProofBudget, idc_buf_free,
    idc_proof_threads, idc_session_add_certificate, idc_session_build_tree,
    idc_session_card_state_request, idc_session_check_artifacts, idc_session_check_certificates,
    idc_session_check_challenge, idc_session_check_crl, idc_session_choose_crl, idc_session_close,
    idc_session_records_request,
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

/// Reads a function's JSON and gives the buffer back; with any code but
/// `IDC_OK` there are no bytes.
fn finish(code: i32, mut out: IdcBuf) -> Result<Value, i32> {
    if code != IDC_OK {
        assert!(out.ptr.is_null() && out.len == 0, "no bytes with an error");
        return Err(code);
    }
    let bytes = unsafe { std::slice::from_raw_parts(out.ptr, out.len) }.to_vec();
    unsafe { idc_buf_free(&mut out) };
    Ok(serde_json::from_slice(&bytes).expect("JSON"))
}

#[repr(C)]
struct Mapping {
    data: *const u8,
    len: usize,
}

#[link(name = "iamreal_key_mapping", kind = "static")]
#[link(name = "z")]
unsafe extern "C" {
    fn iamreal_key_map(
        dir: *const std::ffi::c_char,
        gzip: *const u8,
        gzip_len: usize,
        expected_len: usize,
        out: *mut Mapping,
    ) -> i32;
    fn iamreal_key_unmap(key: *mut Mapping);
    fn iamreal_key_cleanup(dir: *const std::ffi::c_char) -> i32;
}

impl Mapping {
    fn new(dir: &Path, gzip: &[u8], expected_len: usize) -> io::Result<Self> {
        let dir = std::ffi::CString::new(dir.as_os_str().as_encoded_bytes()).unwrap();
        let mut key = Self {
            data: std::ptr::null(),
            len: 0,
        };
        let result = unsafe {
            iamreal_key_map(
                dir.as_ptr(),
                gzip.as_ptr(),
                gzip.len(),
                expected_len,
                &mut key,
            )
        };
        if result == 0 {
            Ok(key)
        } else {
            Err(io::Error::from_raw_os_error(result))
        }
    }

    fn bytes(&self) -> &[u8] {
        unsafe { std::slice::from_raw_parts(self.data, self.len) }
    }
}

impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe { iamreal_key_unmap(self) };
    }
}

struct Artifacts<'a> {
    witness: &'a [u8],
    key: &'a [u8],
}

/// What a card proof gives the last step.
struct Declaration<'a> {
    accounts: &'a str,
    challenge: &'a str,
    scope_signature: &'a [u8],
    declaration_code_signature: &'a [u8],
}

/// A session, closed when the test is done with it.
struct Session(u64);

impl Drop for Session {
    fn drop(&mut self) {
        idc_session_close(self.0);
    }
}

impl Session {
    fn check_artifacts(&self, files: &Artifacts<'_>) -> i32 {
        unsafe {
            idc_session_check_artifacts(
                self.0,
                files.witness.as_ptr(),
                files.witness.len(),
                files.key.as_ptr(),
                files.key.len(),
            )
        }
    }

    fn card_state_request(&self, now: i64, scope_signature: &[u8]) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_card_state_request(
                self.0,
                now,
                scope_signature.as_ptr(),
                scope_signature.len(),
                &mut out,
            )
        };
        finish(code, out)
    }

    fn check_challenge(&self, now: i64, challenge: &str) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_check_challenge(self.0, now, challenge.as_ptr(), challenge.len(), &mut out)
        };
        finish(code, out)
    }

    fn records_request(
        &self,
        files: &Artifacts<'_>,
        d: &Declaration<'_>,
        budget: IdcProofBudget,
    ) -> Result<Value, i32> {
        let mut out = empty();
        let code = unsafe {
            idc_session_records_request(
                self.0,
                files.witness.as_ptr(),
                files.witness.len(),
                files.key.as_ptr(),
                files.key.len(),
                budget,
                d.accounts.as_ptr(),
                d.accounts.len(),
                d.challenge.as_ptr(),
                d.challenge.len(),
                d.scope_signature.as_ptr(),
                d.scope_signature.len(),
                d.declaration_code_signature.as_ptr(),
                d.declaration_code_signature.len(),
                &mut out,
            )
        };
        finish(code, out)
    }
}

/// One case of circuit-inputs.json, with the accounts and the challenge
/// its declaration code was computed from (declaration-code.json).
struct Card {
    label: String,
    proof_log: ProofLog,
    issuers: Vec<(IssuerName, Vec<u8>)>,
    issuer: String,
    certificate: Vec<u8>,
    crl: Vec<u8>,
    now: i64,
    accounts: String,
    challenge: String,
    scope_signature: Vec<u8>,
    declaration_code_signature: Vec<u8>,
    smt_root: String,
    public_inputs: Vec<[u8; 32]>,
    name: String,
}

fn cards() -> Vec<Card> {
    let v = vectors("circuit-inputs.json");
    let trees = vectors("revocation-tree.json");
    let circom = vectors("circuit-inputs-circom.json");
    let codes = vectors("declaration-code.json");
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
            let crl = cases(&trees, "crls")
                .iter()
                .find(|c| c["name"] == case["crl"])
                .expect("the CRL of the case");
            let declared = cases(&codes, "cases")
                .iter()
                .find(|c| {
                    c["declaration_code"] == case["declaration_code"]
                        && c["scope_string"] == case["scope_string"]
                })
                .expect("the accounts and the challenge of the declaration code");
            let challenge = text(declared, "challenge");
            let expected = cases(&circom, "cases")
                .iter()
                .find(|c| c["crl"] == case["crl"])
                .unwrap();
            let inputs: Vec<_> = expected["public_inputs"]
                .as_array()
                .unwrap()
                .iter()
                .map(|x| common::fe(x.as_str().unwrap()))
                .collect();
            Card {
                label: text(case, "label").to_string(),
                proof_log: match text(case, "scope_string") {
                    "iamreal:public:0_______________" => ProofLog::Production,
                    _ => ProofLog::Test,
                },
                issuers: issuers.clone(),
                issuer: text(case, "issuer").to_string(),
                certificate: unhex(text(case, "certificate")),
                crl: unhex(text(crl, "crl")),
                // The day of the challenge.
                now: noon(&challenge[..10]),
                accounts: declared["accounts"].to_string(),
                challenge: challenge.to_string(),
                scope_signature: unhex(text(case, "scope_signature")),
                declaration_code_signature: unhex(text(case, "declaration_code_signature")),
                smt_root: hex(&inputs[inputs.len() - 5]),
                public_inputs: inputs,
                name: text(case, "crl").to_owned(),
            }
        })
        .collect()
}

const CONFIG: &[u8] = br#"{"crl_max_age_days":7,"platforms":[]}"#;

/// The steps before the proof.
#[derive(Clone, Copy, PartialEq)]
enum Step {
    Certificate,
    Crl,
    Tree,
    Artifacts,
}

impl Card {
    /// A session that trusts the vectors' test keys, with the files of
    /// this version of the core, after every step but `skipped`.
    fn session_without(&self, files: &Artifacts<'_>, skipped: Option<Step>) -> Session {
        self.session_with(artifacts::BUILT_IN, files, skipped)
    }

    /// The same, in a core that has `artifacts` written into it, given `files`.
    fn session_with(
        &self,
        artifacts: artifacts::Artifacts,
        files: &Artifacts<'_>,
        skipped: Option<Step>,
    ) -> Session {
        let session = Session(session::open(
            self.proof_log,
            Trust {
                issuers: self.issuers.clone(),
                artifacts,
            },
        ));
        self.check(&session, files, skipped);
        session
    }

    /// Every step but `skipped`, on `session`: again, when it made them before.
    fn check(&self, session: &Session, files: &Artifacts<'_>, skipped: Option<Step>) {
        let done = |code: i32, out: IdcBuf| {
            let result = finish(code, out);
            if let Ok(result) = &result {
                assert_eq!(result["ok"], true, "{}: {result}", self.label);
                // The CRL in these tests is dated the day of the challenge.
                if let Some(date) = result["crl_date"].as_str() {
                    assert_eq!(date, &self.challenge[..10]);
                }
            }
            result.is_ok()
        };
        if skipped != Some(Step::Certificate) {
            let der = &self.certificate;
            let code = unsafe { idc_session_add_certificate(session.0, der.as_ptr(), der.len()) };
            assert_eq!(code, IDC_OK);
            let mut out = empty();
            let code = unsafe { idc_session_check_certificates(session.0, self.now, &mut out) };
            assert!(done(code, out));
        }
        if skipped != Some(Step::Crl) {
            let index = format!(
                "{{\"issuer\":\"{}\",\"crl_number\":\"1\",\"sha256\":\"{}\",\"root\":\"{}\"}}\n",
                self.issuer,
                hex(&sha256(&self.crl)),
                "0".repeat(64),
            );
            let mut out = empty();
            let code =
                unsafe { idc_session_choose_crl(session.0, index.as_ptr(), index.len(), &mut out) };
            if done(code, out) {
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
                assert!(done(code, out));
            }
        }
        if skipped != Some(Step::Tree) {
            let _ = idc_session_build_tree(session.0);
        }
        if skipped != Some(Step::Artifacts) {
            let _ = session.check_artifacts(files);
        }
    }

    /// A session that passed every check and took the card's challenge.
    fn passed(&self, files: &Artifacts<'_>) -> Session {
        let session = self.session_without(files, None);
        assert_eq!(
            session.check_challenge(self.now, &self.challenge),
            Ok(json!({ "ok": true })),
            "{}",
            self.label
        );
        session
    }

    fn declaration(&self) -> Declaration<'_> {
        Declaration {
            accounts: &self.accounts,
            challenge: &self.challenge,
            scope_signature: &self.scope_signature,
            declaration_code_signature: &self.declaration_code_signature,
        }
    }
}

fn gzip_file(file: &Path) -> (Vec<u8>, usize) {
    let mut input = std::fs::File::open(file).unwrap();
    let len = input.metadata().unwrap().len().try_into().unwrap();
    let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    assert_eq!(io::copy(&mut input, &mut gzip).unwrap(), len as u64);
    (gzip.finish().unwrap(), len)
}

fn verifier_answers(
    verifier: &Path,
    key: &Path,
    digest: &str,
    proof: &[u8],
    public: &[[u8; 32]],
) -> String {
    let mut child = Command::new(verifier)
        .arg(key)
        .arg(digest)
        .arg(proof.len().to_string())
        .arg(public.len().to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("the spartan-verify executable");
    let mut input = child.stdin.take().unwrap();
    let mut send = |public: &[[u8; 32]]| {
        input
            .write_all(&(proof.len() as u32).to_be_bytes())
            .unwrap();
        input
            .write_all(&(public.len() as u32).to_be_bytes())
            .unwrap();
        input.write_all(proof).unwrap();
        for value in public {
            input.write_all(value).unwrap();
        }
    };
    send(public);
    let mut changed = public.to_vec();
    changed[public.len() - 3][31] ^= 1;
    send(&changed);
    drop(input);
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn key_mapping_has_no_directory_entry_on_success_failure_or_cancellation() {
    let dir = tempfile::tempdir().unwrap();
    let no_files = || assert!(dir.path().read_dir().unwrap().next().is_none());
    let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    let raw = b"fake key contents";
    gzip.write_all(raw).unwrap();
    let gzip = gzip.finish().unwrap();

    for (bytes, size) in [
        (&gzip[..gzip.len() - 1], raw.len()),
        (gzip.as_slice(), raw.len() - 1),
        (gzip.as_slice(), raw.len() + 1),
    ] {
        assert!(Mapping::new(dir.path(), bytes, size).is_err());
        no_files();
    }

    let key = Mapping::new(dir.path(), &gzip, raw.len()).unwrap();
    assert_eq!(key.bytes(), raw);
    no_files();
    drop(key);
    no_files();

    // A cancelled app drops the mapping instead of entering the C flow.
    let cancelled = Mapping::new(dir.path(), &gzip, raw.len()).unwrap();
    drop(cancelled);
    no_files();
}

#[test]
fn startup_removes_only_empty_key_leftovers() {
    let temp = tempfile::tempdir().unwrap();
    let orphan = temp.path().join("iamreal-key-A1b2C3");
    let nonempty = temp.path().join("iamreal-key-B1c2D3");
    let other = temp.path().join("another-file");
    let symlink = temp.path().join("iamreal-key-C1d2E3");
    std::fs::File::create(&orphan).unwrap();
    std::fs::File::create(&other).unwrap();
    std::fs::write(&nonempty, b"unrelated data").unwrap();
    std::os::unix::fs::symlink(&other, &symlink).unwrap();

    let name = std::ffi::CString::new(temp.path().as_os_str().as_encoded_bytes()).unwrap();
    assert_eq!(unsafe { iamreal_key_cleanup(name.as_ptr()) }, 0);
    assert!(!orphan.exists());
    assert!(other.exists() && nonempty.exists() && symlink.is_symlink());
}

#[test]
fn fake_cards_produce_spartan_proofs_via_c() {
    let build = PathBuf::from(std::env::var_os("IAMREAL_CARD_PROOF_BUILD").unwrap());
    let verifier = PathBuf::from(std::env::var_os("IAMREAL_SPARTAN_VERIFY").unwrap());
    let scratch = tempfile::tempdir().unwrap();
    let cards = cards();
    for (issuer, bits, proof_len) in [("G2", "2048", 112_459), ("G3", "4096", 113_003)] {
        let path = build.join(bits);
        let (gzip, len) = gzip_file(&path.join("proving.key"));
        let mapped = Mapping::new(scratch.path(), &gzip, len).unwrap();
        drop(gzip);
        let name = format!("card_proof_rs{bits}");
        let witness = std::fs::read(path.join(format!("{name}_cpp/{name}.dat"))).unwrap();
        let files = Artifacts {
            witness: &witness,
            key: mapped.bytes(),
        };
        for card in cards.iter().filter(|card| card.issuer == issuer) {
            let session = card.passed(&files);
            let state = session
                .card_state_request(card.now, &card.scope_signature)
                .unwrap();
            let (memory_available, expected_threads) = if card.name.ends_with("-empty") {
                (0, 1)
            } else {
                (u64::MAX, 6)
            };
            let budget = IdcProofBudget {
                memory_available,
                available_cpus: 6,
            };
            let threads = idc_proof_threads(budget);
            assert_eq!(threads, expected_threads);
            let request = session
                .records_request(&files, &card.declaration(), budget)
                .unwrap_or_else(|code| panic!("{}: error {code}", card.label));
            let encoded = text(&request, "proof");
            let proof = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .unwrap();
            assert_eq!(proof.len(), proof_len);
            let circuit = artifacts::BUILT_IN
                .circuit_of(IssuerName::parse(issuer).unwrap())
                .verification_key;
            assert_eq!(
                request,
                json!({
                    "scope_string": state["scope_string"],
                    "scoped_id": iamreal_device_checks::scoped_id::scoped_id_text(
                        &card.public_inputs[card.public_inputs.len() - 3],
                    ).unwrap(),
                    "issuer": issuer,
                    "smt_root": card.smt_root,
                    "accounts": serde_json::from_str::<Value>(&card.accounts).unwrap(),
                    "challenge": card.challenge,
                    "circuit": hex(&circuit),
                    "proof": encoded,
                })
            );
            assert_eq!(request["scoped_id"], state["scoped_id"]);
            assert_eq!(
                verifier_answers(
                    &verifier,
                    &path.join("verifying.key"),
                    text(&request, "circuit"),
                    &proof,
                    &card.public_inputs,
                ),
                "ready\nvalid\ninvalid\n"
            );
            assert_eq!(
                session.records_request(&files, &card.declaration(), budget),
                Err(IDC_ERR_REFUSED),
            );
            println!(
                "{}: {} threads, {} proof bytes, {} verified public inputs",
                card.name,
                threads,
                proof.len(),
                card.public_inputs.len()
            );
        }
    }
    assert!(scratch.path().read_dir().unwrap().next().is_none());
}

#[test]
fn records_request_waits_for_checks_even_with_valid_card_signatures() {
    let input = b"no prover artifacts";
    let files = Artifacts {
        witness: input,
        key: input,
    };
    let card = &cards()[0];
    let digests = artifacts::CircuitFiles {
        witness_data: sha256(input),
        proving_key: sha256(input),
        verification_key: [0; 32],
    };
    let expected = artifacts::Artifacts {
        rs2048: digests,
        rs4096: digests,
    };
    for step in [Step::Certificate, Step::Crl, Step::Tree, Step::Artifacts] {
        let session = card.session_with(expected, &files, Some(step));
        assert_eq!(
            session.check_challenge(card.now, &card.challenge),
            Err(IDC_ERR_REFUSED)
        );
        assert_eq!(
            session.records_request(
                &files,
                &card.declaration(),
                IdcProofBudget {
                    memory_available: 0,
                    available_cpus: 0
                }
            ),
            Err(IDC_ERR_REFUSED)
        );
    }
    let session = card.session_with(expected, &files, None);
    assert_eq!(
        session.check_challenge(card.now, &card.challenge),
        Ok(json!({"ok":true}))
    );
    let corrupt = Artifacts {
        witness: input,
        key: b"changed after the check",
    };
    assert_eq!(
        session.records_request(
            &corrupt,
            &card.declaration(),
            IdcProofBudget {
                memory_available: 0,
                available_cpus: 0
            }
        ),
        Err(IDC_ERR_INPUT)
    );
    assert_eq!(
        session.records_request(
            &files,
            &card.declaration(),
            IdcProofBudget {
                memory_available: 0,
                available_cpus: 0
            }
        ),
        Err(IDC_ERR_REFUSED)
    );

    // A test session's digest cannot authenticate data for the native calculator.
    let session = card.session_with(expected, &files, None);
    assert_eq!(
        session.check_challenge(card.now, &card.challenge),
        Ok(json!({"ok":true})),
    );
    assert_eq!(
        session.records_request(
            &files,
            &card.declaration(),
            IdcProofBudget {
                memory_available: 0,
                available_cpus: 0
            }
        ),
        Err(IDC_ERR_INTERNAL),
    );
    assert_eq!(
        session.check_challenge(card.now, &card.challenge),
        Err(IDC_ERR_REFUSED),
    );
}

const PROOF_CHILD: &str = "IAMREAL_TEST_PROOF_CHILD";
const PROOF_CARD: &str = "IAMREAL_TEST_PROOF_CARD";
const RANDOMNESS_CASES: [(&str, &str, IssuerName); 2] = [
    ("g2-empty", "2048", IssuerName::G2),
    ("g3-empty", "4096", IssuerName::G3),
];

fn empty_card_proof(build: &Path, scratch: &Path, bits: &str, card: &Card) -> Vec<u8> {
    let path = build.join(bits);
    let (gzip, len) = gzip_file(&path.join("proving.key"));
    let key = Mapping::new(scratch, &gzip, len).unwrap();
    drop(gzip);
    let name = format!("card_proof_rs{bits}");
    let witness = std::fs::read(path.join(format!("{name}_cpp/{name}.dat"))).unwrap();
    let files = Artifacts {
        witness: &witness,
        key: key.bytes(),
    };
    let session = card.passed(&files);
    let budget = IdcProofBudget {
        memory_available: 0,
        available_cpus: 0,
    };
    let request = session
        .records_request(&files, &card.declaration(), budget)
        .unwrap();
    base64::engine::general_purpose::STANDARD
        .decode(text(&request, "proof"))
        .unwrap()
}

fn hyrax_rows(
    proof: &[u8],
) -> spartan2::provider::pcs::hyrax_pc::HyraxCommitment<spartan2::provider::T256HyraxEngine> {
    // The pinned Spartan2 proof starts with U: its optional shared and
    // precommitted commitments are absent. The next field is comm_W_rest.
    assert_eq!(&proof[..2], &[0, 0]);
    bincode::deserialize_from(&proof[2..]).unwrap()
}

#[test]
fn proof_masks_change_across_processes_and_proving_is_quiet() {
    let build = PathBuf::from(std::env::var_os("IAMREAL_CARD_PROOF_BUILD").unwrap());
    if let Some(mode) = std::env::var_os(PROOF_CHILD) {
        if mode != "control" {
            let proof_path = PathBuf::from(mode);
            let card_name = std::env::var(PROOF_CARD).unwrap();
            let (_, bits, _) = RANDOMNESS_CASES
                .into_iter()
                .find(|(name, _, _)| *name == card_name)
                .unwrap();
            let card = cards()
                .into_iter()
                .find(|card| card.name == card_name)
                .unwrap();
            let proof = empty_card_proof(&build, proof_path.parent().unwrap(), bits, &card);
            std::fs::write(proof_path, proof).unwrap();
        }
        // Both child modes leave before libtest prints timing and results.
        std::process::exit(0);
    }

    let temp = tempfile::tempdir().unwrap();
    let run = |mode: &std::ffi::OsStr, card_name: &str| {
        let output = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "proof_masks_change_across_processes_and_proving_is_quiet",
                "--format",
                "terse",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(PROOF_CHILD, mode)
            .env(PROOF_CARD, card_name)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(
            output.stderr.is_empty(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        output.stdout
    };
    let control = run(std::ffi::OsStr::new("control"), "");
    let cards = cards();
    let verifier = PathBuf::from(std::env::var_os("IAMREAL_SPARTAN_VERIFY").unwrap());
    for (card_name, bits, issuer) in RANDOMNESS_CASES {
        let proof = |name| {
            let path = temp.path().join(format!("{card_name}-{name}.proof"));
            assert_eq!(run(path.as_os_str(), card_name), control, "{card_name}");
            std::fs::read(path).unwrap()
        };
        let first = proof("first");
        let second = proof("second");
        let first_rows = hyrax_rows(&first).comm;
        let second_rows = hyrax_rows(&second).comm;
        assert_eq!(first_rows.len(), 2048);
        assert_eq!(first_rows.len(), second_rows.len());
        assert!(
            first_rows.iter().zip(second_rows).all(|(a, b)| *a != b),
            "{card_name}"
        );

        let card = cards.iter().find(|card| card.name == card_name).unwrap();
        let digest = hex(&artifacts::BUILT_IN.circuit_of(issuer).verification_key);
        let key = build.join(bits).join("verifying.key");
        for proof in [&first, &second] {
            assert_eq!(
                verifier_answers(&verifier, &key, &digest, proof, &card.public_inputs),
                "ready\nvalid\ninvalid\n",
                "{card_name}"
            );
        }
    }
}
