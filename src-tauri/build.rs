fn main() {
    println!("cargo:rerun-if-changed=../bench/input.m");
    #[cfg(all(feature = "bench", target_os = "macos"))]
    cc::Build::new()
        .file("../bench/input.m")
        .flag("-fobjc-arc")
        .warnings_into_errors(true)
        .compile("kern_test_input");
    tauri_build::build()
}
