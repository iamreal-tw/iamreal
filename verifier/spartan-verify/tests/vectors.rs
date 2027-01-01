use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Command, Stdio},
};

/// A row of the circuit table (spec/proof-verification.md), with a valid
/// proof and its public inputs. The rows of an issuer have the same public
/// inputs.
struct Row {
    issuer: &'static str,
    sha256: &'static str,
    proof_len: &'static str,
    input_count: &'static str,
    valid: &'static str,
    inputs: &'static str,
}

const ROWS: [Row; 4] = [
    Row {
        issuer: "G2",
        sha256: "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1",
        proof_len: "112459",
        input_count: "23",
        valid: "valid.proof",
        inputs: "public-inputs.bin",
    },
    Row {
        issuer: "G3",
        sha256: "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35",
        proof_len: "113003",
        input_count: "40",
        valid: "g3-valid.proof",
        inputs: "g3-public-inputs.bin",
    },
    Row {
        issuer: "G2",
        sha256: "c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46",
        proof_len: "112459",
        input_count: "23",
        valid: "v2-valid.proof",
        inputs: "public-inputs.bin",
    },
    Row {
        issuer: "G3",
        sha256: "dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a",
        proof_len: "113003",
        input_count: "40",
        valid: "g3-v2-valid.proof",
        inputs: "g3-public-inputs.bin",
    },
];
const VK_SHA256: &str = ROWS[0].sha256;

#[test]
fn verifies_the_shared_vectors_in_one_process() {
    let Some(keys) = env::var_os("IAMREAL_SPARTAN_KEY_DIR") else {
        eprintln!(
            "skipping card proof vectors: set IAMREAL_SPARTAN_KEY_DIR to the rebuilt keys' vk/"
        );
        return;
    };
    let vectors = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../spec/vectors/spartan-verify");
    for (row, this) in ROWS.iter().enumerate() {
        let Row {
            issuer,
            sha256,
            proof_len,
            input_count,
            valid,
            inputs,
        } = *this;
        let mut child = Command::new(env!("CARGO_BIN_EXE_spartan-verify"))
            .arg(Path::new(&keys).join(format!("{sha256}.vk")))
            .args([sha256, proof_len, input_count])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut requests = child.stdin.take().unwrap();
        let mut responses = BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        responses.read_line(&mut line).unwrap();
        assert_eq!(line, "ready\n");

        // The other rows of the issuer: the same lengths and public inputs,
        // a proof made for another key.
        let other_rows = ROWS
            .iter()
            .filter(|other| other.issuer == issuer && other.sha256 != sha256);
        let mut cases = vec![(valid, inputs, "valid\n")];
        cases.extend(other_rows.map(|other| (other.valid, inputs, "invalid\n")));
        assert!(cases.len() > 1, "row {row} is the only row of {issuer}");
        cases.push((valid, inputs, "valid\n"));
        if row == 0 {
            cases.extend([
                ("changed-bit.proof", inputs, "invalid\n"),
                (valid, "changed-input.bin", "invalid\n"),
                ("short.proof", inputs, "invalid\n"),
                (valid, inputs, "valid\n"),
            ]);
        }
        for (proof, inputs, expected) in cases {
            let name = format!("row {row}: {proof} {inputs}");
            let proof = fs::read(vectors.join(proof)).unwrap();
            let inputs = fs::read(vectors.join(inputs)).unwrap();
            requests
                .write_all(&(proof.len() as u32).to_be_bytes())
                .unwrap();
            requests
                .write_all(&((inputs.len() / 32) as u32).to_be_bytes())
                .unwrap();
            requests.write_all(&proof).unwrap();
            requests.write_all(&inputs).unwrap();
            line.clear();
            responses.read_line(&mut line).unwrap();
            assert_eq!(line, expected, "{name}");
        }
        drop(requests);
        assert!(child.wait().unwrap().success());
    }
}

#[test]
fn rejects_a_malformed_key_with_the_wrong_digest_before_decoding() {
    let malformed_key =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../spec/vectors/spartan-verify/short.proof");
    let output = Command::new(env!("CARGO_BIN_EXE_spartan-verify"))
        .arg(malformed_key)
        .args([VK_SHA256, "112459", "23"])
        .output()
        .unwrap();

    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
    assert_eq!(
        String::from_utf8(output.stderr).unwrap(),
        "spartan-verify: verification key SHA-256 mismatch\n"
    );
}
