//! Command line of the native build. See README.md.

use bincode::Options;
use sha2::{Digest, Sha256};
use spartan_verify_stream::{E, Result, Verifier, compact, pins, published, serve::serve};
use spartan2::{traits::snark::DigestHelperTrait, zk_spartan::SpartanVerifierKey};
use std::{env, fs, path::Path, process::ExitCode};

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Result<[u8; 32]> {
    if text.len() != 64 || !text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err("expected a lowercase SHA-256 digest".into());
    }
    let mut out = [0; 32];
    for (byte, pair) in out.iter_mut().zip(text.as_bytes().chunks(2)) {
        *byte = u8::from_str_radix(std::str::from_utf8(pair)?, 16)?;
    }
    Ok(out)
}

/// The whole key as unmodified Spartan2 holds it, as `spartan-verify`
/// loads it.
fn full_key(path: &Path) -> Result<SpartanVerifierKey<E>> {
    let bytes = fs::read(path)?;
    let key: SpartanVerifierKey<E> = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .reject_trailing_bytes()
        .deserialize(&bytes)?;
    drop(bytes);
    key.digest()?;
    Ok(key)
}

/// Check A: the compact key at `compact_path` is what the published key
/// at `published_path` compacts to, it writes the published bytes back,
/// and the four values pinned for this circuit are theirs.
fn check(published_path: &Path, compact_path: &Path) -> Result<()> {
    let compacted = compact::from_published(published_path)?;
    if fs::read(compact_path)? != compacted {
        return Err("the published key does not compact to these bytes".into());
    }
    let (sha256, sha3) = compact::parse(&compacted)?.published_digests()?;
    let (file_sha256, file_sha3, _) = published::digests(published_path)?;
    if (sha256, sha3) != (file_sha256, file_sha3) {
        return Err("the compact key does not write the published bytes back".into());
    }
    let pin = pins::for_circuit(&sha256).ok_or("no pin for this published key")?;
    if sha3 != pin.transcript_digest {
        return Err("pinned transcript digest is not the published key's SHA3-256".into());
    }
    if full_key(published_path)?.digest()? != pin.transcript_digest {
        return Err("pinned transcript digest is not the one Spartan2 computes".into());
    }
    if <[u8; 32]>::from(Sha256::digest(&compacted)) != pin.compact_sha256
        || compacted.len() != pin.compact_len
    {
        return Err("pinned compact SHA-256 or length is not this compact key's".into());
    }
    println!("{}: the four pinned values hold", hex(&sha256));
    Ok(())
}

fn run() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["--version"] => {
            println!("spartan-verify-stream {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        // The published keys' SHA-256 of the circuits that have a pin.
        ["circuits"] => {
            for pin in &pins::PINS {
                println!("{}", hex(&pin.published_sha256));
            }
            Ok(())
        }
        ["compact", published_path, out] => {
            let bytes = compact::from_published(Path::new(published_path))?;
            let key = compact::parse(&bytes)?;
            println!("published_sha256 {}", hex(&key.sha256));
            println!("transcript_digest {}", hex(&key.transcript_digest));
            println!("compact_sha256 {}", hex(&Sha256::digest(&bytes)));
            println!("compact_len {}", bytes.len());
            fs::write(out, bytes)?;
            Ok(())
        }
        ["check", published_path, compact_path] => {
            check(Path::new(published_path), Path::new(compact_path))
        }
        // The arguments of `spartan-verify`, with the compact key in place
        // of the published one.
        ["serve", compact_path, sha256, proof_len, input_count] => {
            let sha256 = unhex(sha256)?;
            let pin = pins::for_circuit(&sha256).ok_or("no pin for this circuit")?;
            if (proof_len.parse()?, input_count.parse()?) != (pin.proof_len, pin.input_count) {
                return Err("these are not the circuit's proof length and input count".into());
            }
            let verifier = Verifier::open(&sha256, fs::read(compact_path)?)?;
            serve(&verifier, pin.proof_len, pin.input_count)
        }
        _ => Err("usage: see README.md".into()),
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("spartan-verify-stream: {err}");
            ExitCode::FAILURE
        }
    }
}
