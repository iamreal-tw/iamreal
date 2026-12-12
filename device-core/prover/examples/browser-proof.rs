//! Browser reactor for the single-threaded WASI target. Each worker owns a
//! separate instance and discards its linear memory when it is done.

#[cfg(target_os = "wasi")]
#[path = "../src/proof/assignment.rs"]
mod assignment;

#[cfg(all(target_os = "wasi", feature = "browser-bench"))]
#[rustfmt::skip]
#[path = "../src/artifacts.rs"]
#[allow(dead_code)]
mod artifacts;

#[cfg(target_os = "wasi")]
mod reactor {
    use crate::assignment::{Assignment, decode_wires, prove_assignment};
    use bincode::Options;
    use ff::PrimeField;
    use iamreal_device_checks::{
        field::Fe,
        issuers::IssuerName,
        key::Key,
        poseidon7::Poseidon7,
        tree::{DEPTH, PART_FIELDS, Part, TreeResult, build_part, build_tree, combine_with_count},
    };
    use sha2::{Digest, Sha256};
    use spartan2::{provider::T256HyraxEngine, r1cs::SplitR1CSInstance};
    use std::cell::RefCell;

    struct KeyDownload {
        bytes: Box<[u8]>,
        hash: Option<Sha256>,
        received: usize,
        verified: bool,
    }

    thread_local! {
        static KEY: RefCell<Option<KeyDownload>> = const { RefCell::new(None) };
    }

    #[unsafe(no_mangle)]
    extern "C" fn key_alloc(len: usize) -> *mut u8 {
        KEY.with_borrow_mut(|slot| {
            let mut bytes = vec![0u8; len].into_boxed_slice();
            let ptr = bytes.as_mut_ptr();
            *slot = Some(KeyDownload {
                bytes,
                hash: Some(Sha256::new()),
                received: 0,
                verified: false,
            });
            ptr
        })
    }

    // JS has written the next decompressed chunk directly into the key.
    #[unsafe(no_mangle)]
    extern "C" fn key_update(len: usize) -> bool {
        KEY.with_borrow_mut(|slot| {
            let Some(key) = slot else { return false };
            let Some(chunk) = key
                .bytes
                .get(key.received..)
                .and_then(|rest| rest.get(..len))
            else {
                return false;
            };
            let Some(hash) = &mut key.hash else {
                return false;
            };
            hash.update(chunk);
            key.received += len;
            true
        })
    }

    #[unsafe(no_mangle)]
    unsafe extern "C" fn key_check(digest: *const [u8; 32]) -> bool {
        // SAFETY: The worker wrote 32 bytes at digest before calling.
        let digest = unsafe { &*digest };
        KEY.with_borrow_mut(|slot| {
            let Some(key) = slot else { return false };
            let Some(hash) = key.hash.take() else {
                return false;
            };
            key.verified = key.received == key.bytes.len() && hash.finalize().as_slice() == digest;
            key.verified
        })
    }

    /// The worker owns the input allocations and discards the instance after
    /// reading the returned proof. A failure consumes the key as well.
    #[unsafe(no_mangle)]
    unsafe extern "C" fn prove_checked(
        bits: u32,
        witness: *mut Fe,
        wire_count: usize,
        expected: *mut Fe,
        public_count: usize,
    ) -> *mut u8 {
        let Some(key) = KEY.with_borrow_mut(Option::take) else {
            return std::ptr::null_mut();
        };
        if !key.verified {
            return std::ptr::null_mut();
        }
        let len = key.bytes.len();
        // SAFETY: The worker allocated and filled exactly these lengths.
        unsafe {
            prove(
                bits,
                Box::into_raw(key.bytes).cast(),
                len,
                witness,
                wire_count,
                expected,
                public_count,
            )
        }
    }

    const KEY_BYTES: usize = 20;

    fn decode_keys(bytes: &[u8]) -> Vec<Key> {
        let (keys, _) = bytes.as_chunks::<KEY_BYTES>();
        keys.iter()
            .map(|&le| {
                let mut be = le;
                be.reverse();
                Key::from_unsigned(&be).expect("20 bytes")
            })
            .collect()
    }

    fn write_tree(result: TreeResult, output: &mut [Fe; DEPTH + 4]) -> u32 {
        match result {
            TreeResult::Absent(path) => {
                output[0] = path.root;
                output[1..=DEPTH].copy_from_slice(&path.siblings);
                output[DEPTH + 1] = path.old_key;
                output[DEPTH + 2] = path.old_value;
                output[DEPTH + 3][31] = u8::from(path.is_old0);
                1
            }
            TreeResult::InTree { root } => {
                output[0] = root;
                2
            }
        }
    }

    /// The input is a stream of 20-byte little-endian keys followed by the
    /// target in big-endian. The output is the root and absence path in
    /// 32-byte big-endian field elements. Status 2 means the card is revoked.
    #[unsafe(no_mangle)]
    unsafe extern "C" fn tree(input: *const u8, count: usize, output: *mut [Fe; DEPTH + 4]) -> u32 {
        // SAFETY: The one-shot worker allocated both disjoint buffers.
        let input = unsafe { std::slice::from_raw_parts(input, (count + 1) * KEY_BYTES) };
        let (keys, target) = input.split_at(count * KEY_BYTES);
        let target = Key::from_unsigned(target).expect("20 bytes");
        let Ok(result) = build_tree(&decode_keys(keys), target, 0, &mut Poseidon7) else {
            return 0;
        };
        write_tree(result, unsafe { &mut *output })
    }

