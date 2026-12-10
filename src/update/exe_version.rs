use semver::Version;
use std::{io, os::windows::ffi::OsStrExt, path::Path};
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VS_FIXEDFILEINFO, VerQueryValueW,
};

pub fn read(path: &Path) -> io::Result<Version> {
    let path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // The fixed version block is owned by the supplied buffer.
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), std::ptr::null_mut());
        if !(52..=65_536).contains(&size) {
            return Err(invalid());
        }
        let mut bytes = vec![0u8; size as usize];
        if GetFileVersionInfoW(path.as_ptr(), 0, size, bytes.as_mut_ptr().cast()) == 0 {
            return Err(invalid());
        }
        let mut root = std::ptr::null_mut();
        let mut length = 0u32;
        let subblock = [u16::from(b'\\'), 0];
        if VerQueryValueW(
            bytes.as_ptr().cast(),
            subblock.as_ptr(),
            &mut root,
            &mut length,
        ) == 0
            || root.is_null()
            || (length as usize) < std::mem::size_of::<VS_FIXEDFILEINFO>()
        {
            return Err(invalid());
        }
        let fields = root.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        if fields.dwSignature != 0xfeef04bd {
            return Err(invalid());
        }
        Ok(Version::new(
            u64::from(fields.dwFileVersionMS >> 16),
            u64::from(fields.dwFileVersionMS & 0xffff),
            u64::from(fields.dwFileVersionLS >> 16),
        ))
    }
}

fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Invalid Windows version resource",
    )
}
