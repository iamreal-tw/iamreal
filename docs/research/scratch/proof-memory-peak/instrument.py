"""Insert phase markers and the optional lifetime experiment in copied sources."""

import argparse
from pathlib import Path
import shutil


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("build", type=Path)
parser.add_argument("variant", choices=("baseline", "release-fold", "release-fold-exact-key"))
args = parser.parse_args()
core = args.build / "device-core"
spartan = args.build / "spartan2"


def replace(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        raise ValueError(f"{path}: expected exactly one {old!r}")
    path.write_text(text.replace(old, new))


def phase(path, before, name, prefix=""):
    indent = before[:len(before) - len(before.lstrip())]
    replace(path, before, f'{indent}{prefix}proof_memory_stage("{name}");\n{before}')


probe_src = Path(__file__).resolve().parent
for source, dest in [("profile.rs", "src/profile.rs"), ("main.rs", "examples/memory-probe.rs")]:
    shutil.copyfile(probe_src / source, core / "prover" / dest)

lib = core / "prover/src/lib.rs"
replace(lib, "mod alloc;", "mod alloc;\npub mod profile;")
allocator = core / "prover/src/alloc.rs"
replace(allocator, "static ALLOCATOR: ZeroOnFree<System> = ZeroOnFree(System);", """
static ALLOCATOR: ZeroOnFree<crate::profile::Count<System>> =
    ZeroOnFree(crate::profile::Count(System));""".lstrip())

prove = core / "prover/src/proof.rs"
replace(prove, """    let wires =
        decode_wires(witness::calculate(issuer, witness_data, input)?).ok_or(IDC_ERR_INTERNAL)?;""", """    crate::profile::proof_memory_stage("circom_witness");
    let witness = witness::calculate(issuer, witness_data, input)?;
    crate::profile::proof_memory_stage("wire_decode_pool");
    let wires = decode_wires(witness).ok_or(IDC_ERR_INTERNAL)?;""")

assignment = core / "prover/src/proof/assignment.rs"
for before, name in [
    ("    let key: SpartanProverKey", "key_deserialize"),
    ("    let prep = Snark::prep_prove", "spartan_prep"),
    ("    let proof = Snark::prove", "spartan_synthesis"),
    ("    let bytes = bincode::serialize", "serialize"),
    ("    Some(bytes)", "proof_cleanup"),
]:
    phase(assignment, before, name, "crate::profile::")

snark = spartan / "src/zk_spartan.rs"
r1cs = spartan / "src/bellpepper/zk_r1cs.rs"
replace(snark, "use web_time::Instant;", """use web_time::Instant;

static PROOF_MEMORY_STAGE: std::sync::OnceLock<fn(&'static str)> = std::sync::OnceLock::new();

/// Registers a callback for this scratch build's phase boundaries.
pub fn register_proof_memory_stage(callback: fn(&'static str)) {
  assert!(PROOF_MEMORY_STAGE.set(callback).is_ok());
}

pub(crate) fn proof_memory_stage(stage: &'static str) {
  if let Some(callback) = PROOF_MEMORY_STAGE.get() {
    callback(stage);
  }
}""")
phase(r1cs, "    // commit to the rest with partial commitment", "witness_commit", "crate::zk_spartan::")
for before, name in [
    ("    let mut outer_sumcheck_masks", "outer_prepare"),
    ("    // outer sum-check\n    let (_sc_span", "outer_sumcheck"),
    ("    // inner sum-check preparation", "inner_prepare"),
    ("    // inner sum-check\n    let (_sc2_span", "inner_sumcheck"),
    ("    let (ipa_proof_inner, ipa_instance_inner) = {", "inner_mask_opening"),
    ("    let (_pcs_span, pcs_t) = start_span!(\"pcs_prove\");", "hyrax_opening"),
]:
    phase(snark, before, name)

if args.variant != "baseline":
    # These locals have completed their last use. Drop the clone in `prove`
    # when it has yielded the actual witness, and the caller's prep after prove.
    replace(snark, "    Self::prove_inner(pk, &U, &W, &mut transcript)",
            "    drop(prep_snark);\n    Self::prove_inner(pk, &U, &W, &mut transcript)")
    replace(assignment, '    crate::profile::proof_memory_stage("serialize");',
            '    drop(prep);\n    crate::profile::proof_memory_stage("serialize");')
    replace(r1cs, "R1CSWitness::<E>::new_unchecked(ps.W.clone(), r_W, is_small)?",
            "R1CSWitness::<E>::new_unchecked(std::mem::take(&mut ps.W), r_W, is_small)?")
    replace(snark, '    proof_memory_stage("inner_prepare");', """    drop((poly_tau, poly_Az, poly_Bz, poly_Cz));
    proof_memory_stage("inner_prepare");""")

    # Keep the verifier's polynomial and transcript identical. For each matrix,
    # first compute its unweighted contribution in the same CSR traversal order.
    # Add that contribution into the output in place before reusing the buffer.
    start = snark.read_text()
    first = start.index('    let (_sparse_span, sparse_t) = start_span!("compute_eval_table_sparse");')
    last = start.index('    let (_z_span, z_t) = start_span!("prepare_poly_z");', first)
    snark.write_text(start[:first] + """    let poly_ABC = compute_eval_table_folded(&pk.S, &evals_rx, r);
    drop(evals_rx);

""" + start[last:])
    replace(snark, "/// A type that holds the pre-processed state for proving", """// One reusable scratch table plus the resulting polynomial.
fn compute_eval_table_folded<E: Engine>(
  shape: &SplitR1CSShape<E>,
  rx: &[E::Scalar],
  r: E::Scalar,
) -> Vec<E::Scalar> {
  assert_eq!(rx.len(), shape.num_cons);
  let num_vars = shape.num_shared + shape.num_precommitted + shape.num_rest;
  let evaluate = |matrix: &SparseMatrix<E::Scalar>, table: &mut [E::Scalar]| {
    for (row, ptrs) in matrix.indptr.windows(2).enumerate() {
      for (value, column) in matrix.get_row_unchecked(ptrs.try_into().unwrap()) {
        table[*column] += rx[row] * value;
      }
    }
  };
  let mut combined = vec![E::Scalar::ZERO; 2 * num_vars];
  let mut scratch = vec![E::Scalar::ZERO; 2 * num_vars];
  evaluate(&shape.A, &mut combined);
  for (matrix, weight) in [(&shape.B, r), (&shape.C, r * r)] {
    evaluate(matrix, &mut scratch);
    combined.par_iter_mut().zip(scratch.par_iter_mut()).for_each(|(out, value)| {
      *out += weight * *value;
      *value = E::Scalar::ZERO;
    });
  }
  combined
}

/// A type that holds the pre-processed state for proving""")
    # The original helper has no callers in this copy. Keep it in the pin to
    # make the experimental diff small.
    replace(snark, "pub(crate) fn compute_eval_table_sparse<E: Engine>(",
            "#[allow(dead_code)]\npub(crate) fn compute_eval_table_sparse<E: Engine>(")

if args.variant == "release-fold-exact-key":
    sparse = spartan / "src/r1cs/sparse.rs"
    for field in ("data", "indices", "indptr"):
        before = f"  pub {field}: Vec<"
        bound = '  #[serde(bound(deserialize = "F: Deserialize<\'de>"))]\n' if field == "data" else ""
        replace(sparse, before,
                '  #[serde(deserialize_with = "read_checked_key_vector")]\n' + bound + before)
    replace(sparse, "impl<F: PrimeField> SparseMatrix<F> {", """// Scratch only. The harness authenticates the pinned card-proof key before
// deserialization. Reject any single reservation larger than either key.
fn read_checked_key_vector<'de, D, T>(deserializer: D) -> Result<Vec<T>, D::Error>
where
  D: serde::Deserializer<'de>,
  T: Deserialize<'de>,
{
  use serde::de::{Error, SeqAccess, Visitor};
  struct KeyVector<T>(std::marker::PhantomData<T>);

  impl<'de, T: Deserialize<'de>> Visitor<'de> for KeyVector<T> {
    type Value = Vec<T>;

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
      f.write_str("a bounded, length-prefixed vector from a pinned proving key")
    }

    fn visit_seq<S: SeqAccess<'de>>(self, mut seq: S) -> Result<Vec<T>, S::Error> {
      let len = seq.size_hint().ok_or_else(|| S::Error::custom("missing key vector length"))?;
      if len > 618_502_234 / std::mem::size_of::<T>() {
        return Err(S::Error::custom("key vector exceeds key size"));
      }
      let mut values = Vec::new();
      values.try_reserve_exact(len).map_err(S::Error::custom)?;
      for _ in 0..len {
        values.push(seq.next_element()?.ok_or_else(|| S::Error::custom("truncated key vector"))?);
      }
      Ok(values)
    }
  }

  deserializer.deserialize_seq(KeyVector(std::marker::PhantomData))
}

impl<F: PrimeField> SparseMatrix<F> {""")
