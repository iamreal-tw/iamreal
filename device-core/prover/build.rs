// The generated C++ is compiled by native/build.sh before linking Rust.
// Cross-builds supply the library built for their target through the same
// variable.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("wasi")
        && std::env::var_os("CARGO_FEATURE_BROWSER_BENCH").is_some()
    {
        // The browser benchmark uses the circom WASM witness calculator.
        return;
    }
    println!("cargo:rerun-if-env-changed=IAMREAL_NATIVE_WITNESS_DIR");
    let dir = std::env::var("IAMREAL_NATIVE_WITNESS_DIR").expect(
        "run prover/native/build.sh and set IAMREAL_NATIVE_WITNESS_DIR (see device-core/README.md)",
    );
    let dir = std::path::Path::new(&dir);
    for lib in ["iamreal_witness", "gmp"] {
        let path = dir.join(format!("lib{lib}.a"));
        assert!(path.is_file(), "missing {}", path.display());
        println!("cargo:rerun-if-changed={}", path.display());
        println!("cargo:rustc-link-lib=static={lib}");
    }
    println!("cargo:rustc-link-search=native={}", dir.display());
    let target = std::env::var("TARGET").expect("cargo provides TARGET");
    let stdlib = if target.contains("apple") || target.contains("android") {
        "c++"
    } else {
        "stdc++"
    };
    println!("cargo:rustc-link-lib={stdlib}");
}
