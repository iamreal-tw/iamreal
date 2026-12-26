//! The published key file (bincode 1.3.3, fixed-width little-endian), read
//! section by section.
//!
//! Layout (`SpartanVerifierKey<T256HyraxEngine>`):
//!
//!   head:   num_cols u64 | ck count u64 | ck (33 bytes each) | h | ck_s
//!           | the ten sizes of SplitR1CSShape, u64 each
//!   A, B, C, each:
//!           data count u64    | data (32 bytes each)
//!           indices count u64 | indices (u64 each)
//!           indptr count u64  | indptr (u64 each)
//!           cols u64
//!
//! A matrix's values, columns and row boundaries are three separate runs,
//! so reading entries in row order takes three positions in the file.

use crate::{FIELD_BYTES, Result};
use sha2::{Digest, Sha256};
use sha3::Sha3_256;
use std::{
    fs::File,
    io::{BufReader, Read, Seek, SeekFrom},
    path::Path,
};

const POINT_BYTES: u64 = 33;
const SIZES: u64 = 10;
/// More generators than any key we would read.
const MAX_GENERATORS: u64 = 1 << 20;

#[derive(Clone, Copy, Debug)]
pub struct MatrixLayout {
    pub nnz: u64,
    pub rows: u64,
    pub cols: u64,
    pub data: u64,
    pub indices: u64,
    pub indptr: u64,
}

#[derive(Clone, Debug)]
pub struct Layout {
    pub head_len: u64,
    pub matrices: [MatrixLayout; 3],
    pub len: u64,
}

fn read_u64(r: &mut impl Read) -> Result<u64> {
    let mut b = [0; 8];
    r.read_exact(&mut b)?;
    Ok(u64::from_le_bytes(b))
}

pub fn layout(file: &mut File) -> Result<Layout> {
    let len = file.metadata()?.len();
    file.seek(SeekFrom::Start(8))?;
    let generators = read_u64(file)?;
    if generators > MAX_GENERATORS {
        return Err("implausible generator count".into());
    }
    let head_len = 16 + (generators + 2) * POINT_BYTES + SIZES * 8;
    let mut at = head_len;
    let mut matrices = Vec::new();
    for _ in 0..3 {
        let run = |file: &mut File, at: u64, width: u64| -> Result<(u64, u64, u64)> {
            file.seek(SeekFrom::Start(at))?;
            let count = read_u64(file)?;
            let end = count
                .checked_mul(width)
                .and_then(|n| n.checked_add(at + 8))
                .filter(|end| *end <= len)
                .ok_or("section runs past the end of the key")?;
            Ok((count, at + 8, end))
        };
        let (nnz, data, end) = run(file, at, FIELD_BYTES as u64)?;
        let (columns, indices, end) = run(file, end, 8)?;
        let (boundaries, indptr, end) = run(file, end, 8)?;
        if columns != nnz || boundaries == 0 {
            return Err("matrix sections disagree".into());
        }
        file.seek(SeekFrom::Start(end))?;
        let cols = read_u64(file)?;
        at = end + 8;
        matrices.push(MatrixLayout {
            nnz,
            rows: boundaries - 1,
            cols,
            data,
            indices,
            indptr,
        });
    }
    if at != len {
        return Err("trailing bytes after the third matrix".into());
    }
    Ok(Layout {
        head_len,
        matrices: matrices.try_into().unwrap(),
        len,
    })
}

pub fn read_head(path: &Path, layout: &Layout) -> Result<Vec<u8>> {
    let mut head = vec![0; layout.head_len as usize];
    File::open(path)?.read_exact(&mut head)?;
    Ok(head)
}

/// SHA-256 (the `circuit` of the record) and SHA3-256 (Spartan2's transcript
/// digest of the key) of the whole file, in one read.
pub fn digests(path: &Path) -> Result<([u8; 32], [u8; 32], u64)> {
    let mut file = File::open(path)?;
    let (mut sha256, mut sha3) = (Sha256::new(), Sha3_256::new());
    let mut buffer = vec![0; 1 << 20];
    let mut len = 0;
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        sha256.update(&buffer[..n]);
        sha3.update(&buffer[..n]);
        len += n as u64;
    }
    Ok((sha256.finalize().into(), sha3.finalize().into(), len))
}

fn reader(path: &Path, at: u64) -> Result<BufReader<File>> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(at))?;
    Ok(BufReader::with_capacity(1 << 20, file))
}

/// Calls `row(index, entries)` for each row of one matrix in file order,
/// where an entry is (column, the value's 32 bytes).
pub fn scan_matrix(
    path: &Path,
    m: &MatrixLayout,
    mut row: impl FnMut(u64, &[(u64, [u8; FIELD_BYTES])]) -> Result<()>,
) -> Result<()> {
    let mut data = reader(path, m.data)?;
    let mut indices = reader(path, m.indices)?;
    let mut indptr = reader(path, m.indptr)?;
    let mut entries = Vec::new();
    let mut previous = read_u64(&mut indptr)?;
    if previous != 0 {
        return Err("row boundaries do not start at zero".into());
    }
    for index in 0..m.rows {
        let next = read_u64(&mut indptr)?;
        if next < previous || next > m.nnz {
            return Err("row boundaries are not in order".into());
        }
        entries.clear();
        for _ in previous..next {
            let mut value = [0; FIELD_BYTES];
            data.read_exact(&mut value)?;
            entries.push((read_u64(&mut indices)?, value));
        }
        row(index, &entries)?;
        previous = next;
    }
    if previous != m.nnz {
        return Err("row boundaries do not cover every entry".into());
    }
    Ok(())
}
