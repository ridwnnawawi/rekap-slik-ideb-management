use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Paper {
    A4,
    Legal,
    Letter,
}

#[tauri::command]
pub async fn export_pdf(
    handle: AppHandle,
    window: WebviewWindow,
    name: String,
    paper: Paper,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe: String = name
            .chars()
            .take(110)
            .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
            .collect();
        let selection = handle
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Ekspor PDF")
            .set_file_name(format!("Rekap SLIK {}.pdf", safe.trim()))
            .add_filter("Dokumen PDF", &["pdf"])
            .blocking_save_file();
        let Some(chosen) = selection else {
            return Ok(None);
        };
        let path = chosen
            .into_path()
            .map_err(|_| "Pilih lokasi penyimpanan lokal.")?;
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
        {
            return Err("Gunakan nama file dengan akhiran .pdf.".to_string());
        }
        render(&window, &path, paper)?;
        Ok(Some(
            path.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
        ))
    })
    .await
    .map_err(|_| "Ekspor PDF terhenti. Silakan coba lagi.".to_string())?
}

#[cfg(windows)]
fn render(window: &WebviewWindow, path: &std::path::Path, paper: Paper) -> Result<(), String> {
    use std::{fs, io::Read, sync::mpsc, time::Duration};
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE,
        },
        PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, GUID, HSTRING};

    // Print to a sibling first. A failed WebView job must not truncate an existing report.
    let token = GUID::new().map_err(|_| "Gagal menyiapkan file PDF sementara.")?;
    let temp = path.with_file_name(format!(".rekap-{token:?}.pdf"));
    let destination = HSTRING::from(temp.as_os_str());
    let (send, receive) = mpsc::channel();
    let job = || -> Result<(), String> {
        window
            .with_webview(move |view| {
                let failed = send.clone();
                let start = || -> windows::core::Result<()> {
                    // WebView2 COM objects stay on the window thread. Only completion crosses threads.
                    unsafe {
                        let engine: ICoreWebView2_7 = view.controller().CoreWebView2()?.cast()?;
                        let env: ICoreWebView2Environment6 = view.environment().cast()?;
                        let settings = env.CreatePrintSettings()?;
                        let (width, height) = match paper {
                            Paper::A4 => (210.0 / 25.4, 297.0 / 25.4),
                            Paper::Legal => (8.5, 14.0),
                            Paper::Letter => (8.5, 11.0),
                        };
                        settings.SetPageWidth(width)?;
                        settings.SetPageHeight(height)?;
                        if !matches!(paper, Paper::A4) {
                            settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE)?;
                        }
                        settings.SetShouldPrintBackgrounds(true)?;
                        settings.SetShouldPrintHeaderAndFooter(false)?;
                        let done =
                            PrintToPdfCompletedHandler::create(Box::new(move |result, success| {
                                let _ = send.send(result.is_ok() && success);
                                Ok(())
                            }));
                        engine.PrintToPdf(&destination, &settings, &done)
                    }
                };
                if start().is_err() {
                    let _ = failed.send(false);
                }
            })
            .map_err(|_| "Jendela laporan tidak tersedia.")?;
        let ok = receive
            .recv_timeout(Duration::from_secs(120))
            .map_err(|_| "Pembuatan PDF melewati batas waktu. Coba kurangi jumlah fasilitas.")?;
        let mut signature = [0; 5];
        if !ok
            || fs::File::open(&temp)
                .and_then(|mut f| f.read_exact(&mut signature))
                .is_err()
            || &signature != b"%PDF-"
        {
            return Err(
                "PDF gagal dibuat. Tutup dialog cetak dan pilih folder yang bisa ditulis.".into(),
            );
        }
        fs::rename(&temp, path)
            .map_err(|_| "Tutup PDF tujuan atau gunakan nama lain, lalu coba lagi.".into())
    };
    let result = job();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(not(windows))]
fn render(_: &WebviewWindow, _: &std::path::Path, _: Paper) -> Result<(), String> {
    Err("Ekspor langsung tersedia di Windows. Gunakan Cetak untuk menyimpan PDF.".into())
}
