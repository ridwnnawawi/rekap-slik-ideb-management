//! Pengguna, sandi, sesi masuk, dan log aktivitas (mode database kantor).
use crate::db::{int, text, Db};
use serde::{Deserialize, Serialize};

pub const PERAN: [&str; 4] = ["admin", "petugas", "spv", "marketing"];
const ITER: u32 = 120_000;

#[derive(Clone, Serialize, Deserialize, Default, Debug)]
#[serde(default)]
pub struct User {
    pub login: String,
    pub nama: String,
    pub peran: String,
    /// Nama AO seperti di register (kolom AO). Untuk marketing.
    pub ao: String,
    /// Login SPV atasan. Untuk marketing.
    pub spv: String,
    pub aktif: bool,
    pub ganti_sandi: bool,
    pub terkunci: bool,
    pub masuk_terakhir: String,
}
impl User {
    pub fn lokal() -> User {
        User { login: "lokal".into(), nama: "Komputer ini".into(), peran: "admin".into(), aktif: true, ..Default::default() }
    }
    pub fn is(&self, peran: &[&str]) -> bool {
        peran.contains(&self.peran.as_str())
    }
    pub fn staff(&self) -> bool {
        self.is(&["admin", "petugas"])
    }
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
pub fn hash(sandi: &str) -> Result<String, String> {
    check_new(sandi)?;
    let mut salt = [0u8; 16];
    getrandom::getrandom(&mut salt).map_err(|_| "Gagal membuat garam sandi.")?;
    let mut out = [0u8; 32];
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(sandi.as_bytes(), &salt, ITER, &mut out);
    Ok(format!("pbkdf2${ITER}${}${}", hex(&salt), hex(&out)))
}
#[cfg(test)]
fn verify(sandi: &str, stored: &str) -> bool {
    let p: Vec<_> = stored.split('$').collect();
    if p.len() != 4 || p[0] != "pbkdf2" {
        return false;
    }
    let (Ok(iter), Some(salt), Some(want)) = (p[1].parse::<u32>(), unhex(p[2]), unhex(p[3])) else { return false };
    let mut out = vec![0u8; want.len()];
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(sandi.as_bytes(), &salt, iter, &mut out);
    out.len() == want.len() && out.iter().zip(&want).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0
}
/// Kunci PBKDF2 (hex) yang dibandingkan server dengan hash tersimpan; sandi tidak pernah dikirim.
fn derive(sandi: &str, iter: u32, salt_hex: &str) -> Result<String, String> {
    let salt = unhex(salt_hex).filter(|s| !s.is_empty()).ok_or("Data masuk dari server tidak dikenal.")?;
    if !(1_000..=10_000_000).contains(&iter) {
        return Err("Data masuk dari server tidak dikenal.".into());
    }
    let mut out = [0u8; 32];
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(sandi.as_bytes(), &salt, iter, &mut out);
    Ok(hex(&out))
}
fn unhex(s: &str) -> Option<Vec<u8>> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}
pub fn check_new(sandi: &str) -> Result<(), String> {
    if sandi.chars().count() < 8 || !sandi.chars().any(|c| c.is_ascii_digit()) || !sandi.chars().any(|c| c.is_alphabetic()) {
        return Err("Sandi minimal 8 karakter dan berisi huruf serta angka.".into());
    }
    Ok(())
}
pub fn pc() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_default()
}

/// Kolom pengguna dari prosedur api.* (mulai indeks `o`): login, nama, peran, ao, spv, aktif, ganti_sandi, terkunci, masuk_terakhir.
fn row_at(r: &tiberius::Row, o: usize) -> User {
    User {
        login: text(r, o),
        nama: text(r, o + 1),
        peran: text(r, o + 2),
        ao: text(r, o + 3),
        spv: text(r, o + 4),
        aktif: int(r, o + 5) == 1,
        ganti_sandi: int(r, o + 6) == 1,
        terkunci: int(r, o + 7) == 1,
        masuk_terakhir: text(r, o + 8),
    }
}
fn row(r: &tiberius::Row) -> User {
    row_at(r, 0)
}

/// Catatan aktivitas ditulis server (api.catat). Login aplikasi tidak bisa mengubah atau menghapus log.
pub fn log(db: &Db, _login: &str, aksi: &str, rincian: &str) {
    if db.token().is_empty() {
        return;
    }
    let (a, r, p) = (aksi.to_string(), rincian.chars().take(2000).collect::<String>(), pc());
    let _ = db.call(move |w| w.api("catat", &[&p, &a, &r]));
}

fn challenge(w: &mut crate::db::Worker, login: &str) -> Result<(u32, String), String> {
    let l = login.to_string();
    let rows = w.call_api("masuk_tantangan", &[&l])?;
    let r = rows.first().ok_or("Server tidak menjawab.")?;
    Ok((int(r, 0) as u32, text(r, 1)))
}

