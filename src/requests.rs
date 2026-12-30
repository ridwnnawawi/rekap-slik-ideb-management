use crate::{akun::{self, User}, db::{text, Db}, excel, ideb::Report, ktp::{self, Blob, Ktp}, App};
use rust_xlsxwriter::{ExcelDateTime, Format, Workbook, XlsxError};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    sync::Arc,
    io::{Cursor, Read},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Entry {
    pub id: String,
    pub batch: String,
    pub no: u32,
    pub identity: String,
    /// NIK, NPWP, SIM atau PASPOR. Kosong pada data lama: 16 digit = NIK, 15 digit = NPWP.
    pub id_type: String,
    /// Tanggal lahir yyyy-mm-dd dan jenis kelamin L/P, untuk pencarian kombinasi data di SLIK Web.
    pub birth_date: String,
    pub gender: String,
    pub name: String,
    pub birth: String,
    pub city: String,
    pub ao: String,
    pub submitted: String,
    pub arrived: String,
    pub reference: String,
    pub ready: String,
    pub recipient: String,
    pub received: String,
    pub docs: String,
    pub officer: String,
    pub started: String,
    pub note: String,
    pub report: String,
    pub source: String,
    /// Mode database: login marketing pembuat, login SPV, tujuan dari marketing, keputusan SPV.
    pub creator: String,
    pub spv: String,
    pub purpose: String,
    pub approver: String,
    pub rejected: String,
    pub reason: String,
    /// Lampiran KTP (nama, jenis, ukuran, SHA-256). Isi file disimpan terpisah: dbo.slik_ktp atau folder ktp/ (mode lokal).
    pub ktp: Option<Ktp>,
}

impl Entry {
    // Form exchange only contains the details entered by marketing.
    fn as_form(&self) -> Entry {
        Entry {
            id: self.id.clone(),
            batch: self.batch.clone(),
            identity: self.identity.clone(),
            id_type: self.id_type.clone(),
            birth_date: self.birth_date.clone(),
            gender: self.gender.clone(),
            name: self.name.clone(),
            birth: self.birth.clone(),
            city: self.city.clone(),
            ao: self.ao.clone(),
            submitted: self.submitted.clone(),
            docs: self.docs.clone(),
            ..Entry::default()
        }
    }
    pub fn stage_no(&self) -> i8 {
        if !self.rejected.is_empty() {
            -1
        } else if !self.received.is_empty() && !self.recipient.is_empty() {
            4
        } else if !self.ready.is_empty() {
            3
        } else if !self.started.is_empty() || !self.reference.is_empty() {
            2
        } else if !self.arrived.is_empty() {
            1
        } else {
            0
        }
    }
    /// Waktu pengajuan yang dipakai untuk mencegah catatan ganda (tanggal masuk, atau tanggal diajukan).
    pub fn when(&self) -> &str {
        if self.arrived.is_empty() { &self.submitted } else { &self.arrived }
    }
    fn stage(&self) -> &'static str {
        match self.stage_no() {
            -1 => "Ditolak SPV",
            4 => "Diterima marketing",
            3 => "Hasil tersedia",
            2 => "Proses iDeb",
            1 => "Antre iDeb",
            _ => "Menunggu SPV",
        }
    }
    fn matches(&self, r: &Report) -> bool {
        let same = |v: &str| {
            v.chars()
                .filter(char::is_ascii_alphanumeric)
                .map(|c| c.to_ascii_uppercase())
                .eq(self.identity.chars())
        };
        !r.sample
            && r.id == self.report
            && (same(&r.id_no) || r.identities.iter().any(|p| same(&p.id_no) || same(&p.npwp)))
    }
}
/// Merapikan nomor identitas: paspor huruf besar + angka, jenis lain hanya angka.
pub fn norm_id(kind: &str, v: &str) -> String {
    if kind == "PASPOR" {
        v.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_uppercase()).collect()
    } else {
        v.chars().filter(char::is_ascii_digit).collect()
    }
}
/// Aturan nomor per jenis ID: NIK 16 digit, NPWP 15/16, SIM 12-14, paspor 6-20 huruf/angka.
pub fn valid_id(kind: &str, v: &str) -> bool {
    let n = v.len();
    let digits = v.bytes().all(|b| b.is_ascii_digit());
    match kind {
        "" => digits && (15..=16).contains(&n),
        "NIK" => digits && n == 16,
        "NPWP" => digits && (15..=16).contains(&n),
        "SIM" => digits && (12..=14).contains(&n),
        "PASPOR" => (6..=20).contains(&n)
            && v.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_uppercase())
            && v.bytes().any(|b| b.is_ascii_digit()),
        _ => false,
    }
}
/// Tanggal lahir yyyy-mm-dd yang masuk akal (tahun 1900 ke atas).
pub fn valid_date(v: &str) -> bool {
    let b = v.as_bytes();
    v.len() == 10 && b[4] == b'-' && b[7] == b'-'
        && v.bytes().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
        && v[..4] >= *"1900" && (1..=12).contains(&v[5..7].parse::<u8>().unwrap_or(0)) && (1..=31).contains(&v[8..].parse::<u8>().unwrap_or(0))
}
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Data {
    pub revision: u64,
    pub rows: Vec<Entry>,
}
pub struct Register {
    path: Option<PathBuf>,
    data: Option<Data>,
    db: Option<Arc<Db>>,
}

