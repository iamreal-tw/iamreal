// This module is added to the browser-proof example only in the scratch build.
use std::{
    ptr,
    sync::atomic::{AtomicPtr, Ordering},
};

use wasm_bindgen::prelude::*;

static STARTS: [AtomicPtr<rayon::ThreadBuilder>; 8] =
    [const { AtomicPtr::new(ptr::null_mut()) }; 8];

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = globalThis, js_name = startRayonWorker)]
    fn start_rayon_worker(index: usize);
}

#[wasm_bindgen]
pub fn start_pool(threads: usize) {
    assert!([1, 2, 4, 8].contains(&threads));
    rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .use_current_thread()
        .spawn_handler(|builder| {
            let index = builder.index();
            STARTS[index].store(Box::into_raw(Box::new(builder)), Ordering::Release);
            start_rayon_worker(index);
            Ok(())
        })
        .build_global()
        .expect("initialize Rayon once per browser attempt");
}

#[wasm_bindgen]
pub fn run_thread(index: usize) {
    let builder = STARTS[index].swap(ptr::null_mut(), Ordering::Acquire);
    assert!(!builder.is_null());
    // Each Worker consumes its own slot, which owns the allocation.
    let builder = unsafe { Box::from_raw(builder) };
    builder.run();
}

#[wasm_bindgen]
pub fn scratch_alloc(len: usize) -> usize {
    crate::reactor::alloc(len) as usize
}

#[wasm_bindgen]
pub fn scratch_prove(
    bits: u32,
    key: usize,
    key_len: usize,
    witness: usize,
    wire_count: usize,
    expected: usize,
    public_count: usize,
) -> usize {
    // The benchmark allocates the buffers with scratch_alloc and fills them
    // with the same three inputs passed by the original browser benchmark.
    unsafe {
        crate::reactor::prove(
            bits,
            key as *mut u8,
            key_len,
            witness as *mut [u8; 32],
            wire_count,
            expected as *mut [u8; 32],
            public_count,
        ) as usize
    }
}
