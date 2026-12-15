//! Poseidon over the P-256 base field (spec/revocation-tree.md).

use crate::field::Fe;
use crate::hash::HashFailed;
use crate::tree::TreeHash;
use p256::elliptic_curve::{ff::PrimeField, hazmat::FieldArithmetic};
use std::sync::LazyLock;

type Element = <p256::NistP256 as FieldArithmetic>::FieldElement;
const ROUNDS: usize = 54;
const HALF_FULL: usize = 4;
type Matrix<const W: usize> = [[Element; W]; W];

struct SparseRound<const W: usize> {
    constants: [Element; W],
    first_row: [Element; W],
    first_column: [Element; W],
}

struct Parameters<const W: usize> {
    constants: [[Element; W]; ROUNDS],
    matrix: Matrix<W>,
    partial: Vec<SparseRound<W>>,
    restore: Matrix<W>,
}

fn seventh(x: Element) -> Element {
    let square = x.square();
    x * (square * square.square())
}

fn dot<const W: usize>(row: &[Element; W], state: &[Element; W]) -> Element {
    row.iter()
        .zip(state)
        .fold(Element::ZERO, |sum, (a, b)| sum + *a * *b)
}

fn identity<const W: usize>() -> Matrix<W> {
    std::array::from_fn(|i| {
        std::array::from_fn(|j| if i == j { Element::ONE } else { Element::ZERO })
    })
}

fn multiply<const W: usize>(a: &Matrix<W>, b: &Matrix<W>) -> Matrix<W> {
    std::array::from_fn(|i| {
        std::array::from_fn(|j| (0..W).fold(Element::ZERO, |sum, k| sum + a[i][k] * b[k][j]))
    })
}

// Gauss-Jordan on public parameters only. Every leading minor of the
// lower-right block is nonzero by the MDS property, so no pivoting is needed.
fn inverse<const W: usize>(mut matrix: Matrix<W>) -> Matrix<W> {
    let mut result = identity();
    for i in 0..W {
        let scale = matrix[i][i].invert_vartime().unwrap();
        for j in 0..W {
            matrix[i][j] *= scale;
            result[i][j] *= scale;
        }
        for k in 0..W {
            if k == i {
                continue;
            }
            let factor = matrix[k][i];
            for j in 0..W {
                matrix[k][j] -= factor * matrix[i][j];
                result[k][j] -= factor * result[i][j];
            }
        }
    }
    result
}

impl<const W: usize> Parameters<W> {
    fn read(text: &str) -> Self {
        let mut words = text.lines().map(Element::from_hex_vartime);
        let mut row = || std::array::from_fn(|_| words.next().expect("missing Poseidon constant"));
        let constants: [_; ROUNDS] = std::array::from_fn(|_| row());
        let matrix: Matrix<W> = std::array::from_fn(|_| row());
        assert!(words.next().is_none());

        // Let D be the lower-right block of M and B = diag(1, D).
        // Partial round j operates on B^(-j) times the original state.
        // This commutes with the first-coordinate S-box. Transform the
        // constants by B^(-j) and the mix by B^(-j-1) M B^j, whose
        // lower-right block is the identity. Derive everything once from
        // the same spec words and restore the original basis at the end.
        let mut block = matrix;
        block[0] = identity::<W>()[0];
        for row in &mut block[1..] {
            row[0] = Element::ZERO;
        }
        let step = inverse(block);
        let mut basis = identity();
        let mut restore = identity();
        let mut partial = Vec::with_capacity(ROUNDS - 2 * HALF_FULL);
        for original in &constants[HALF_FULL..ROUNDS - HALF_FULL] {
            let constants = basis.map(|row| dot(&row, original));
            basis = multiply(&step, &basis);
            let sparse = multiply(&multiply(&basis, &matrix), &restore);
            partial.push(SparseRound {
                constants,
                first_row: sparse[0],
                first_column: sparse.map(|row| row[0]),
            });
            restore = multiply(&restore, &block);
        }
        Self {
            constants,
            matrix,
            partial,
            restore,
        }
    }

