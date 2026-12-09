use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Command, Stdio},
};

const VK_SHA256: &str = "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1";

#[test]
fn verifies_the_shared_vectors_in_one_process() {
    let Some(key) = env::var_os("IAMREAL_SPARTAN_VECTOR_KEY") else {
        eprintln!(
            "skipping card proof vectors: set IAMREAL_SPARTAN_VECTOR_KEY to the rebuilt G2 key"
        );
        return;
    };
    let vectors = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../spec/vectors/spartan-verify");
    let mut child = Command::new(env!("CARGO_BIN_EXE_spartan-verify"))
        .arg(key)
        .args([VK_SHA256, "112459", "23"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut requests = child.stdin.take().unwrap();
    let mut responses = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    responses.read_line(&mut line).unwrap();
    assert_eq!(line, "ready\n");

    for (proof, inputs, expected) in [
        ("valid.proof", "public-inputs.bin", "valid\n"),
        ("changed-bit.proof", "public-inputs.bin", "invalid\n"),
        ("valid.proof", "changed-input.bin", "invalid\n"),
        ("short.proof", "public-inputs.bin", "invalid\n"),
        ("valid.proof", "public-inputs.bin", "valid\n"),
    ] {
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
        assert_eq!(line, expected);
    }
    drop(requests);
    assert!(child.wait().unwrap().success());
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
