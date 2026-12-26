//! Evaluates A, B and C at (r_x, r_y) from a stream of (row, column, value)
//! entries, without the two full eq tables.
//!
//! Upstream builds T_x = eq(r_x, ·) and T_y = eq(r_y, ·) in full and sums
//! `val · T_x[row] · T_y[col]`. An eq table is a tensor product: with the
//! index split into high and low bits,
//! `T[(hi << m) | lo] = T_hi[hi] · T_lo[lo]`, where T_hi is the eq table of
//! the first challenges and T_lo that of the last `m` (the first challenge
//! is the index's highest bit). So
//!
//!   Σ val · T_x[row] · T_y[col]
//!     = Σ_{rh, ch} Xhi[rh] · Yhi[ch] · ( Σ_{entries in bucket (rh, ch)} val · Xlo[rl] · Ylo[cl] )
//!
//! The inner sums go into one accumulator per (rh, ch) bucket; the outer sum
//! is taken once per matrix. The value computed is the same field element:
//! field addition is exact, so the order of the terms does not matter.

use crate::{Result, Scalar};
use ff::Field;
use spartan2::polys::eq::EqPolynomial;

/// The most rows the low row table may cover (2^16 entries, 2 MiB).
const ROW_LOW_BITS: usize = 16;

enum Value {
    One,
    MinusOne,
    Other(Scalar),
}

pub struct Evaluator {
    x_lo: Vec<Scalar>,
    y_lo: Vec<Scalar>,
    x_hi: Vec<Scalar>,
    y_hi: Vec<Scalar>,
    x_lo_bits: u32,
    y_lo_bits: u32,
    y_hi_bits: u32,
    rows: u64,
    cols: u64,
    acc: Vec<Scalar>,
    values: Vec<Value>,
    done: Vec<Scalar>,
}

impl Evaluator {
    pub fn new(r_x: &[Scalar], r_y: &[Scalar]) -> Result<Self> {
        if r_x.len() > 32 || r_y.len() > 32 {
            return Err("more challenges than a matrix index has bits".into());
        }
        let x_lo_bits = r_x.len().min(ROW_LOW_BITS);
        let y_lo_bits = r_y.len() / 2;
        let (x_hi, x_lo) = r_x.split_at(r_x.len() - x_lo_bits);
        let (y_hi, y_lo) = r_y.split_at(r_y.len() - y_lo_bits);
        // Upstream's own table builder, on each part of the challenges.
        let x_hi_table = EqPolynomial::evals_from_points(x_hi);
        let y_hi_table = EqPolynomial::evals_from_points(y_hi);
        Ok(Evaluator {
            x_lo: EqPolynomial::evals_from_points(x_lo),
            y_lo: EqPolynomial::evals_from_points(y_lo),
            x_lo_bits: x_lo_bits as u32,
            y_lo_bits: y_lo_bits as u32,
            y_hi_bits: y_hi.len() as u32,
            rows: 1 << r_x.len(),
            cols: 1 << r_y.len(),
            acc: vec![Scalar::ZERO; x_hi_table.len() * y_hi_table.len()],
            x_hi: x_hi_table,
            y_hi: y_hi_table,
            values: Vec::new(),
            done: Vec::new(),
        })
    }

    /// Gives the next value code its field element. Codes are defined in
    /// order, before they are used, and never redefined.
    pub fn define(&mut self, value: Scalar) {
        self.values.push(if value == Scalar::ONE {
            Value::One
        } else if value == -Scalar::ONE {
            Value::MinusOne
        } else {
            Value::Other(value)
        });
    }

    #[inline]
    pub fn entry(&mut self, row: u64, col: u64, code: u32) -> Result<()> {
        // Upstream indexes T_x and T_y with these and panics past the end.
        if row >= self.rows || col >= self.cols {
            return Err("matrix entry outside the evaluation tables".into());
        }
        let value = self
            .values
            .get(code as usize)
            .ok_or("matrix entry uses an undefined value code")?;
        let x = &self.x_lo[(row & ((1 << self.x_lo_bits) - 1)) as usize];
        let y = &self.y_lo[(col & ((1 << self.y_lo_bits) - 1)) as usize];
        // As upstream: no multiplication by a coefficient of 1 or -1.
        let term = match value {
            Value::One => *y * x,
            Value::MinusOne => -(*y * x),
            Value::Other(value) => *y * x * value,
        };
        let bucket = ((row >> self.x_lo_bits) << self.y_hi_bits) | (col >> self.y_lo_bits);
        self.acc[bucket as usize] += term;
        Ok(())
    }

    /// Ends the current matrix: folds its buckets into one evaluation and
    /// clears them for the next matrix.
    pub fn finish_matrix(&mut self) {
        let mut total = Scalar::ZERO;
        for (x, row) in self.x_hi.iter().zip(self.acc.chunks_mut(self.y_hi.len())) {
            let mut sum = Scalar::ZERO;
            for (y, bucket) in self.y_hi.iter().zip(row.iter_mut()) {
                sum += *y * *bucket;
                *bucket = Scalar::ZERO;
            }
            total += *x * sum;
        }
        self.done.push(total);
    }

