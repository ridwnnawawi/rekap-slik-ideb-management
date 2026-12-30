#![windows_subsystem = "windows"]
mod akun;
mod db;
mod excel;
mod ideb;
mod ktp;
mod pdf;
mod requests;
mod sample;
mod sesi;
mod shot;
mod store;
mod update;

use ideb::{Added, Review};
use serde::Serialize;
use akun::User;
use db::Db;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};
use store::{Library, Settings, Store};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

pub struct App {
    requests: Mutex<requests::Register>,
    store: Mutex<Store>,
    shot: Option<PathBuf>,
    /// Ada bila koneksi database kantor diatur (koneksi.json). Tanpa itu: mode lokal satu komputer.
    pub db: Option<Arc<Db>>,
    user: Mutex<Option<User>>,
    home: PathBuf,
    /// KTP yang sudah dipilih di formulir tetapi pengajuannya belum disimpan (hanya di memori).
    ktp: ktp::Stage,
}
impl App {
    fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// Pengguna yang sedang masuk. Mode lokal selalu dianggap admin komputer ini.
    pub fn me(&self) -> Result<User, String> {
        if self.db.is_none() {
            return Ok(User::lokal());
        }
        self.user.lock().unwrap_or_else(|e| e.into_inner()).clone().ok_or_else(|| "Silakan masuk dulu.".to_string())
    }
    pub fn staff(&self) -> Result<User, String> {
        let u = self.me()?;
        if !u.staff() {
            return Err("Hanya petugas SLIK yang boleh melakukan ini.".into());
        }
        Ok(u)
    }
    pub fn admin(&self) -> Result<User, String> {
        let u = self.me()?;
        if u.peran != "admin" {
            return Err("Hanya admin yang boleh melakukan ini.".into());
        }
        Ok(u)
    }
    pub fn log(&self, aksi: &str, rincian: &str) {
        if let (Some(db), Ok(u)) = (&self.db, self.me()) {
            akun::log(db, &u.login, aksi, rincian);
        }
    }
    /// Memuat ulang hasil SLIK sesuai hak lihat pengguna.
    fn reload(&self) -> Result<(), String> {
        let Some(db) = self.db.clone() else { return Ok(()) };
        let user = self.me()?;
        let only = requests::visible_reports(self, &user)?;
        let fresh = Store::from_db(db, only, &user.login)?;
        *self.store() = fresh;
        Ok(())
    }
}

/// Waktu komputer setempat, format 2026-12-29T14:05:09.
pub fn now() -> String {
    #[cfg(windows)]
    unsafe {
        let t = windows::Win32::System::SystemInformation::GetLocalTime();
        return format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond);
    }
    #[allow(unreachable_code)]
    String::new()
}

#[derive(Serialize)]
struct Snapshot {
    library: Library,
    notice: Option<String>,
    /// id laporan -> nama file asli yang tersimpan di database
    originals: HashMap<String, String>,
}
#[derive(Serialize)]
struct FileResult {
    file: String,
    ok: bool,
    message: String,
    id: Option<String>,
}
#[derive(Serialize)]
struct PdfFile {
    file: String,
    path: PathBuf,
}
/// `pdfs` still have to be read by the page, which may ask for a password.
#[derive(Serialize)]
struct Imported {
    library: Library,
    results: Vec<FileResult>,
    pdfs: Vec<PdfFile>,
}

#[tauri::command(async)]
fn load(window: WebviewWindow, app: State<App>) -> Result<Snapshot, String> {
    app.me()?;
    app.reload()?;
    let originals = match &app.db {
        Some(db) => db.call(|w| Ok(w.api("berkas_daftar", &[])?.iter().map(|r| (db::text(r, 0), db::text(r, 1))).collect::<HashMap<_, _>>()))?,
        None => HashMap::new(),
    };
    let mut s = app.store();
    let originals = originals.into_iter().filter(|(k, _)| s.lib.reports.iter().any(|r| &r.id == k)).collect();
    title(&window, &s.lib.settings);
    Ok(Snapshot {
        library: s.lib.clone(),
        notice: s.notice.take(),
        originals,
    })
}

