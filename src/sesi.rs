//! Masuk/keluar, koneksi database, pengguna, log, dan pemindahan data lokal.
use crate::{
    akun::{self, User},
    db::{self, Conn, Probe},
    requests::Entry,
    App,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize)]
pub struct Session {
    /// "lokal" atau "database"
    mode: &'static str,
    conn: String,
    user: Option<User>,
}
fn session_of(app: &App) -> Session {
    Session {
        mode: if app.db.is_some() { "database" } else { "lokal" },
        conn: app.db.as_ref().map(|d| d.conn.label()).unwrap_or_default(),
        user: app.me().ok(),
    }
}
#[tauri::command(async)]
pub fn session(app: State<App>) -> Session {
    session_of(&app)
}
#[tauri::command(async)]
pub fn login(app: State<App>, login: String, sandi: String) -> Result<Session, String> {
    let db = app.db.clone().ok_or("Mode lokal tidak memakai login.")?;
    let u = akun::login(&db, &login, &sandi)?;
    *app.user.lock().unwrap_or_else(|e| e.into_inner()) = Some(u);
    Ok(session_of(&app))
}
#[tauri::command(async)]
pub fn logout(app: State<App>) -> Session {
    app.log("keluar", "");
    *app.user.lock().unwrap_or_else(|e| e.into_inner()) = None;
    *app.store() = crate::store::Store::local(Default::default(), None, None);
    session_of(&app)
}
#[tauri::command(async)]
pub fn change_password(app: State<App>, old: String, new: String) -> Result<Session, String> {
    let db = app.db.clone().ok_or("Mode lokal tidak memakai sandi.")?;
    let me = app.me()?;
    akun::change_password(&db, &me.login, &old, &new)?;
    if let Some(u) = akun::get(&db, &me.login)? {
        *app.user.lock().unwrap_or_else(|e| e.into_inner()) = Some(u);
    }
    Ok(session_of(&app))
}