/// Memeriksa dan menerapkan perubahan ke salinan daftar. Dipakai mode lokal dan database.
fn apply(data: &mut Data, changes: &[Entry], reports: &[Report]) -> Result<(), String> {
    let mut positions: HashMap<_, _> = data
        .rows
        .iter()
        .enumerate()
        .map(|(i, r)| (r.id.clone(), i))
        .collect();
    let mut ids = HashSet::new();
    for entry in changes {
        if entry.id.is_empty()
            || !ids.insert(entry.id.clone())
            || entry.name.trim().is_empty()
            || entry.ao.trim().is_empty()
            || !valid_id(&entry.id_type, &entry.identity)
            || !(entry.birth_date.is_empty() || valid_date(&entry.birth_date))
            || !matches!(entry.gender.as_str(), "" | "L" | "P")
        {
            return Err("Periksa nama, nomor identitas, dan AO pengaju.".into());
        }
        if !entry.report.is_empty() && !reports.iter().any(|r| entry.matches(r)) {
            return Err(
                "Identitas laporan berbeda dari pengajuan. Pilih ulang hasil SLIK.".into(),
            );
        }
        if let Some(i) = positions.get(&entry.id) {
            data.rows[*i] = entry.clone();
        } else {
            positions.insert(entry.id.clone(), data.rows.len());
            data.rows.push(entry.clone());
        }
    }
    let mut keys = HashSet::new();
    for e in &data.rows {
        let time = if e.arrived.is_empty() {
            &e.submitted
        } else {
            &e.arrived
        };
        if time.is_empty() || !keys.insert((&e.identity, time)) {
            return Err(
                "Nomor identitas dan waktu pengajuan sudah tercatat atau tanggal kosong."
                    .into(),
            );
        }
    }
    Ok(())
}

