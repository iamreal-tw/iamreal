//! Compare the pinned decoder with Serde and inspect the rebuilt key layout.
use ff::Field;
use spartan2::{
    provider::T256HyraxEngine,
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
    use std::io::{Read, Seek, SeekFrom};
    use std::path::PathBuf;

    fn word(file: &mut File) -> u64 {
        let mut bytes = [0; 8];
        file.read_exact(&mut bytes).unwrap();
        u64::from_le_bytes(bytes)
    }

    let root = PathBuf::from(std::env::var_os("IAMREAL_CARD_PROOF_BUILD").unwrap());
    let (ck, _) = <E as Engine>::PCS::setup(b"ck", 1 << 21);
    let generators = bincode::serialize(&ck).unwrap();
    for (bits, rows, wires, public) in [
        (2048, 1_675_934, 1_658_812, 23),
        (4096, 1_870_090, 1_852_016, 40),
    ] {
        for name in ["proving.key", "verifying.key"] {
            let mut f = File::open(root.join(bits.to_string()).join(name)).unwrap();
            let mut actual = vec![0; generators.len()];
            f.read_exact(&mut actual).unwrap();
            assert_eq!(actual, generators);
            let padded = 1 << 21;
            let sizes = std::array::from_fn::<_, 10, _>(|_| word(&mut f));
            assert_eq!(sizes, [padded, rows, 0, 0, wires, 0, 0, padded, public, 0]);
            for expected in [
                [Some(wires - 4), None, Some(wires - 2)],
                [None, Some(wires - 3), Some(padded)],
                [None, None, Some(wires - 2)],
            ] {
                let nnz = word(&mut f);
                let data = f.stream_position().unwrap();
                f.seek(SeekFrom::Start(data + 32 * nnz)).unwrap();
                assert_eq!(word(&mut f), nnz);
                let indices = f.stream_position().unwrap();
                f.seek(SeekFrom::Start(indices + 8 * nnz)).unwrap();
                assert_eq!(word(&mut f), padded + 1);
                let ptrs = f.stream_position().unwrap();
                f.seek(SeekFrom::Start(ptrs + 8 * (rows - 3))).unwrap();
                let last = std::array::from_fn::<_, 4, _>(|_| word(&mut f));
                assert_eq!(last[3], nnz);
                for (span, col) in last.windows(2).zip(expected) {
                    assert_eq!(span[1] - span[0], u64::from(col.is_some()));
                    if let Some(col) = col {
                        f.seek(SeekFrom::Start(indices + 8 * span[0])).unwrap();
                        assert_eq!(word(&mut f), col);
                        f.seek(SeekFrom::Start(data + 32 * span[0])).unwrap();
                        assert_eq!(
                            bincode::deserialize_from::<_, Scalar>(&mut f).unwrap(),
                            Scalar::ONE
                        );
                    }
                }
                f.seek(SeekFrom::Start(ptrs + 8 * (padded + 1))).unwrap();
                assert_eq!(word(&mut f), padded + 1 + public);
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
