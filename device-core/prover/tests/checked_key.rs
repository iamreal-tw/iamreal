//! Compare the pinned decoder with Serde and inspect the rebuilt key layout.
use ff::Field;
use spartan2::{
    provider::{T256HyraxEngine, traits::DlogGroup},
    traits::{Engine, pcs::PCSEngineTrait},
    zk_spartan::SpartanProverKey,
};

type E = T256HyraxEngine;
type Key = SpartanProverKey<E>;
type Scalar = <E as Engine>::Scalar;

#[test]
fn bounded_csr_matches_serde_and_rejects_malformed_sections() {
    let (ck, _) = <E as Engine>::PCS::setup(b"checked-key-test", 4);
    let mut bytes = bincode::serialize(&ck).unwrap();
    bytes.extend(bincode::serialize(&[2usize, 2, 0, 0, 2, 0, 0, 2, 0, 0]).unwrap());
    let matrix =
        bincode::serialize(&(vec![Scalar::ONE], vec![1usize], vec![0usize, 1, 1], 3usize)).unwrap();
    let start = bytes.len();
    for _ in 0..3 {
        bytes.extend_from_slice(&matrix);
    }
    bytes.extend_from_slice(&[0; 32]);
    let key = Key::from_authenticated_bytes(&bytes).unwrap();
    assert_eq!(bincode::serialize(&key).unwrap(), bytes);
    for (offset, invalid) in [
        (0, u64::MAX), // data count overflows its encoded width
        (40, 0),       // index count differs
        (48, 3),       // column outside the matrix
        (56, 1),       // missing row
        (64, 1),       // first row pointer
        (72, 2),       // pointer beyond data
        (80, 0),       // decreasing pointers and wrong terminal index
        (88, 2),       // wrong number of columns
    ] {
        let mut bad = bytes.clone();
        bad[start + offset..start + offset + 8].copy_from_slice(&invalid.to_le_bytes());
        assert!(
            Key::from_authenticated_bytes(&bad).is_none(),
            "offset {offset}"
        );
    }
    let mut bad = bytes.clone();
    bad[start + 8..start + 40].fill(0xff);
    assert!(Key::from_authenticated_bytes(&bad).is_none());
    assert!(Key::from_authenticated_bytes(&bytes[..bytes.len() - 1]).is_none());
    bytes.push(0);
    assert!(Key::from_authenticated_bytes(&bytes).is_none());
}