impl Register {
    pub fn new(path: Option<PathBuf>) -> Self {
        Self { path, data: None, db: None }
    }
    pub fn with_db(db: Arc<Db>) -> Self {
        Self { path: None, data: None, db: Some(db) }
    }
    fn get(&mut self) -> Result<&Data, String> {
        if let Some(db) = &self.db {
            // Banyak pengguna: selalu ambil yang terbaru.
            let data = db.call(|w| read_db(w))?;
            self.data = Some(data);
            return Ok(self.data.as_ref().unwrap());
        }
        if self.data.is_none() {
            let data = match &self.path {
                None => Data::default(),
                Some(path) => match fs::read(path) {
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Data::default(),
                    Err(_) => {
                        return Err(
                            "File pengajuan tidak dapat dibaca. Periksa akses folder.".into()
                        )
                    }
                    Ok(b) => serde_json::from_slice(&b).map_err(|_| {
                        "Data pengajuan rusak. File asli dipertahankan. Periksa cadangan."
                    })?,
                },
            };
            self.data = Some(data);
        }
        Ok(self.data.as_ref().unwrap())
    }
    #[cfg_attr(not(test), allow(dead_code))]
    fn save(
        &mut self,
        revision: u64,
        changes: Vec<Entry>,
        reports: &[Report],
    ) -> Result<Data, String> {
        self.update(reports, "", move |d| {
            if revision != d.revision {
                return Err("Daftar telah berubah. Buka kembali Pengajuan SLIK.".into());
            }
            Ok(changes)
        })
    }
    /// Membaca daftar terbaru, `f` menyusun perubahan, lalu semuanya diperiksa dan disimpan bersama.
    pub fn update(
        &mut self,
        reports: &[Report],
        who: &str,
        f: impl FnOnce(&Data) -> Result<Vec<Entry>, String> + Send + 'static,
    ) -> Result<Data, String> {
        self.update_ktp(reports, who, vec![], f)
    }
    /// Folder file KTP mode lokal (di samping pengajuan.json).
    pub fn ktp_dir(&self) -> Option<PathBuf> {
        self.path.as_ref().and_then(|p| p.parent()).map(|p| p.join("ktp"))
    }
    /// Seperti `update`, sekaligus menyimpan file KTP. Data KTP di baris hanya berubah lewat `blobs`
    /// (isian dari halaman tidak bisa memalsukan lampiran). Mode database: satu transaksi dengan api.ktp_simpan.
    pub fn update_ktp(
        &mut self,
        reports: &[Report],
        who: &str,
        blobs: Vec<Blob>,
        f: impl FnOnce(&Data) -> Result<Vec<Entry>, String> + Send + 'static,
    ) -> Result<Data, String> {
        fn fill(d: &Data, changes: &mut [Entry], blobs: &[Blob]) -> Result<(), String> {
            for e in changes.iter_mut() {
                e.ktp = d.rows.iter().find(|o| o.id == e.id).and_then(|o| o.ktp.clone());
            }
            // KTP untuk baris yang tidak ikut disimpan (mis. data ganda saat pindah data) dilewati.
            for b in blobs {
                if let Some(e) = changes.iter_mut().find(|e| e.id == b.id) {
                    e.ktp = Some(b.meta.clone());
                }
            }
            Ok(())
        }
        if let Some(db) = self.db.clone() {
            let reports = reports.to_vec();
            let who = who.to_string();
            let data = db.call(move |w| {
                let _ = who;
                // Hak ubah, nomor urut, dan cek data ganda diperiksa ulang di api.pengajuan_simpan (server).
                w.tx(|w| {
                    w.api("pengajuan_kunci", &[])?;
                    let mut data = read_db(w)?;
                    let mut changes = f(&data)?;
                    fill(&data, &mut changes, &blobs)?;
                    apply(&mut data, &changes, &reports)?;
                    for e in &changes {
                        let json = serde_json::to_string(e).map_err(|e| e.to_string())?;
                        let (tahap, waktu, no) = (e.stage_no() as i32, e.when().to_string(), e.no as i32);
                        w.api("pengajuan_simpan", &[&e.id, &e.ao, &e.identity, &e.report, &json, &e.creator, &e.spv, &tahap, &waktu, &e.arrived, &no])?;
                    }
                    // Hak lampir KTP diperiksa server: marketing pembuat selama tahap 0, petugas/admin kapan saja.
                    for b in blobs.iter().filter(|b| changes.iter().any(|e| e.id == b.id)) {
                        let size = b.meta.size as i64;
                        w.api("ktp_simpan", &[&b.id, &b.meta.name, &b.meta.mime, &b.bytes, &size, &b.meta.sha256])?;
                    }
                    let rev = w.api("pengajuan_rev_naik", &[])?;
                    data.revision = rev.first().map(|r| text(r, 0).parse().unwrap_or(0)).unwrap_or(data.revision + 1);
                    Ok(data)
                })
            })?;
            self.data = Some(data.clone());
            return Ok(data);
        }
        let mut data = self.get()?.clone();
        let mut changes = f(&data)?;
        fill(&data, &mut changes, &blobs)?;
        apply(&mut data, &changes, reports)?;
        data.revision += 1;
        let path = self
            .path
            .as_ref()
            .ok_or("Mode contoh tidak menyimpan pengajuan.")?;
        if !blobs.is_empty() {
            let dir = self.ktp_dir().ok_or("Mode contoh tidak menyimpan KTP.")?;
            for b in blobs.iter().filter(|b| changes.iter().any(|e| e.id == b.id)) {
                ktp::write_local(&dir, b)?;
            }
        }
        let temp = path.with_extension("json.tmp");
        let bytes = serde_json::to_vec(&data).map_err(|_| "Gagal menyiapkan data pengajuan.")?;
        fs::create_dir_all(path.parent().unwrap())
            .and_then(|_| fs::write(&temp, bytes))
            .and_then(|_| fs::rename(temp, path))
            .map_err(|_| "Gagal menyimpan pengajuan. Periksa izin folder dan ruang disk.")?;
        self.data = Some(data.clone());
        Ok(data)
    }
}
/// Server hanya mengirim pengajuan yang boleh dilihat pengguna yang sedang masuk.
fn read_db(w: &mut crate::db::Worker) -> Result<Data, String> {
    let rev = w.api("pengajuan_rev", &[])?.first().map(|r| text(r, 0).parse().unwrap_or(0)).unwrap_or(0);
    let rows = w
        .api("pengajuan_daftar", &[])?
        .iter()
        .filter_map(|r| {
            let mut e: Entry = serde_json::from_str(&text(r, 0)).ok()?;
            let no = crate::db::int(r, 1);
            if e.no == 0 && no > 0 {
                e.no = no as u32;
            }
            Some(e)
        })
        .collect();
    Ok(Data { revision: rev, rows })
}

