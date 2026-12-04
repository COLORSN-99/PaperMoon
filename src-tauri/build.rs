fn main() {
    #[cfg(target_os = "macos")]
    compile_macos_vision_ocr();

    tauri_build::build()
}

#[cfg(target_os = "macos")]
fn compile_macos_vision_ocr() {
    use std::path::PathBuf;
    use std::process::Command;

    println!("cargo:rerun-if-changed=swift/papermoon_ocr.swift");

    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let swift_src = manifest_dir.join("swift").join("papermoon_ocr.swift");
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let out_bin = out_dir.join("papermoon_ocr");

    if !swift_src.exists() {
        return;
    }

    let status = Command::new("swiftc")
        .args([
            "-O",
            "-framework",
            "Vision",
            "-framework",
            "ImageIO",
            "-framework",
            "Foundation",
        ])
        .arg(&swift_src)
        .arg("-o")
        .arg(&out_bin)
        .status();

    match status {
        Ok(s) if s.success() => {
            println!("cargo:rustc-env=PAPERMOON_OCR_BIN={}", out_bin.display());
            // Stage as Tauri externalBin so release bundles ship it inside Contents/MacOS/
            let target = std::env::var("TARGET").unwrap_or_default();
            let bin_dir = manifest_dir.join("binaries");
            let _ = std::fs::create_dir_all(&bin_dir);
            let staged = bin_dir.join(format!("papermoon_ocr-{}", target));
            if let Err(err) = std::fs::copy(&out_bin, &staged) {
                println!("cargo:warning=failed to stage papermoon_ocr externalBin: {}", err);
            }
        }
        Ok(s) => {
            println!(
                "cargo:warning=swiftc failed to build papermoon_ocr (exit {:?}); OCR will degrade to heuristic channel",
                s.code()
            );
        }
        Err(err) => {
            println!(
                "cargo:warning=swiftc not available ({}); OCR will degrade to heuristic channel",
                err
            );
        }
    }
}
