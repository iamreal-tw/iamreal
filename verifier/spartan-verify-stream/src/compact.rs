//! A compact spelling of the published key: entries in row order, columns
//! as differences, values as codes into a table of the distinct
//! coefficients. `regenerate` writes the published bytes back out, so
//! anyone can hash them and compare with the record's `circuit`. A compact
//! file regenerates one published file only: every integer has one
//! spelling, entries keep the published order, and nothing may follow the
//! third matrix.
//!
//!   "IRVKC01\0"
//!   sha256 of the published file (32) | Spartan2 transcript digest (32)
//!   head length u32 | head (the published file's head, verbatim)
//!   value count u32 | values (32 bytes each, most used first)
//!   A, B, C, each:
//!     rows u32 | entries u32 | cols u64 | body length u32 | body
//!   body, per row: entry count (varint), then per entry
//!     column difference (zigzag varint; from the previous entry of the
//!     row, the row's first from the previous row's first), value code (varint)
//!
//! All integers little-endian.

use crate::{Evaluator, FIELD_BYTES, Result, Scalar, scalar_from_bytes};
use sha2::{Digest, Sha256};
use sha3::Sha3_256;
use std::io::Write;

pub const MAGIC: &[u8; 8] = b"IRVKC01\0";

pub struct Matrix<'a> {
    pub rows: u32,
    pub nnz: u32,
    pub cols: u64,
    pub body: &'a [u8],
}

pub struct Key<'a> {
    pub sha256: [u8; 32],
    pub transcript_digest: [u8; 32],
    pub head: &'a [u8],
    pub values: &'a [u8],
    pub matrices: [Matrix<'a>; 3],
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        if self.0.len() < n {
            return Err("compact key ends early".into());
        }
        let (head, rest) = self.0.split_at(n);
        self.0 = rest;
        Ok(head)
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(self.take(8)?.try_into().unwrap()))
    }
    #[inline]
    fn varint(&mut self) -> Result<u64> {
        let mut value = 0u64;
        let mut shift = 0;
        loop {
            let (&byte, rest) = self.0.split_first().ok_or("compact key ends early")?;
            self.0 = rest;
            if shift >= 63 && byte > 1 {
                return Err("varint too long".into());
            }
            value |= u64::from(byte & 0x7f) << shift;
            if byte < 0x80 {
                // One spelling per number; the pin decides which file is the key's.
                if byte == 0 && shift != 0 {
                    return Err("varint has a redundant byte".into());
                }
                return Ok(value);
            }
            shift += 7;
        }
    }
}

fn put_varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn zigzag(delta: i64) -> u64 {
    ((delta << 1) ^ (delta >> 63)) as u64
}

fn unzigzag(value: u64) -> i64 {
    (value >> 1) as i64 ^ -((value & 1) as i64)
}

pub fn parse(bytes: &[u8]) -> Result<Key<'_>> {
    let mut c = Reader(bytes);
    if c.take(8)? != MAGIC {
        return Err("not a compact key".into());
    }
    let sha256 = c.take(32)?.try_into().unwrap();
    let transcript_digest = c.take(32)?.try_into().unwrap();
    let head_len = c.u32()? as usize;
    let head = c.take(head_len)?;
    let value_count = c.u32()? as usize;
    let values = c.take(
        value_count
            .checked_mul(FIELD_BYTES)
            .ok_or("value table too large")?,
    )?;
    let mut matrices = Vec::new();
    for _ in 0..3 {
        let rows = c.u32()?;
        let nnz = c.u32()?;
        let cols = c.u64()?;
        let body_len = c.u32()? as usize;
        matrices.push(Matrix {
            rows,
            nnz,
            cols,
            body: c.take(body_len)?,
        });
    }
    if !c.0.is_empty() {
        return Err("trailing bytes after the compact key".into());
    }
    Ok(Key {
        sha256,
        transcript_digest,
        head,
        values,
        matrices: matrices.try_into().ok().unwrap(),
    })
}

