//! Prove a checked circom assignment using the pinned Spartan2.

use bellpepper_core::{ConstraintSystem, SynthesisError, num::AllocatedNum};
use ff::{Field, PrimeField};
use iamreal_device_checks::{field::Fe, issuers::IssuerName};
use spartan2::{
    provider::T256HyraxEngine,
    traits::{Engine, circuit::SpartanCircuit},
    zk_spartan::{R1CSSNARK, SpartanProverKey},
};

type Scalar = <T256HyraxEngine as Engine>::Scalar;
type Snark = R1CSSNARK<T256HyraxEngine>;

// The pinned Spartan2's bellpepper/zk_r1cs.rs appends these random
// assignments to the circom wires, both in the key shape and when proving.
const SPARTAN_BLINDING_WIRES: usize = 4;

pub(super) fn decode_wires(wires: Vec<Fe>) -> Option<Vec<Scalar>> {
    wires
        .into_iter()
        .map(|bytes| Option::<Scalar>::from(Scalar::from_repr(bytes.into())))
        .collect()
}

pub(super) fn prove_assignment(
    issuer: IssuerName,
    proving_key: &[u8],
    circuit: Assignment,
) -> Option<Vec<u8>> {
    let key: SpartanProverKey<T256HyraxEngine> =
        SpartanProverKey::from_authenticated_bytes(proving_key)?;
    let [
        _,
        shared,
        precommitted,
        rest,
        _,
        _,
        _,
        _,
        num_public,
        challenges,
    ] = key.sizes();
    if (shared, precommitted, rest, num_public, challenges)
        != (
            0,
            0,
            circuit.private().len() + SPARTAN_BLINDING_WIRES,
            circuit.public().len(),
            0,
        )
    {
        return None;
    }
    let prep = Snark::prep_prove_borrowed(&key, &circuit, false).ok()?;
    let proof = Snark::prove_once(&key, circuit, prep, false).ok()?;
    let bytes = bincode::serialize(&proof).ok()?;
    check_serialized_proof(issuer, &bytes).ok()?;
    Some(bytes)
}

fn check_serialized_proof(issuer: IssuerName, bytes: &[u8]) -> Result<(), &'static str> {
    // A retained blind_vars changes the length. Check the raw bytes first so
    // the native fake-card tests can report the field when no proof returns.
    // Cargo examples can activate dev-dependencies even in a release build.
    #[cfg(all(not(target_os = "wasi"), any(test, feature = "testing")))]
    check_serialized_instance(bytes)
        .inspect_err(|field| eprintln!("invalid serialized card proof: {field}"))?;

    let expected_len = match issuer {
        IssuerName::G2 => 112_459,
        IssuerName::G3 => 113_003,
    };
    if bytes.len() != expected_len {
        return Err("proof length");
    }
    Ok(())
}

#[cfg(all(not(target_os = "wasi"), any(test, feature = "testing")))]
fn check_serialized_instance(bytes: &[u8]) -> Result<(), &'static str> {
    // Both card circuits have two absent optional commitments, then the
    // bincode vector count and 2,048 compressed Tom-256 points of comm_W_rest.
    const REST_ROWS: u64 = 2048;
    const SIZES: usize = 2 + 8 + REST_ROWS as usize * 33;
    for (offset, expected, field) in [
        (0, &[0][..], "U.comm_W_shared"),
        (1, &[0][..], "U.comm_W_precommitted"),
        (2, &REST_ROWS.to_le_bytes(), "U.comm_W_rest"),
        (SIZES, &0u64.to_le_bytes(), "U.num_shared"),
        (SIZES + 8, &0u64.to_le_bytes(), "U.num_precommitted"),
        (SIZES + 16, &(1u64 << 21).to_le_bytes(), "U.num_rest"),
        (SIZES + 24, &[0][..], "U.blind_vars"),
    ] {
        if bytes.get(offset..offset + expected.len()) != Some(expected) {
            return Err(field);
        }
    }
    Ok(())
}

// Circom's first wire is the implicit constant one. Then come the public
// wires, followed by auxiliary wires in R1CS order. The authenticated key
// already contains the constraints.
pub(super) struct Assignment {
    wires: Vec<Scalar>,
    private_start: usize,
}

