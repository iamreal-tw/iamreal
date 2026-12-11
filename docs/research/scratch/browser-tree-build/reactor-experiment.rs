fn decode_keys(raw: &[u8]) -> Vec<Key> {
    raw.chunks_exact(20)
        .map(|bytes| {
            let mut key = [0; 20];
            for (out, byte) in key.iter_mut().rev().zip(bytes) {
                *out = *byte;
            }
            Key::from_unsigned(&key).unwrap()
        })
        .collect()
}

fn write_result(result: TreeResult, output: &mut [Fe]) -> u32 {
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

struct SkipHash(usize);

impl iamreal_device_checks::tree::TreeHash for SkipHash {
    fn hash(&mut self, inputs: &[Fe]) -> Result<Fe, iamreal_device_checks::hash::HashFailed> {
        self.0 += 1;
        // Preserve per-node inputs and the data dependence of parent hashes.
        Ok(std::hint::black_box(inputs)[0])
    }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn tree_profile(
    input: *const u8,
    count: usize,
    output: *mut Fe,
    metrics: *mut f64,
    skip_hash: u32,
) -> u32 {
    use iamreal_device_checks::tree::{build_part, combine, partition};
    use std::time::Instant;

    let allocations_before = alloc_stats();
    let start = Instant::now();
    let raw = unsafe { std::slice::from_raw_parts(input, (count + 1) * 20) };
    let keys = decode_keys(&raw[..count * 20]);
    let target = Key::from_unsigned(&raw[count * 20..]).unwrap();
    let decode = start.elapsed().as_secs_f64();
    let t = Instant::now();
    let mut groups = partition(&keys, 0);
    let partition = t.elapsed().as_secs_f64();
    let mut stub = SkipHash(0);
    let t = Instant::now();
    let part = if skip_hash != 0 {
        build_part(&mut groups[0], 0, Some(target), &mut stub)
    } else {
        build_part(&mut groups[0], 0, Some(target), &mut Poseidon7)
    };
    let core = t.elapsed().as_secs_f64();
    let Ok(part) = part else {
        return 0;
    };
    let result = combine(0, &groups, &[part], target, &mut Poseidon7).unwrap();
    let status = write_result(result, unsafe {
        std::slice::from_raw_parts_mut(output, DEPTH + 4)
    });
    drop(groups);
    drop(keys);
    let allocations_after = alloc_stats();
    let stats = [
        decode,
        partition,
        core,
        start.elapsed().as_secs_f64(),
        (allocations_after.0 - allocations_before.0) as f64,
        (allocations_after.1 - allocations_before.1) as f64 / 1e9,
        (allocations_after.2 - allocations_before.2) as f64,
        stub.0 as f64,
    ];
    // The caller uses the byte allocator, which need not align f64.
    for (index, value) in stats.into_iter().enumerate() {
        unsafe { metrics.add(index).write_unaligned(value) };
    }
    status
}

struct ProfileAllocator;

thread_local! {
    static ALLOCS: std::cell::Cell<(usize, u64, usize)> = const { std::cell::Cell::new((0, 0, 0)) };
}

fn alloc_stats() -> (usize, u64, usize) {
    ALLOCS.get()
}

fn record_allocation(start: std::time::Instant, size: usize) {
    let (count, nanos, bytes) = alloc_stats();
    ALLOCS.set((
        count + 1,
        nanos + start.elapsed().as_nanos() as u64,
        bytes + size,
    ));
}

// This file is inserted only into a throwaway WASI build.
#[global_allocator]
static ALLOC: ProfileAllocator = ProfileAllocator;

unsafe impl std::alloc::GlobalAlloc for ProfileAllocator {
    unsafe fn alloc(&self, layout: std::alloc::Layout) -> *mut u8 {
        let start = std::time::Instant::now();
        let ptr = unsafe { std::alloc::System.alloc(layout) };
        record_allocation(start, layout.size());
        ptr
    }

    unsafe fn alloc_zeroed(&self, layout: std::alloc::Layout) -> *mut u8 {
        let start = std::time::Instant::now();
        let ptr = unsafe { std::alloc::System.alloc_zeroed(layout) };
        record_allocation(start, layout.size());
        ptr
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: std::alloc::Layout) {
        unsafe { std::alloc::System.dealloc(ptr, layout) };
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: std::alloc::Layout, size: usize) -> *mut u8 {
        let start = std::time::Instant::now();
        let ptr = unsafe { std::alloc::System.realloc(ptr, layout, size) };
        record_allocation(start, size);
        ptr
    }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn tree_part(
    input: *const u8,
    count: usize,
    level: usize,
    on_path: u32,
    output: *mut Fe,
) -> u32 {
    use iamreal_device_checks::tree::{build_part, encode_part};
    let raw = unsafe { std::slice::from_raw_parts(input, (count + 1) * 20) };
    let mut keys = decode_keys(&raw[..count * 20]);
    let target = (on_path != 0).then(|| Key::from_unsigned(&raw[count * 20..]).unwrap());
    let Ok(part) = build_part(&mut keys, level, target, &mut Poseidon7) else {
        return 0;
    };
    encode_part(part, unsafe {
        std::slice::from_raw_parts_mut(output, DEPTH + 3)
    });
    1
}

#[unsafe(no_mangle)]
unsafe extern "C" fn tree_join(
    parts: *const Fe,
    counts: *const u8,
    level: usize,
    target: *const [u8; 20],
    output: *mut Fe,
) -> u32 {
    use iamreal_device_checks::tree::{combine, decode_part};
    let number = 1 << level;
    let target = Key::from_unsigned(unsafe { &*target }).unwrap();
    let part_words = unsafe { std::slice::from_raw_parts(parts, number * (DEPTH + 3)) };
    let parts_by_group = part_words.chunks_exact(DEPTH + 3);
    let groups: Vec<_> = unsafe { std::slice::from_raw_parts(counts, number * 4) }
        .chunks_exact(4)
        .zip(parts_by_group.clone())
        .map(|(count, part)| {
            (
                u32::from_le_bytes(count.try_into().unwrap()) as usize,
                Key::from_unsigned(&part[DEPTH + 2][12..]).unwrap(),
            )
        })
        .collect();
    let parts: Vec<_> = parts_by_group.map(decode_part).collect();
    let Ok(result) = combine(level, &groups, &parts, target, &mut Poseidon7) else {
        return 0;
    };
    write_result(result, unsafe {
        std::slice::from_raw_parts_mut(output, DEPTH + 4)
    })
}

#[unsafe(no_mangle)]
unsafe extern "C" fn tree_montgomery(input: *const u8, count: usize, output: *mut Fe) -> u32 {
    let raw = unsafe { std::slice::from_raw_parts(input, (count + 1) * 20) };
    let mut keys = decode_keys(&raw[..count * 20]);
    let target = Key::from_unsigned(&raw[count * 20..]).unwrap();
    let Ok(result) = iamreal_device_checks::poseidon7::build_montgomery_tree(&mut keys, target)
    else {
        return 0;
    };
    write_result(result, unsafe {
        std::slice::from_raw_parts_mut(output, DEPTH + 4)
    })
}
