fn main() {
    println!("cargo:rerun-if-changed=zeronoise.exe.manifest");
    println!("cargo:rerun-if-env-changed=ZERONOISE_NO_UAC_MANIFEST");

    // Allow unit test runners (e.g. `ZERONOISE_NO_UAC_MANIFEST=1 cargo test`) to execute
    // without triggering Windows UAC elevation (os error 740), while keeping the UAC
    // requireAdministrator manifest always embedded in normal dev & release builds.
    let attrs = if std::env::var_os("ZERONOISE_NO_UAC_MANIFEST").is_some() {
        tauri_build::Attributes::new()
    } else {
        let windows = tauri_build::WindowsAttributes::new()
            .app_manifest(include_str!("zeronoise.exe.manifest"));
        tauri_build::Attributes::new().windows_attributes(windows)
    };

    tauri_build::try_build(attrs).expect("failed to run tauri-build");
}