    /// As in `tree`, but the target is appended only for its own subtree.
    /// The output is a fixed-size part passed directly to `tree_join`.
    #[unsafe(no_mangle)]
    unsafe extern "C" fn tree_part(
        input: *const u8,
        count: usize,
        split_bits: usize,
        on_path: bool,
        output: *mut [Fe; PART_FIELDS],
    ) -> u32 {
        if !(1..=3).contains(&split_bits) {
            return 0;
        }
        // SAFETY: The worker allocated exactly these disjoint buffers. The
        // input contains count keys and, on the path, one target.
        let input = unsafe {
            std::slice::from_raw_parts(input, (count + usize::from(on_path)) * KEY_BYTES)
        };
        let (keys, target) = input.split_at(count * KEY_BYTES);
        let target = on_path.then(|| Key::from_unsigned(target).expect("20 bytes"));
        let Ok(part) = build_part(&mut decode_keys(keys), split_bits, target, &mut Poseidon7)
        else {
            return 0;
        };
        part.write(unsafe { &mut *output });
        1
    }

    #[unsafe(no_mangle)]
    unsafe extern "C" fn tree_join(
        input: *const [Fe; PART_FIELDS],
        split_bits: usize,
        target: *const [u8; KEY_BYTES],
        output: *mut [Fe; DEPTH + 4],
        count_out: *mut [u8; 4],
    ) -> u32 {
        if !(1..=3).contains(&split_bits) {
            return 0;
        }
        // SAFETY: The worker wrote 2^split_bits parts in prefix order and a
        // separate 20-byte target. The tree output and count buffers are disjoint.
        let input = unsafe { std::slice::from_raw_parts(input, 1 << split_bits) };
        let target = Key::from_unsigned(unsafe { &*target }).expect("20 bytes");
        let Ok(parts) = input.iter().map(Part::read).collect::<Result<Vec<_>, _>>() else {
            return 0;
        };
        let Ok((result, count)) = combine_with_count(split_bits, &parts, target, &mut Poseidon7)
        else {
            return 0;
        };
        // SAFETY: The worker reserved four bytes after the tree output.
        unsafe { *count_out = (count as u32).to_le_bytes() };
        write_tree(result, unsafe { &mut *output })
    }

    #[unsafe(no_mangle)]
    extern "C" fn alloc(len: usize) -> *mut u8 {
        Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
    }

    /// Read the public values from the exact serialized proof returned to
    /// the page. In the pinned bincode format the instance is the first
    /// field of R1CSSNARK. This reads the statement, not the proof's validity.
    #[unsafe(no_mangle)]
    unsafe extern "C" fn proof_public_inputs(
        proof: *const u8,
        len: usize,
        out: *mut Fe,
        count: usize,
    ) -> bool {
        // SAFETY: The page owns both disjoint allocations of these lengths.
        let serialized = unsafe { std::slice::from_raw_parts(proof, len) };
        let Ok(instance) = bincode::DefaultOptions::new()
            .with_fixint_encoding()
            .with_limit(len as u64)
            .deserialize_from::<_, SplitR1CSInstance<T256HyraxEngine>>(serialized)
        else {
            return false;
        };
        let values = instance.get_public_values();
        if values.len() != count {
            return false;
        }
        let out = unsafe { std::slice::from_raw_parts_mut(out, count) };
        for (bytes, value) in out.iter_mut().zip(values) {
            for (out, byte) in bytes.iter_mut().rev().zip(value.to_repr().as_ref()) {
                *out = *byte;
            }
        }
        true
    }

    /// Inputs are disjoint allocations from `alloc`, initialized by the
    /// harness. This call takes ownership of all three allocations.
    #[cfg_attr(feature = "browser-bench", unsafe(no_mangle))]
    unsafe extern "C" fn prove(
        bits: u32,
        key: *mut u8,
        key_len: usize,
        witness: *mut Fe,
        wire_count: usize,
        expected: *mut Fe,
        public_count: usize,
    ) -> *mut u8 {
        // SAFETY: Fe is a 32-byte array with byte alignment. The harness
        // allocates exactly key_len, wire_count * 32 and public_count * 32
        // bytes and writes each buffer before relinquishing ownership.
        let key = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(key, key_len)) };
        let witness =
            unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(witness, wire_count)) };
        let expected =
            unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(expected, public_count)) };
        let issuer = match bits {
            2048 => IssuerName::G2,
            4096 => IssuerName::G3,
            _ => return std::ptr::null_mut(),
        };
        // The benchmark also exports this raw entry without the streaming download.
        #[cfg(feature = "browser-bench")]
        if Sha256::digest(&key).as_slice()
            != crate::artifacts::BUILT_IN.circuit_of(issuer).proving_key
        {
            return std::ptr::null_mut();
        }
        let Some(wires) = decode_wires(witness.into_vec()) else {
            return std::ptr::null_mut();
        };
        let Some(circuit) = Assignment::checked(wires, &expected) else {
            return std::ptr::null_mut();
        };
        // Rayon falls back to one thread on the non-threaded WASI target.
        match prove_assignment(issuer, &key, circuit) {
            Some(proof) => Box::into_raw(proof.into_boxed_slice()).cast(),
            None => std::ptr::null_mut(),
        }
    }
}
