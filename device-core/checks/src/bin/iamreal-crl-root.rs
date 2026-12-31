//! The native tree builder of the tests. Reads 20-byte unsigned serials in big-endian
//! order from stdin and writes the 32-byte Tom-256 root to stdout.

use std::io::{self, Read, Write};

use iamreal_device_checks::{key::Key, tree::revocation_tree_root};

const KEY_BYTES: usize = 20;
const MAX_BYTES: usize = 32 * 1024 * 1024;

fn main() -> io::Result<()> {
    let mut input = Vec::new();
    io::stdin()
        .take((MAX_BYTES + 1) as u64)
        .read_to_end(&mut input)?;
    let (frames, remainder) = input.as_chunks::<KEY_BYTES>();
    if input.len() > MAX_BYTES || !remainder.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid key frame",
        ));
    }
    let mut keys: Vec<_> = frames
        .iter()
        .map(|chunk| Key::from_unsigned(chunk).expect("20-byte key"))
        .collect();
    let root = revocation_tree_root(&mut keys)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "could not build tree"))?;
    io::stdout().write_all(&root)
}
