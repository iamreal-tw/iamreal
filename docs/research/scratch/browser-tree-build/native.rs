use iamreal_device_checks::{
    key::Key,
    poseidon7::Poseidon7,
    tree::{TreeResult, build_revocation_tree, build_tree},
};
use std::{env, fs, time::Instant};

fn main() {
    let args: Vec<_> = env::args().collect();
    let input = fs::read(&args[1]).unwrap();
    assert_eq!(input.len() % 20, 0);
    let keys: Vec<_> = input
        .chunks_exact(20)
        .map(|raw| {
            let mut bytes: [u8; 20] = raw.try_into().unwrap();
            bytes.reverse();
            Key::from_unsigned(&bytes).unwrap()
        })
        .collect();
    let target = Key::from_unsigned(&[1]).unwrap();
    let threads = &args[2];
    let start = Instant::now();
    let result = match threads.as_str() {
        "1" => build_tree(&keys, target, 0, &mut Poseidon7),
        "4" => build_revocation_tree(&keys, target),
        _ => panic!("use 1 or 4 threads"),
    };
    let elapsed = start.elapsed().as_secs_f64();
    let TreeResult::Absent(proof) = result.unwrap() else {
        panic!("target present")
    };
    print!("Rust threads={threads} wall={elapsed:.6} root=");
    for byte in proof.root {
        print!("{byte:02x}");
    }
    println!();
}
