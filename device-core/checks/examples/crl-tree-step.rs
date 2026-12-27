//! One step of building a CRL's tree, which the backend runs in a Worker as
//! wasm32-wasip1 (worker/src/crl-tree-wasm.ts), which runs it again and
//! again in one instance, so that it can do other work between two steps. Reads one request from
//! stdin and writes a 32-byte Tom-256 root to stdout. The first byte says
//! what the rest is:
//!
//! - 0, then a level, then 20-byte unsigned big-endian keys that share
//!   their `level` low bits: the root of their subtree.
//! - 1, then `split_bits`, then the 32-byte root and the little-endian
//!   32-bit key count of each of the `2^split_bits` subtrees, indexed by
//!   their keys' low bits: the root of the tree.

use std::io::{self, Read, Write};

use iamreal_device_checks::{
    field::Fe,
    key::Key,
    tree::{join_subtree_roots, subtree_root},
};

const KEY_BYTES: usize = 20;
const SUBTREE_BYTES: usize = 32 + 4;
const MAX_BITS: usize = 16;

/// `None` if the request is not one of the two, or there is no such tree.
fn root(request: &[u8]) -> Option<Fe> {
    let (&[step, bits], rest) = request.split_first_chunk()?;
    let bits = usize::from(bits);
    if bits > MAX_BITS {
        return None;
    }
    match step {
        0 => {
            let (chunks, []) = rest.as_chunks::<KEY_BYTES>() else {
                return None;
            };
            let mut keys = chunks
                .iter()
                .map(|bytes| Key::from_unsigned(bytes))
                .collect::<Option<Vec<_>>>()?;
            let group = keys.first().map(|key| key.low_bits(bits));
            if keys.iter().any(|key| Some(key.low_bits(bits)) != group) {
                return None;
            }
            subtree_root(&mut keys, bits).ok()
        }
        1 => {
            let (chunks, []) = rest.as_chunks::<SUBTREE_BYTES>() else {
                return None;
            };
            let subtrees: Vec<(Fe, usize)> = chunks
                .iter()
                .map(|bytes| {
                    let (root, count) = bytes.split_at(32);
                    let count = u32::from_le_bytes(count.try_into().expect("4 bytes"));
                    (root.try_into().expect("32 bytes"), count as usize)
                })
                .collect();
            join_subtree_roots(bits, &subtrees).ok()
        }
        _ => None,
    }
}

fn main() -> io::Result<()> {
    let mut request = Vec::new();
    io::stdin().read_to_end(&mut request)?;
    let root = root(&request).ok_or(io::ErrorKind::InvalidData)?;
    io::stdout().write_all(&root)
}
