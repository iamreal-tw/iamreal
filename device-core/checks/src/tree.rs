//! The revocation tree (spec/revocation-tree.md, "Tree"): circomlib's
//! sparse Merkle tree over the keys, hashed with Poseidon.
//!
//! ```text
//! node(S, l) = 0                         if S is empty
//!            = Poseidon(k, 1, 1)        if S = {k}
//!            = Poseidon(node(S0, l+1), node(S1, l+1))   otherwise
//! ```
//!
//! The tree can be built in `2^d` parts, by the `d` low bits of the keys,
//! and joined by [`combine`]: the parts are independent, so each can run
//! on its own thread.

use crate::field::{Fe, fe_of_u64};
use crate::hash::HashFailed;
use crate::key::Key;
use crate::poseidon7::Poseidon7;

/// The depth of the circuit's tree: a path has 128 siblings, the last one
/// zero.
pub const DEPTH: usize = 128;

/// Hash of the two children or of a leaf's three inputs.
pub trait TreeHash {
    fn hash(&mut self, inputs: &[Fe]) -> Result<Fe, HashFailed>;
}

const ZERO: Fe = [0u8; 32];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TreeError {
    /// The tree hash did not give a result.
    Hash,
    /// Two different keys share their lowest 127 bits. A usable CRL has
    /// no such keys.
    Collision,
}

impl From<HashFailed> for TreeError {
    fn from(_: HashFailed) -> TreeError {
        TreeError::Hash
    }
}

/// Where the target's path ends.
#[derive(Clone, Copy, PartialEq, Eq)]
enum PathEnd {
    Empty,
    Leaf(Key),
    InTree,
}

/// One part of the tree: the subtree of the keys that share their low
/// bits, and the target's path inside it.
pub struct Part {
    root: Fe,
    count: usize,
    singleton: Option<Key>,
    /// The siblings on the target's path, by level; zero where the path
    /// does not go.
    siblings: Vec<Fe>,
    end: Option<PathEnd>,
}

/// Browser reactor wire format: root, siblings, leaf at the path end,
/// singleton key, and metadata (little-endian count and path-end tag).
#[cfg(target_os = "wasi")]
pub const PART_FIELDS: usize = DEPTH + 4;

#[cfg(target_os = "wasi")]
impl Part {
    pub fn write(&self, out: &mut [Fe; PART_FIELDS]) {
        out[0] = self.root;
        out[1..=DEPTH].copy_from_slice(&self.siblings);
        out[DEPTH + 2] = self.singleton.map_or(ZERO, |key| key.to_fe());
        let (tag, leaf) = match self.end {
            None => (0, ZERO),
            Some(PathEnd::Empty) => (1, ZERO),
            Some(PathEnd::InTree) => (2, ZERO),
            Some(PathEnd::Leaf(key)) => (3, key.to_fe()),
        };
        out[DEPTH + 1] = leaf;
        let metadata = &mut out[DEPTH + 3];
        *metadata = ZERO;
        metadata[..4].copy_from_slice(&(self.count as u32).to_le_bytes());
        metadata[31] = tag;
    }

    pub fn read(input: &[Fe; PART_FIELDS]) -> Result<Self, TreeError> {
        let metadata = input[DEPTH + 3];
        let count = u32::from_le_bytes(metadata[..4].try_into().expect("4 bytes")) as usize;
        let key = |i: usize| Key::from_unsigned(&input[i][12..]).expect("20 bytes");
        let end = match metadata[31] {
            0 => None,
            1 => Some(PathEnd::Empty),
            2 => Some(PathEnd::InTree),
            3 => Some(PathEnd::Leaf(key(DEPTH + 1))),
            _ => return Err(TreeError::Hash),
        };
        Ok(Self {
            root: input[0],
            count,
            singleton: (count == 1).then(|| key(DEPTH + 2)),
            siblings: input[1..=DEPTH].to_vec(),
            end,
        })
    }
}

struct Builder<'a, H: TreeHash> {
    hash: &'a mut H,
    target: Option<Key>,
    siblings: Vec<Fe>,
    end: Option<PathEnd>,
}

impl<H: TreeHash> Builder<'_, H> {
    fn node(&mut self, keys: &mut [Key], level: usize, on_path: bool) -> Result<Fe, TreeError> {
        match keys {
            [] => {
                if on_path {
                    self.end = Some(PathEnd::Empty);
                }
                Ok(ZERO)
            }
            [key] => {
                if on_path {
                    self.end = Some(if Some(*key) == self.target {
                        PathEnd::InTree
                    } else {
                        PathEnd::Leaf(*key)
                    });
                }
                Ok(self.hash.hash(&[key.to_fe(), fe_of_u64(1), fe_of_u64(1)])?)
            }
            _ => {
                // The path uses bits 0 to 126.
                if level >= DEPTH - 1 {
                    return Err(TreeError::Collision);
                }
                // The keys whose bit is 0 first.
                let mut zeros = 0;
                for i in 0..keys.len() {
                    if !keys[i].bit(level) {
                        keys.swap(zeros, i);
                        zeros += 1;
                    }
                }
                let (left_keys, right_keys) = keys.split_at_mut(zeros);
                let goes_right = self.target.filter(|_| on_path).map(|t| t.bit(level));
                let left = self.node(left_keys, level + 1, goes_right == Some(false))?;
                let right = self.node(right_keys, level + 1, goes_right == Some(true))?;
                match goes_right {
                    Some(false) => self.siblings[level] = right,
                    Some(true) => self.siblings[level] = left,
                    None => {}
                }
                Ok(self.hash.hash(&[left, right])?)
            }
        }
    }
}

