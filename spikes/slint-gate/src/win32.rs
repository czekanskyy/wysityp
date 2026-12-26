//! The only `unsafe` of the prototype: the window, the screen and the keyboard.

use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;

use slint::winit_030::WinitWindowAccessor;
use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, ClientToScreen, CreateCompatibleBitmap,
    CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC,
    SRCCOPY, SelectObject,
};
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, OpenProcess, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyState, GetKeyboardLayout, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC, MapVirtualKeyW, SendInput,
    VIRTUAL_KEY, VK_CAPITAL, VkKeyScanExW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GWL_EXSTYLE, GetClientRect, GetForegroundWindow, GetWindowLongW,
    GetWindowThreadProcessId, HWND_NOTOPMOST, HWND_TOPMOST, IsIconic, IsWindowVisible, SW_MINIMIZE,
    SW_RESTORE, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetForegroundWindow,
    SetWindowPos, ShowWindow, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};
use windows::core::{BOOL, PWSTR};

fn handle(window: isize) -> HWND {
    HWND(window as *mut core::ffi::c_void)
}

/// The window handle as a number, which may go to another thread.
pub fn window_of(window: &slint::Window) -> Option<isize> {
    window.with_winit_window(|winit| match winit.window_handle().ok()?.as_raw() {
        RawWindowHandle::Win32(win32) => Some(win32.hwnd.get()),
        _ => None,
    })?
}

/// Whether the window is the one that gets the keys, and is on screen.
pub fn is_front(window: isize) -> bool {
    let window = handle(window);
    // SAFETY: these only read the state of a window, and take any handle.
    unsafe {
        GetForegroundWindow() == window
            && IsWindowVisible(window).as_bool()
            && !IsIconic(window).as_bool()
    }
}

/// Put the window on top and ask for the keys. For an own window call it on the
/// thread of the window. No input is sent to any program.
pub fn bring_to_front(window: isize) {
    let target = handle(window);
    // SAFETY: the calls take any window handle and fail on one that is gone,
    // and thread ids read just before. The input queues are detached again at
    // once. A window of another process that hangs can make them wait.
    unsafe {
        // Each of these may be refused, and `is_front` tells the truth after.
        let _ = SetWindowPos(
            target,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE,
        );
        let _ = SetForegroundWindow(target);
        if GetForegroundWindow() == target {
            return;
        }
        let other = GetWindowThreadProcessId(GetForegroundWindow(), None);
        let own = GetCurrentThreadId();
        if other != 0 && AttachThreadInput(own, other, true).as_bool() {
            let _ = BringWindowToTop(target);
            let _ = SetForegroundWindow(target);
            let _ = AttachThreadInput(own, other, false);
        }
        if GetForegroundWindow() == target {
            return;
        }
        let _ = ShowWindow(target, SW_MINIMIZE);
        let _ = ShowWindow(target, SW_RESTORE);
        let _ = SetForegroundWindow(target);
    }
}

/// Wait for the next composition of the desktop.
pub fn dwm_flush() -> Result<(), String> {
    // SAFETY: the call takes nothing.
    unsafe { DwmFlush() }.map_err(|error| format!("DwmFlush failed: {error}"))
}

/// A point of the window's client area, in physical pixels of the screen.
pub fn to_screen(window: isize, x: i32, y: i32) -> Result<(i32, i32), String> {
    let mut point = POINT { x, y };
    // SAFETY: `point` lives for the whole call.
    let done = unsafe { ClientToScreen(handle(window), &mut point) };
    done.as_bool()
        .then_some((point.x, point.y))
        .ok_or_else(|| "the window is gone".to_string())
}

/// The client area of a window, as left, top, width and height on the screen.
pub fn client_area(window: isize) -> Result<(i32, i32, i32, i32), String> {
    let mut area = RECT::default();
    // SAFETY: `area` lives for the whole call.
    unsafe { GetClientRect(handle(window), &mut area) }.map_err(|error| error.to_string())?;
    let (left, top) = to_screen(window, 0, 0)?;
    Ok((left, top, area.right, area.bottom))
}

/// Let this process read the screen in physical pixels, when it has no window.
pub fn dpi_aware() {
    // SAFETY: takes a constant. It fails only when already set.
    let _ = unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
}

/// Whether a window with this extended style is one a person can switch to.
/// The event window of `winit` and of `tao`, and the console's, are "visible"
/// too, and are not.
fn switched_to(extended_style: u32) -> bool {
    extended_style & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) == 0
}

/// The visible top level windows of a process that a person can switch to.
pub fn windows_of(process: u32) -> Result<Vec<isize>, String> {
    unsafe extern "system" fn keep(window: HWND, found: LPARAM) -> BOOL {
        // SAFETY: `found` is the pointer to the list that `EnumWindows` was
        // given below, and that call is the only one that runs this.
        let found = unsafe { &mut *(found.0 as *mut Vec<isize>) };
        // SAFETY: only reads the state of the window.
        let shown = unsafe { IsWindowVisible(window) }.as_bool();
        // SAFETY: the same.
        let style = unsafe { GetWindowLongW(window, GWL_EXSTYLE) } as u32;
        if shown && switched_to(style) {
            found.push(window.0 as isize);
        }
        true.into()
    }
    let mut found: Vec<isize> = Vec::new();
    // SAFETY: the list outlives the call, which runs `keep` before it returns.
    unsafe { EnumWindows(Some(keep), LPARAM(&raw mut found as isize)) }
        .map_err(|error| error.to_string())?;
    found.retain(|&window| process_of(window) == process);
    Ok(found)
}

