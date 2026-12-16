//! macOS scratch instrumentation. Compiled into a copy of the prover only.

use std::alloc::{GlobalAlloc, Layout};
use std::ffi::{CString, c_char};
use std::fs::{self, File};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::{Duration, Instant};

use ff::PrimeField;
use iamreal_device_checks::{circuit_inputs::CircuitInputs, field::Fe, issuers::IssuerName};
use serde::Deserialize;
use spartan2::{provider::T256HyraxEngine, traits::Engine};

use crate::{IdcProofBudget, artifacts::BUILT_IN, hashes::Sha2, witness};

// Wrapped by the production ZeroOnFree, so realloc counts both blocks at
// the instant they coexist and memory is still wiped before a free.
pub(crate) struct Count<A>(pub A);
static LIVE: AtomicUsize = AtomicUsize::new(0);
static HIGH: AtomicUsize = AtomicUsize::new(0);

fn allocated(ptr: *mut u8, layout: Layout) -> *mut u8 {
    if !ptr.is_null() {
        let live = LIVE.fetch_add(layout.size(), Relaxed) + layout.size();
        HIGH.fetch_max(live, Relaxed);
    }
    ptr
}

// SAFETY: forwards the same pointer and layout to the backing allocator.
unsafe impl<A: GlobalAlloc> GlobalAlloc for Count<A> {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        allocated(unsafe { self.0.alloc(layout) }, layout)
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        allocated(unsafe { self.0.alloc_zeroed(layout) }, layout)
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Relaxed);
        unsafe { self.0.dealloc(ptr, layout) };
    }
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Sample {
    rss: u64,
    footprint: u64,
    malloc_in_use: u64,
}

impl Sample {
    fn read() -> Self {
        let mut sample = Self::default();
        assert_eq!(unsafe { proof_memory_sample(&mut sample) }, 0);
        sample
    }

    fn maximize(&mut self, sample: Self) {
        self.rss = self.rss.max(sample.rss);
        self.footprint = self.footprint.max(sample.footprint);
        self.malloc_in_use = self.malloc_in_use.max(sample.malloc_in_use);
    }
}

struct Phase {
    name: &'static str,
    start: Instant,
    peak: Sample,
}

struct Record {
    phase: Phase,
    end: Sample,
    elapsed: Duration,
    rust_end: usize,
    rust_peak: usize,
}

#[derive(Default)]
struct Profile {
    active: Option<Phase>,
    records: Vec<Record>,
}

static PROFILE: Mutex<Profile> = Mutex::new(Profile {
    active: None,
    records: Vec::new(),
});
static STOP: AtomicBool = AtomicBool::new(false);

fn change_phase(next: Option<&'static str>) {
    let mut profile = PROFILE.lock().unwrap();
    let now = Instant::now();
    let end = Sample::read();
    let rust_end = LIVE.load(Relaxed);
    let rust_peak = HIGH.swap(rust_end, Relaxed).max(rust_end);
    if let Some(mut phase) = profile.active.take() {
        phase.peak.maximize(end);
        let elapsed = now.duration_since(phase.start);
        profile.records.push(Record {
            phase,
            end,
            elapsed,
            rust_end,
            rust_peak,
        });
    }
    profile.active = next.map(|name| Phase {
        name,
        start: now,
        peak: end,
    });
}

// Called at quiescent boundaries in the copied core and pinned dependency.
pub(crate) fn proof_memory_stage(name: &'static str) {
    change_phase(Some(name));
}

fn sample_in_background() {
    while !STOP.load(Relaxed) {
        {
            let mut profile = PROFILE.lock().unwrap();
            if let Some(phase) = &mut profile.active {
                phase.peak.maximize(Sample::read());
            }
        }
        std::thread::sleep(Duration::from_millis(2));
    }
}

#[repr(C)]
struct Mapping {
    data: *const u8,
    len: usize,
}

