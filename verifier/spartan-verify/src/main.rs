use bincode::Options;
use ff::PrimeField;
use sha2::{Digest, Sha256};
use spartan2::{
    provider::T256HyraxEngine,
    traits::snark::{DigestHelperTrait, R1CSSNARKTrait},
    zk_spartan::{R1CSSNARK, SpartanVerifierKey},
};
use std::{
    env,
    error::Error,
    fs::File,
    io::{self, BufReader, BufWriter, Cursor, Read, Write},
    panic::{AssertUnwindSafe, catch_unwind},
    path::Path,
    process::ExitCode,
};

type Proof = R1CSSNARK<T256HyraxEngine>;
type Key = SpartanVerifierKey<T256HyraxEngine>;

const FIELD_BYTES: usize = 32;

// Both card verification keys fit in this limit. The snapshot is held only
// until deserialization, so the transcript digest and verification can reuse
// its memory.
const MAX_KEY_BYTES: u64 = 1 << 30;

fn load_key(path: &Path, expected_sha256: &str) -> Result<Key, Box<dyn Error>> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    if size > MAX_KEY_BYTES {
        return Err("verification key exceeds 1 GiB".into());
    }
    let mut bytes = Vec::new();
    bytes.try_reserve_exact(size as usize)?;
    bytes.resize(size as usize, 0);
    file.read_exact(&mut bytes)?;
    if file.read(&mut [0])? != 0 {
        return Err("verification key changed size while being read".into());
    }
    if format!("{:x}", Sha256::digest(&bytes)) != expected_sha256 {
        return Err("verification key SHA-256 mismatch".into());
    }

    let key: Key = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .reject_trailing_bytes()
        .deserialize(&bytes)?;
    drop(bytes);
    key.digest()?;
    Ok(key)
}

fn verifies(key: &Key, proof: &[u8], expected: &[u8]) -> bool {
    // Upstream can panic when the proof does not have the expected shape.
    // The key is immutable and a failed verification has no per-request state.
    catch_unwind(AssertUnwindSafe(|| {
        let mut input = Cursor::new(proof);
        let proof: Proof = bincode::DefaultOptions::new()
            .with_fixint_encoding()
            .with_limit(proof.len() as u64)
            .deserialize_from(&mut input)
            .ok()?;
        if input.position() != input.get_ref().len() as u64 {
            return None;
        }
        let values = proof.verify(key).ok()?;
        Some(
            values.len() * FIELD_BYTES == expected.len()
                && values
                    .iter()
                    .zip(expected.chunks_exact(FIELD_BYTES))
                    .all(|(value, bytes)| value.to_repr().as_ref().iter().rev().eq(bytes)),
        )
    }))
    .ok()
    .flatten()
    .unwrap_or(false)
}

fn serve(key: &Key, proof_len: usize, input_count: usize) -> io::Result<()> {
    let mut input = BufReader::new(io::stdin().lock());
    let mut output = BufWriter::new(io::stdout().lock());
    let mut proof = vec![0; proof_len];
    let mut values = vec![0; input_count * FIELD_BYTES];

    output.write_all(b"ready\n")?;
    output.flush()?;
    loop {
        let mut header = [0; 8];
        if input.read(&mut header[..1])? == 0 {
            return Ok(());
        }
        input.read_exact(&mut header[1..])?;
        let actual_proof_len = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        let actual_count = u32::from_be_bytes(header[4..].try_into().unwrap()) as usize;
        let valid = if actual_proof_len == proof_len && actual_count == input_count {
            input.read_exact(&mut proof)?;
            input.read_exact(&mut values)?;
            verifies(key, &proof, &values)
        } else {
            let frame_len = actual_proof_len as u64 + actual_count as u64 * FIELD_BYTES as u64;
            if io::copy(&mut (&mut input).take(frame_len), &mut io::sink())? != frame_len {
                return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
            }
            false
        };
        output.write_all(if valid { b"valid\n" } else { b"invalid\n" })?;
        output.flush()?;
    }
}

fn run() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() == 1 && args[0] == "--version" {
        println!("spartan-verify {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    let [key, sha256, proof_len, input_count] = args.as_slice() else {
        return Err("usage: spartan-verify KEY SHA256 PROOF_BYTES PUBLIC_INPUT_COUNT".into());
    };
    let sha256 = sha256.to_str().ok_or("invalid SHA-256")?;
    let proof_len = proof_len
        .to_str()
        .ok_or("invalid proof length")?
        .parse::<u32>()?;
    let input_count = input_count
        .to_str()
        .ok_or("invalid input count")?
        .parse::<u32>()?;
    if sha256.len() != 64
        || !sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("expected a lowercase SHA-256 digest".into());
    }
    let key = load_key(Path::new(key), sha256)?;
    serve(&key, proof_len as usize, input_count as usize)?;
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("spartan-verify: {err}");
            ExitCode::FAILURE
        }
    }
}
