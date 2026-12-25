//! Floating mode in Alt+Tab and the taskbar: the dock stands for all of Vellum there.
//! Choosing it brings the open widgets along; pressing a window brings only that one.

use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    System::Threading::GetCurrentThreadId,
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON},
        Shell::{DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

const ID: usize = 0x56454c;
/// Sent by the dock to itself, so that Windows is done with choosing it.
const RAISE: u32 = WM_APP + 0x56;

/// Takes a widget window out of Alt+Tab and the taskbar for good, or puts the dock in. Before it shows.
pub fn enlist(window: HWND, dock: bool) {
    unsafe {
        SetWindowSubclass(window, Some(listen), ID, dock as usize);
        // Once through `listen`, for the style it was made with.
        SetWindowLongPtrW(window, GWL_EXSTYLE, GetWindowLongPtrW(window, GWL_EXSTYLE));
    }
}

/// Whether the dock got the keyboard because it was chosen: not by a press on it, and not because the
/// window that had the keyboard `went`, a widget that was closed for example.
fn chosen(how: u32, went: bool, pressed: bool) -> bool {
    how == WA_ACTIVE && !went && !pressed
}

unsafe fn ours(window: HWND) -> bool {
    GetWindowSubclass(window, Some(listen), ID, std::ptr::null_mut()) != 0
}

/// Is a mouse button down over this window?
unsafe fn pressed(window: HWND) -> bool {
    let (mut at, mut r): (POINT, RECT) = (std::mem::zeroed(), std::mem::zeroed());
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].iter().any(|k| GetAsyncKeyState(*k as i32) < 0)
        && GetCursorPos(&mut at) != 0
        && GetWindowRect(window, &mut r) != 0
        && (r.left..r.right).contains(&at.x)
        && (r.top..r.bottom).contains(&at.y)
}

unsafe extern "system" fn listen(window: HWND, msg: u32, w: WPARAM, l: LPARAM, _: usize, dock: usize) -> LRESULT {
    let dock = dock != 0;
    match msg {
        // tao writes the whole style again at every change.
        WM_STYLECHANGING if !dock && w as i32 == GWL_EXSTYLE => {
            let style = &mut *(l as *mut STYLESTRUCT);
            style.styleNew = style.styleNew & !WS_EX_APPWINDOW | WS_EX_TOOLWINDOW;
        }
        WM_ACTIVATE if dock && chosen((w & 0xffff) as u32, l != 0 && IsWindowVisible(l as HWND) == 0, pressed(window)) => {
            PostMessageW(window, RAISE, 0, 0);
        }
        RAISE if dock => {
            raise();
            return 0;
        }
        WM_NCDESTROY => {
            RemoveWindowSubclass(window, Some(listen), ID);
        }
        _ => {}
    }
    DefSubclassProc(window, msg, w, l)
}

/// All shown widget windows to the front, in their order among each other. Pinned ones are there already.
unsafe fn raise() {
    unsafe extern "system" fn collect(window: HWND, list: LPARAM) -> windows_sys::core::BOOL {
        if ours(window) && IsWindowVisible(window) != 0 {
            (*(list as *mut Vec<HWND>)).push(window);
        }
        1
    }
    let mut list: Vec<HWND> = Vec::new();
    // All widget windows belong to this thread; they come from front to back.
    EnumThreadWindows(GetCurrentThreadId(), Some(collect), &mut list as *mut _ as LPARAM);
    for window in list.into_iter().rev() {
        // Win+D may have minimized it.
        if IsIconic(window) != 0 {
            ShowWindow(window, SW_SHOWNOACTIVATE);
        }
        if GetWindowLongPtrW(window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0 {
            // Through "always on top", as in `show_widget`: HWND_TOP alone stays behind another program's window.
            for to in [HWND_TOPMOST, HWND_NOTOPMOST] {
                SetWindowPos(window, to, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_choosing_the_dock_brings_the_widgets_along() {
        assert!(chosen(WA_ACTIVE, false, false)); // Alt+Tab, the taskbar, Win+number
        assert!(!chosen(WA_CLICKACTIVE, false, false));
        assert!(!chosen(WA_ACTIVE, false, true)); // pressed, whatever Windows says
        assert!(!chosen(WA_ACTIVE, true, false)); // the widget with the keyboard was closed
        assert!(!chosen(WA_INACTIVE, false, false));
    }
}
