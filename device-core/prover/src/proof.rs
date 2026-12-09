//! Spartan2 proving against a checked, serialized Tom-256 proving key.

use std::sync::{Mutex, MutexGuard};

use bellpepper_core::{ConstraintSystem, SynthesisError, num::AllocatedNum};
use bincode::Options;
use ff::{Field, PrimeField};
use iamreal_device_checks::{field::Fe, issuers::IssuerName};
use spartan2::{
    provider::T256HyraxEngine,
    traits::{Engine, circuit::SpartanCircuit, snark::R1CSSNARKTrait},
    zk_spartan::{R1CSSNARK, SpartanProverKey},
};

use crate::{IDC_ERR_INTERNAL, IdcProofBudget, witness};

type Scalar = <T256HyraxEngine as Engine>::Scalar;
type Snark = R1CSSNARK<T256HyraxEngine>;

// Headroom over the roughly 2 GiB peak measured with the ordinary key
// loader. See docs/research/proof-migration-measurements-2026-12-08.md.
// Calibrate on phones in #1326. The app supplies local process headroom.
const PARALLEL_BUDGET: u64 = 2560 * 1024 * 1024;

// The pinned Spartan2's bellpepper/zk_r1cs.rs appends these random
// assignments to the circom wires, both in the key shape and when proving.
const SPARTAN_BLINDING_WIRES: usize = 4;

pub fn threads(budget: IdcProofBudget) -> u32 {
    if budget.memory_available < PARALLEL_BUDGET {
        return 1;
    }
    budget.available_cpus.clamp(1, 6)
}

// Separate card-proof sessions must not allocate their working sets at once.
static PROVER: Mutex<()> = Mutex::new(());

fn serialize_proofs() -> MutexGuard<'static, ()> {
    // The lock protects capacity, not proof data. A failed attempt has
    // already spent its challenge and released its working state.
    PROVER.lock().unwrap_or_else(|poisoned| {
        PROVER.clear_poison();
        poisoned.into_inner()
    })
}

pub fn prove(
    issuer: IssuerName,
    witness_data: &[u8],
    proving_key: &[u8],
    budget: IdcProofBudget,
    input: witness::Input<'_>,
    expected: &[Fe],
) -> Result<Vec<u8>, i32> {
    let _guard = serialize_proofs();
    let wires = witness::calculate(issuer, witness_data, input)?;
    let wires = wires
        .into_iter()
        .map(|bytes| {
            Option::<Scalar>::from(Scalar::from_repr(bytes.into())).ok_or(IDC_ERR_INTERNAL)
        })
        .collect::<Result<Vec<_>, _>>()?;

    let (one, assignments) = wires.split_first().ok_or(IDC_ERR_INTERNAL)?;
    let (public, private) = assignments
        .split_at_checked(expected.len())
        .ok_or(IDC_ERR_INTERNAL)?;
    if *one != Scalar::ONE
        || !public
            .iter()
            .zip(expected)
            .all(|(actual, expected)| actual.to_repr().as_ref().iter().rev().eq(expected))
    {
        return Err(IDC_ERR_INTERNAL);
    }

    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads(budget) as usize)
        .spawn_handler(|thread| {
            std::thread::Builder::new()
                .spawn(move || {
                    let _quiet = crate::quiet::enter();
                    thread.run();
                })
                .map(|_| ())
        })
        .build()
        .map_err(|_| IDC_ERR_INTERNAL)?;

    pool.install(|| {
        // The key has already been authenticated against its complete digest.
        let key: SpartanProverKey<T256HyraxEngine> = bincode::DefaultOptions::new()
            .with_fixint_encoding()
            .deserialize(proving_key)
            .map_err(|_| IDC_ERR_INTERNAL)?;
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
                private.len() + SPARTAN_BLINDING_WIRES,
                public.len(),
                0,
            )
        {
            return Err(IDC_ERR_INTERNAL);
        }
        let circuit = Assignment { public, private };
        let prep = Snark::prep_prove(&key, circuit, false).map_err(|_| IDC_ERR_INTERNAL)?;
        let proof = Snark::prove(&key, circuit, &prep, false).map_err(|_| IDC_ERR_INTERNAL)?;
        let bytes = bincode::serialize(&proof).map_err(|_| IDC_ERR_INTERNAL)?;
        let expected_len = match issuer {
            IssuerName::G2 => 112_459,
            IssuerName::G3 => 113_003,
        };
        if bytes.len() != expected_len {
            return Err(IDC_ERR_INTERNAL);
        }
        Ok(bytes)
    })
}

// Circom's first wire is the implicit constant one. Then come the public
// wires, followed by auxiliary wires in R1CS order. The authenticated key
// already contains the constraints.
#[derive(Clone, Copy)]
struct Assignment<'a> {
    public: &'a [Scalar],
    private: &'a [Scalar],
}

impl SpartanCircuit<T256HyraxEngine> for Assignment<'_> {
    fn public_values(&self) -> Result<Vec<Scalar>, SynthesisError> {
        Ok(self.public.to_vec())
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
        for value in self.public {
            cs.alloc_input(|| "public wire", || Ok(*value))?;
        }
        for value in self.private {
            cs.alloc(|| "private wire", || Ok(*value))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn prover_capacity_recovers_after_unwind() {
        assert!(
            std::panic::catch_unwind(|| {
                let _guard = super::serialize_proofs();
                panic!("test unwind");
            })
            .is_err()
        );
        assert!(super::PROVER.is_poisoned());
        drop(super::serialize_proofs());
        assert!(!super::PROVER.is_poisoned());
    }
}