/// Masuk: server memberi garam PBKDF2, aplikasi menghitung kunci, server membandingkan dan membuat token sesi (30 menit, diperpanjang saat dipakai).
pub fn login(db: &Db, login: &str, sandi: &str) -> Result<User, String> {
    let l = login.trim().to_lowercase();
    if l.is_empty() || sandi.is_empty() {
        return Err("Isi nama pengguna dan sandi.".into());
    }
    let s2 = sandi.to_string();
    let (token, user) = db.call(move |w| {
        let (iter, salt) = challenge(w, &l)?;
        let key = derive(&s2, iter, &salt)?;
        let p = pc();
        let rows = w.call_api("masuk", &[&l, &key, &p])?;
        let r = rows.first().ok_or("Server tidak menjawab.")?;
        Ok((text(r, 0), row_at(r, 1)))
    })?;
    db.set_token(&token);
    Ok(user)
}
pub fn logout(db: &Db) {
    let p = pc();
    let _ = db.call(move |w| w.api("keluar", &[&p]));
    db.set_token("");
}

pub fn change_password(db: &Db, login: &str, old: &str, new: &str) -> Result<(), String> {
    let h = hash(new)?;
    let (l, o) = (login.to_string(), old.to_string());
    db.call(move |w| {
        let (iter, salt) = challenge(w, &l)?;
        let key = derive(&o, iter, &salt)?;
        let p = pc();
        w.api("ganti_sandi", &[&key, &h, &p]).map(|_| ())
    })
}

/// Data pengguna yang sedang masuk (dibaca ulang dari server: peran dan status aktif terbaru).
pub fn me(db: &Db) -> Result<Option<User>, String> {
    db.call(|w| Ok(w.api("saya", &[])?.first().map(row)))
}
pub fn list(db: &Db) -> Result<Vec<User>, String> {
    db.call(|w| Ok(w.api("pengguna_daftar", &[])?.iter().map(row).collect()))
}

/// Admin menambah atau mengubah pengguna. `sandi` diisi saat membuat baru atau mengatur ulang sandi.
pub fn save(db: &Db, by: &User, u: User, sandi: Option<String>, baru: bool) -> Result<(), String> {
    let mut u = u;
    u.login = u.login.trim().to_lowercase();
    u.nama = u.nama.trim().to_string();
    u.ao = u.ao.trim().to_string();
    u.spv = u.spv.trim().to_lowercase();
    if u.login.is_empty() || u.login.len() > 50 || !u.login.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err("Nama pengguna hanya huruf, angka, titik, garis bawah atau tanda hubung.".into());
    }
    if u.nama.is_empty() || !PERAN.contains(&u.peran.as_str()) {
        return Err("Isi nama lengkap dan pilih peran.".into());
    }
    if u.peran == "marketing" && (u.ao.is_empty() || u.spv.is_empty()) {
        return Err("Marketing wajib punya nama AO (seperti di register) dan SPV.".into());
    }
    if u.peran != "marketing" {
        u.spv.clear();
    }
    if u.login == by.login && (!u.aktif || u.peran != "admin") {
        return Err("Anda tidak bisa menonaktifkan atau menurunkan peran akun sendiri.".into());
    }
    let h = match &sandi {
        Some(s) if !s.is_empty() => Some(hash(s)?),
        _ if baru => return Err("Isi sandi awal untuk pengguna baru.".into()),
        _ => None,
    };
    // Aturan yang mengikat (admin saja, SPV ada, tidak menurunkan diri sendiri) diperiksa lagi di api.pengguna_simpan.
    let _ = by;
    let rincian = format!("{} ({}, {}{}{}){}", u.login, u.nama, u.peran, if u.ao.is_empty() { String::new() } else { format!(", AO {}", u.ao) }, if u.spv.is_empty() { String::new() } else { format!(", SPV {}", u.spv) }, if !baru && sandi.is_some() { " · sandi diatur ulang" } else { "" });
    let x = u.clone();
    let hash = h.unwrap_or_default();
    db.call(move |w| {
        let (aktif, baru, p) = (x.aktif as i32, baru as i32, pc());
        w.api("pengguna_simpan", &[&x.login, &x.nama, &x.peran, &x.ao, &x.spv, &aktif, &hash, &baru, &p, &rincian]).map(|_| ())
    })
}
pub fn unlock(db: &Db, _by: &User, login: &str) -> Result<(), String> {
    let l = login.to_string();
    db.call(move |w| {
        let p = pc();
        w.api("pengguna_buka", &[&l, &p]).map(|_| ())
    })
}

#[derive(Serialize)]
pub struct LogRow {
    pub waktu: String,
    pub login: String,
    pub pc: String,
    pub aksi: String,
    pub rincian: String,
}
pub fn read_log(db: &Db, q: String, limit: i32) -> Result<Vec<LogRow>, String> {
    db.call(move |w| {
        let q = q.trim().chars().take(200).collect::<String>();
        Ok(w.api("log_baca", &[&q, &limit])?
        .iter()
        .map(|r| LogRow { waktu: text(r, 0), login: text(r, 1), pc: text(r, 2), aksi: text(r, 3), rincian: text(r, 4) })
        .collect())
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn password_hash() {
        let h = super::hash("rahasia123").unwrap();
        assert!(super::verify("rahasia123", &h) && !super::verify("rahasia124", &h));
        assert!(super::hash("pendek1").is_err() && super::hash("tanpaangka").is_err());
    }
}
