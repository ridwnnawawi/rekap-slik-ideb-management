//! Hasil SLIK dan pengaturan. Mode lokal: satu file di komputer ini. Mode database: tabel slik_laporan dan slik_meta.
use crate::db::{text, Db};
use crate::ideb::Report;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Settings { pub institution: String, pub analyst: String, pub max_dsr: f64, pub max_kol_now: u8, pub max_kol_history: u8 }
impl Default for Settings {
    fn default() -> Self { Self { institution: String::new(), analyst: String::new(), max_dsr: 40.0, max_kol_now: 1, max_kol_history: 2 } }
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Library { pub reports: Vec<Report>, pub settings: Settings }

/// `file` is None when nothing may be written (picture mode).
pub struct Store {
    pub lib: Library,
    pub file: Option<PathBuf>,
    pub notice: Option<String>,
    pub db: Option<Arc<Db>>,
    /// Isi terakhir yang sama dengan database, supaya yang ditulis hanya yang berubah.
    pub synced: HashMap<String, String>,
    pub synced_settings: Option<Settings>,
    pub who: String,
}

impl Store {
    pub fn local(lib: Library, file: Option<PathBuf>, notice: Option<String>) -> Self {
        Self { lib, file, notice, db: None, synced: HashMap::new(), synced_settings: None, who: String::new() }
    }
    pub fn open(file: PathBuf) -> Self {
        let (mut lib, mut notice) = (Library::default(), None);
        match fs::read(&file) {
            Ok(b) => match serde_json::from_slice(&b) {
                Ok(l) => lib = l,
                Err(_) => {
                    // Never write over data we could not read.
                    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
                    let aside = file.with_file_name(format!("library-rusak-{secs}.json"));
                    if fs::rename(&file, &aside).is_err() {
                        return Self::local(lib, None, Some("Data tersimpan tidak bisa dibaca. Perubahan sesi ini tidak akan disimpan.".into()));
                    }
                    notice = Some(format!("Data tersimpan tidak bisa dibaca dan dipindahkan ke {}.", aside.display()));
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Self::local(lib, None, Some("Data tersimpan tidak bisa dibuka. Perubahan sesi ini tidak akan disimpan.".into())),
        }
        Self::local(lib, Some(file), notice)
    }
    /// Memuat dari database. `only` membatasi laporan yang boleh dilihat (marketing/SPV).
    pub fn from_db(db: Arc<Db>, only: Option<HashSet<String>>, who: &str) -> Result<Self, String> {
        let (reports, settings) = db.call(|w| {
            let reports: Vec<(String, String)> = w.rows("SELECT id, data FROM dbo.slik_laporan", &[])?.iter().map(|r| (text(r, 0), text(r, 1))).collect();
            let settings = w.rows("SELECT v FROM dbo.slik_meta WHERE k = 'settings'", &[])?.first().map(|r| text(r, 0));
            Ok((reports, settings))
        })?;
        let mut lib = Library::default();
        let mut synced = HashMap::new();
        for (id, json) in reports {
            if only.as_ref().is_some_and(|o| !o.contains(&id)) {
                continue;
            }
            if let Ok(r) = serde_json::from_str::<Report>(&json) {
                synced.insert(id, json);
                lib.reports.push(r);
            }
        }
        lib.reports.sort_by(|a, b| b.result_date.cmp(&a.result_date));
        lib.settings = settings.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Ok(Self { synced_settings: Some(lib.settings.clone()), lib, file: None, notice: None, db: Some(db), synced, who: who.into() })
    }
    pub fn save(&mut self) -> Result<(), String> {
        if let Some(db) = self.db.clone() {
            return self.save_db(&db);
        }
        let Some(file) = &self.file else { return Ok(()) };
        let go = || -> std::io::Result<()> {
            if let Some(d) = file.parent() { fs::create_dir_all(d)?; }
            let tmp = file.with_extension("tmp");
            fs::write(&tmp, serde_json::to_vec(&self.lib)?)?;
            fs::rename(&tmp, file)
        };
        go().map_err(|e| format!("Data tidak bisa disimpan: {e}"))
    }
    fn save_db(&mut self, db: &Db) -> Result<(), String> {
        let mut upsert = vec![];
        let mut keep = HashSet::new();
        for r in self.lib.reports.iter().filter(|r| !r.sample) {
            keep.insert(r.id.clone());
            let json = serde_json::to_string(r).map_err(|e| e.to_string())?;
            if self.synced.get(&r.id) != Some(&json) {
                upsert.push((r.id.clone(), r.name.clone(), json));
            }
        }
        let gone: Vec<String> = self.synced.keys().filter(|k| !keep.contains(*k)).cloned().collect();
        let settings = (self.synced_settings.as_ref() != Some(&self.lib.settings)).then(|| serde_json::to_string(&self.lib.settings).unwrap());
        if upsert.is_empty() && gone.is_empty() && settings.is_none() {
            return Ok(());
        }
        let (u2, g2, s2, who) = (upsert.clone(), gone.clone(), settings.clone(), self.who.clone());
        db.call(move |w| {
            w.tx(|w| {
                for (id, name, json) in &u2 {
                    w.exec(
                        "UPDATE dbo.slik_laporan SET nama = @P2, data = @P3, diubah = SYSDATETIME(), diubah_oleh = @P4 WHERE id = @P1;
                         IF @@ROWCOUNT = 0 INSERT dbo.slik_laporan(id, nama, data, diubah_oleh) VALUES (@P1, @P2, @P3, @P4)",
                        &[id, name, json, &who],
                    )?;
                }
                for id in &g2 {
                    w.exec("DELETE dbo.slik_berkas WHERE laporan = @P1; DELETE dbo.slik_laporan WHERE id = @P1", &[id])?;
                }
                if let Some(s) = &s2 {
                    w.exec("UPDATE dbo.slik_meta SET v = @P1 WHERE k = 'settings'; IF @@ROWCOUNT = 0 INSERT dbo.slik_meta(k, v) VALUES ('settings', @P1)", &[s])?;
                }
                Ok(())
            })
        })
        .map_err(|e| format!("Data belum tersimpan ke database: {e}"))?;
        for (id, _, json) in upsert {
            self.synced.insert(id, json);
        }
        for id in gone {
            self.synced.remove(&id);
        }
        if settings.is_some() {
            self.synced_settings = Some(self.lib.settings.clone());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn keeps_data_and_sets_broken_files_aside() {
        let dir = std::env::temp_dir().join(format!("idebrecap-store-{}", std::process::id()));
        let file = dir.join("library.json");
        let mut s = Store::open(file.clone());
        s.lib.reports = crate::sample::reports();
        s.save().unwrap();
        assert_eq!(Store::open(file.clone()).lib.reports.len(), 5);
        fs::write(&file, "{rusak").unwrap();
        let again = Store::open(file);
        assert!(again.notice.is_some() && again.lib.reports.is_empty());
        assert!(fs::read_dir(&dir).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().contains("rusak")));
        fs::remove_dir_all(dir).unwrap();
    }
}
