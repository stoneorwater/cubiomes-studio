use anyhow::{Context, Result};
use std::{
    path::PathBuf,
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

pub struct Window {
    browser: Child,
    profile: PathBuf,
}

impl Window {
    pub fn launch(url: &str) -> Result<Self> {
        let edge = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(|base| PathBuf::from(base).join("Microsoft/Edge/Application/msedge.exe"))
            .find(|path| path.is_file())
            .context(
                "Microsoft Edge is required for the app window. Use --headless for CLI access.",
            )?;
        // A distinct user-data-dir prevents Edge handing the window to a personal browser.
        let profile =
            std::env::temp_dir().join(format!("CubiomesStudio-edge-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&profile)?;
        let mut dir_arg = std::ffi::OsString::from("--user-data-dir=");
        dir_arg.push(&profile);
        let child = Command::new(edge)
            .arg(dir_arg)
            .args([
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-mode",
                "--disable-sync",
            ])
            .arg(format!("--app={url}"))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        match child {
            Ok(browser) => Ok(Self { browser, profile }),
            Err(err) => {
                let _ = std::fs::remove_dir(&profile);
                Err(err.into())
            }
        }
    }

    pub async fn closed(&mut self) -> Result<()> {
        let deadline = Instant::now() + Duration::from_secs(30);
        let mut appeared = false;
        loop {
            if let Some(status) = self.browser.try_wait()? {
                anyhow::ensure!(status.success(), "Edge exited with {status}");
                return Ok(());
            }
            if has_window(self.browser.id()) {
                appeared = true;
            } else if appeared {
                return Ok(());
            } else {
                anyhow::ensure!(
                    Instant::now() < deadline,
                    "Edge did not open an application window"
                );
            }
            tokio::time::sleep(Duration::from_millis(80)).await;
        }
    }
}

#[cfg(windows)]
fn has_window(pid: u32) -> bool {
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM},
        UI::WindowsAndMessaging::{
            EnumWindows, GetClassNameW, GetWindowThreadProcessId, IsWindowVisible,
        },
    };
    struct Search {
        pid: u32,
        found: bool,
    }
    unsafe extern "system" fn visit(hwnd: HWND, param: LPARAM) -> i32 {
        let search = &mut *(param as *mut Search);
        let mut owner = 0;
        GetWindowThreadProcessId(hwnd, &mut owner);
        if owner == search.pid && IsWindowVisible(hwnd) != 0 {
            let mut class = [0; 64];
            let len = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
            if class[..len as usize]
                .iter()
                .copied()
                .eq("Chrome_WidgetWin_1".encode_utf16())
            {
                search.found = true;
                return 0;
            }
        }
        1
    }
    let mut search = Search { pid, found: false };
    unsafe { EnumWindows(Some(visit), &mut search as *mut _ as LPARAM) };
    search.found
}

#[cfg(not(windows))]
fn has_window(_: u32) -> bool {
    false
}

impl Drop for Window {
    fn drop(&mut self) {
        // The browser normally exits on its own. Only this launch's private process
        // may be stopped if background mode or a startup failure keeps it alive.
        for _ in 0..10 {
            if !matches!(self.browser.try_wait(), Ok(None)) {
                break;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        if matches!(self.browser.try_wait(), Ok(None)) {
            let _ = self.browser.kill();
        }
        let _ = self.browser.wait();
        for _ in 0..10 {
            if std::fs::remove_dir_all(&self.profile).is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    }
}
