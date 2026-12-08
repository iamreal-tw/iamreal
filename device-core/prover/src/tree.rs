//! Tree witnesses for the frozen Noir circuit.

use iamreal_device_checks::field::Fe;
use iamreal_device_checks::hash::{HashFailed, Poseidon2};
use iamreal_device_checks::key::Key;
use iamreal_device_checks::tree::{TreeError, TreeHash, TreeResult, build_in_threads, build_part};

use crate::hashes::Barretenberg;

impl TreeHash for Barretenberg {
    fn hash(&mut self, inputs: &[Fe]) -> Result<Fe, HashFailed> {
        self.poseidon2(inputs)
    }
}

/// Build the four-thread witness used by a Noir proving session.
pub fn build_noir_tree(keys: &[Key], target: Key) -> Result<TreeResult, TreeError> {
    const SPLIT_BITS: usize = 2;
    build_in_threads(
        keys,
        target,
        SPLIT_BITS,
        |group, target| {
            let _quiet = crate::quiet::enter();
            build_part(group, SPLIT_BITS, target, &mut Barretenberg::new()?)
        },
        &mut Barretenberg::new()?,
    )
}