/// Siapa boleh melihat pengajuan apa. Staf: semua. SPV: timnya. Marketing: AO miliknya.
pub struct Scope {
    all: bool,
    login: String,
    aos: HashSet<String>,
}
impl Scope {
    pub fn of(app: &App, user: &User) -> Result<Scope, String> {
        // Mode database: server (api.pengajuan_daftar) sudah hanya mengirim baris yang boleh dilihat.
        let mut s = Scope { all: user.staff() || app.db.is_some(), login: user.login.clone(), aos: HashSet::new() };
        if app.db.is_some() {
            return Ok(s);
        }
        if user.peran == "marketing" {
            s.aos.insert(user.ao.to_lowercase());
        }
        if user.peran == "spv" {
            if let Some(db) = &app.db {
                for u in akun::list(db)? {
                    if u.spv == user.login && !u.ao.is_empty() {
                        s.aos.insert(u.ao.to_lowercase());
                    }
                }
            }
        }
        Ok(s)
    }
    pub fn sees(&self, e: &Entry) -> bool {
        self.all || e.creator == self.login || e.spv == self.login || self.aos.contains(&e.ao.to_lowercase())
    }
}
pub fn visible_reports(app: &App, user: &User) -> Result<Option<HashSet<String>>, String> {
    if user.staff() {
        return Ok(None);
    }
    let scope = Scope::of(app, user)?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    Ok(Some(reg.get()?.rows.iter().filter(|e| scope.sees(e) && !e.report.is_empty()).map(|e| e.report.clone()).collect()))
}

pub fn linked(app: &App, id: &str) -> Result<bool, String> {
    Ok(app
        .requests
        .lock()
        .map_err(|_| "Register terkunci.")?
        .get()?
        .rows
        .iter()
        .any(|e| e.report == id))
}
#[tauri::command(async)]
pub fn load_requests(app: State<App>) -> Result<Data, String> {
    let user = app.me()?;
    let scope = Scope::of(&app, &user)?;
    let mut data = app.requests.lock().map_err(|_| "Register terkunci.")?.get()?.clone();
    data.rows.retain(|e| scope.sees(e));
    Ok(data)
}
#[tauri::command(async)]
pub fn save_requests(app: State<App>, revision: u64, changes: Vec<Entry>, ktp: Option<HashMap<String, String>>) -> Result<Data, String> {
    let user = app.staff()?;
    let n = changes.len();
    let tokens = ktp.unwrap_or_default();
    let blobs = tokens.iter().filter(|(_, t)| !t.is_empty()).map(|(id, t)| app.staged(t, id)).collect::<Result<Vec<_>, _>>()?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let store = app.store();
    let local = app.db.is_none();
    let data = reg.update_ktp(&store.lib.reports, &user.login, blobs, move |d| {
        if revision != d.revision {
            return Err(if local { "Daftar telah berubah. Buka kembali Pengajuan SLIK." } else { "Daftar telah diubah pengguna lain. Buka kembali halaman ini." }.into());
        }
        // Formulir kertas yang dicatat petugas: keperluan wajib (KTP dianjurkan, tidak wajib).
        for e in &changes {
            if e.source == "Dicatat petugas" && !d.rows.iter().any(|o| o.id == e.id) {
                purpose(&e.purpose, &e.name)?;
            }
        }
        Ok(changes)
    })?;
    drop(store);
    drop(reg);
    app.unstage(&tokens.into_values().collect::<Vec<_>>());
    app.log("ubah-pengajuan", &format!("{n} pengajuan disimpan petugas"));
    Ok(data)
}
/// Keperluan pengajuan SLIK diketik sendiri: 10–500 karakter.
fn purpose(p: &str, name: &str) -> Result<String, String> {
    let p = p.trim();
    let n = p.chars().count();
    let who = if name.trim().is_empty() { "nasabah ini".to_string() } else { name.trim().to_uppercase() };
    if n < 10 {
        return Err(format!("Isi keperluan pengajuan SLIK untuk {who} (minimal 10 karakter)."));
    }
    if n > 500 {
        return Err(format!("Keperluan pengajuan SLIK untuk {who} terlalu panjang (maksimal 500 karakter)."));
    }
    Ok(p.to_string())
}
/// Mode lokal: data KTP pengajuan yang boleh dilihat pengguna, dan folder file-nya.
pub fn local_ktp(app: &App, id: &str) -> Result<(Ktp, PathBuf), String> {
    let user = app.me()?;
    let scope = Scope::of(app, &user)?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let dir = reg.ktp_dir().ok_or("KTP tidak tersimpan di mode ini.")?;
    let x = reg.get()?.rows.iter().find(|x| x.id == id).cloned().ok_or("Pengajuan tidak ditemukan.")?;
    if !scope.sees(&x) {
        return Err("Pengajuan ini bukan milik Anda.".into());
    }
    Ok((x.ktp.ok_or("KTP belum dilampirkan.")?, dir))
}