    fn full_round(&self, state: [Element; W], constants: &[Element; W]) -> [Element; W] {
        let powered = std::array::from_fn(|i| seventh(state[i] + constants[i]));
        self.matrix.map(|row| dot(&row, &powered))
    }

    fn permute(&self, mut state: [Element; W]) -> [Element; W] {
        for constants in &self.constants[..HALF_FULL] {
            state = self.full_round(state, constants);
        }
        for round in &self.partial {
            for (word, constant) in state.iter_mut().zip(round.constants) {
                *word += constant;
            }
            let powered = seventh(state[0]);
            state[0] = powered;
            let first = dot(&round.first_row, &state);
            for (word, scale) in state[1..].iter_mut().zip(&round.first_column[1..]) {
                *word += *scale * powered;
            }
            state[0] = first;
        }
        state = self.restore.map(|row| dot(&row, &state));
        for constants in &self.constants[ROUNDS - HALF_FULL..] {
            state = self.full_round(state, constants);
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
    // Keep the original dense permutation as an independent reference.
    fn dense_permute<const W: usize>(
        params: &Parameters<W>,
        mut state: [Element; W],
    ) -> [Element; W] {
        for (round, constants) in params.constants.iter().enumerate() {
            for (i, x) in state.iter_mut().enumerate() {
                *x += constants[i];
                if i == 0 || !(4..50).contains(&round) {
                    let square = x.square();
                    *x *= square * square.square();
                }
            }
            state = params.matrix.map(|row| {
                row.iter()
                    .zip(state)
                    .fold(Element::ZERO, |sum, (m, x)| sum + *m * x)
            });
        }
        state
    }

    #[test]
    fn sparse_matches_every_coordinate_of_the_dense_permutation() {
        fn compare<const W: usize>(params: &Parameters<W>) {
            let mut state = [Element::ZERO; W];
            for _ in 0..32 {
                let expected = dense_permute(params, state);
                assert_eq!(params.permute(state), expected);
                state = expected;
            }
        }
        compare(&BRANCH);
        compare(&LEAF);
    }

    struct Dense;

    impl TreeHash for Dense {
        fn hash(&mut self, inputs: &[Fe]) -> Result<Fe, HashFailed> {
            let decode = |x: &Fe| Element::from_repr((*x).into()).unwrap();
            let first = match inputs {
                [a, b] => dense_permute(&BRANCH, [Element::ZERO, decode(a), decode(b)])[0],
                [a, b, c] => {
                    dense_permute(&LEAF, [Element::ZERO, decode(a), decode(b), decode(c)])[0]
                }
                _ => return Err(HashFailed),
            };
            Ok(first.to_repr().into())
        }
    }

    #[test]
    #[ignore = "full-size CRLs; run with --release --ignored"]
    fn full_size_crls_match_dense_roots_and_paths() {
        use crate::key::Key;
        use crate::tree::{TreeResult, build_in_threads, build_part};
        use sha2::{Digest, Sha256};

        for (issuer, count) in [("G2", 337_027), ("G3", 184_419)] {
            let keys: Vec<_> = (0..count)
                .map(|i| {
                    let digest = Sha256::digest(format!("{issuer}:{i}"));
                    Key::from_unsigned(&digest[..16]).unwrap()
                })
                .collect();
            for byte in [1, 7] {
                let target = Key::from_unsigned(&[byte]).unwrap();
                let before = build_in_threads(
                    &keys,
                    target,
                    2,
                    |group, target| build_part(group, 2, target, &mut Dense),
                    &mut Dense,
                )
                .unwrap();
                let after = build_in_threads(
                    &keys,
                    target,
                    3,
                    |group, target| build_part(group, 3, target, &mut Poseidon7),
                    &mut Poseidon7,
                )
                .unwrap();
                assert!(matches!(before, TreeResult::Absent(_)));
                assert_eq!(before, after, "{issuer}, serial {byte}");
            }
        }
    }
}
