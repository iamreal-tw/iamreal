//! Prove a checked circom assignment using the pinned Spartan2.

use bellpepper_core::{ConstraintSystem, SynthesisError, num::AllocatedNum};
use bincode::Options;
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
    let key: SpartanProverKey<T256HyraxEngine> = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .deserialize(proving_key)
        .ok()?;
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
    let expected_len = match issuer {
        IssuerName::G2 => 112_459,
        IssuerName::G3 => 113_003,
    };
    if bytes.len() != expected_len {
        return None;
    }
    Some(bytes)
}

// Circom's first wire is the implicit constant one. Then come the public
// wires, followed by auxiliary wires in R1CS order. The authenticated key
// already contains the constraints.
#[derive(Clone)]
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
