use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    os::windows::fs::OpenOptionsExt,
    path::Path,
};

const BACKUP: &str = ".kadr-previous";

pub fn clean_previous(executable: &Path) {
    if let Ok(_lock) = lock(executable) {
        let _ = fs::remove_file(executable.with_file_name(BACKUP));
    }
}

pub fn replace(executable: &Path, image: &[u8], version: &semver::Version) -> io::Result<()> {
    let _lock = lock(executable)?;
    let backup = executable.with_file_name(BACKUP);
    if backup.exists() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "Previous update still exists",
        ));
    }
    let mut entropy = [0; 8];
    getrandom::fill(&mut entropy).map_err(|_| io::Error::other("Cannot name update file"))?;
    let staged =
        executable.with_file_name(format!(".Kadr-{:016x}.tmp", u64::from_ne_bytes(entropy)));
    let mut output = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&staged)?;
    let contents = output.write_all(image).and_then(|()| output.sync_all());
    drop(output);
    let result = contents.and_then(|()| {
        if &super::exe_version::read(&staged)? != version {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "File version differs from the release tag",
            ));
        }
        fs::rename(executable, &backup)?;
        if let Err(error) = fs::rename(&staged, executable) {
            fs::rename(&backup, executable)?;
            return Err(error);
        }
        Ok(())
    });
    if result.is_err() {
        let _ = fs::remove_file(staged);
    }
    result
}

fn lock(executable: &Path) -> io::Result<File> {
    OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .share_mode(0)
        .open(executable.with_file_name(".kadr-update.lock"))
}
