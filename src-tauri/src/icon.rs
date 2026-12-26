//! The window icons in the sizes this screen uses. Tauri gives every window the 32 px one, and
//! Windows then shrinks it for the small places, where the bolder drawing of icon.ico belongs.

use std::{collections::HashMap, sync::Mutex};
use windows_sys::Win32::{
    Foundation::HWND,
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
        WindowsAndMessaging::*,
    },
};

/// icon.ico in the program: tauri-build gives it the number of IDI_APPLICATION.
const ICON: usize = 32512;
/// One of each size for all windows, for as long as Vellum runs.
static LOADED: Mutex<Option<HashMap<i32, isize>>> = Mutex::new(None);

fn load(size: i32) -> isize {
    let mut loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    *loaded.get_or_insert_default().entry(size).or_insert_with(|| unsafe {
        LoadImageW(GetModuleHandleW(std::ptr::null()), ICON as *const u16, IMAGE_ICON, size, size, 0) as isize
    })
}

/// Again when the window comes to a screen with another scale.
pub fn fit(window: HWND) {
    unsafe {
        let dpi = GetDpiForWindow(window);
        for (which, metric) in [(ICON_SMALL, SM_CXSMICON), (ICON_BIG, SM_CXICON)] {
            let icon = load(GetSystemMetricsForDpi(metric, dpi));
            // Without it the window keeps the one it has.
            if icon != 0 {
                SendMessageW(window, WM_SETICON, which as usize, icon);
            }
        }
    }
}
