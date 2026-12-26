//! The wasm build's entries (wasm32-wasip1, one thread, panic=abort).
//! README.md describes them for the caller.

use crate::{Verdict, Verifier, pins};

fn circuit(ptr: *const u8) -> Option<&'static pins::Pin> {
    let sha256: &[u8; 32] = unsafe { ptr.cast::<[u8; 32]>().as_ref() }?;
    pins::for_circuit(sha256)
}

/// Room for `len` bytes, or null.
#[unsafe(no_mangle)]
pub extern "C" fn sv_alloc(len: usize) -> *mut u8 {
    let mut bytes = Vec::<u8>::new();
    if bytes.try_reserve_exact(len).is_err() {
        return std::ptr::null_mut();
    }
    let ptr = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    ptr
}

/// Releases what `sv_alloc(len)` returned.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_free(ptr: *mut u8, len: usize) {
    drop(unsafe { Vec::from_raw_parts(ptr, 0, len) });
}

/// The pinned length of the compact key of the circuit whose published
/// key has the SHA-256 at `circuit` (32 bytes), or 0 for an unknown one.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_key_len(circuit_sha256: *const u8) -> usize {
    circuit(circuit_sha256).map_or(0, |pin| pin.compact_len)
}

/// The length of a proof of that circuit, or 0 for an unknown one.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_proof_len(circuit_sha256: *const u8) -> usize {
    circuit(circuit_sha256).map_or(0, |pin| pin.proof_len)
}

/// The length of the public inputs of that circuit, 32 bytes each, or 0
/// for an unknown one.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_inputs_len(circuit_sha256: *const u8) -> usize {
    circuit(circuit_sha256).map_or(0, |pin| pin.input_count * crate::FIELD_BYTES)
}

/// Takes the compact key at `key` (from `sv_alloc(len)`, fully written)
/// and keeps or frees it. Returns a verifier only when the bytes are the
/// pinned compact key of that circuit, otherwise null.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_key_open(
    circuit_sha256: *const u8,
    key: *mut u8,
    len: usize,
) -> *mut Verifier {
    if key.is_null() {
        return std::ptr::null_mut();
    }
    let blob = unsafe { Vec::from_raw_parts(key, len, len) };
    let Some(pin) = circuit(circuit_sha256) else {
        return std::ptr::null_mut();
    };
    match Verifier::open(&pin.published_sha256, blob) {
        Ok(verifier) => Box::into_raw(Box::new(verifier)),
        Err(_) => std::ptr::null_mut(),
    }
}

/// 1: valid. 0: invalid. 2: the key could not be read; the instance must
/// not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_verify(
    verifier: *const Verifier,
    proof: *const u8,
    proof_len: usize,
    inputs: *const u8,
    inputs_len: usize,
) -> i32 {
    #[cfg(feature = "test-entries")]
    if TRAP.load(std::sync::atomic::Ordering::Relaxed) {
        panic!("test trap");
    }
    let verifier = unsafe { &*verifier };
    let proof = unsafe { std::slice::from_raw_parts(proof, proof_len) };
    let inputs = unsafe { std::slice::from_raw_parts(inputs, inputs_len) };
    match verifier.verify(proof, inputs) {
        Verdict::Valid => 1,
        Verdict::Invalid => 0,
        Verdict::Fault => 2,
    }
}

/// Test builds only. Makes the next `sv_verify` panic, which ends a wasm
/// instance the way a panic in Spartan2 would.
#[cfg(feature = "test-entries")]
#[unsafe(no_mangle)]
pub extern "C" fn sv_test_trap_on_next_verify() {
    TRAP.store(true, std::sync::atomic::Ordering::Relaxed);
}

#[cfg(feature = "test-entries")]
static TRAP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Test builds only. `sv_key_open` for bytes that are not a card
/// circuit's compact key: pins their own length and SHA-256 and the
/// digests their header states.
#[cfg(feature = "test-entries")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sv_test_key_open_unpinned(
    circuit_sha256: *const u8,
    key: *mut u8,
    len: usize,
) -> *mut Verifier {
    let blob = unsafe { Vec::from_raw_parts(key, len, len) };
    let Some(pin) = circuit(circuit_sha256) else {
        return std::ptr::null_mut();
    };
    let Ok(pin) = pins::Pin::stated_by(&blob, pin.proof_len, pin.input_count) else {
        return std::ptr::null_mut();
    };
    match Verifier::open_with_pin(&pin, blob) {
        Ok(verifier) => Box::into_raw(Box::new(verifier)),
        Err(_) => std::ptr::null_mut(),
    }
}
