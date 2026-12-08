// Native setup, proving and verification for the public test-card fixtures.
use ecdsa_spartan2::{
    load_proving_key, prove_circuit_in_memory, setup::save_proof, setup_circuit_keys,
    verify_circuit, PathConfig, RsaKeySize, Sha256RsaCircuit,
};
use std::{
    env, fs,
    io::{self, Write},
    path::Path,
    process::{Command, Stdio},
};

#[derive(Clone, Debug)]
struct Card<const G3: bool>;

impl<const G3: bool> RsaKeySize for Card<G3> {
    const RSA_K: usize = if G3 { 35 } else { 18 };
    const NUM_PUBLIC: usize = Self::RSA_K + 5;
    const CIRCUIT_NAME: &'static str = if G3 {
        "card_proof_rs4096"
    } else {
        "card_proof_rs2048"
    };
    const BUILD_NAME: &'static str = Self::CIRCUIT_NAME;
    const PROVING_KEY: &'static str = "proving.key";
    const VERIFYING_KEY: &'static str = "verifying.key";
    const PROOF: &'static str = "card.proof";
    const WITNESS: &'static str = "card.wtns";
    const INSTANCE: &'static str = "instance";

    fn generate_witness_bytes(json: &str) -> Result<Vec<u8>, String> {
        let name = Self::BUILD_NAME;
        let mut child = Command::new("node")
            .args(["witness.cjs", &format!("{name}_js/{name}.wasm")])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|err| err.to_string())?;
        let input = child.stdin.take().unwrap().write_all(json.as_bytes());
        let output = child.wait_with_output().map_err(|err| err.to_string())?;
        input.map_err(|err| err.to_string())?;
        if !output.status.success() {
            return Err(format!("witness calculator exited with {}", output.status));
        }
        Ok(output.stdout)
    }
}

fn run<T: RsaKeySize + std::fmt::Debug>(
    mode: &str,
    fixture: &Path,
) -> Result<(), Box<dyn std::error::Error>> {
    let circuit = Sha256RsaCircuit::<T>::new(
        PathConfig::mobile(env::current_dir()?),
        Some(fixture.join("input.json")),
    );
    let proof_path = fixture.join(T::PROOF);
    match mode {
        "setup" => setup_circuit_keys(circuit, T::PROVING_KEY, T::VERIFYING_KEY),
        "prove" => {
            circuit
                .warm_witness_cache()
                .map_err(|err| format!("witness: {err:?}"))?;
            let pk = load_proving_key(T::PROVING_KEY)?;
            let (proof, _, _) = prove_circuit_in_memory(circuit, &pk)?;
            save_proof(proof_path, &proof)?;
        }
        "verify" => {
            let values = verify_circuit(proof_path, T::VERIFYING_KEY);
            let expected = fs::read(fixture.join("expected.bin"))?;
            if values.len() != T::NUM_PUBLIC || expected.len() != 32 * T::NUM_PUBLIC {
                return Err("unexpected public input count".into());
            }
            for (index, (value, expected)) in
                values.iter().zip(expected.chunks_exact(32)).enumerate()
            {
                let mut bytes = value.to_bytes();
                bytes.reverse();
                if bytes != expected {
                    return Err(
                        format!("public input {index} differs from the specification").into(),
                    );
                }
            }
            println!("verified {} public inputs", values.len());
        }
        _ => return Err("expected setup, prove or verify".into()),
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let [mode, bits, directory, fixture] = args.as_slice() else {
        return Err("usage: card-proof {setup|prove|verify} {2048|4096} BUILD FIXTURE".into());
    };
    let fixture = fs::canonicalize(fixture)?;
    env::set_current_dir(directory)?;
    match bits.as_str() {
        "2048" => run::<Card<false>>(mode, &fixture),
        "4096" => run::<Card<true>>(mode, &fixture),
        _ => Err(io::Error::new(io::ErrorKind::InvalidInput, "unknown issuer size").into()),
    }
}