/// Isian koneksi dari halaman. `pass` None = pakai sandi yang sudah tersimpan.
#[derive(Deserialize)]
pub struct ConnForm {
    server: String,
    database: String,
    auth: String,
    user: String,
    pass: Option<String>,
}
#[derive(Serialize)]
pub struct ConnView {
    server: String,
    database: String,
    auth: String,
    user: String,
    saved_pass: bool,
}
fn may_configure(app: &App) -> Result<(), String> {
    // Sebelum masuk (koneksi bermasalah) atau admin. Mode lokal: siapa pun di komputer ini.
    match app.me() {
        Err(_) => Ok(()),
        Ok(u) if u.peran == "admin" => Ok(()),
        _ => Err("Hanya admin yang mengatur koneksi database.".into()),
    }
}
fn form(app: &App, f: ConnForm) -> Result<Conn, String> {
    let saved = db::Conn::load(&db::conn_file(&app.home)).unwrap_or_default();
    let auth = if f.auth == "win" { "win" } else { "sql" }.to_string();
    let secret = match (&f.pass, auth.as_str()) {
        (_, "win") => String::new(),
        (Some(p), _) => db::secret::hide(p)?,
        (None, _) => saved.secret,
    };
    let c = Conn { server: f.server.trim().into(), database: f.database.trim().into(), auth, user: f.user.trim().into(), secret };
    if c.server.is_empty() {
        return Err("Isi alamat server.".into());
    }
    if !c.database.is_empty() && !c.database.chars().all(|ch| ch.is_alphanumeric() || "_-".contains(ch)) {
        return Err("Nama database hanya huruf, angka, garis bawah atau tanda hubung.".into());
    }
    Ok(c)
}
#[tauri::command(async)]
pub fn conn_get(app: State<App>) -> Result<ConnView, String> {
    may_configure(&app)?;
    let c = db::Conn::load(&db::conn_file(&app.home)).unwrap_or_default();
    Ok(ConnView { saved_pass: !c.secret.is_empty(), server: c.server, database: c.database, auth: if c.auth.is_empty() { "sql".into() } else { c.auth }, user: if c.user.is_empty() { "sa".into() } else { c.user } })
}
#[tauri::command(async)]
pub fn conn_test(app: State<App>, conn: ConnForm) -> Result<Probe, String> {
    may_configure(&app)?;
    let c = form(&app, conn)?;
    Ok(db::probe(&c))
}
/// Membuat database/tabel bila belum ada, admin pertama, lalu menyimpan koneksi dan memulai ulang.
#[tauri::command(async)]
pub fn conn_prepare(handle: AppHandle, app: State<App>, conn: ConnForm, admin: Option<(String, String, String)>) -> Result<(), String> {
    may_configure(&app)?;
    let c = form(&app, conn)?;
    if c.database.is_empty() {
        return Err("Isi nama database.".into());
    }
    let p = db::probe(&c);
    if !p.ok {
        return Err(p.message);
    }
    let admin = match admin {
        Some((l, n, s)) if p.users <= 0 => {
            akun::check_new(&s)?;
            if l.trim().is_empty() || n.trim().is_empty() {
                return Err("Isi nama pengguna dan nama lengkap admin pertama.".into());
            }
            Some((l.trim().to_lowercase(), n.trim().to_string(), s))
        }
        _ if p.users <= 0 => return Err("Isi akun admin pertama.".into()),
        _ => None,
    };
    db::prepare(&c, admin)?;
    c.save(&db::conn_file(&app.home))?;
    handle.restart();
}
#[tauri::command(async)]
pub fn conn_save(handle: AppHandle, app: State<App>, conn: ConnForm) -> Result<(), String> {
    may_configure(&app)?;
    let c = form(&app, conn)?;
    let p = db::probe(&c);
    if !p.ok || !p.ready {
        return Err(if p.ok { "Database belum disiapkan. Klik Siapkan database.".into() } else { p.message });
    }
    if p.users <= 0 {
        return Err("Belum ada pengguna di database ini. Klik Siapkan database untuk membuat admin pertama.".into());
    }
    app.log("ubah-koneksi", &c.label());
    c.save(&db::conn_file(&app.home))?;
    handle.restart();
}
#[tauri::command(async)]
pub fn conn_local(handle: AppHandle, app: State<App>) -> Result<(), String> {
    may_configure(&app)?;
    app.log("mode-lokal", "Komputer ini kembali ke mode lokal");
    let _ = std::fs::remove_file(db::conn_file(&app.home));
    handle.restart();
}

#[tauri::command(async)]
pub fn users_list(app: State<App>) -> Result<Vec<User>, String> {
    let me = app.me()?;
    let db = app.db.clone().ok_or("Pengguna hanya ada di mode database.")?;
    let all = akun::list(&db)?;
    // Selain admin hanya perlu daftar SPV (untuk pilihan) — tanpa data lain.
    if me.peran == "admin" {
        Ok(all)
    } else {
        Ok(all.into_iter().filter(|u| u.peran == "spv" && u.aktif).map(|u| User { login: u.login, nama: u.nama, peran: u.peran, aktif: true, ..Default::default() }).collect())
    }
}
#[tauri::command(async)]
pub fn user_save(app: State<App>, user: User, sandi: Option<String>, baru: bool) -> Result<Vec<User>, String> {
    let me = app.admin()?;
    let db = app.db.clone().ok_or("Pengguna hanya ada di mode database.")?;
    akun::save(&db, &me, user, sandi, baru)?;
    akun::list(&db)
}
#[tauri::command(async)]
pub fn user_unlock(app: State<App>, login: String) -> Result<Vec<User>, String> {
    let me = app.admin()?;
    let db = app.db.clone().ok_or("Pengguna hanya ada di mode database.")?;
    akun::unlock(&db, &me, &login)?;
    akun::list(&db)
}
#[tauri::command(async)]
pub fn read_log(app: State<App>, q: String) -> Result<Vec<akun::LogRow>, String> {
    app.admin()?;
    let db = app.db.clone().ok_or("Log aktivitas hanya ada di mode database.")?;
    akun::read_log(&db, q, 1000)
}
/// Catatan dari halaman: cetak, ekspor PDF.
#[tauri::command(async)]
pub fn catat(app: State<App>, aksi: String, rincian: String) -> Result<(), String> {
    app.me()?;
    let aksi: String = aksi.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(40).collect();
    app.log(&aksi, &rincian);
    Ok(())
}

