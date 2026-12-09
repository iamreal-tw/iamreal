//! Spartan2 proving against a checked, serialized Tom-256 proving key.

use std::sync::{Mutex, MutexGuard};

use iamreal_device_checks::{field::Fe, issuers::IssuerName};

use crate::{IDC_ERR_INTERNAL, IdcProofBudget, witness};

mod assignment;
use assignment::{Assignment, decode_wires, prove_assignment};

// Headroom over the roughly 2 GiB peak measured with the ordinary key
// loader. See docs/research/proof-migration-measurements-2026-12-08.md.
// Calibrate on phones in #1326. The app supplies local process headroom.
const PARALLEL_BUDGET: u64 = 2560 * 1024 * 1024;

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
    let wires =
        decode_wires(witness::calculate(issuer, witness_data, input)?).ok_or(IDC_ERR_INTERNAL)?;
    let circuit = Assignment::checked(&wires, expected).ok_or(IDC_ERR_INTERNAL)?;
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

    // The key has already been authenticated against its complete digest.
    pool.install(|| prove_assignment(issuer, proving_key, circuit))
        .ok_or(IDC_ERR_INTERNAL)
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