#[link(name = "proof_memory_macos", kind = "static")]
#[link(name = "iamreal_key_mapping", kind = "static")]
#[link(name = "z")]
unsafe extern "C" {
    fn proof_memory_sample(sample: *mut Sample) -> i32;
    fn proof_memory_maxrss() -> u64;
    fn proof_memory_map(fd: i32, len: usize) -> *const u8;
    fn munmap(data: *const u8, len: usize) -> i32;
    fn iamreal_key_map(
        dir: *const c_char,
        gzip: *const u8,
        gzip_len: usize,
        expected_len: usize,
        out: *mut Mapping,
    ) -> i32;
    fn iamreal_key_unmap(mapping: *mut Mapping);
}

struct MappedFile(Mapping);

impl MappedFile {
    fn open(path: &Path) -> Self {
        let file = File::open(path).unwrap();
        let len = file.metadata().unwrap().len().try_into().unwrap();
        let data = unsafe { proof_memory_map(file.as_raw_fd(), len) };
        assert!(!data.is_null(), "mapping {}", path.display());
        Self(Mapping { data, len })
    }

    fn bytes(&self) -> &[u8] {
        // SAFETY: the map lives until the owner is dropped.
        unsafe { std::slice::from_raw_parts(self.0.data, self.0.len) }
    }
}

impl Drop for MappedFile {
    fn drop(&mut self) {
        unsafe { munmap(self.0.data, self.0.len) };
    }
}

struct ProvingKey(Mapping);

impl ProvingKey {
    fn open(dir: &Path, path: &Path, expected_len: usize) -> Self {
        let gzip = MappedFile::open(path);
        let directory = CString::new(dir.as_os_str().as_encoded_bytes()).unwrap();
        let mut key = Mapping {
            data: std::ptr::null(),
            len: 0,
        };
        let status = unsafe {
            iamreal_key_map(
                directory.as_ptr(),
                gzip.0.data,
                gzip.0.len,
                expected_len,
                &mut key,
            )
        };
        assert_eq!(status, 0, "decompressing and mapping the key");
        Self(key)
    }

    fn bytes(&self) -> &[u8] {
        // SAFETY: the map lives until the owner is dropped.
        unsafe { std::slice::from_raw_parts(self.0.data, self.0.len) }
    }
}

impl Drop for ProvingKey {
    fn drop(&mut self) {
        unsafe { iamreal_key_unmap(&mut self.0) };
    }
}

#[derive(Deserialize)]
struct Fixture {
    issuer_modulus: Vec<String>,
    smt_root: String,
    current_time: String,
    nullifier: String,
    scope_packed: String,
    declaration_code_packed: String,
    serial: String,
    smt_is_old0: u8,
    smt_old_key: String,
    smt_old_value: String,
    smt_siblings: Vec<String>,
    tbs: Vec<u8>,
    issuer_signature: Vec<String>,
    scope_signature: Vec<String>,
    declaration_code_signature: Vec<String>,
}

type Scalar = <T256HyraxEngine as Engine>::Scalar;

fn field(value: &str) -> Fe {
    let scalar = Scalar::from_str_vartime(value).expect("fixture field element");
    let mut bytes: Fe = scalar.to_repr().into();
    bytes.reverse();
    bytes
}

fn fields(values: &[String]) -> Vec<Fe> {
    values.iter().map(|value| field(value)).collect()
}

fn unpack(value: &str) -> [u8; 31] {
    let mut bytes = field(value);
    bytes.reverse();
    assert_eq!(bytes[31], 0);
    bytes[..31].try_into().unwrap()
}