/// Marketing membuat pengajuan baru atau memperbaikinya selama belum diputuskan SPV.
/// Setiap nasabah wajib berlampiran KTP (`ktp`: token titipan per baris, kosong = tetap pakai KTP lama) dan berketerangan keperluan.
#[tauri::command(async)]
pub fn submit_requests(app: State<App>, rows: Vec<Entry>, ktp: Option<Vec<String>>) -> Result<Data, String> {
    let user = app.me()?;
    if !user.is(&["marketing", "admin", "petugas"]) {
        return Err("Hanya marketing yang mengajukan iDeb.".into());
    }
    if rows.is_empty() {
        return Err("Isi minimal satu nasabah.".into());
    }
    let tokens = ktp.unwrap_or_default();
    let mut rows = rows;
    let mut blobs = vec![];
    for (i, r) in rows.iter_mut().enumerate() {
        if r.id.is_empty() {
            r.id = format!("P-{}", random_id());
        }
        r.purpose = purpose(&r.purpose, &r.name)?;
        if let Some(t) = tokens.get(i).filter(|t| !t.is_empty()) {
            blobs.push(app.staged(t, &r.id)?);
        }
    }
    let with_ktp: HashSet<String> = blobs.iter().map(|b| b.id.clone()).collect();
    let u = user.clone();
    let names: Vec<String> = rows.iter().map(|r| r.name.clone()).collect();
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let store = app.store();
    let stamp = crate::now();
    reg.update_ktp(&store.lib.reports, &user.login, blobs, move |d| {
        let mut out = vec![];
        for r in rows {
            let old = d.rows.iter().find(|x| x.id == r.id);
            if let Some(old) = old {
                if old.creator != u.login || old.stage_no() != 0 || !old.arrived.is_empty() {
                    return Err("Pengajuan yang sudah diputuskan SPV tidak bisa diubah.".into());
                }
            }
            if !with_ktp.contains(&r.id) && old.and_then(|o| o.ktp.as_ref()).is_none() {
                return Err(format!("Lampirkan KTP {} (foto JPG/PNG atau PDF, maksimal 5 MB).", if r.name.trim().is_empty() { "nasabah".to_string() } else { r.name.trim().to_uppercase() }));
            }
            let mut x = old.cloned().unwrap_or_default();
            x.id = r.id;
            x.id_type = if valid_id(&r.id_type, &norm_id(&r.id_type, &r.identity)) && !r.id_type.is_empty() { r.id_type.clone() } else { return Err(format!("Periksa jenis dan nomor identitas {}.", r.name.trim())) };
            x.identity = norm_id(&x.id_type, &r.identity);
            x.birth_date = if valid_date(&r.birth_date) { r.birth_date.clone() } else { String::new() };
            x.gender = if r.gender == "L" || r.gender == "P" { r.gender.clone() } else { String::new() };
            x.name = r.name.trim().to_uppercase();
            x.birth = r.birth.trim().to_uppercase();
            x.city = r.city.trim().to_uppercase();
            x.docs = r.docs;
            x.purpose = r.purpose.trim().chars().take(500).collect();
            x.batch = r.batch;
            if old.is_none() {
                x.creator = u.login.clone();
                x.ao = if u.peran == "marketing" { u.ao.clone() } else { r.ao.trim().to_string() };
                x.spv = if u.peran == "marketing" { u.spv.clone() } else { r.spv };
                x.submitted = stamp.clone();
                x.source = "Diajukan di aplikasi".into();
            }
            out.push(x);
        }
        Ok(out)
    })?;
    drop(store);
    drop(reg);
    app.unstage(&tokens);
    app.log("ajukan", &format!("{} nasabah: {}", names.len(), names.join(", ")));
    load_requests(app)
}

/// SPV menyetujui (masuk antrean iDeb) atau menolak dengan alasan.
#[tauri::command(async)]
pub fn decide(app: State<App>, id: String, approve: bool, reason: String) -> Result<Data, String> {
    let user = app.me()?;
    if !user.is(&["spv", "admin"]) {
        return Err("Hanya SPV yang memutuskan pengajuan.".into());
    }
    let reason = reason.trim().to_string();
    if !approve && reason.chars().count() < 5 {
        return Err("Isi alasan penolakan.".into());
    }
    let (u, i2, r2) = (user.clone(), id.clone(), reason.clone());
    let scope = Scope::of(&app, &user)?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let store = app.store();
    let stamp = crate::now();
    let mut name = String::new();
    let data = reg.update(&store.lib.reports, &user.login, move |d| {
        let mut x = d.rows.iter().find(|x| x.id == i2).cloned().ok_or("Pengajuan tidak ditemukan.")?;
        if !scope.sees(&x) {
            return Err("Pengajuan ini bukan dari tim Anda.".into());
        }
        if x.stage_no() != 0 {
            return Err("Pengajuan ini sudah diputuskan.".into());
        }
        x.approver = u.login.clone();
        if approve {
            x.arrived = stamp;
            x.no = 0;
        } else {
            x.rejected = stamp;
            x.reason = r2;
        }
        Ok(vec![x])
    });
    let data = data?;
    if let Some(x) = data.rows.iter().find(|x| x.id == id) {
        name = x.name.clone();
    }
    drop(store);
    drop(reg);
    // Nomor urut register diberikan saat masuk antrean (bulan TANGGAL MASUK). Mode database: diberikan server.
    if approve && app.db.is_none() {
        number(&app, &id)?;
    }
    app.log(if approve { "setujui" } else { "tolak" }, &format!("{name}{}", if approve { String::new() } else { format!(" · alasan: {reason}") }));
    load_requests(app)
}
fn number(app: &App, id: &str) -> Result<(), String> {
    let id = id.to_string();
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let store = app.store();
    reg.update(&store.lib.reports, "", move |d| {
        let mut x = d.rows.iter().find(|x| x.id == id).cloned().ok_or("Pengajuan tidak ditemukan.")?;
        let month = x.arrived.get(..7).unwrap_or("").to_string();
        x.no = d.rows.iter().filter(|r| r.arrived.starts_with(&month)).map(|r| r.no).max().unwrap_or(0) + 1;
        Ok(vec![x])
    })?;
    Ok(())
}

