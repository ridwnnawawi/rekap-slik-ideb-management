//! Update aplikasi dari GitHub Releases (tauri-plugin-updater).
//! Paket installer NSIS ditandatangani dengan kunci update (minisign); kunci publik ada di tauri.conf.json
//! (plugins.updater.pubkey), jadi paket yang isinya atau tanda tangannya diubah selalu ditolak sebelum dipasang.
//! Update hanya mengganti program di PC ini; tidak menyentuh database kantor atau data di folder aplikasi.
use serde::Serialize;
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// Update yang terakhir ditemukan `update_check`, dipakai `update_install`.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Info {
    current: String,
    available: bool,
    version: String,
    notes: String,
    date: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "tahap", rename_all = "lowercase")]
pub enum Progress {
    Mulai { total: Option<u64> },
    Unduh { got: u64, total: Option<u64> },
    Terverifikasi,
    Pasang,
}

/// Build debug saja: REKAP_TEST_UPDATE_URL mengganti alamat latest.json (server uji lokal). Build rilis selalu memakai
/// alamat di tauri.conf.json.
fn test_endpoint() -> Option<String> {
    if cfg!(debug_assertions) { std::env::var("REKAP_TEST_UPDATE_URL").ok().filter(|u| !u.is_empty()) } else { None }
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let mut b = app.updater_builder().timeout(Duration::from_secs(30));
    if let Some(u) = test_endpoint() {
        let url = u.parse().map_err(|_| "Alamat update uji tidak valid.".to_string())?;
        b = b.endpoints(vec![url]).map_err(message)?;
    }
    b.build().map_err(message)
}

/// Pesan untuk pengguna (bahasa Indonesia, tanpa detail teknis yang membingungkan).
pub fn message(e: Error) -> String {
    match &e {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => {
            "Tanda tangan paket update tidak cocok, jadi update dibatalkan dan tidak dipasang. Coba lagi nanti atau unduh installer dari halaman rilis resmi.".into()
        }
        Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "Paket update tidak sesuai dengan versi yang diumumkan (tanda tangan versi tidak cocok), jadi update dibatalkan dan tidak dipasang.".into()
        }
        Error::ReleaseNotFound | Error::Reqwest(_) | Error::Network(_) => {
            "Info update tidak bisa diambil. Periksa koneksi internet komputer ini, lalu coba lagi.".into()
        }
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => "Rilis terbaru belum menyediakan paket untuk Windows 64-bit.".into(),
        Error::InvalidUpdaterFormat => "Paket update bukan installer yang dikenali, jadi tidak dipasang.".into(),
        _ => format!("Update gagal: {e}"),
    }
}

#[tauri::command]
pub async fn update_check(app: AppHandle, pending: State<'_, Pending>) -> Result<Info, String> {
    let current = app.package_info().version.to_string();
    let found = updater(&app)?.check().await.map_err(message)?;
    let info = match &found {
        Some(u) => Info {
            current,
            available: true,
            version: u.version.clone(),
            notes: u.body.clone().unwrap_or_default().chars().take(4000).collect(),
            date: u.raw_json.get("pub_date").and_then(|d| d.as_str()).unwrap_or_default().to_string(),
        },
        None => Info { current, available: false, version: String::new(), notes: String::new(), date: String::new() },
    };
    *pending.0.lock().unwrap_or_else(|e| e.into_inner()) = found;
    Ok(info)
}

/// Mengunduh, memeriksa tanda tangan, lalu memasang (installer berjalan pasif dan membuka aplikasi lagi).
#[tauri::command]
pub async fn update_install(app: AppHandle, pending: State<'_, Pending>, progress: Channel<Progress>) -> Result<(), String> {
    let update = pending.0.lock().unwrap_or_else(|e| e.into_inner()).clone().ok_or_else(|| "Klik Cek update dulu.".to_string())?;
    let (mut got, mut started, mut shown) = (0u64, false, 0u64);
    let bytes = update
        .download(
            |n, total| {
                if !started {
                    started = true;
                    let _ = progress.send(Progress::Mulai { total });
                }
                got += n as u64;
                // cukup kirim tiap ~1% (atau tiap 256 KB bila ukuran tidak diketahui)
                let step = total.map_or(262_144, |t| (t / 100).max(65_536));
                if got - shown >= step || total == Some(got) {
                    shown = got;
                    let _ = progress.send(Progress::Unduh { got, total });
                }
            },
            || {},
        )
        .await
        .map_err(message)?;
    let _ = progress.send(Progress::Terverifikasi);
    // Uji (build debug): berhenti setelah unduh + periksa tanda tangan, tidak memasang di PC uji.
    if cfg!(debug_assertions) && std::env::var("REKAP_TEST_UPDATE_NO_INSTALL").as_deref() == Ok("1") {
        return Ok(());
    }
    let _ = progress.send(Progress::Pasang);
    update.install(bytes).map_err(message)?;
    // Windows: install() sudah menutup aplikasi dan installer membukanya lagi. Cadangan untuk keadaan lain:
    app.restart();
}
