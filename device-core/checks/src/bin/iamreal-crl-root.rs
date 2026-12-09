//! The Container's tree builder. Reads 20-byte unsigned serials in big-endian
//! order from stdin and writes the 32-byte Tom-256 root to stdout.

use std::io::{self, Read, Write};

use iamreal_device_checks::{key::Key, poseidon7::Poseidon7, tree::build_part};

const KEY_BYTES: usize = 20;
const MAX_BYTES: usize = 32 * 1024 * 1024;

fn main() -> io::Result<()> {
    let mut input = Vec::new();
    io::stdin()
        .take((MAX_BYTES + 1) as u64)
        .read_to_end(&mut input)?;
    if input.len() > MAX_BYTES || !input.len().is_multiple_of(KEY_BYTES) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid key frame",
        ));
    }
    let mut keys: Vec<_> = input
        .chunks_exact(KEY_BYTES)
        .map(|chunk| Key::from_unsigned(chunk).expect("20-byte key"))
        .collect();
    let tree = build_part(&mut keys, 0, None, &mut Poseidon7)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "could not build tree"))?;
    io::stdout().write_all(&tree.root)
}
