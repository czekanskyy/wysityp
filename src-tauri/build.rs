/// The version of the `typst` crate the lock file pins. The About section
/// shows it, so it can never drift from the engine that really compiles.
fn typst_version() -> String {
    let lock = std::fs::read_to_string("Cargo.lock").expect("Cargo.lock is readable");
    let mut lines = lock.lines();
    while let Some(line) = lines.next() {
        if line.trim() == "name = \"typst\"" {
            let version = lines
                .next()
                .and_then(|next| next.trim().strip_prefix("version = \""))
                .and_then(|rest| rest.strip_suffix('"'));
            return version
                .expect("typst has a version in Cargo.lock")
                .to_string();
        }
    }
    panic!("Cargo.lock does not list the typst crate");
}

fn main() {
    println!("cargo:rerun-if-changed=Cargo.lock");
    println!("cargo:rustc-env=TYPST_VERSION={}", typst_version());
    // The test program on Windows needs the newer common controls
    // library, or it will not even start. The shipped app already
    // gets this through Tauri, and the two settings merge safely.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!(
            "cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' publicKeyToken='6595b64144ccf1df' language='*' processorArchitecture='*'"
        );
    }
    tauri_build::build()
}