fn import(app: &App, paths: Vec<PathBuf>) -> Result<Imported, String> {
    app.staff()?;
    let (pdf, paths): (Vec<_>, Vec<_>) = paths.into_iter().partition(|p| is_pdf(p));
    let pdfs = pdf
        .into_iter()
        .map(|path| PdfFile {
            file: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into(),
            path,
        })
        .collect();
    let mut results = vec![];
    // Read first, so a slow disk never blocks the library.
    let read: Vec<_> = paths
        .iter()
        .map(|p| {
            let name = p
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let found = match std::fs::metadata(p) {
                Ok(m) if m.is_dir() => Err("Ini folder. Pilih file di dalamnya.".to_string()),
                Ok(m) if m.len() > 100_000_000 => {
                    Err("File terlalu besar (lebih dari 100 MB).".into())
                }
                _ => std::fs::read(p)
                    .map_err(|e| format!("File tidak bisa dibuka: {e}"))
                    .and_then(|b| ideb::read(&b, &name)),
            };
            (name, found, p.clone())
        })
        .collect();
    let mut s = app.store();
    let before = s.lib.reports.clone();
    let mut keep = vec![];
    for (file, found, path) in read {
        match found {
            Err(message) => results.push(FileResult {
                file,
                ok: false,
                message,
                id: None,
            }),
            Ok(list) => {
                for r in list {
                    let res = put(&mut s.lib, &file, r);
                    if let Some(id) = &res.id { keep.push((id.clone(), file.clone(), path.clone())); }
                    results.push(res);
                }
            }
        }
    }
    if let Err(e) = s.save() {
        s.lib.reports = before;
        return Err(e);
    }
    let library = s.lib.clone();
    drop(s);
    keep_originals(app, keep);
    Ok(Imported {
        library,
        results,
        pdfs,
    })
}

fn put(lib: &mut Library, file: &str, r: ideb::Report) -> FileResult {
    let (id, name, pdf) = (r.id.clone(), r.name.clone(), r.from_pdf);
    let message = match ideb::add(&mut lib.reports, r) {
        Added::New => format!("{name} ditambahkan"),
        Added::Updated => format!("{name} diperbarui, catatan Anda tetap ada"),
        Added::Joined => format!("Bagian lain dari {name} digabungkan"),
        Added::Already if pdf => {
            format!("{name} sudah ada dari sumber dengan rincian lebih lengkap")
        }
        Added::Already => format!("Bagian ini dari {name} sudah ada"),
    };
    FileResult {
        file: file.into(),
        ok: true,
        message,
        id: Some(id),
    }
}

fn is_pdf(p: &Path) -> bool {
    use std::io::Read;
    let mut start = vec![];
    std::fs::File::open(p)
        .and_then(|f| f.take(1024).read_to_end(&mut start))
        .is_ok()
        && start.windows(5).any(|w| w == b"%PDF-")
}

/// Hands a PDF's bytes to the page. Other kinds of file are refused.
#[tauri::command(async)]
fn read_pdf(app: State<App>, path: PathBuf) -> Result<tauri::ipc::Response, String> {
    app.staff()?;
    if !is_pdf(&path) {
        return Err("File ini bukan PDF atau sudah dipindahkan.".into());
    }
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 100_000_000) {
        return Err("File terlalu besar (lebih dari 100 MB).".into());
    }
    std::fs::read(path)
        .map(tauri::ipc::Response::new)
        .map_err(|e| format!("File tidak bisa dibuka: {e}"))
}

/// Adds what the page read from a PDF, in the iDeb text layout.
#[tauri::command(async)]
fn import_pdf(
    app: State<App>,
    file: String,
    path: Option<PathBuf>,
    data: serde_json::Value,
    notes: Vec<String>,
) -> Result<Imported, String> {
    app.staff()?;
    let found = ideb::read(data.to_string().as_bytes(), &file)?;
    let mut s = app.store();
    let before = s.lib.reports.clone();
    let results: Vec<FileResult> = found
        .into_iter()
        .map(|r| {
            put(
                &mut s.lib,
                &file,
                ideb::Report {
                    from_pdf: true,
                    notes: notes.clone(),
                    ..r
                },
            )
        })
        .collect();
    if let Err(e) = s.save() {
        s.lib.reports = before;
        return Err(e);
    }
    let library = s.lib.clone();
    drop(s);
    if let Some(p) = path.filter(|p| is_pdf(p)) {
        let ids: Vec<_> = results.iter().filter_map(|r: &FileResult| r.id.clone()).map(|id| (id, file.clone(), p.clone())).collect();
        keep_originals(&app, ids);
    }
    Ok(Imported {
        library,
        results,
        pdfs: vec![],
    })
}

