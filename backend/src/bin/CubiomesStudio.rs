#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() -> anyhow::Result<()> {
    let result = cubiomes_server::run(true);
    #[cfg(windows)]
    if let Err(error) = &result {
        if std::env::args_os().len() == 1 {
            use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
            let message: Vec<u16> = format!("{error:#}\0").encode_utf16().collect();
            let title: Vec<u16> = "Cubiomes Studio\0".encode_utf16().collect();
            unsafe {
                MessageBoxW(
                    std::ptr::null_mut(),
                    message.as_ptr(),
                    title.as_ptr(),
                    MB_ICONERROR,
                )
            };
        }
    }
    result
}