/// The process of a window, or zero when the window is gone.
pub fn process_of(window: isize) -> u32 {
    let mut process = 0;
    // SAFETY: `process` lives for the whole call, which takes any handle.
    unsafe { GetWindowThreadProcessId(handle(window), Some(&mut process)) };
    process
}

/// The program file of a process.
pub fn program_of(process: u32) -> Result<PathBuf, String> {
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    // SAFETY: the process handle is opened here and closed here. `length` is
    // the size of `path`, and both live for the whole call.
    let read = unsafe {
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).and_then(|opened| {
            let read = QueryFullProcessImageNameW(
                opened,
                PROCESS_NAME_WIN32,
                PWSTR(path.as_mut_ptr()),
                &mut length,
            );
            let _ = CloseHandle(opened);
            read
        })
    };
    read.map_err(|error| format!("process {process} cannot be read: {error}"))?;
    Ok(OsString::from_wide(&path[..length as usize]).into())
}

/// Undo the "on top" of `bring_to_front`. It does not wait for the thread of
/// the window, which may hang.
pub fn not_topmost(window: isize) {
    // SAFETY: the call takes any handle and fails on one that is gone.
    let done = unsafe {
        SetWindowPos(
            handle(window),
            Some(HWND_NOTOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        )
    };
    if let Err(error) = done {
        eprintln!("the window may stay on top: {error}");
    }
}

/// Whether a key is physically down now, whichever window has the keys.
pub fn is_down(key: u16) -> bool {
    // SAFETY: reads the state of one key.
    unsafe { GetAsyncKeyState(i32::from(key)) < 0 }
}

/// The bytes of a picture of 32 bit pixels, for sizes that are positive.
pub fn byte_count(width: i32, height: i32) -> Result<usize, String> {
    usize::try_from(width)
        .ok()
        .zip(usize::try_from(height).ok())
        .filter(|&(width, height)| width > 0 && height > 0)
        .and_then(|(width, height)| width.checked_mul(height)?.checked_mul(4))
        .ok_or_else(|| format!("no picture can be {width} x {height}"))
}

/// The pixels of a rectangle as the screen shows it. It fails on a locked
/// screen.
pub fn screen_pixels(x: i32, y: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
    let mut pixels = vec![0u8; byte_count(width, height)?];
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    // SAFETY: the device contexts and the bitmap are made here and freed here,
    // the bitmap is selected out before `GetDIBits` reads it, and `pixels`
    // holds the `height` rows of 32 bit pixels the header asks for.
    let done = unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let before = SelectObject(memory, bitmap.into());
        let copied = BitBlt(memory, 0, 0, width, height, Some(screen), x, y, SRCCOPY);
        SelectObject(memory, before);
        let rows = GetDIBits(
            screen,
            bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        copied.is_ok() && rows == height
    };
    done.then_some(pixels)
        .ok_or_else(|| "the screen cannot be read".to_string())
}

/// The keyboard layout of the thread of a window.
pub fn layout_of(window: isize) -> usize {
    // SAFETY: both only read, and take any handle and thread id.
    unsafe {
        let thread = GetWindowThreadProcessId(handle(window), None);
        GetKeyboardLayout(thread).0 as usize
    }
}

pub fn caps_lock() -> bool {
    // SAFETY: reads the state of one key.
    unsafe { GetKeyState(i32::from(VK_CAPITAL.0)) & 1 != 0 }
}

/// The virtual key of a character in a layout, and its modifiers: 1 Shift,
/// 2 Ctrl, 4 Alt.
pub fn key_of(character: char, layout: usize) -> Option<(u16, u8)> {
    let unit = u16::try_from(u32::from(character)).ok()?;
    let layout = windows::Win32::UI::Input::KeyboardAndMouse::HKL(layout as *mut core::ffi::c_void);
    // SAFETY: reads the tables of a loaded layout.
    let found = unsafe { VkKeyScanExW(unit, layout) };
    (found != -1).then_some(((found & 0xff) as u16, (found >> 8) as u8))
}

/// One press or release of a key.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stroke {
    pub key: u16,
    pub down: bool,
    pub extended: bool,
}

/// Send the strokes in one call, to whichever window is in front, so that no
/// other input comes between them. Answers with how many went in.
pub fn send(strokes: &[Stroke]) -> usize {
    let inputs: Vec<INPUT> = strokes
        .iter()
        .map(|stroke| {
            // SAFETY: reads the tables of the current layout.
            let scan = unsafe { MapVirtualKeyW(u32::from(stroke.key), MAPVK_VK_TO_VSC) } as u16;
            let mut flags = Default::default();
            if stroke.extended {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            if !stroke.down {
                flags |= KEYEVENTF_KEYUP;
            }
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(stroke.key),
                        wScan: scan,
                        dwFlags: flags,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            }
        })
        .collect();
    // SAFETY: whole `INPUT`s, with the size of one.
    unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) as usize }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_event_and_console_windows_are_not_counted() {
        // The three visible windows of the prototype, as Windows reported
        // them: its own, the event window of `winit`, and the console's.
        assert!(switched_to(0x0004_0110));
        assert!(!switched_to(0x0808_00A0));
        assert!(!switched_to(0x0820_0080));
        // Either style alone is enough.
        assert!(!switched_to(0x0000_0080));
        assert!(!switched_to(0x0800_0000));
    }

    #[test]
    fn a_picture_needs_positive_sides_and_four_bytes_a_pixel() {
        assert_eq!(byte_count(3, 2), Ok(24));
        // 30000 x 30000 x 4 does not fit in 32 signed bits.
        assert_eq!(byte_count(30_000, 30_000), Ok(3_600_000_000));
        assert!(byte_count(0, 2).is_err());
        assert!(byte_count(2, 0).is_err());
        assert!(byte_count(-3, -2).is_err());
    }
}
