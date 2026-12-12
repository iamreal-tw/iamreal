//! Scratch variant of the specified permutation with sparse partial rounds.

use crate::field::Fe;
use crate::hash::HashFailed;
use crate::tree::TreeHash;
use p256::elliptic_curve::{ff::PrimeField, hazmat::FieldArithmetic};
use std::sync::LazyLock;

type Element = <p256::NistP256 as FieldArithmetic>::FieldElement;
const ROUNDS: usize = 54;
const FULL: usize = 4;
const PARTIAL: usize = 46;

struct SparseRound<const W: usize, const TAIL: usize> {
    constants: [Element; W],
    first_row: [Element; W],
    column_tail: [Element; TAIL],
}

struct Parameters<const W: usize, const TAIL: usize> {
    constants: [[Element; W]; ROUNDS],
    matrix: [[Element; W]; W],
    sparse: [SparseRound<W, TAIL>; PARTIAL],
    restore: [[Element; TAIL]; TAIL],
}

fn seventh(x: Element) -> Element {
    let square = x.square();
    x * (square * square.square())
}

fn dot(a: &[Element], b: &[Element]) -> Element {
    a.iter()
        .zip(b)
        .fold(Element::ZERO, |sum, (x, y)| sum + *x * *y)
}

impl<const W: usize, const TAIL: usize> Parameters<W, TAIL> {
    fn read(dense: &str, sparse: &str) -> Self {
        let mut words = dense.lines().map(Element::from_hex_vartime);
        let mut row = || std::array::from_fn(|_| words.next().expect("missing dense word"));
        let constants = std::array::from_fn(|_| row());
        let matrix = std::array::from_fn(|_| row());
        assert!(words.next().is_none());

        let mut words = sparse.lines().map(Element::from_hex_vartime);
        let mut word = || words.next().expect("missing sparse word");
        let sparse = std::array::from_fn(|_| SparseRound {
            constants: std::array::from_fn(|_| word()),
            first_row: std::array::from_fn(|_| word()),
            column_tail: std::array::from_fn(|_| word()),
        });
        let restore = std::array::from_fn(|_| std::array::from_fn(|_| word()));
        assert!(words.next().is_none());
        Self {
            constants,
            matrix,
            sparse,
            restore,
        }
    }

    fn full_round(&self, state: [Element; W], round: usize) -> [Element; W] {
        let powered: [Element; W] =
            std::array::from_fn(|i| seventh(state[i] + self.constants[round][i]));
        self.matrix.map(|row| dot(&row, &powered))
    }

    fn permute(&self, mut state: [Element; W]) -> [Element; W] {
        for round in 0..FULL {
            state = self.full_round(state, round);
        }
        for round in &self.sparse {
            for (word, constant) in state.iter_mut().zip(round.constants) {
                *word += constant;
            }
            let powered = seventh(state[0]);
            state[0] = powered;
            let first = dot(&round.first_row, &state);
            for (word, scale) in state[1..].iter_mut().zip(round.column_tail) {
                *word += scale * powered;
            }
            state[0] = first;
        }
        let restored = self.restore.map(|row| dot(&row, &state[1..]));
        state[1..].copy_from_slice(&restored);
        for round in (ROUNDS - FULL)..ROUNDS {
            state = self.full_round(state, round);
        }
        state
    }
}

static BRANCH: LazyLock<Parameters<3, 2>> = LazyLock::new(|| {
    Parameters::read(
        include_str!("../../../spec/vectors/poseidon7-t3.txt"),
        include_str!("../../../spec/vectors/poseidon7-sparse-t3.txt"),
    )
});
static LEAF: LazyLock<Parameters<4, 3>> = LazyLock::new(|| {
    Parameters::read(
        include_str!("../../../spec/vectors/poseidon7-t4.txt"),
        include_str!("../../../spec/vectors/poseidon7-sparse-t4.txt"),
    )
});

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
