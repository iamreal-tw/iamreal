//! Decode the authenticated Tom-256 proving key in its existing fixed-int bincode layout.
use super::*;
use crate::provider::T256HyraxEngine;
use bincode::Options;

type Engine256 = T256HyraxEngine;
type Scalar = <Engine256 as Engine>::Scalar;

fn length(input: &mut &[u8]) -> Option<usize> {
  usize::try_from(u64::from_le_bytes(input.split_off(..8)?.try_into().ok()?)).ok()
}

// Split by the encoded width, including on wasm32 where usize is four bytes.
fn vector<'a, const WIDTH: usize>(input: &mut &'a [u8]) -> Option<&'a [[u8; WIDTH]]> {
  let bytes = length(input)?.checked_mul(WIDTH)?;
  Some(input.split_off(..bytes)?.as_chunks::<WIDTH>().0)
}

struct EncodedMatrix<'a> {
  data: &'a [[u8; 32]],
  indices: &'a [[u8; 8]],
  indptr: &'a [[u8; 8]],
  cols: usize,
}

impl<'a> EncodedMatrix<'a> {
  fn read(input: &mut &'a [u8], rows: usize, cols: usize) -> Option<Self> {
    let data = vector(input)?;
    let indices = vector(input)?;
    let indptr = vector(input)?;
    if length(input)? != cols
      || data.len() != indices.len()
      || indptr.len() != rows.checked_add(1)?
    {
      return None;
    }
    Some(Self {
      data,
      indices,
      indptr,
      cols,
    })
  }

  fn decode(self) -> Option<SparseMatrix<Scalar>> {
    let mut indices = Vec::new();
    indices.try_reserve_exact(self.indices.len()).ok()?;
    for entry in self.indices {
      let col = usize::try_from(u64::from_le_bytes(*entry)).ok()?;
      if col >= self.cols {
        return None;
      }
      indices.push(col);
    }
    let mut indptr = Vec::new();
    indptr.try_reserve_exact(self.indptr.len()).ok()?;
    for entry in self.indptr {
      let end = usize::try_from(u64::from_le_bytes(*entry)).ok()?;
      if end > indices.len() || indptr.last().is_some_and(|&prev| end < prev) {
        return None;
      }
      indptr.push(end);
    }
    if indptr.first() != Some(&0) || indptr.last() != Some(&indices.len()) {
      return None;
    }
    let mut data = Vec::new();
    data.try_reserve_exact(self.data.len()).ok()?;
    for field in self.data {
      // Use the same canonical field deserializer as the ordinary Serde path.
      data.push(
        bincode::DefaultOptions::new()
          .with_fixint_encoding()
          .deserialize(field)
          .ok()?,
      );
    }
    Some(SparseMatrix {
      data,
      indices,
      indptr,
      cols: self.cols,
    })
  }
}

impl SpartanProverKey<Engine256> {
  /// The caller must authenticate the complete bytes against the circuit's pinned digest.
  pub fn from_authenticated_bytes(mut input: &[u8]) -> Option<Self> {
    let format = bincode::DefaultOptions::new()
      .with_fixint_encoding()
      .with_limit(input.len() as u64);
    let ck = format.deserialize_from(&mut input).ok()?;
    let [
      num_cons,
      num_cons_unpadded,
      num_shared_unpadded,
      num_precommitted_unpadded,
      num_rest_unpadded,
      num_shared,
      num_precommitted,
      num_rest,
      num_public,
      num_challenges,
    ] = format.deserialize_from::<_, [usize; 10]>(&mut input).ok()?;
    let cols = num_shared
      .checked_add(num_precommitted)?
      .checked_add(num_rest)?
      .checked_add(1)?
      .checked_add(num_public)?
      .checked_add(num_challenges)?;
    let a = EncodedMatrix::read(&mut input, num_cons, cols)?;
    let b = EncodedMatrix::read(&mut input, num_cons, cols)?;
    let c = EncodedMatrix::read(&mut input, num_cons, cols)?;
    let vk_digest = input.try_into().ok()?;
    Some(Self {
      ck,
      vk_digest,
      S: SplitR1CSShape {
        num_cons,
        num_cons_unpadded,
        num_shared_unpadded,
        num_precommitted_unpadded,
        num_rest_unpadded,
        num_shared,
        num_precommitted,
        num_rest,
        num_public,
        num_challenges,
        A: a.decode()?,
        B: b.decode()?,
        C: c.decode()?,
        digest: OnceCell::new(),
      },
    })
  }
}
