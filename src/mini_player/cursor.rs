use tao::{platform::windows::WindowExtWindows, window::Window};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    HWND_TOPMOST, LWA_ALPHA, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SetLayeredWindowAttributes, SetWindowPos,
};

pub fn set_locked(window: &Window, locked: bool) -> bool {
    if window.set_ignore_cursor_events(locked).is_err() {
        return false;
    }
    window.set_focusable(!locked);
    let handle = window.hwnd() as _;
    // Cursor passthrough makes Tao's window layered. Set full opacity and
    // refresh the topmost position without taking focus from the game.
    unsafe {
        if locked && SetLayeredWindowAttributes(handle, 0, 255, LWA_ALPHA) == 0 {
            let _ = window.set_ignore_cursor_events(false);
            window.set_focusable(true);
            return false;
        }
        SetWindowPos(
            handle,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
    true
}