/// Marketing membuka hasil: pertama kali dicatat sebagai serah terima.
#[tauri::command(async)]
pub fn open_result(app: State<App>, id: String) -> Result<String, String> {
    let user = app.me()?;
    let scope = Scope::of(&app, &user)?;
    let mut reg = app.requests.lock().map_err(|_| "Register terkunci.")?;
    let x = reg.get()?.rows.iter().find(|x| x.id == id).cloned().ok_or("Pengajuan tidak ditemukan.")?;
    if !scope.sees(&x) {
        return Err("Pengajuan ini bukan milik Anda.".into());
    }
    if x.report.is_empty() {
        return Err("Hasil iDeb belum tersedia.".into());
    }
    if user.peran == "marketing" && x.received.is_empty() {
        let store = app.store();
        let (i2, nama, stamp) = (id.clone(), user.ao.clone(), crate::now());
        reg.update(&store.lib.reports, &user.login, move |d| {
            let mut x = d.rows.iter().find(|x| x.id == i2).cloned().ok_or("Pengajuan tidak ditemukan.")?;
            if x.received.is_empty() {
                x.recipient = nama;
                x.received = stamp;
            }
            Ok(vec![x])
        })?;
        drop(store);
        drop(reg);
        app.log("terima-hasil", &format!("{} · hasil dibuka pertama kali", x.name));
    } else {
        drop(reg);
        app.log("buka-hasil", &x.name);
    }
    Ok(x.report)
}

pub fn random_id() -> String {
    let mut b = [0u8; 8];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02X}")).collect()
}

// Only these XML parts are needed. Never unpack arbitrary paths or run macros.
#[derive(Serialize)]
pub struct Parts {
    book: String,
    strings: String,
    sheet: String,
}
#[tauri::command(async)]
pub fn decode_register(bytes: Vec<u8>) -> Result<Parts, String> {
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("Ukuran Excel melebihi 8 MB.".into());
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| "Pilih Excel .xlsx yang bisa dibuka tanpa kata sandi.")?;
    let mut part = |name: &str, limit: u64| -> Result<String, String> {
        let file = match zip.by_name(name) {
            Ok(file) => file,
            Err(zip::result::ZipError::FileNotFound) if name == "xl/sharedStrings.xml" => {
                return Ok(String::new())
            }
            Err(_) => {
                return Err(
                    "Struktur file Excel tidak didukung. Letakkan rekap di lembar pertama.".into(),
                )
            }
        };
        let mut xml = String::new();
        file.take(limit + 1)
            .read_to_string(&mut xml)
            .map_err(|_| "Gagal membaca lembar Excel.")?;
        if xml.len() as u64 > limit || xml.contains("<!DOCTYPE") {
            return Err("Lembar Excel terlalu besar atau tidak didukung.".into());
        }
        Ok(xml)
    };
    Ok(Parts {
        book: part("xl/workbook.xml", 1024 * 1024)?,
        strings: part("xl/sharedStrings.xml", 8 * 1024 * 1024)?,
        sheet: part("xl/worksheets/sheet1.xml", 16 * 1024 * 1024)?,
    })
}

