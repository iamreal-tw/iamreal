//! The request loop of the native commands.

use crate::{FIELD_BYTES, Result, Verdict, Verifier};
use std::io::{self, BufReader, BufWriter, Read, Write};

/// The request loop of `spartan-verify`: same framing, same replies. A
/// fault ends the process without a reply.
pub fn serve(verifier: &Verifier, proof_len: usize, input_count: usize) -> Result<()> {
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
