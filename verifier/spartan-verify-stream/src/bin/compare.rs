//! What compare.py needs besides `spartan-verify-stream`. Built only with
//! the feature `test-entries`; nothing that answers for real records may
//! use it.

use bincode::Options;
use ff::PrimeField;
use spartan_verify_stream::{E, Result, Verifier, pins::Pin, serve::serve};
use spartan2::{
    traits::snark::R1CSSNARKTrait,
    zk_spartan::{R1CSSNARK, SpartanVerifierKey},
};
use std::{env, fs, process::ExitCode};

fn run() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        // `serve` for a compact key that is not a card circuit's, or with
        // other frame lengths: takes the key at its word.
        ["serve-unpinned", compact_path, proof_len, input_count] => {
            let bytes = fs::read(compact_path)?;
            let (proof_len, input_count) = (proof_len.parse()?, input_count.parse()?);
            let pin = Pin::stated_by(&bytes, proof_len, input_count)?;
            serve(
                &Verifier::open_with_pin(&pin, bytes)?,
                proof_len,
                input_count,
            )
        }
        // The public values a proof carries under the whole published key
        // in unmodified Spartan2's structure, in the encoding of the
        // expected inputs.
        ["public-values", published_path, proof, out] => {
            let options = || bincode::DefaultOptions::new().with_fixint_encoding();
            let key: SpartanVerifierKey<E> = options()
                .reject_trailing_bytes()
                .deserialize(&fs::read(published_path)?)?;
            let proof: R1CSSNARK<E> = options()
                .reject_trailing_bytes()
                .deserialize(&fs::read(proof)?)?;
            let mut bytes = Vec::new();
            for value in proof.verify(&key)? {
                bytes.extend(value.to_repr().as_ref().iter().rev());
            }
            fs::write(out, bytes)?;
            Ok(())
        }
        _ => Err("usage: see compare.py".into()),
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("spartan-verify-stream-compare: {err}");
            ExitCode::FAILURE
        }
    }
}