/// Mode database: simpan file asli hasil iDeb supaya marketing bisa mengunduhnya.
fn keep_originals(app: &App, items: Vec<(String, String, PathBuf)>) {
    let Some(db) = &app.db else { return };
    let who = app.me().map(|u| u.login).unwrap_or_default();
    for (id, name, path) in items {
        let Ok(bytes) = std::fs::read(&path) else { continue };
        if bytes.len() > 60_000_000 { continue; }
        let size = bytes.len() as i64;
        let n2 = name.clone();
        let _ = &who;
        let _ = db.call(move |w| w.api("berkas_simpan", &[&id, &n2, &bytes, &size]).map(|_| ()));
        app.log("unggah-hasil", &name);
    }
}

#[tauri::command(async)]
fn import_paths(app: State<App>, paths: Vec<PathBuf>) -> Result<Imported, String> {
    import(&app, paths)
}

#[tauri::command(async)]
fn pick_files(
    handle: AppHandle,
    window: WebviewWindow,
    app: State<App>,
) -> Result<Option<Imported>, String> {
    let picked = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Buka hasil SLIK")
        .add_filter(
            "Hasil SLIK (PDF atau teks)",
            &["pdf", "txt", "json", "ideb"],
        )
        .add_filter("Semua file", &["*"])
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(None) };
    import(
        &app,
        files
            .into_iter()
            .filter_map(|f| f.into_path().ok())
            .collect(),
    )
    .map(Some)
}

/// Changes the library and saves it; if saving fails nothing changes.
fn change(app: &App, f: impl FnOnce(&mut Library)) -> Result<Library, String> {
    let mut s = app.store();
    let before = s.lib.clone();
    f(&mut s.lib);
    if let Err(e) = s.save() {
        s.lib = before;
        return Err(e);
    }
    Ok(s.lib.clone())
}
#[tauri::command(async)]
fn load_sample(app: State<App>) -> Result<Library, String> {
    app.staff()?;
    change(&app, |l| {
        for r in sample::reports().into_iter().rev() {
            if !l.reports.iter().any(|x| x.sample && x.id == r.id) {
                l.reports.insert(0, r);
            }
        }
    })
}
#[tauri::command(async)]
fn remove_sample(app: State<App>) -> Result<Library, String> {
    app.staff()?;
    change(&app, |l| l.reports.retain(|r| !r.sample))
}
#[tauri::command(async)]
fn remove_report(app: State<App>, id: String) -> Result<Library, String> {
    app.staff()?;
    app.log("hapus-laporan", &id);
    if requests::linked(&app, &id)? {
        return Err("Lepaskan tautan di Pengajuan SLIK sebelum menghapus laporan ini.".into());
    }
    change(&app, |l| l.reports.retain(|r| r.id != id))
}
#[tauri::command(async)]
fn save_review(app: State<App>, id: String, review: Review) -> Result<(), String> {
    app.me()?;
    change(&app, |l| {
        if let Some(r) = l.reports.iter_mut().find(|r| r.id == id) {
            r.review = review;
        }
    })
    .map(|_| ())
}
#[tauri::command(async)]
fn save_settings(window: WebviewWindow, app: State<App>, settings: Settings) -> Result<Library, String> {
    app.staff()?;
    let lib = change(&app, |l| l.settings = settings.clean())?;
    title(&window, &lib.settings);
    Ok(lib)
}
/// Nama produk. Nama kantor tidak pernah ditulis di kode: hanya dari Pengaturan (Settings.org).
pub const APP_NAME: &str = "Rekap SLIK & Ideb Management";
/// Judul jendela: nama aplikasi, ditambah nama kantor bila diisi.
fn title(window: &WebviewWindow, s: &Settings) {
    let t = if s.org.is_empty() { APP_NAME.to_string() } else { format!("{APP_NAME} · {}", s.org) };
    let _ = window.set_title(&t);
}

#[tauri::command(async)]
fn export_excel(
    handle: AppHandle,
    window: WebviewWindow,
    app: State<App>,
    ids: Vec<String>,
    name: String,
) -> Result<Option<String>, String> {
    let name: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " -_".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let picked = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Simpan Excel")
        .set_file_name(format!("{}.xlsx", name.trim()))
        .add_filter("Excel", &["xlsx"])
        .blocking_save_file();
    app.me()?;
    let Some(to) = picked.and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    let lib = app.store().lib.clone();
    app.log("ekspor-excel", &format!("{} hasil ke {}", ids.len(), to.display()));
    let chosen: Vec<_> = lib.reports.iter().filter(|r| ids.contains(&r.id)).collect();
    excel::write(&chosen, &to).map_err(|e| {
        format!(
            "Excel tidak bisa disimpan. Tutup file itu bila sedang terbuka, lalu coba lagi. ({e})"
        )
    })?;
    Ok(Some(
        to.file_name().unwrap_or_default().to_string_lossy().into(),
    ))
}

