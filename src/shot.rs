//! `--screenshot <file.png>`: saves what the window shows, then quits.
use std::path::PathBuf;
use tauri::{AppHandle, WebviewWindow};

#[cfg(windows)]
pub fn take(app: AppHandle, window: WebviewWindow, to: PathBuf) {
    use webview2_com::{CapturePreviewCompletedHandler, Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG};
    use windows::{core::HSTRING, Win32::System::Com::{STGM_CREATE, STGM_READWRITE, STGC_DEFAULT}, Win32::UI::Shell::SHCreateStreamOnFileEx};
    let fail = app.clone();
    let sent = window.with_webview(move |view| {
        let done = app.clone();
        let result = (|| -> windows::core::Result<()> {
            unsafe {
                let stream = SHCreateStreamOnFileEx(&HSTRING::from(to.as_os_str()), (STGM_CREATE | STGM_READWRITE).0, 0x80, true, None)?;
                let kept = stream.clone();
                let handler = CapturePreviewCompletedHandler::create(Box::new(move |r| {
                    let ok = r.is_ok() && kept.Commit(STGC_DEFAULT).is_ok();
                    done.exit(if ok { 0 } else { 1 });
                    Ok(())
                }));
                view.controller().CoreWebView2()?.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)
            }
        })();
        if let Err(e) = result { eprintln!("screenshot: {e}"); app.exit(1); }
    });
    if sent.is_err() { fail.exit(1); }
}

#[cfg(not(windows))]
pub fn take(app: AppHandle, _: WebviewWindow, _: PathBuf) {
    eprintln!("--screenshot is only available on Windows");
    app.exit(1);
}