#[derive(Serialize)]
pub struct Moved {
    reports: usize,
    requests: usize,
}
/// Admin memindahkan hasil dan register yang tersimpan di komputer ini ke database.
#[tauri::command(async)]
pub fn migrate_local(app: State<App>) -> Result<Moved, String> {
    let me = app.admin()?;
    if app.db.is_none() {
        return Err("Atur database kantor dulu.".into());
    }
    let local = crate::store::Store::open(app.home.join("library.json"));
    let rows: Vec<Entry> = std::fs::read(app.home.join("pengajuan.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| serde_json::from_value(v["rows"].clone()).ok())
        .unwrap_or_default();
    app.reload()?;
    let mut s = app.store();
    let before = s.lib.reports.len();
    for r in local.lib.reports.into_iter().filter(|r| !r.sample) {
        if !s.lib.reports.iter().any(|x| x.id == r.id) {
            s.lib.reports.push(r);
        }
    }
    let reports = s.lib.reports.len() - before;
    s.save()?;
    let all = s.lib.reports.clone();
    drop(s);
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let count = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let c2 = count.clone();
    let data = reg.update(&all, &me.login, move |d| {
        let key = |e: &Entry| (e.identity.clone(), if e.arrived.is_empty() { e.submitted.clone() } else { e.arrived.clone() });
        let have: std::collections::HashSet<_> = d.rows.iter().map(key).collect();
        let ids: std::collections::HashSet<_> = d.rows.iter().map(|e| e.id.clone()).collect();
        let new: Vec<Entry> = rows.into_iter().filter(|e| !ids.contains(&e.id) && !have.contains(&key(e))).collect();
        c2.store(new.len(), std::sync::atomic::Ordering::SeqCst);
        Ok(new)
    });
    drop(reg);
    data?;
    let added = count.load(std::sync::atomic::Ordering::SeqCst);
    app.log("pindah-data", &format!("{reports} hasil SLIK dan register dari {}", akun::pc()));
    Ok(Moved { reports, requests: added })
}

/// Mengunduh file asli hasil iDeb (yang diunggah petugas).
#[tauri::command(async)]
pub fn download_original(handle: AppHandle, window: WebviewWindow, app: State<App>, id: String) -> Result<Option<String>, String> {
    app.me()?;
    let db = app.db.clone().ok_or("File asli hanya tersimpan di mode database.")?;
    if !app.store().lib.reports.iter().any(|r| r.id == id) {
        return Err("Hasil ini bukan milik Anda.".into());
    }
    let i2 = id.clone();
    let (name, bytes) = db
        .call(move |w| Ok(w.rows("SELECT nama_file, isi FROM dbo.slik_berkas WHERE laporan = @P1", &[&i2])?.first().map(|r| (db::text(r, 0), db::bytes(r, 1)))))?
        .ok_or("File asli belum diunggah petugas.")?;
    let ext = std::path::Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("pdf").to_string();
    let Some(to) = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Simpan file asli iDeb")
        .set_file_name(&name)
        .add_filter("File iDeb", &[ext.as_str()])
        .blocking_save_file()
        .and_then(|p| p.into_path().ok())
    else {
        return Ok(None);
    };
    std::fs::write(&to, bytes).map_err(|e| format!("File belum tersimpan: {e}"))?;
    app.log("unduh-asli", &name);
    Ok(Some(to.file_name().unwrap_or_default().to_string_lossy().into()))
}