impl Fixture {
    fn card(&self) -> CircuitInputs {
        // These leaf fixtures have a DER sequence with a two-byte length.
        assert_eq!(self.tbs[..2], [0x30, 0x82]);
        let tbs_len = 4 + u32::from(u16::from_be_bytes(self.tbs[2..4].try_into().unwrap()));
        CircuitInputs {
            tbs: self.tbs.clone(),
            tbs_len,
            issuer_modulus: fields(&self.issuer_modulus),
            issuer_redc: Vec::new(), // Unused by the native circom calculator.
            issuer_signature: fields(&self.issuer_signature),
            smt_root: field(&self.smt_root),
            smt_siblings: fields(&self.smt_siblings),
            smt_old_key: field(&self.smt_old_key),
            smt_old_value: field(&self.smt_old_value),
            smt_is_old0: self.smt_is_old0 == 1,
            current_time: field(&self.current_time),
            card_redc: Vec::new(), // Unused by the native circom calculator.
            scope: unpack(&self.scope_packed),
            scope_signature: fields(&self.scope_signature),
            declaration_code: unpack(&self.declaration_code_packed),
            declaration_code_signature: fields(&self.declaration_code_signature),
        }
    }
}

pub fn run() {
    spartan2::zk_spartan::register_proof_memory_stage(proof_memory_stage);
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [family, threads, fixture, artifacts, output] = args.as_slice() else {
        panic!("usage: memory-probe G2|G3 1|6 FIXTURE ARTIFACTS OUTPUT");
    };
    let (issuer, circuit, key_len) = match family.to_str() {
        Some("G2") => (IssuerName::G2, "card_proof_rs2048", 507_637_274),
        Some("G3") => (IssuerName::G3, "card_proof_rs4096", 618_502_234),
        _ => panic!("expected G2 or G3"),
    };
    let budget = match threads.to_str() {
        Some("1") => IdcProofBudget {
            available_cpus: 6,
            memory_available: 0,
        },
        Some("6") => IdcProofBudget {
            available_cpus: 6,
            memory_available: u64::MAX,
        },
        _ => panic!("expected 1 or 6 threads"),
    };
    let fixture_dir = Path::new(fixture);
    let expected: Vec<Fe> = fs::read(fixture_dir.join("expected.bin"))
        .unwrap()
        .as_chunks::<32>()
        .0
        .to_vec();
    let fixture: Fixture =
        serde_json::from_slice(&fs::read(fixture_dir.join("input.json")).unwrap()).unwrap();
    let card = fixture.card();
    let input = witness::Input {
        card: &card,
        serial: field(&fixture.serial),
        scoped_id: field(&fixture.nullifier),
    };
    let output = PathBuf::from(output);
    let work = output.parent().unwrap();
    let artifacts = Path::new(artifacts);
    PROFILE.lock().unwrap().records.reserve_exact(32);
    let sampler = std::thread::spawn(sample_in_background);

    proof_memory_stage("key_load");
    let witness_data = MappedFile::open(&artifacts.join(format!("{circuit}.dat")));
    let key = ProvingKey::open(
        work,
        &artifacts.join(format!("{circuit}.proving.key.gz")),
        key_len,
    );
    proof_memory_stage("artifact_hashes");
    assert!(BUILT_IN.match_files(issuer, witness_data.bytes(), key.bytes(), &mut Sha2));
    let proof = crate::proof::prove(
        issuer,
        witness_data.bytes(),
        key.bytes(),
        budget,
        input,
        &expected,
    )
    .expect("production native prover");
    proof_memory_stage("unmap");
    drop(key);
    drop(witness_data);
    change_phase(None);
    let maxrss = unsafe { proof_memory_maxrss() };
    STOP.store(true, Relaxed);
    sampler.join().unwrap();
    fs::write(output, proof).unwrap();

    println!(
        "stage,ms,rss_end,rss_peak,footprint_end,footprint_peak,malloc_end,malloc_peak,rust_end,rust_peak"
    );
    for record in &PROFILE.lock().unwrap().records {
        println!(
            "{},{:.3},{},{},{},{},{},{},{},{}",
            record.phase.name,
            record.elapsed.as_secs_f64() * 1_000.0,
            record.end.rss,
            record.phase.peak.rss,
            record.end.footprint,
            record.phase.peak.footprint,
            record.end.malloc_in_use,
            record.phase.peak.malloc_in_use,
            record.rust_end,
            record.rust_peak
        );
    }
    eprintln!("ru_maxrss={maxrss}");
}