    /// The evaluations of exactly three finished matrices.
    pub fn evals(&self) -> Result<[Scalar; 3]> {
        match self.done.as_slice() {
            [a, b, c] => Ok([*a, *b, *c]),
            _ => Err("expected exactly three matrices".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic full-width field elements.
    fn scalars(seed: u64, len: usize) -> Vec<Scalar> {
        let mut state = seed;
        (0..len)
            .map(|_| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                (Scalar::from(state) + Scalar::from(7u64)).invert().unwrap()
            })
            .collect()
    }

    /// eq(r, index) from its definition, without a table: the first
    /// challenge goes with the index's highest bit.
    fn eq(r: &[Scalar], index: u64) -> Scalar {
        r.iter().enumerate().fold(Scalar::ONE, |product, (i, x)| {
            let bit = index >> (r.len() - 1 - i) & 1;
            product * if bit == 1 { *x } else { Scalar::ONE - *x }
        })
    }

    fn single(r_x: &[Scalar], r_y: &[Scalar], row: u64, col: u64, value: Scalar) -> Scalar {
        let mut evaluator = Evaluator::new(r_x, r_y).unwrap();
        evaluator.define(value);
        evaluator.entry(row, col, 0).unwrap();
        for _ in 0..3 {
            evaluator.finish_matrix();
        }
        let [a, b, c] = evaluator.evals().unwrap();
        // Finishing a matrix clears the buckets for the next one.
        assert_eq!((b, c), (Scalar::ZERO, Scalar::ZERO));
        a
    }

    #[test]
    fn the_definition_of_eq_is_upstreams_table() {
        let r = scalars(1, 5);
        let table = EqPolynomial::evals_from_points(&r);
        for (index, value) in table.iter().enumerate() {
            assert_eq!(*value, eq(&r, index as u64));
        }
    }

    /// One entry at a time, so a swapped or shifted bit cannot cancel out:
    /// every single-bit row and column, the corners, and indices with
    /// bits on both sides of each split. The sizes are the card circuits'
    /// (rows split 5 + 16, columns 11 + 11) and ones where the split falls
    /// elsewhere or not at all.
    #[test]
    fn each_index_bit_meets_its_own_challenge() {
        for (x_len, y_len) in [(21, 22), (16, 1), (3, 0), (0, 5), (17, 7)] {
            let (r_x, r_y) = (scalars(2, x_len), scalars(3, y_len));
            let indices = |len: usize| {
                let top = (1u64 << len) - 1;
                let mut all = vec![0, top, top / 3, top - top / 3, 0x15_5555 & top];
                all.extend((0..len).map(|bit| 1 << bit));
                all.extend((0..len).map(|bit| top ^ (1 << bit)));
                all
            };
            let value = scalars(4, 1)[0];
            for &row in &indices(x_len) {
                for &col in &indices(y_len) {
                    let expected = eq(&r_x, row) * eq(&r_y, col);
                    assert_eq!(single(&r_x, &r_y, row, col, Scalar::ONE), expected);
                    assert_eq!(single(&r_x, &r_y, row, col, -Scalar::ONE), -expected);
                    assert_eq!(single(&r_x, &r_y, row, col, value), expected * value);
                }
            }
        }
    }

    /// Three matrices of many entries against the sum upstream takes over
    /// the two full tables.
    #[test]
    fn matrices_sum_as_over_the_full_tables() {
        let (x_len, y_len) = (18, 9);
        let (r_x, r_y) = (scalars(5, x_len), scalars(6, y_len));
        let (t_x, t_y) = (
            EqPolynomial::evals_from_points(&r_x),
            EqPolynomial::evals_from_points(&r_y),
        );
        let mut values = vec![Scalar::ONE, -Scalar::ONE];
        values.extend(scalars(7, 30));
        let mut evaluator = Evaluator::new(&r_x, &r_y).unwrap();
        for value in &values {
            evaluator.define(*value);
        }
        let mut state = 8u64;
        let mut next = |below: u64| {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (state >> 33) % below
        };
        let mut expected = [Scalar::ZERO; 3];
        for sum in &mut expected {
            for _ in 0..20_000 {
                let (row, col) = (next(1 << x_len), next(1 << y_len));
                let code = next(values.len() as u64);
                evaluator.entry(row, col, code as u32).unwrap();
                *sum += values[code as usize] * t_x[row as usize] * t_y[col as usize];
            }
            evaluator.finish_matrix();
        }
        assert_eq!(evaluator.evals().unwrap(), expected);
    }

    #[test]
    fn entries_outside_the_tables_and_undefined_codes_are_errors() {
        let (r_x, r_y) = (scalars(9, 4), scalars(10, 6));
        let mut evaluator = Evaluator::new(&r_x, &r_y).unwrap();
        evaluator.define(Scalar::ONE);
        assert!(evaluator.entry(15, 63, 0).is_ok());
        assert!(evaluator.entry(16, 0, 0).is_err());
        assert!(evaluator.entry(0, 64, 0).is_err());
        assert!(evaluator.entry(0, 0, 1).is_err());
        assert!(evaluator.entry(u64::MAX, 0, 0).is_err());
    }

    #[test]
    fn only_exactly_three_matrices_have_evaluations() {
        let mut evaluator = Evaluator::new(&scalars(11, 2), &scalars(12, 2)).unwrap();
        for finished in 0..5 {
            assert_eq!(evaluator.evals().is_ok(), finished == 3);
            evaluator.finish_matrix();
        }
    }
}
