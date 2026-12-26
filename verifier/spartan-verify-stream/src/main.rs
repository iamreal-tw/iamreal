//! Command line of the native build. See README.md.

use bincode::Options;
use ff::PrimeField;
use sha2::{Digest, Sha256};
use spartan_verify_stream::{
    E, FIELD_BYTES, Result, Verdict, Verifier, compact,
    pins::{self, Pin},
    published,
};
use spartan2::{
    traits::snark::{DigestHelperTrait, R1CSSNARKTrait},
    zk_spartan::{R1CSSNARK, SpartanVerifierKey},
};
use std::{
    env, fs,
    io::{self, BufReader, BufWriter, Read, Write},
    path::Path,
    process::ExitCode,
};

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

/// The request loop of `spartan-verify`: same framing, same replies. A
/// fault ends the process without a reply.
fn serve(verifier: &Verifier, proof_len: usize, input_count: usize) -> Result<()> {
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
            match verifier.verify(&proof, &values) {
                Verdict::Valid => true,
                Verdict::Invalid => false,
                Verdict::Fault => return Err("the key could not be read".into()),
            }
        } else {
            let frame_len = actual_proof_len as u64 + actual_count as u64 * FIELD_BYTES as u64;
            if io::copy(&mut (&mut input).take(frame_len), &mut io::sink())? != frame_len {
                return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
            }
            false
        };
        output.write_all(if valid { b"valid\n" } else { b"invalid\n" })?;
        output.flush()?;
    }
}

fn run() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["--version"] => {
            println!("spartan-verify-stream {}", env!("CARGO_PKG_VERSION"));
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
        // of the published one. The lengths frame the requests, as there.
        ["serve", compact_path, sha256, proof_len, input_count] => {
            let pin = pins::for_circuit(&unhex(sha256)?).ok_or("no pin for this circuit")?;
            let (proof_len, input_count) = (proof_len.parse()?, input_count.parse()?);
            let pin = Pin {
                proof_len,
                input_count,
                ..*pin
            };
            serve(
                &Verifier::open(&pin, fs::read(compact_path)?)?,
                proof_len,
                input_count,
            )
        }
        // For the comparison with a key that is not a card circuit's: takes
        // the compact key at its word. Nothing that answers for real
        // records may use this.
        ["serve-unpinned", compact_path, proof_len, input_count] => {
            let bytes = fs::read(compact_path)?;
            let key = compact::parse(&bytes)?;
            let (proof_len, input_count) = (proof_len.parse()?, input_count.parse()?);
            let pin = Pin {
                published_sha256: key.sha256,
                transcript_digest: key.transcript_digest,
                compact_sha256: Sha256::digest(&bytes).into(),
                compact_len: bytes.len(),
                proof_len,
                input_count,
            };
            serve(&Verifier::open(&pin, bytes)?, proof_len, input_count)
        }
        // The public values a proof carries under the whole published key,
        // in the encoding of the expected inputs. For building test cases.
        ["public-values", published_path, proof, out] => {
            let key = full_key(Path::new(published_path))?;
            let proof: R1CSSNARK<E> = bincode::DefaultOptions::new()
                .with_fixint_encoding()
                .reject_trailing_bytes()
                .deserialize(&fs::read(proof)?)?;
            let mut bytes = Vec::new();
            for value in proof.verify(&key)? {
                bytes.extend(value.to_repr().as_ref().iter().rev());
            }
            fs::write(out, bytes)?;
            Ok(())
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
