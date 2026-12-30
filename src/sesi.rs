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
    // Login SQL berhak penuh (sa/sysadmin/db_owner) tidak boleh dipakai harian di PC pemakai.
    let (strong, _) = health(&db)?;
    if strong && !test_admin_conn() {
        return Err(STRONG.into());
    }
    let u = akun::login(&db, &login, &sandi)?;
    *app.user.lock().unwrap_or_else(|e| e.into_inner()) = Some(u);
    Ok(session_of(&app))
}
#[tauri::command(async)]
pub fn logout(app: State<App>) -> Session {
    if let Some(db) = &app.db {
        akun::logout(db);
    }
    *app.user.lock().unwrap_or_else(|e| e.into_inner()) = None;
    app.clear_staged();
    *app.store() = crate::store::Store::local(Default::default(), None, None);
    session_of(&app)
}
#[tauri::command(async)]
pub fn change_password(app: State<App>, old: String, new: String) -> Result<Session, String> {
    let db = app.db.clone().ok_or("Mode lokal tidak memakai sandi.")?;
    let me = app.me()?;
    akun::change_password(&db, &me.login, &old, &new)?;
    if let Some(u) = akun::me(&db)? {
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
    #[serde(default)]
    plain: bool,
}
#[derive(Serialize)]
pub struct ConnView {
    server: String,
    database: String,
    auth: String,
    user: String,
    saved_pass: bool,
    plain: bool,
}
const STRONG: &str = "Komputer ini masih memakai login admin SQL (mis. sa) yang berhak penuh. Admin: buka Pengaturan koneksi lalu klik Siapkan komputer ini, supaya aplikasi memakai login khusus yang hanya bisa menjalankan fungsi aplikasi.";
/// Hanya build debug untuk uji otomatis: SQL uji lokal hanya membuka port DAC (khusus sysadmin, 1 koneksi),
/// jadi login khusus aplikasi tidak bisa tersambung di sana. Build rilis tidak pernah memakai jalan pintas ini.
fn test_admin_conn() -> bool {
    cfg!(debug_assertions) && std::env::var("REKAP_TEST_ADMIN_CONN").as_deref() == Ok("1")
}
/// (login berhak penuh?, database siap dipakai?) memakai koneksi aplikasi yang sudah ada.
fn health(db: &db::Db) -> Result<(bool, bool), String> {
    db.call(|w| {
        let r = w.rows("SELECT CAST(ISNULL(IS_SRVROLEMEMBER('sysadmin'), 0) | ISNULL(IS_MEMBER('db_owner'), 0) AS int), CASE WHEN OBJECT_ID('api.status') IS NULL THEN 0 ELSE 1 END", &[])?;
        let (strong, api) = r.first().map(|r| (db::int(r, 0) == 1, db::int(r, 1) == 1)).unwrap_or((false, false));
        if !api {
            return Ok((strong, false));
        }
        let s = w.call_api("status", &[])?;
        let ready = s.first().is_some_and(|r| db::text(r, 0).parse::<i64>().unwrap_or(0) >= db::SKEMA && db::int(r, 1) > 0);
        Ok((strong, ready))
    })
}
/// Koneksi tersimpan bisa dipakai sehari-hari: terhubung, skema terbaru, sudah ada pengguna, dan bukan login berhak penuh.
fn usable(app: &App) -> bool {
    let Some(db) = &app.db else { return false };
    matches!(health(db), Ok((strong, true)) if !strong || test_admin_conn())
}
/// Admin yang sudah masuk, mode lokal, atau (sebelum masuk) hanya bila koneksi tersimpan belum bisa dipakai.
fn may_configure(app: &App) -> Result<bool, String> {
    match app.me() {
        Ok(u) if u.peran == "admin" => Ok(true),
        Ok(_) => Err("Hanya admin yang mengatur koneksi database.".into()),
        Err(_) if !usable(app) => Ok(false),
        Err(_) => Err("Koneksi database sudah berfungsi. Masuk sebagai admin untuk mengubahnya.".into()),
    }
}
fn form(app: &App, f: ConnForm, admin: bool) -> Result<Conn, String> {
    let saved = db::Conn::load(&db::conn_file(&app.home)).unwrap_or_default();
    let auth = if f.auth == "win" { "win" } else { "sql" }.to_string();
    let (server, database, user) = (f.server.trim().to_string(), f.database.trim().to_string(), f.user.trim().to_string());
    // Sandi tersimpan hanya dipakai ulang oleh admin yang sudah masuk, dan hanya untuk server + login yang sama
    // (mencegah sandi dikirim ke server palsu).
    let same = admin && saved.server.eq_ignore_ascii_case(&server) && saved.user == user && saved.auth == auth;
    let secret = match (&f.pass, auth.as_str()) {
        (_, "win") => String::new(),
        (Some(p), _) => db::secret::hide(p)?,
        (None, _) if same => saved.secret,
        (None, _) => return Err("Ketik sandi SQL.".into()),
    };
    let c = Conn { server, database, auth, user, secret, plain: f.plain };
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
    let admin = may_configure(&app)?;
    let c = db::Conn::load(&db::conn_file(&app.home)).unwrap_or_default();
    Ok(ConnView { saved_pass: admin && !c.secret.is_empty(), server: c.server, database: c.database, auth: if c.auth.is_empty() { "sql".into() } else { c.auth }, user: if admin { c.user } else { String::new() }, plain: c.plain })
}
#[tauri::command(async)]
pub fn conn_test(app: State<App>, conn: ConnForm) -> Result<Probe, String> {
    let admin = may_configure(&app)?;
    let c = form(&app, conn, admin)?;
    Ok(db::probe(&c))
}
/// Login khusus aplikasi untuk komputer ini: slik_<nama PC>.
fn app_login() -> String {
    let pc: String = akun::pc().chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' }).take(40).collect();
    format!("slik_{}", if pc.is_empty() { "pc".into() } else { pc })
}
/// Sandi acak 32 karakter (huruf besar, kecil, angka, simbol) untuk login aplikasi. Tidak pernah ditampilkan.
fn random_pass() -> Result<String, String> {
    const SET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%*+-=?@_";
    let mut b = [0u8; 32];
    getrandom::getrandom(&mut b).map_err(|_| "Gagal membuat sandi acak.")?;
    let body: String = b.iter().map(|x| SET[*x as usize % SET.len()] as char).collect();
    Ok(format!("Aa9!{body}"))
}
/// Dengan login admin SQL: membuat/memperbarui database, tabel, prosedur, admin pertama, dan login khusus komputer ini.
/// Yang disimpan di komputer ini hanya login khusus tersebut (terenkripsi DPAPI akun Windows); login admin SQL tidak disimpan.
#[tauri::command(async)]
pub fn conn_prepare(handle: AppHandle, app: State<App>, conn: ConnForm, admin: Option<(String, String, String)>) -> Result<(), String> {
    let me = may_configure(&app)?;
    let c = form(&app, conn, me)?;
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
    let (login, pass) = (app_login(), random_pass()?);
    db::prepare(&c, admin, Some((login.clone(), pass.clone())))?;
    let daily = if test_admin_conn() { c.clone() } else { Conn { auth: "sql".into(), user: login, secret: db::secret::hide(&pass)?, ..c.clone() } };
    let check = db::probe(&daily);
    if !check.ok || !check.ready || (check.kuat && !test_admin_conn()) {
        return Err(format!("Login khusus aplikasi belum bisa dipakai: {}", check.message));
    }
    app.log("ubah-koneksi", &format!("{} · login {}", daily.label(), daily.user));
    daily.save(&db::conn_file(&app.home))?;
    handle.restart();
}
#[tauri::command(async)]
pub fn conn_save(handle: AppHandle, app: State<App>, conn: ConnForm) -> Result<(), String> {
    let me = may_configure(&app)?;
    let c = form(&app, conn, me)?;
    let p = db::probe(&c);
    if !p.ok || !p.ready {
        return Err(if p.ok { "Database belum disiapkan. Klik Siapkan komputer ini.".into() } else { p.message });
    }
    if p.kuat {
        return Err("Login ini berhak penuh (sysadmin/db_owner) dan tidak disimpan. Klik Siapkan komputer ini: aplikasi membuat login khusus untuk komputer ini.".into());
    }
    if p.users <= 0 {
        return Err("Belum ada pengguna di database ini. Klik Siapkan komputer ini untuk membuat admin pertama.".into());
    }
    app.log("ubah-koneksi", &c.label());
    c.save(&db::conn_file(&app.home))?;
    handle.restart();
}
#[tauri::command(async)]
pub fn conn_local(handle: AppHandle, app: State<App>) -> Result<(), String> {
    if !may_configure(&app)? {
        return Err("Masuk sebagai admin untuk kembali ke mode lokal.".into());
    }
    app.log("mode-lokal", "Komputer ini kembali ke mode lokal");
    let _ = std::fs::remove_file(db::conn_file(&app.home));
    handle.restart();
}

#[tauri::command(async)]
pub fn users_list(app: State<App>) -> Result<Vec<User>, String> {
    let me = app.me()?;
    let _ = me;
    let db = app.db.clone().ok_or("Pengguna hanya ada di mode database.")?;
    // Selain admin, server hanya mengirim daftar SPV aktif (untuk pilihan) tanpa data lain.
    akun::list(&db)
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
    // File KTP lokal ikut dipindahkan ke dbo.slik_ktp; baris tanpa file tetap pindah tanpa KTP.
    let dir = app.home.join("ktp");
    let blobs: Vec<crate::ktp::Blob> = rows
        .iter()
        .filter_map(|e| {
            let k = e.ktp.clone()?;
            let bytes = std::fs::read(crate::ktp::local_file(&dir, &e.id, &k.mime).ok()?).ok()?;
            let meta = crate::ktp::check(&bytes, &k.name).ok()?;
            Some(crate::ktp::Blob { id: e.id.clone(), meta, bytes })
        })
        .collect();
    let data = reg.update_ktp(&all, &me.login, blobs, move |d| {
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
        .call(move |w| Ok(w.api("berkas_ambil", &[&i2])?.first().map(|r| (db::text(r, 0), db::bytes(r, 1)))))?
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
