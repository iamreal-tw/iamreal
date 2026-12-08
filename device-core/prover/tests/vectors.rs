//! Poseidon2 against the reference vectors for the revocation tree.

mod common;

use common::{cases, fe, hex, text, vectors};
use iamreal_device_checks::field::{Fe, MODULUS};
use iamreal_device_checks::hash::{HashFailed, Poseidon2};
use iamreal_device_core::hashes::Barretenberg;

fn inputs(case: &serde_json::Value) -> Vec<Fe> {
    case["inputs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| fe(x.as_str().unwrap()))
        .collect()
}

#[test]
fn poseidon2_of_two_and_three_elements() {
    let v = vectors("poseidon2.json");
    let mut bb = Barretenberg::new().unwrap();
    for (key, n) in [("hash_2", 2), ("hash_3", 3)] {
        for case in cases(&v, key) {
            let inputs = inputs(case);
            assert_eq!(inputs.len(), n);
            assert_eq!(
                format!("0x{}", hex(&bb.poseidon2(&inputs).unwrap())),
                text(case, "hash"),
                "{key}"
            );
        }
    }
}

#[test]
fn poseidon2_takes_only_what_the_specification_defines() {
    let mut bb = Barretenberg::new().unwrap();
    let one = fe("0x0000000000000000000000000000000000000000000000000000000000000001");
    assert_eq!(bb.poseidon2(&[one]), Err(HashFailed));
    assert_eq!(bb.poseidon2(&[one; 4]), Err(HashFailed));
    assert_eq!(bb.poseidon2(&[]), Err(HashFailed));
    // An integer that is not below the modulus is not reduced.
    assert_eq!(bb.poseidon2(&[one, MODULUS]), Err(HashFailed));
    assert_eq!(bb.poseidon2(&[[0xff; 32], one]), Err(HashFailed));
}