impl Assignment {
    fn public(&self) -> &[Scalar] {
        &self.wires[1..self.private_start]
    }

    fn private(&self) -> &[Scalar] {
        &self.wires[self.private_start..]
    }

    pub(super) fn checked(wires: Vec<Scalar>, expected: &[Fe]) -> Option<Self> {
        let (one, assignments) = wires.split_first()?;
        let (public, _) = assignments.split_at_checked(expected.len())?;
        if *one != Scalar::ONE
            || !public
                .iter()
                .zip(expected)
                .all(|(actual, expected)| actual.to_repr().as_ref().iter().rev().eq(expected))
        {
            return None;
        }
        Some(Self {
            wires,
            private_start: 1 + expected.len(),
        })
    }
}

impl SpartanCircuit<T256HyraxEngine> for Assignment {
    fn public_values(&self) -> Result<Vec<Scalar>, SynthesisError> {
        Ok(self.public().to_vec())
    }

    fn shared<CS: ConstraintSystem<Scalar>>(
        &self,
        _: &mut CS,
    ) -> Result<Vec<AllocatedNum<Scalar>>, SynthesisError> {
        Ok(Vec::new())
    }

    fn precommitted<CS: ConstraintSystem<Scalar>>(
        &self,
        _: &mut CS,
        _: &[AllocatedNum<Scalar>],
    ) -> Result<Vec<AllocatedNum<Scalar>>, SynthesisError> {
        Ok(Vec::new())
    }

    fn num_challenges(&self) -> usize {
        0
    }

    fn synthesize<CS: ConstraintSystem<Scalar>>(
        &self,
        cs: &mut CS,
        _: &[AllocatedNum<Scalar>],
        _: &[AllocatedNum<Scalar>],
        _: Option<&[Scalar]>,
    ) -> Result<(), SynthesisError> {
        for value in self.public() {
            cs.alloc_input(|| "public wire", || Ok(*value))?;
        }
        for value in self.private() {
            cs.alloc(|| "private wire", || Ok(*value))?;
        }
        Ok(())
    }
}

#[cfg(all(test, not(target_os = "wasi")))]
mod tests {
    use super::{IssuerName, SPARTAN_BLINDING_WIRES, Scalar, check_serialized_proof};
    use bellpepper_core::{ConstraintSystem, num::AllocatedNum, test_cs::TestConstraintSystem};

    #[test]
    fn fake_card_proof_identifies_retained_blind_vars_before_length_check() {
        let mut cs = TestConstraintSystem::<Scalar>::new();
        let blinds: [_; SPARTAN_BLINDING_WIRES] = std::array::from_fn(|i| {
            AllocatedNum::alloc_infallible(cs.namespace(|| format!("mask {i}")), || {
                Scalar::from(i as u64 + 1)
            })
        });
        let some = bincode::serialize(&Some(blinds)).unwrap();
        assert!(some.len() > 1);
        for (issuer, file) in [
            (IssuerName::G2, "valid.proof"),
            (IssuerName::G3, "g3-valid.proof"),
        ] {
            let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../spec/vectors/spartan-verify")
                .join(file);
            let mut proof = std::fs::read(path).unwrap();
            assert_eq!(check_serialized_proof(issuer, &proof), Ok(()));
            proof.push(0);
            assert_eq!(check_serialized_proof(issuer, &proof), Err("proof length"));
            proof.pop();

            let sizes = 10 + 2048 * 33;
            for (offset, field) in [
                (sizes, "U.num_shared"),
                (sizes + 8, "U.num_precommitted"),
                (sizes + 16, "U.num_rest"),
            ] {
                proof[offset] ^= 1;
                assert_eq!(check_serialized_proof(issuer, &proof), Err(field));
                proof[offset] ^= 1;
            }

            // Replace the None tag with all four serialized AllocatedNums.
            let blind_vars = sizes + 3 * 8;
            assert_eq!(proof[blind_vars], 0, "fixture U.blind_vars");
            proof.splice(blind_vars..blind_vars + 1, some.iter().copied());
            assert_eq!(check_serialized_proof(issuer, &proof), Err("U.blind_vars"));
        }
    }
}