impl Matrix<'_> {
    /// Calls `entry(row, column, value code)` for each entry in file order.
    #[inline]
    pub fn scan(
        &self,
        value_count: u32,
        mut entry: impl FnMut(u64, u64, u32) -> Result<()>,
    ) -> Result<()> {
        let mut c = Reader(self.body);
        let mut first = 0i64;
        let mut seen = 0u64;
        for row in 0..u64::from(self.rows) {
            let count = c.varint()?;
            seen = seen.saturating_add(count);
            if seen > u64::from(self.nnz) {
                return Err("more entries than declared".into());
            }
            let mut previous = first;
            for i in 0..count {
                let col = previous
                    .checked_add(unzigzag(c.varint()?))
                    .filter(|col| *col >= 0)
                    .ok_or("column out of range")?;
                let code = c.varint()?;
                if code >= u64::from(value_count) {
                    return Err("value code out of range".into());
                }
                if i == 0 {
                    first = col;
                }
                previous = col;
                entry(row, col as u64, code as u32)?;
            }
        }
        if seen != u64::from(self.nnz) || !c.0.is_empty() {
            return Err("matrix body does not match its header".into());
        }
        Ok(())
    }
}

impl Key<'_> {
    pub fn value_count(&self) -> u32 {
        (self.values.len() / FIELD_BYTES) as u32
    }

    /// The three matrices' evaluations at (r_x, r_y): every entry of every
    /// matrix read once, in file order. Any error means the bytes are not a
    /// well-formed compact key.
    pub fn evaluate(&self, r_x: &[Scalar], r_y: &[Scalar]) -> Result<[Scalar; 3]> {
        let mut evaluator = Evaluator::new(r_x, r_y)?;
        for bytes in self.values.as_chunks::<FIELD_BYTES>().0 {
            evaluator.define(scalar_from_bytes(bytes)?);
        }
        let values = self.value_count();
        for matrix in &self.matrices {
            matrix.scan(values, |row, col, code| evaluator.entry(row, col, code))?;
            evaluator.finish_matrix();
        }
        evaluator.evals()
    }

    /// Writes the published key file's bytes.
    pub fn regenerate(&self, out: &mut impl Write) -> Result<()> {
        let values = self.value_count();
        let mut buffer = Vec::with_capacity(1 << 16);
        fn flush(buffer: &mut Vec<u8>, out: &mut impl Write, force: bool) -> Result<()> {
            if force || buffer.len() >= (1 << 16) - 64 {
                out.write_all(buffer)?;
                buffer.clear();
            }
            Ok(())
        }
        out.write_all(self.head)?;
        for matrix in &self.matrices {
            out.write_all(&u64::from(matrix.nnz).to_le_bytes())?;
            matrix.scan(values, |_, _, code| {
                let at = code as usize * FIELD_BYTES;
                buffer.extend_from_slice(&self.values[at..at + FIELD_BYTES]);
                flush(&mut buffer, &mut *out, false)
            })?;
            flush(&mut buffer, &mut *out, true)?;
            out.write_all(&u64::from(matrix.nnz).to_le_bytes())?;
            matrix.scan(values, |_, col, _| {
                buffer.extend_from_slice(&col.to_le_bytes());
                flush(&mut buffer, &mut *out, false)
            })?;
            flush(&mut buffer, &mut *out, true)?;
            // Row boundaries: one more than the rows, starting at zero.
            out.write_all(&(u64::from(matrix.rows) + 1).to_le_bytes())?;
            let mut c = Reader(matrix.body);
            let mut boundary = 0u64;
            buffer.extend_from_slice(&boundary.to_le_bytes());
            for _ in 0..matrix.rows {
                let count = c.varint()?;
                for _ in 0..count {
                    c.varint()?;
                    c.varint()?;
                }
                boundary += count;
                buffer.extend_from_slice(&boundary.to_le_bytes());
                flush(&mut buffer, &mut *out, false)?;
            }
            flush(&mut buffer, &mut *out, true)?;
            out.write_all(&matrix.cols.to_le_bytes())?;
        }
        Ok(())
    }

    /// Regenerates the published bytes and returns their SHA-256 and
    /// SHA3-256.
    pub fn published_digests(&self) -> Result<([u8; 32], [u8; 32])> {
        struct Hashers(Sha256, Sha3_256);
        impl Write for Hashers {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                self.0.update(bytes);
                self.1.update(bytes);
                Ok(bytes.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let mut hashers = Hashers(Sha256::new(), Sha3_256::new());
        self.regenerate(&mut hashers)?;
        Ok((hashers.0.finalize().into(), hashers.1.finalize().into()))
    }
}

/// Builds the compact file from the published one.
#[cfg(not(target_arch = "wasm32"))]
pub fn from_published(path: &std::path::Path) -> Result<Vec<u8>> {
    use crate::published as canonical;
    use std::collections::HashMap;

    let (sha256, transcript_digest, len) = canonical::digests(path)?;
    let layout = canonical::layout(&mut std::fs::File::open(path)?)?;
    if layout.len != len {
        return Err("key changed size while being read".into());
    }

    // First pass: how often each coefficient occurs, to give the common
    // ones short codes.
    let mut counts: HashMap<[u8; FIELD_BYTES], u64> = HashMap::new();
    for m in &layout.matrices {
        canonical::scan_matrix(path, m, |_, entries| {
            for (_, value) in entries {
                *counts.entry(*value).or_default() += 1;
            }
            Ok(())
        })?;
    }
    let mut order: Vec<_> = counts.into_iter().collect();
    order.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let codes: HashMap<_, _> = order
        .iter()
        .enumerate()
        .map(|(code, (value, _))| (*value, code as u64))
        .collect();

    let mut out = Vec::new();
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&sha256);
    out.extend_from_slice(&transcript_digest);
    let head = canonical::read_head(path, &layout)?;
    out.extend_from_slice(&u32::try_from(head.len())?.to_le_bytes());
    out.extend_from_slice(&head);
    out.extend_from_slice(&u32::try_from(order.len())?.to_le_bytes());
    for (value, _) in &order {
        scalar_from_bytes(value)?;
        out.extend_from_slice(value);
    }
    for m in &layout.matrices {
        let mut body = Vec::new();
        let mut first = 0i64;
        canonical::scan_matrix(path, m, |_, entries| {
            put_varint(&mut body, entries.len() as u64);
            let mut previous = first;
            for (i, (col, value)) in entries.iter().enumerate() {
                let col = i64::try_from(*col)?;
                put_varint(&mut body, zigzag(col - previous));
                put_varint(&mut body, codes[value]);
                if i == 0 {
                    first = col;
                }
                previous = col;
            }
            Ok(())
        })?;
        out.extend_from_slice(&u32::try_from(m.rows)?.to_le_bytes());
        out.extend_from_slice(&u32::try_from(m.nnz)?.to_le_bytes());
        out.extend_from_slice(&m.cols.to_le_bytes());
        out.extend_from_slice(&u32::try_from(body.len())?.to_le_bytes());
        out.extend_from_slice(&body);
    }

    // The compact file is only as good as its way back.
    if parse(&out)?.published_digests()? != (sha256, transcript_digest) {
        return Err("compact key does not regenerate the published file".into());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small file in the published layout: a head of two generators and
    /// three matrices of four rows.
    fn published() -> Vec<u8> {
        let word = |n: u64| n.to_le_bytes();
        let mut out = Vec::new();
        out.extend(word(4));
        out.extend(word(2));
        out.extend([7; 4 * 33]);
        for size in 0..10 {
            out.extend(word(size));
        }
        let value = |n: u8| {
            let mut bytes = [0; FIELD_BYTES];
            bytes[0] = n;
            bytes
        };
        // (values, columns, row boundaries, cols). The second has an empty
        // first row and columns that go down inside a row.
        type Matrix<'a> = (&'a [u8], &'a [u64], &'a [u64], u64);
        let matrices: [Matrix; 3] = [
            (
                &[1, 2, 1, 3, 1],
                &[0, 5, 2, 300, 301],
                &[0, 2, 3, 3, 5],
                400,
            ),
            (&[9, 1, 1], &[70_000, 3, 2], &[0, 0, 2, 3, 3], 70_001),
            (&[], &[], &[0, 0, 0, 0, 0], 1),
        ];
        for (values, columns, boundaries, cols) in matrices {
            out.extend(word(values.len() as u64));
            for n in values {
                out.extend(value(*n));
            }
            out.extend(word(columns.len() as u64));
            for column in columns {
                out.extend(word(*column));
            }
            out.extend(word(boundaries.len() as u64));
            for boundary in boundaries {
                out.extend(word(*boundary));
            }
            out.extend(word(cols));
        }
        out
    }

    fn compacted(published: &[u8]) -> Vec<u8> {
        let path = std::env::temp_dir().join(format!(
            "spartan-verify-stream-{}-{:?}.vk",
            std::process::id(),
            std::thread::current().id()
        ));
        std::fs::write(&path, published).unwrap();
        let out = from_published(&path);
        std::fs::remove_file(&path).unwrap();
        out.unwrap()
    }

    fn regenerated(compact: &[u8]) -> Result<Vec<u8>> {
        let mut out = Vec::new();
        parse(compact)?.regenerate(&mut out)?;
        Ok(out)
    }

    #[test]
    fn compacting_twice_gives_the_same_bytes_which_write_the_published_ones_back() {
        let published = published();
        let compact = compacted(&published);
        assert_eq!(compact, compacted(&published));
        assert_eq!(regenerated(&compact).unwrap(), published);
        let key = parse(&compact).unwrap();
        assert_eq!(key.sha256, <[u8; 32]>::from(Sha256::digest(&published)));
        assert_eq!(
            key.transcript_digest,
            <[u8; 32]>::from(Sha3_256::digest(&published))
        );
        // The most used value has the first code.
        assert_eq!(key.values[0], 1);
    }

    /// Changing one byte after the two stated digests, cutting the file or
    /// adding to it is an error or writes another published file. Other
    /// compact files can write the same published file back (one more
    /// unused value in the table does); `Verifier::open` refuses those by
    /// the pinned SHA-256 and length of the compact file. (The digests are
    /// not part of what is written back; it compares them with the pin.)
    #[test]
    fn a_changed_or_cut_compact_key_never_writes_the_same_published_bytes() {
        let published = published();
        let compact = compacted(&published);
        for at in MAGIC.len() + 64..compact.len() {
            for change in [1, 2, 0x40, 0x80, 0xff] {
                let mut changed = compact.clone();
                changed[at] ^= change;
                assert!(
                    regenerated(&changed).map_or(true, |bytes| bytes != published),
                    "byte {at} ^ {change:#x}"
                );
            }
        }
        for len in 0..compact.len() {
            assert!(regenerated(&compact[..len]).is_err(), "cut to {len}");
        }
        let mut longer = compact.clone();
        longer.push(0);
        assert!(regenerated(&longer).is_err());
    }

    #[test]
    fn an_integer_has_one_spelling() {
        let read = |bytes: &[u8]| {
            let mut cursor = Reader(bytes);
            cursor.varint().ok().filter(|_| cursor.0.is_empty())
        };
        for value in [
            0,
            1,
            127,
            128,
            16_383,
            16_384,
            u64::from(u32::MAX),
            u64::MAX,
        ] {
            let mut bytes = Vec::new();
            put_varint(&mut bytes, value);
            assert_eq!(read(&bytes), Some(value));
            // The same number with a redundant byte.
            let last = bytes.len() - 1;
            bytes[last] |= 0x80;
            bytes.push(0);
            assert_eq!(read(&bytes), None);
        }
        // Ten bytes that would overflow 64 bits.
        assert_eq!(
            read(&[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 2]),
            None
        );
        assert_eq!(read(&[0x80]), None);
        for delta in [0, 1, -1, 70_000, -70_000, i64::MAX, i64::MIN] {
            assert_eq!(unzigzag(zigzag(delta)), delta);
        }
    }

    #[test]
    fn a_matrix_must_match_its_header() {
        let compact = compacted(&published());
        let key = parse(&compact).unwrap();
        let scan = |matrix: &Matrix| matrix.scan(key.value_count(), |_, _, _| Ok(()));
        let first = &key.matrices[0];
        assert!(scan(first).is_ok());
        for (rows, nnz) in [(3, 5), (5, 5), (4, 4), (4, 6)] {
            let changed = Matrix {
                rows,
                nnz,
                cols: first.cols,
                body: first.body,
            };
            assert!(scan(&changed).is_err(), "rows {rows} entries {nnz}");
        }
        // A value code past the table.
        assert!(first.scan(2, |_, _, _| Ok(())).is_err());
    }
}
