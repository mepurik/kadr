fn main() {
    println!("cargo:rerun-if-changed=assets/kadr.rc");
    println!("cargo:rerun-if-changed=assets/kadr.ico");
    embed_resource::compile("assets/kadr.rc", embed_resource::NONE)
        .manifest_required()
        .expect("embed Kadr Windows icon");
}
