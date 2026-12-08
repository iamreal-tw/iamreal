//! Poseidon over the P-256 base field (spec/revocation-tree.md).

use crate::field::Fe;
use crate::hash::HashFailed;
use crate::tree::TreeHash;
use p256::elliptic_curve::{ff::PrimeField, hazmat::FieldArithmetic};
use std::sync::LazyLock;

type Element = <p256::NistP256 as FieldArithmetic>::FieldElement;
const ROUNDS: usize = 54;

struct Parameters<const W: usize> {
    constants: [[Element; W]; ROUNDS],
    matrix: [[Element; W]; W],
}

impl<const W: usize> Parameters<W> {
    fn read(text: &str) -> Self {
        let mut words = text.lines().map(Element::from_hex_vartime);
        let mut row = || std::array::from_fn(|_| words.next().expect("missing Poseidon constant"));
        let constants = std::array::from_fn(|_| row());
        let matrix = std::array::from_fn(|_| row());
        assert!(words.next().is_none());
        Self { constants, matrix }
    }

    fn permute(&self, mut state: [Element; W]) -> [Element; W] {
        for (round, constants) in self.constants.iter().enumerate() {
            for (i, x) in state.iter_mut().enumerate() {
                *x += constants[i];
                if i == 0 || !(4..ROUNDS - 4).contains(&round) {
                    let square = x.square();
                    *x *= square * square.square();
                }
            }
            state = self.matrix.map(|row| {
                row.iter()
                    .zip(state)
                    .fold(Element::ZERO, |sum, (m, x)| sum + *m * x)
            });
        }
        state
    }
}

static BRANCH: LazyLock<Parameters<3>> =
    LazyLock::new(|| Parameters::read(include_str!("../../../spec/vectors/poseidon7-t3.txt")));
static LEAF: LazyLock<Parameters<4>> =
    LazyLock::new(|| Parameters::read(include_str!("../../../spec/vectors/poseidon7-t4.txt")));

/// The tree's H2 and H3. Inputs and output are canonical big-endian elements.
pub struct Poseidon7;

impl TreeHash for Poseidon7 {
    fn hash(&mut self, inputs: &[Fe]) -> Result<Fe, HashFailed> {
        let decode = |x: &Fe| Option::from(Element::from_repr((*x).into())).ok_or(HashFailed);
        let out = match inputs {
            [a, b] => BRANCH.permute([Element::ZERO, decode(a)?, decode(b)?])[0],
            [a, b, c] => LEAF.permute([Element::ZERO, decode(a)?, decode(b)?, decode(c)?])[0],
            _ => return Err(HashFailed),
        };
        Ok(out.to_repr().into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn words(value: &Value) -> Vec<Element> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|s| Element::from_hex_vartime(s.as_str().unwrap().strip_prefix("0x").unwrap()))
            .collect()
    }

    #[test]
    fn shared_permutations_and_hashes() {
        let vectors: Value =
            serde_json::from_str(include_str!("../../../spec/vectors/poseidon7.json")).unwrap();
        for case in vectors["permutations"].as_array().unwrap() {
            let state = words(&case["inputs"]);
            let output = match state.len() {
                3 => BRANCH.permute(state.try_into().unwrap()).to_vec(),
                4 => LEAF.permute(state.try_into().unwrap()).to_vec(),
                _ => panic!("unexpected width"),
            };
            assert_eq!(output, words(&case["outputs"]));
        }
        for case in vectors["hashes"].as_array().unwrap() {
            let inputs: Vec<Fe> = words(&case["inputs"])
                .iter()
                .map(|x| x.to_repr().into())
                .collect();
            let expected = Element::from_hex_vartime(
                case["hash"].as_str().unwrap().strip_prefix("0x").unwrap(),
            );
            assert_eq!(
                Poseidon7.hash(&inputs).unwrap().as_slice(),
                expected.to_repr().as_slice()
            );
        }
    }
}