#[derive(Serialize)]
struct About {
    name: &'static str,
    version: String,
    data: String,
    debug: bool,
}
/// Untuk kartu Tentang/Update di Pengaturan.
#[tauri::command]
fn app_info(handle: AppHandle, app: State<App>) -> About {
    About { name: APP_NAME, version: handle.package_info().version.to_string(), data: app.home.display().to_string(), debug: cfg!(debug_assertions) }
}

/// Folder data versi publik lama (iDeb Recap, identifier lain). Dipakai sekali bila folder data sekarang masih kosong.
const PUBLIC_OLD_DIR: &str = "id.idebrecap.app";
const ADOPTED_MARK: &str = "pindahan-ideb-recap.txt";
/// Pemakai iDeb Recap (publik) yang memasang produk gabungan: salin library/pengajuan/koneksi/KTP sekali ke folder data
/// baru. Hanya bila folder baru belum punya library.json/koneksi.json; folder lama tidak dihapus. Hasil: jumlah file disalin.
fn adopt_public_data(home: &Path) -> std::io::Result<usize> {
    if home.join(ADOPTED_MARK).exists() || home.join("library.json").exists() || db::conn_file(home).exists() {
        return Ok(0);
    }
    let Some(old) = home.parent().map(|p| p.join(PUBLIC_OLD_DIR)) else { return Ok(0) };
    if old == home || !(old.join("library.json").exists() || db::conn_file(&old).exists()) {
        return Ok(0);
    }
    std::fs::create_dir_all(home)?;
    let mut n = 0;
    for f in ["library.json", "pengajuan.json", "koneksi.json"] {
        if old.join(f).is_file() && !home.join(f).exists() {
            std::fs::copy(old.join(f), home.join(f))?;
            n += 1;
        }
    }
    if let Ok(list) = std::fs::read_dir(old.join("ktp")) {
        std::fs::create_dir_all(home.join("ktp"))?;
        for e in list.flatten() {
            let to = home.join("ktp").join(e.file_name());
            if e.path().is_file() && !to.exists() {
                std::fs::copy(e.path(), to)?;
                n += 1;
            }
        }
    }
    std::fs::write(home.join(ADOPTED_MARK), format!("Data disalin dari {} pada {} ({n} file). Folder lama tidak diubah.\r\n", old.display(), now()))?;
    Ok(n)
}

/// The page calls this once it has drawn 120 frames.
#[tauri::command]
fn frames_drawn(handle: AppHandle, window: WebviewWindow, app: State<App>) {
    if let Some(to) = app.shot.clone() {
        shot::take(handle, window, to);
    }
}