/// The subtree, from `level` down, over `keys` (which share their `level`
/// low bits and are distinct in their lowest 127), and the path of
/// `target` in it if one is given. The keys are reordered.
pub fn build_part(
    keys: &mut [Key],
    level: usize,
    target: Option<Key>,
    hash: &mut impl TreeHash,
) -> Result<Part, TreeError> {
    let singleton = if let [key] = keys { Some(*key) } else { None };
    let mut builder = Builder {
        hash,
        target,
        siblings: vec![ZERO; DEPTH],
        end: None,
    };
    let root = builder.node(keys, level, target.is_some())?;
    Ok(Part {
        root,
        count: keys.len(),
        singleton,
        siblings: builder.siblings,
        end: builder.end,
    })
}

/// The keys in `2^split_bits` groups, by their `split_bits` low bits.
pub fn partition(keys: &[Key], split_bits: usize) -> Vec<Vec<Key>> {
    let mut groups = vec![Vec::new(); 1 << split_bits];
    for key in keys {
        groups[key.low_bits(split_bits) as usize].push(*key);
    }
    groups
}

/// A proof of absence, in the form of the circuit's inputs
/// (spec/circuit-inputs.md).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AbsenceProof {
    pub root: Fe,
    /// 128 siblings, from the root down, zero after the end of the path.
    pub siblings: Vec<Fe>,
    /// Whether the path ends in an empty subtree.
    pub is_old0: bool,
    /// The key of the leaf the path ends at; 0 if it ends in an empty
    /// subtree.
    pub old_key: Fe,
    /// 1 if the path ends at a leaf; 0 if it ends in an empty subtree.
    pub old_value: Fe,
}

/// The tree's root, and the target's proof of absence unless the target
/// is one of the keys.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TreeResult {
    Absent(AbsenceProof),
    InTree { root: Fe },
}

/// The nodes above `2^split_bits` subtrees, each given as its root and how
/// many keys it holds, indexed by its group's low bits. In the result,
/// `levels[l][prefix]` is the node of the keys whose `l` low bits are
/// `prefix`, and how many keys it holds.
fn join_levels(
    split_bits: usize,
    subtrees: &[(Fe, usize)],
    hash: &mut impl TreeHash,
) -> Result<Vec<Vec<(Fe, usize)>>, TreeError> {
    if split_bits >= usize::BITS as usize || subtrees.len() != 1 << split_bits {
        return Err(TreeError::Hash);
    }
    let mut levels: Vec<Vec<(Fe, usize)>> = vec![Vec::new(); split_bits + 1];
    levels[split_bits] = subtrees.to_vec();
    for level in (0..split_bits).rev() {
        let mut nodes = Vec::with_capacity(1 << level);
        for prefix in 0..1usize << level {
            let left = levels[level + 1][prefix];
            let right = levels[level + 1][prefix | (1 << level)];
            // A subtree with at most one key is that key's leaf, or empty.
            nodes.push(match left.1 + right.1 {
                0 => (ZERO, 0),
                1 => (if left.1 == 1 { left.0 } else { right.0 }, 1),
                count => (hash.hash(&[left.0, right.0])?, count),
            });
        }
        levels[level] = nodes;
    }
    Ok(levels)
}

/// The whole tree from its `2^split_bits` parts. Each part was built at
/// level `split_bits` and is indexed by its group's low bits. Only the
/// target's group was built with the target.
pub fn combine(
    split_bits: usize,
    parts: &[Part],
    target: Key,
    hash: &mut impl TreeHash,
) -> Result<TreeResult, TreeError> {
    combine_with_count(split_bits, parts, target, hash).map(|(result, _)| result)
}

