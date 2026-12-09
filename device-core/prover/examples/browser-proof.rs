//! One proof per fresh browser page. The harness owns the inputs and copies
//! the output before discarding the reactor and its linear memory.

#[cfg(target_os = "wasi")]
#[path = "../src/proof/assignment.rs"]
mod assignment;

#[cfg(target_os = "wasi")]
mod reactor {
    use crate::assignment::{Assignment, decode_wires, prove_assignment};
    use iamreal_device_checks::{field::Fe, issuers::IssuerName};

    #[unsafe(no_mangle)]
    extern "C" fn alloc(len: usize) -> *mut u8 {
        Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
    }

    /// Inputs are disjoint allocations from `alloc`, initialized by the
    /// harness. This call takes ownership of all three allocations.
    #[unsafe(no_mangle)]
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
        let Some(wires) = decode_wires(witness.into_vec()) else {
            return std::ptr::null_mut();
        };
        let Some(circuit) = Assignment::checked(&wires, &expected) else {
            return std::ptr::null_mut();
        };
        // Rayon falls back to one thread on the non-threaded WASI target.
        match prove_assignment(issuer, &key, circuit) {
            Some(proof) => Box::into_raw(proof.into_boxed_slice()).cast(),
            None => std::ptr::null_mut(),
        }
    }
}