fn option(name: &str) -> Option<String> {
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        if a == name {
            return args.next();
        }
        if let Some(v) = a.strip_prefix(name).and_then(|r| r.strip_prefix('=')) {
            return Some(v.into());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn adopts_public_data_once() {
        let root = std::env::temp_dir().join(format!("rsim-adopt-{}", std::process::id()));
        let (old, home) = (root.join(super::PUBLIC_OLD_DIR), root.join("data"));
        std::fs::create_dir_all(old.join("ktp")).unwrap();
        std::fs::write(old.join("library.json"), r#"{"reports":[],"settings":{"org":"Kantor Uji","accent":"ungu"}}"#).unwrap();
        std::fs::write(old.join("pengajuan.json"), "{}").unwrap();
        std::fs::write(old.join("ktp").join("a.png"), [0x89, b'P', b'N', b'G']).unwrap();
        assert_eq!(super::adopt_public_data(&home).unwrap(), 3);
        assert!(home.join(super::ADOPTED_MARK).exists() && home.join("ktp").join("a.png").exists());
        let lib = crate::store::Store::open(home.join("library.json")).lib;
        assert_eq!((lib.settings.org.as_str(), lib.settings.accent.as_str()), ("Kantor Uji", "ungu"));
        // sekali saja, dan folder lama tetap utuh
        std::fs::remove_file(home.join("library.json")).unwrap();
        assert_eq!(super::adopt_public_data(&home).unwrap(), 0);
        assert!(old.join("library.json").exists());
        // folder data yang sudah berisi tidak pernah ditimpa
        let home2 = root.join("data2");
        std::fs::create_dir_all(&home2).unwrap();
        std::fs::write(home2.join("library.json"), "{}").unwrap();
        assert_eq!(super::adopt_public_data(&home2).unwrap(), 0);
        std::fs::remove_dir_all(root).unwrap();
    }
}

fn main() {
    // --screenshot <file>: picture mode. --view, --size: what to show in it.
    // --data <folder>: keep the library elsewhere. --background: open without taking focus.
    let shot = option("--screenshot").map(|p| std::path::absolute(&p).unwrap_or_else(|_| p.into()));
    if std::env::args().any(|a| a == "--screenshot") && shot.is_none() {
        eprintln!("--screenshot needs a file name");
        std::process::exit(2);
    }
    let quiet = shot.is_some() || std::env::args().any(|a| a == "--background");
    let data = option("--data").map(PathBuf::from);
    let view = option("--view").unwrap_or_default();
    let size = option("--size")
        .and_then(|s| {
            let (w, h) = s.split_once('x')?;
            Some((w.parse().ok()?, h.parse().ok()?))
        })
        .unwrap_or((1280.0, 800.0));

    let mut builder = tauri::Builder::default();
    if !quiet {
        // Two copies would write over each other's notes: bring the open one forward instead.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(update::Pending::default())
        .invoke_handler(tauri::generate_handler![load, app_info, update::update_check, update::update_install, read_pdf, import_pdf,import_paths, pick_files, load_sample, remove_sample, remove_report, save_review, save_settings, export_excel, pdf::export_pdf, frames_drawn, requests::load_requests, requests::save_requests, requests::decode_register, requests::export_register,
            requests::submit_requests, requests::decide, requests::open_result,
            ktp::ktp_stage, ktp::ktp_stage_path, ktp::ktp_peek, ktp::ktp_unstage, ktp::ktp_get, ktp::ktp_save, ktp::attach_ktp,
            sesi::session, sesi::login, sesi::logout, sesi::change_password, sesi::conn_get, sesi::conn_test, sesi::conn_prepare, sesi::conn_save, sesi::conn_local,
            sesi::users_list, sesi::user_save, sesi::user_unlock, sesi::read_log, sesi::migrate_local, sesi::catat, sesi::download_original])
        .setup(move |app| {
            let home = match data { Some(d) => std::path::absolute(d)?, None => app.path().app_data_dir()? };
            if shot.is_none() {
                if let Err(e) = adopt_public_data(&home) { eprintln!("data iDeb Recap lama tidak bisa disalin: {e}"); }
            }
            let conn = if shot.is_none() { db::Conn::load(&db::conn_file(&home)) } else { None };
            let database = conn.map(|c| Arc::new(Db::start(c)));
            let store = if shot.is_some() {
                // Pictures show made-up data only, never a customer's.
                Store::local(Library { reports: if view == "kosong" { vec![] } else { sample::reports() }, ..Default::default() }, None, None)
            } else if database.is_some() { Store::local(Library::default(), None, None) } else { Store::open(home.join("library.json")) };
            let start = serde_json::json!({ "shot": shot.is_some(), "view": view });
            let mut win = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title(APP_NAME).inner_size(size.0, size.1).min_inner_size(900.0, 600.0)
                .initialization_script(format!("window.__START__={start};"));
            if quiet {
                win = win.focused(false).always_on_bottom(true)
                    .data_directory(match &shot { Some(_) => std::env::temp_dir().join("rekap-slik-ideb-screenshot"), None => home.join("web") });
                // A covered window must keep drawing.
                #[cfg(windows)]
                { win = win.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding"); }
            } else { win = win.center(); }
            if let Some(p) = shot.as_deref().and_then(Path::parent) { std::fs::create_dir_all(p)?; }
            if shot.is_some() {
                let h = app.handle().clone();
                std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(40)); eprintln!("screenshot: timed out"); h.exit(1); });
            }
            let register = match &database {
                Some(d) => requests::Register::with_db(d.clone()),
                None => requests::Register::new(if shot.is_none() { Some(home.join("pengajuan.json")) } else { None }),
            };
            app.manage(App { store: Mutex::new(store), requests: Mutex::new(register), shot, db: database, user: Mutex::new(None), home: home.clone(), ktp: Default::default() });
            win.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Rekap SLIK & Ideb Management gagal dijalankan");
}