/// Also returns the key count accumulated at the root for the browser reactor.
pub fn combine_with_count(
    split_bits: usize,
    parts: &[Part],
    target: Key,
    hash: &mut impl TreeHash,
) -> Result<(TreeResult, usize), TreeError> {
    let roots: Vec<_> = parts.iter().map(|part| (part.root, part.count)).collect();
    let levels = join_levels(split_bits, &roots, hash)?;
    let (root, count) = levels[0][0];

    // The top levels of the target's path.
    let mut siblings = vec![ZERO; DEPTH];
    let mut prefix = 0usize;
    let mut level = 0;
    while level < split_bits && levels[level][prefix].1 >= 2 {
        let bit = usize::from(target.bit(level));
        siblings[level] = levels[level + 1][prefix | ((1 - bit) << level)].0;
        prefix |= bit << level;
        level += 1;
    }
    let end = match levels[level][prefix].1 {
        0 => PathEnd::Empty,
        1 => {
            // The only key below this node is the one key of its group.
            let only = parts
                .iter()
                .enumerate()
                .filter(|(g, _)| g & ((1 << level) - 1) == prefix)
                .find_map(|(_, part)| part.singleton)
                .ok_or(TreeError::Hash)?;
            if only == target {
                PathEnd::InTree
            } else {
                PathEnd::Leaf(only)
            }
        }
        _ => {
            // The target's group holds two keys or more: its part has the
            // rest of the path.
            let part = &parts[prefix];
            siblings[split_bits..].copy_from_slice(&part.siblings[split_bits..]);
            part.end.ok_or(TreeError::Hash)?
        }
    };
    let result = match end {
        PathEnd::InTree => TreeResult::InTree { root },
        PathEnd::Empty => TreeResult::Absent(AbsenceProof {
            root,
            siblings,
            is_old0: true,
            old_key: ZERO,
            old_value: ZERO,
        }),
        PathEnd::Leaf(key) => TreeResult::Absent(AbsenceProof {
            root,
            siblings,
            is_old0: false,
            old_key: key.to_fe(),
            old_value: fe_of_u64(1),
        }),
    };
    Ok((result, count))
}

/// Builds the tree in `2^split_bits` parts, one after the other, with one
/// hasher. What runs the parts side by side is the caller's
/// ([`build_in_threads`] or the browser's workers).
pub fn build_tree(
    keys: &[Key],
    target: Key,
    split_bits: usize,
    hash: &mut impl TreeHash,
) -> Result<TreeResult, TreeError> {
    let mut groups = partition(keys, split_bits);
    let target_group = target.low_bits(split_bits) as usize;
    let mut parts = Vec::with_capacity(groups.len());
    for (g, group) in groups.iter_mut().enumerate() {
        let target = (g == target_group).then_some(target);
        parts.push(build_part(group, split_bits, target, hash)?);
    }
    combine(split_bits, &parts, target, hash)
}

/// Builds only the root of the Tom-256 revocation tree.
pub fn revocation_tree_root(keys: &mut [Key]) -> Result<Fe, TreeError> {
    subtree_root(keys, 0)
}

/// The root of the subtree, from `level` down, over `keys`, which share
/// their `level` low bits. [`join_subtree_roots`] takes it.
pub fn subtree_root(keys: &mut [Key], level: usize) -> Result<Fe, TreeError> {
    Ok(build_part(keys, level, None, &mut Poseidon7)?.root)
}

/// The tree's root from the root and key count of each of its
/// `2^split_bits` subtrees, indexed by their keys' low bits.
pub fn join_subtree_roots(split_bits: usize, subtrees: &[(Fe, usize)]) -> Result<Fe, TreeError> {
    Ok(join_levels(split_bits, subtrees, &mut Poseidon7)?[0][0].0)
}

/// Builds a Tom-256 revocation tree in four independent subtrees.
pub fn build_revocation_tree(keys: &[Key], target: Key) -> Result<TreeResult, TreeError> {
    const SPLIT_BITS: usize = 2;
    build_in_threads(
        keys,
        target,
        SPLIT_BITS,
        |group, target| build_part(group, SPLIT_BITS, target, &mut Poseidon7),
        &mut Poseidon7,
    )
}

/// Runs independent subtrees on scoped threads. `build_revocation_tree`
/// supplies a Poseidon7 builder for each subtree.
pub fn build_in_threads(
    keys: &[Key],
    target: Key,
    split_bits: usize,
    build: impl Fn(&mut [Key], Option<Key>) -> Result<Part, TreeError> + Sync,
    hash: &mut impl TreeHash,
) -> Result<TreeResult, TreeError> {
    let mut groups = partition(keys, split_bits);
    let target_group = target.low_bits(split_bits) as usize;
    let parts = std::thread::scope(|scope| {
        let build = &build;
        let threads: Vec<_> = groups
            .iter_mut()
            .enumerate()
            .map(|(index, group)| {
                let target = (index == target_group).then_some(target);
                scope.spawn(move || build(group, target))
            })
            .collect();
        // Join every thread even when a different subtree has already failed.
        let mut parts = Vec::with_capacity(threads.len());
        let mut error = None;
        for thread in threads {
            match thread.join() {
                Ok(Ok(part)) => parts.push(part),
                Ok(Err(reason)) => {
                    error.get_or_insert(reason);
                }
                Err(payload) => {
                    // A user-defined panic payload could panic again on drop.
                    std::mem::forget(payload);
                    error = Some(TreeError::Hash);
                }
            }
        }
        error.map_or(Ok(parts), Err)
    })?;
    combine(split_bits, &parts, target, hash)
}