fn dmy_slash(v: &str) -> String {
    if valid_date(v) { format!("{}/{}/{}", &v[8..], &v[5..7], &v[..4]) } else { String::new() }
}
fn write_register(rows: &[&Entry], path: &Path) -> Result<(), XlsxError> {
    let mut book = Workbook::new();
    let sheet = excel::sheet(
        &mut book,
        "DAFTAR OJK CHEKING V1.0",
        &[
            ("NO", 8.),
            ("NO ID", 23.),
            ("NAMA", 34.),
            ("TEMPAT LAHIR", 22.),
            ("KAB/KOTA", 24.),
            ("AO", 21.),
            ("TANGGAL MASUK", 24.),
            ("KODE REFF", 17.),
            ("TANGGAL JADI", 24.),
            ("AO PENERIMA", 21.),
            ("TANGGAL DITERIMA", 24.),
            ("KELENGKAPAN", 18.),
            ("CATATAN", 42.),
            ("TAHAP", 18.),
            ("NO FORMULIR", 26.),
            ("PETUGAS SLIK", 22.),
            ("DIAJUKAN PADA", 24.),
            ("DIPROSES PADA", 24.),
            ("ID PENGAJUAN", 40.),
            ("TANGGAL LAHIR", 16.),
            ("JENIS KELAMIN", 16.),
            ("JENIS ID", 12.),
        ],
    )?;
    let date = Format::new().set_num_format("dd/mm/yyyy hh:mm:ss");
    let text = Format::new().set_num_format("@");
    for (i, e) in rows.iter().enumerate() {
        let y = i as u32 + 1;
        if e.no > 0 {
            sheet.write_number(y, 0, e.no)?;
        }
        sheet.write_string_with_format(y, 1, &e.identity, &text)?;
        for (col, v) in [
            (2, e.name.as_str()),
            (3, &e.birth),
            (4, &e.city),
            (5, &e.ao),
            (7, &e.reference),
            (9, &e.recipient),
            (11, &e.docs),
            (12, &e.note),
            (13, e.stage()),
            (14, &e.batch),
            (15, &e.officer),
            (18, &e.id),
            (19, &dmy_slash(&e.birth_date)),
            (20, match e.gender.as_str() { "L" => "Laki-laki", "P" => "Perempuan", _ => "" }),
            (21, if e.id_type.is_empty() { if e.identity.len() == 15 { "NPWP" } else { "NIK" } } else { &e.id_type }),
        ] {
            if !v.is_empty() {
                sheet.write_string(y, col, v)?;
            }
        }
        for (col, v) in [
            (6, &e.arrived),
            (8, &e.ready),
            (10, &e.received),
            (16, &e.submitted),
            (17, &e.started),
        ] {
            if !v.is_empty() {
                sheet.write_datetime_with_format(
                    y,
                    col,
                    &ExcelDateTime::parse_from_str(v)?,
                    &date,
                )?;
            }
        }
    }
    sheet.set_freeze_panes(1, 3)?;
    sheet.autofilter(0, 0, rows.len() as u32, 21)?;
    sheet.set_landscape().set_print_fit_to_pages(1, 0);
    book.save(path)
}

