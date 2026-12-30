//! Lampiran KTP per pengajuan (data pribadi, UU PDP).
//! Jenis file diperiksa dari isinya (JPG, PNG, PDF), maksimal 5 MB. File dititipkan di memori sampai pengajuan disimpan,
//! lalu disimpan di database (dbo.slik_ktp lewat api.ktp_simpan) atau di folder `ktp/` data aplikasi (mode lokal).
//! Tidak pernah ditulis ke folder sementara atau Unduhan kecuali pengguna memilih Simpan salinan.
use crate::{db, requests::Data, App};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, State, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;

pub const MAX: usize = 5 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Ktp {
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub sha256: String,
}
/// File KTP yang siap disimpan bersama pengajuan `id`.
pub struct Blob {
    pub id: String,
    pub meta: Ktp,
    pub bytes: Vec<u8>,
}
/// Titipan sementara di memori: milik login yang mengunggah, kedaluwarsa 2 jam.
pub struct Staged {
    meta: Ktp,
    bytes: Vec<u8>,
    owner: String,
    at: Instant,
}
#[derive(Serialize)]
pub struct StagedView {
    token: String,
    #[serde(flatten)]
    meta: Ktp,
}

/// Jenis file menurut tanda awal isinya, bukan nama file.
pub fn kind(b: &[u8]) -> Option<(&'static str, &'static str)> {
    if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("image/jpeg", "jpg"))
    } else if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("image/png", "png"))
    } else if b.starts_with(b"%PDF-") {
        Some(("application/pdf", "pdf"))
    } else {
        None
    }
}
pub fn ext_of(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "application/pdf" => "pdf",
        _ => "jpg",
    }
}
/// Nama file aman: tanpa folder, tanpa karakter khusus, maksimal 80 huruf, akhiran sesuai isi file.
pub fn clean_name(name: &str, ext: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = match base.rsplit_once('.') {
        Some((s, e)) if ["jpg", "jpeg", "png", "pdf"].contains(&e.to_ascii_lowercase().as_str()) => s,
        _ => base,
    };
    let stem: String = stem
        .chars()
        .map(|c| if c.is_alphanumeric() || " -_()".contains(c) { c } else { '_' })
        .take(80)
        .collect();
    let stem = stem.trim().trim_matches('_');
    format!("{}.{ext}", if stem.is_empty() { "KTP" } else { stem })
}
/// Pemeriksaan di sisi aplikasi (bukan hanya di halaman): jenis, ukuran, sidik SHA-256.
pub fn check(bytes: &[u8], name: &str) -> Result<Ktp, String> {
    if bytes.is_empty() {
        return Err("File KTP kosong.".into());
    }
    if bytes.len() > MAX {
        return Err(format!("File KTP {:.1} MB. Maksimal 5 MB: perkecil foto atau pindai ulang.", bytes.len() as f64 / 1048576.0));
    }
    let (mime, ext) = kind(bytes).ok_or("File KTP harus foto JPG/PNG atau PDF.")?;
    Ok(Ktp {
        name: clean_name(name, ext),
        mime: mime.into(),
        size: bytes.len() as u64,
        sha256: Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect(),
    })
}
fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() && s.is_char_boundary(i + 3) {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

impl App {
    fn stage(&self, meta: Ktp, bytes: Vec<u8>) -> Result<StagedView, String> {
        let u = self.me()?;
        if !u.is(&["marketing", "admin", "petugas"]) {
            return Err("Hanya marketing dan petugas SLIK yang melampirkan KTP.".into());
        }
        let mut m = self.ktp.lock().unwrap_or_else(|e| e.into_inner());
        m.retain(|_, s| s.at.elapsed() < Duration::from_secs(7200));
        while m.len() >= 20 {
            let oldest = m.iter().min_by_key(|(_, s)| s.at).map(|(k, _)| k.clone()).unwrap();
            m.remove(&oldest);
        }
        let token = crate::requests::random_id();
        m.insert(token.clone(), Staged { meta: meta.clone(), bytes, owner: u.login, at: Instant::now() });
        Ok(StagedView { token, meta })
    }
    /// File titipan milik pengguna yang sedang masuk (disalin; titipan dihapus setelah pengajuan tersimpan).
    pub fn staged(&self, token: &str, id: &str) -> Result<Blob, String> {
        let u = self.me()?;
        let m = self.ktp.lock().unwrap_or_else(|e| e.into_inner());
        let s = m.get(token).filter(|s| s.owner == u.login).ok_or("Lampiran KTP sudah kedaluwarsa. Lampirkan ulang.")?;
        Ok(Blob { id: id.to_string(), meta: s.meta.clone(), bytes: s.bytes.clone() })
    }
    pub fn unstage(&self, tokens: &[String]) {
        let mut m = self.ktp.lock().unwrap_or_else(|e| e.into_inner());
        for t in tokens {
            m.remove(t);
        }
    }
    pub fn clear_staged(&self) {
        self.ktp.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
}

/// Halaman mengirim isi file mentah (Uint8Array) dengan nama di header x-name.
#[tauri::command(async)]
pub fn ktp_stage(app: State<App>, request: Request<'_>) -> Result<StagedView, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("Kirim isi file KTP.".into()) };
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map(decode).unwrap_or_default();
    let meta = check(bytes, &name)?;
    app.stage(meta, bytes.clone())
}
/// File yang diseret ke baris nasabah.
#[tauri::command(async)]
pub fn ktp_stage_path(app: State<App>, path: PathBuf) -> Result<StagedView, String> {
    app.me()?;
    let m = std::fs::metadata(&path).map_err(|_| "File KTP tidak ditemukan.")?;
    if m.is_dir() {
        return Err("Ini folder. Pilih file KTP.".into());
    }
    if m.len() as usize > MAX {
        return Err(format!("File KTP {:.1} MB. Maksimal 5 MB: perkecil foto atau pindai ulang.", m.len() as f64 / 1048576.0));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("File KTP tidak bisa dibuka: {e}"))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let meta = check(&bytes, &name)?;
    app.stage(meta, bytes)
}
/// Isi titipan untuk gambar kecil di formulir.
#[tauri::command(async)]
pub fn ktp_peek(app: State<App>, token: String) -> Result<Response, String> {
    Ok(Response::new(app.staged(&token, "")?.bytes))
}
#[tauri::command(async)]
pub fn ktp_unstage(app: State<App>, token: String) {
    app.unstage(&[token]);
}

/// Lokasi file KTP mode lokal: <data>/ktp/<id pengajuan>.<jpg|png|pdf>.
pub fn local_file(dir: &Path, id: &str, mime: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("ID pengajuan tidak valid untuk KTP.".into());
    }
    Ok(dir.join(format!("{id}.{}", ext_of(mime))))
}
pub fn write_local(dir: &Path, b: &Blob) -> Result<(), String> {
    let to = local_file(dir, &b.id, &b.meta.mime)?;
    std::fs::create_dir_all(dir).map_err(|_| "Folder KTP tidak bisa dibuat.")?;
    for e in ["jpg", "png", "pdf"] {
        let old = dir.join(format!("{}.{e}", b.id));
        if old != to {
            let _ = std::fs::remove_file(old);
        }
    }
    let tmp = to.with_extension("tmp");
    std::fs::write(&tmp, &b.bytes)
        .and_then(|_| std::fs::rename(&tmp, &to))
        .map_err(|_| "KTP belum tersimpan. Periksa izin folder dan ruang disk.".to_string())
}

/// Isi KTP + data pemiliknya. Mode database: server memeriksa hak lihat (dbo.slik_terlihat) dan mencatat lihat-ktp.
fn fetch(app: &App, id: &str) -> Result<(Ktp, Vec<u8>), String> {
    app.me()?;
    if let Some(d) = &app.db {
        let i2 = id.to_string();
        let row = d.call(move |w| {
            Ok(w.api("ktp_ambil", &[&i2])?.first().map(|r| (db::text(r, 0), db::text(r, 1), db::bytes(r, 2), db::text(r, 4))))
        })?;
        let (name, mime, bytes, sha256) = row.ok_or("KTP belum dilampirkan.")?;
        return Ok((Ktp { name, mime, size: bytes.len() as u64, sha256 }, bytes));
    }
    let (meta, dir) = crate::requests::local_ktp(app, id)?;
    let bytes = std::fs::read(local_file(&dir, id, &meta.mime)?).map_err(|_| "File KTP tidak ditemukan di komputer ini.")?;
    Ok((meta, bytes))
}
#[tauri::command(async)]
pub fn ktp_get(app: State<App>, id: String) -> Result<Response, String> {
    Ok(Response::new(fetch(&app, &id)?.1))
}
/// Simpan salinan KTP ke lokasi yang dipilih pengguna sendiri.
#[tauri::command(async)]
pub fn ktp_save(handle: AppHandle, window: WebviewWindow, app: State<App>, id: String) -> Result<Option<String>, String> {
    let (meta, bytes) = fetch(&app, &id)?;
    let ext = ext_of(&meta.mime);
    let Some(to) = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Simpan salinan KTP")
        .set_file_name(&meta.name)
        .add_filter("KTP", &[ext])
        .blocking_save_file()
        .and_then(|p| p.into_path().ok())
    else {
        return Ok(None);
    };
    std::fs::write(&to, bytes).map_err(|e| format!("File belum tersimpan: {e}"))?;
    app.log("simpan-ktp", &format!("{id} · {}", meta.name));
    Ok(Some(to.file_name().unwrap_or_default().to_string_lossy().into()))
}
/// Petugas/admin melampirkan atau mengganti KTP pengajuan yang sudah ada.
#[tauri::command(async)]
pub fn attach_ktp(app: State<App>, id: String, token: String) -> Result<Data, String> {
    let user = app.staff()?;
    let blob = app.staged(&token, &id)?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let store = app.store();
    let i2 = id;
    let data = reg.update_ktp(&store.lib.reports, &user.login, vec![blob], move |d| {
        Ok(vec![d.rows.iter().find(|x| x.id == i2).cloned().ok_or("Pengajuan tidak ditemukan.")?])
    })?;
    drop(store);
    drop(reg);
    app.unstage(&[token]);
    // Mode database: unggah-ktp dicatat server (api.ktp_simpan).
    Ok(data)
}

pub type Stage = std::sync::Mutex<HashMap<String, Staged>>;

#[cfg(test)]
mod tests {
    use super::*;
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
    #[test]
    fn magic_bytes_not_extension() {
        assert_eq!(kind(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0]).unwrap().0, "image/jpeg");
        assert_eq!(kind(PNG).unwrap().0, "image/png");
        assert_eq!(kind(b"%PDF-1.7\n").unwrap().0, "application/pdf");
        assert!(kind(b"GIF89a....").is_none() && kind(b"PK\x03\x04").is_none() && kind(b"").is_none());
        // nama .jpg tetapi isinya PNG: akhiran mengikuti isi
        let k = check(PNG, "C:\\Users\\x\\foto ktp.JPG").unwrap();
        assert_eq!((k.name.as_str(), k.mime.as_str(), k.size), ("foto ktp.png", "image/png", PNG.len() as u64));
        assert_eq!(k.sha256.len(), 64);
        assert!(check(b"MZ\x90\0 program", "ktp.jpg").is_err(), "exe berganti nama ditolak");
        assert!(check(b"", "ktp.png").is_err());
    }
    #[test]
    fn size_limit() {
        let mut big = PNG.to_vec();
        big.resize(MAX, 0);
        assert!(check(&big, "ktp.png").is_ok(), "tepat 5 MB boleh");
        big.push(0);
        assert!(check(&big, "ktp.png").unwrap_err().contains("Maksimal 5 MB"));
    }
    #[test]
    fn names_are_sanitized() {
        assert_eq!(clean_name("../../etc/<x>:\"ktp\".pdf", "pdf"), "x___ktp.pdf");
        assert_eq!(clean_name("", "jpg"), "KTP.jpg");
        assert_eq!(clean_name("scan.exe", "pdf"), "scan_exe.pdf");
        assert!(clean_name(&"a".repeat(300), "png").len() <= 84);
        assert_eq!(decode("KTP%20Budi%20%28depan%29.jpg"), "KTP Budi (depan).jpg");
        assert!(local_file(Path::new("x"), "../a", "image/png").is_err());
        assert_eq!(local_file(Path::new("x"), "P-0A1B", "application/pdf").unwrap(), Path::new("x").join("P-0A1B.pdf"));
    }
}