#[test]
fn both_rebuilt_key_pairs_have_the_mask_rows_and_generators() {
    use std::fs::File;
    use std::io::{BufReader, Read, Seek, SeekFrom};
    use std::path::PathBuf;

    fn word(file: &mut impl Read, key: &str, field: &str) -> u64 {
        let mut bytes = [0; 8];
        file.read_exact(&mut bytes)
            .unwrap_or_else(|error| panic!("{key}: {field}: {error}"));
        u64::from_le_bytes(bytes)
    }

    fn position(file: &mut impl Seek, key: &str) -> u64 {
        file.stream_position()
            .unwrap_or_else(|error| panic!("{key}: current position: {error}"))
    }

    fn seek(file: &mut impl Seek, offset: u64, key: &str, field: &str) {
        file.seek(SeekFrom::Start(offset))
            .unwrap_or_else(|error| panic!("{key}: seek to {field}: {error}"));
    }

    type Group = <E as Engine>::GE;
    type Point = <Group as DlogGroup>::AffineGroupElement;
    const WIDTH: usize = 1024;
    let generators = Group::from_label(b"ck", WIDTH + 2);
    let root = PathBuf::from(std::env::var_os("IAMREAL_CARD_PROOF_BUILD").unwrap());
    for (issuer, bits, rows, wires, public) in [
        ("G2", 2048, 1_675_934, 1_658_812, 23),
        ("G3", 4096, 1_870_090, 1_852_016, 40),
    ] {
        for name in ["proving.key", "verifying.key"] {
            let key = format!("{issuer} {name}");
            let path = root.join(bits.to_string()).join(name);
            let file = File::open(&path)
                .unwrap_or_else(|error| panic!("{key}: {}: {error}", path.display()));
            let file_bytes = file
                .metadata()
                .unwrap_or_else(|error| panic!("{key}: file size: {error}"))
                .len();
            let mut f = BufReader::new(file);
            // The Hyrax prover and verifier keys serialize the same fields
            // in this order: width, vector of column bases, H, scalar base.
            assert_eq!(
                word(&mut f, &key, "Hyrax width"),
                WIDTH as u64,
                "{key}: Hyrax width"
            );
            assert_eq!(
                word(&mut f, &key, "Hyrax base count"),
                WIDTH as u64,
                "{key}: Hyrax base count"
            );
            for (i, expected) in generators.iter().enumerate() {
                let field = match i {
                    WIDTH => "H",
                    i if i == WIDTH + 1 => "scalar base",
                    _ => "column base",
                };
                let point: Point = bincode::deserialize_from(&mut f)
                    .unwrap_or_else(|error| panic!("{key}: {field} {i}: {error}"));
                if i == WIDTH {
                    assert_ne!(point, Group::zero().affine(), "{key}: H is the identity");
                }
                assert_eq!(&point, expected, "{key}: {field} {i}");
            }

            let padded = 1 << 21;
            let sizes =
                std::array::from_fn::<_, 10, _>(|_| word(&mut f, &key, "split R1CS dimensions"));
            assert_eq!(
                sizes,
                [padded, rows, 0, 0, wires, 0, 0, padded, public, 0],
                "{key}: split R1CS dimensions",
            );
            let first_mask = wires - 4;
            for (matrix, expected) in [
                ("A", [Some(first_mask), None, Some(first_mask + 2)]),
                ("B", [None, Some(first_mask + 1), Some(padded)]),
                ("C", [None, None, Some(first_mask + 2)]),
            ] {
                let matrix = format!("{key}: {matrix}");
                let nnz = word(&mut f, &matrix, "coefficient count");
                let data = position(&mut f, &matrix);
                assert!(
                    nnz <= file_bytes.saturating_sub(data) / 40,
                    "{matrix}: coefficient and column index tables are truncated"
                );
                seek(&mut f, data + 32 * nnz, &matrix, "index count");
                assert_eq!(
                    word(&mut f, &matrix, "index count"),
                    nnz,
                    "{matrix}: index count"
                );
                let indices = position(&mut f, &matrix);
                // The row checks below locate the required entries. Count
                // across every row to rule out any other use of these columns.
                let mut uses = [0; 4];
                for _ in 0..nnz {
                    let column = word(&mut f, &matrix, "column indices");
                    if (first_mask..wires).contains(&column) {
                        uses[(column - first_mask) as usize] += 1;
                    }
                }
                for (mask, actual) in uses.into_iter().enumerate() {
                    let column = first_mask + mask as u64;
                    let count = expected
                        .iter()
                        .filter(|&&slot| slot == Some(column))
                        .count();
                    assert_eq!(actual, count, "{matrix} u_{mask} entry count");
                }

                assert_eq!(
                    word(&mut f, &matrix, "row pointer count"),
                    padded + 1,
                    "{matrix} row pointer count"
                );
                let mut last = [0; 4];
                let mut previous = word(&mut f, &matrix, "first row pointer");
                assert_eq!(previous, 0, "{matrix} first row pointer");
                for row in 1..=padded {
                    let pointer = word(&mut f, &matrix, "row pointers");
                    assert!(
                        (previous..=nnz).contains(&pointer),
                        "{matrix} row pointer {row} beyond its bounds"
                    );
                    if (rows - 3..=rows).contains(&row) {
                        last[(row - (rows - 3)) as usize] = pointer;
                    }
                    previous = pointer;
                }
                assert_eq!(last[3], nnz, "{matrix} end of unpadded rows");
                assert_eq!(
                    word(&mut f, &matrix, "column count"),
                    padded + 1 + public,
                    "{matrix} column count",
                );
                let next = position(&mut f, &matrix);
                for (mask, (span, col)) in last.windows(2).zip(expected).enumerate() {
                    let row = rows - 3 + mask as u64;
                    assert_eq!(
                        span[1] - span[0],
                        u64::from(col.is_some()),
                        "{matrix} row {row} entry count",
                    );
                    if let Some(col) = col {
                        seek(&mut f, indices + 8 * span[0], &matrix, "mask column");
                        assert_eq!(
                            word(&mut f, &matrix, "mask column"),
                            col,
                            "{matrix} row {row} column"
                        );
                        seek(&mut f, data + 32 * span[0], &matrix, "mask coefficient");
                        assert_eq!(
                            bincode::deserialize_from::<_, Scalar>(&mut f).unwrap_or_else(
                                |error| { panic!("{matrix} row {row} coefficient: {error}") }
                            ),
                            Scalar::ONE,
                            "{matrix} row {row} coefficient",
                        );
                    }
                }
                seek(&mut f, next, &matrix, "end of matrix");
            }
        }
    }
}

#[test]
fn both_rebuilt_proving_keys_match_serde_field_by_field() {
    use iamreal_device_core::artifacts::BUILT_IN;
    use sha2::{Digest, Sha256};

    let root = std::path::PathBuf::from(std::env::var_os("IAMREAL_CARD_PROOF_BUILD").unwrap());
    for (bits, files) in [("2048", BUILT_IN.rs2048), ("4096", BUILT_IN.rs4096)] {
        let bytes = std::fs::read(root.join(bits).join("proving.key")).unwrap();
        assert_eq!(Sha256::digest(&bytes)[..], files.proving_key, "rs{bits} PK");
        let checked = Key::from_authenticated_bytes(&bytes).unwrap();
        let generic: Key = bincode::deserialize(&bytes).unwrap();
        assert!(
            bincode::serialize(&checked.ck).unwrap() == bincode::serialize(&generic.ck).unwrap(),
            "rs{bits} commitment key"
        );
        assert!(checked.S == generic.S, "rs{bits} shape and CSR matrices");
        assert_eq!(checked.vk_digest, generic.vk_digest, "rs{bits} VK digest");
    }
}