#[tauri::command(async)]
pub fn export_register(
    handle: AppHandle,
    window: WebviewWindow,
    app: State<App>,
    ids: Vec<String>,
    form: bool,
) -> Result<Option<String>, String> {
    app.staff()?;
    let mut data = app.requests.lock().map_err(|_| "Register terkunci.")?.get()?.clone();
    if form {
        data.rows = data.rows.iter().map(Entry::as_form).collect();
    }
    let lookup: HashMap<_, _> = data.rows.iter().map(|r| (&r.id, r)).collect();
    let rows: Vec<_> = ids
        .iter()
        .filter_map(|id| lookup.get(id).copied())
        .collect();
    if rows.is_empty() {
        return Err("Belum ada pengajuan untuk diekspor.".into());
    }
    let file = if form {
        "Formulir permintaan SLIK.xlsx"
    } else {
        "Rekap pengajuan SLIK.xlsx"
    };
    let choice = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Simpan salinan Excel")
        .set_file_name(file)
        .add_filter("Excel", &["xlsx"])
        .blocking_save_file();
    let Some(dest) = choice.and_then(|c| c.into_path().ok()) else {
        return Ok(None);
    };
    if !dest
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("xlsx"))
    {
        return Err("Gunakan akhiran .xlsx.".into());
    }
    let tmp = dest.with_file_name(format!(
        ".pengajuan-{}-{}.xlsx",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    if write_register(&rows, &tmp).is_err() || fs::rename(&tmp, &dest).is_err() {
        let _ = fs::remove_file(tmp);
        return Err("Excel belum tersimpan. Tutup file tujuan atau pilih nama lain.".into());
    }
    app.log("ekspor-register", &format!("{} baris ke {}", rows.len(), dest.display()));
    Ok(Some(
        dest.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fake() -> Entry {
        Entry {
            id: "req-test-1".into(),
            batch: "F-UJI".into(),
            no: 17,
            identity: "0000000000000077".into(),
            name: "Tes & Contoh".into(),
            birth: "Kota Uji".into(),
            city: "Bogor".into(),
            ao: "AO Uji".into(),
            submitted: "2026-11-10T08:00:00".into(),
            arrived: "2026-11-10T08:04:18".into(),
            reference: "C4".into(),
            ready: "2026-11-10T08:07:22".into(),
            recipient: "Petugas Uji".into(),
            received: "2026-11-10T08:08:00".into(),
            docs: "KTP".into(),
            officer: "Uji".into(),
            note: "Catatan internal".into(),
            ..Entry::default()
        }
    }
    #[test]
    fn id_types() {
        assert!(valid_id("NIK", "3300000000000001"));
        assert!(!valid_id("NIK", "332708311264068"));
        assert!(valid_id("NPWP", "012345678901000") && valid_id("NPWP", "3300000000000001"));
        assert!(valid_id("SIM", "123456789012") && !valid_id("SIM", "12345678901"));
        assert_eq!(norm_id("PASPOR", "a-1234.567"), "A1234567");
        assert!(valid_id("PASPOR", "A1234567") && !valid_id("PASPOR", "ABCDEFG") && !valid_id("PASPOR", "a1234567"));
        assert!(!valid_id("KK", "3300000000000001"));
        assert!(valid_id("", "3300000000000001"), "data lama tanpa jenis tetap terbaca");
        assert!(valid_date("1985-07-31") && !valid_date("1985-13-01") && !valid_date("31-07-1985") && !valid_date("1899-01-01"));
        assert_eq!(dmy_slash("1985-07-31"), "31/07/1985");
    }
    #[test]
    fn revision_identity_and_link() {
        let dir = std::env::temp_dir().join(format!("slik-req-{}", std::process::id()));
        let path = dir.join("pengajuan.json");
        let mut reg = Register::new(Some(path.clone()));
        let x = fake();
        reg.save(0, vec![x.clone()], &[]).unwrap();
        let mut duplicate = x.clone();
        duplicate.id = "try-again".into();
        assert!(reg.save(1, vec![duplicate], &[]).is_err());
        assert!(reg.save(0, vec![x.clone()], &[]).is_err());
        let mut wrong = x;
        wrong.report = "not-found".into();
        assert!(reg.save(1, vec![wrong], &[]).is_err());
        let mut reopened = Register::new(Some(path.clone()));
        let data = reopened.get().unwrap();
        assert_eq!(data.rows.len(), 1);
        assert_eq!(data.rows[0].identity, "0000000000000077");
        assert_eq!(data.revision, 1);
        fs::remove_file(&path).unwrap();
        let _ = fs::remove_dir(dir);
    }
    #[test]
    fn ktp_stored_beside_register_and_not_forgeable() {
        let dir = std::env::temp_dir().join(format!("slik-ktp-{}", std::process::id()));
        let mut reg = Register::new(Some(dir.join("pengajuan.json")));
        let mut x = fake();
        x.id = "P-UJI01".into();
        // isian halaman yang mengaku punya KTP diabaikan
        x.ktp = Some(Ktp { name: "palsu.png".into(), ..Ktp::default() });
        reg.save(0, vec![x.clone()], &[]).unwrap();
        assert!(reg.get().unwrap().rows[0].ktp.is_none());
        let png = b"\x89PNG\r\n\x1a\nuji".to_vec();
        let meta = ktp::check(&png, "ktp uji.png").unwrap();
        let blob = Blob { id: x.id.clone(), meta: meta.clone(), bytes: png.clone() };
        let id = x.id.clone();
        reg.update_ktp(&[], "", vec![blob], move |d| Ok(vec![d.rows.iter().find(|r| r.id == id).cloned().unwrap()])).unwrap();
        assert_eq!(reg.get().unwrap().rows[0].ktp.as_ref(), Some(&meta));
        assert_eq!(fs::read(dir.join("ktp").join("P-UJI01.png")).unwrap(), png);
        // KTP tidak ikut formulir Excel pertukaran
        assert!(reg.get().unwrap().rows[0].as_form().ktp.is_none());
        let _ = fs::remove_dir_all(dir);
    }
    #[test]
    fn purpose_rules() {
        assert!(purpose("  modal  ", "budi").unwrap_err().contains("BUDI"));
        assert_eq!(purpose("  Pembiayaan modal kerja ", "x").unwrap(), "Pembiayaan modal kerja");
        assert!(purpose(&"a".repeat(501), "x").is_err() && purpose(&"a".repeat(500), "x").is_ok());
    }
    #[test]
    fn excel_exchange() {
        let x = fake();
        let form = x.as_form();
        assert!(form.reference.is_empty() && form.officer.is_empty() && form.note.is_empty());
        assert_eq!(form.stage(), "Menunggu SPV");
        assert_eq!(x.stage(), "Diterima marketing");
        let custom = std::env::var_os("REKAP_FIXTURE_DIR");
        let dir = custom
            .as_ref()
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        for (tag, row) in [("form", &form), ("register", &x)] {
            let file = dir.join(if custom.is_some() {
                format!("simulasi-{tag}.xlsx")
            } else {
                format!("tes-slik-{tag}-{}.xlsx", std::process::id())
            });
            write_register(&[row], &file).unwrap();
            let parts = decode_register(fs::read(&file).unwrap()).unwrap();
            assert!(parts.strings.contains("0000000000000077"));
            assert!(parts.sheet.contains("A1:V2"));
            assert_eq!(
                parts.strings.contains("Catatan internal"),
                tag == "register"
            );
            if custom.is_none() {
                fs::remove_file(file).unwrap();
            }
        }
    }
}
