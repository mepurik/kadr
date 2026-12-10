fn main() {
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-changed=assets/kadr.rc");
    println!("cargo:rerun-if-changed=assets/kadr.ico");
    embed_resource::compile(
        "assets/kadr.rc",
        [
            concat!("KADR_MAJOR=", env!("CARGO_PKG_VERSION_MAJOR")),
            concat!("KADR_MINOR=", env!("CARGO_PKG_VERSION_MINOR")),
            concat!("KADR_PATCH=", env!("CARGO_PKG_VERSION_PATCH")),
        ],
    )
    .manifest_required()
    .expect("embed Kadr Windows icon and version");
}
