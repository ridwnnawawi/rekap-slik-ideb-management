//! Pengguna, sandi, sesi masuk, dan log aktivitas (mode database kantor).
use crate::db::{int, text, Db};
use serde::{Deserialize, Serialize};

pub const PERAN: [&str; 4] = ["admin", "petugas", "spv", "marketing"];
const ITER: u32 = 120_000;
const BATAS_GAGAL: i64 = 5;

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

const COLS: &str = "login, nama, peran, ao, spv, CAST(aktif AS int), CAST(ganti_sandi AS int), gagal, ISNULL(CONVERT(varchar(19), masuk_terakhir, 120), ''), sandi";
fn row(r: &tiberius::Row) -> User {
    User {
        login: text(r, 0),
        nama: text(r, 1),
        peran: text(r, 2),
        ao: text(r, 3),
        spv: text(r, 4),
        aktif: int(r, 5) == 1,
        ganti_sandi: int(r, 6) == 1,
        terkunci: int(r, 7) >= BATAS_GAGAL,
        masuk_terakhir: text(r, 8),
    }
}

pub fn log(db: &Db, login: &str, aksi: &str, rincian: &str) {
    let (l, a, r, p) = (login.to_string(), aksi.to_string(), rincian.chars().take(2000).collect::<String>(), pc());
    let _ = db.call(move |w| w.exec("INSERT dbo.slik_log(login, pc, aksi, rincian) VALUES (@P1, @P2, @P3, @P4)", &[&l, &p, &a, &r]));
}

pub fn login(db: &Db, login: &str, sandi: &str) -> Result<User, String> {
    let l = login.trim().to_lowercase();
    if l.is_empty() || sandi.is_empty() {
        return Err("Isi nama pengguna dan sandi.".into());
    }
    let (l2, s2) = (l.clone(), sandi.to_string());
    let r = db.call(move |w| {
        let rows = w.rows(&format!("SELECT {COLS} FROM dbo.slik_pengguna WHERE login = @P1"), &[&l2])?;
        let Some(r) = rows.first() else { return Ok(Err("Nama pengguna atau sandi salah.".to_string())) };
        let u = row(r);
        if !u.aktif {
            return Ok(Err("Akun ini dinonaktifkan. Hubungi admin.".into()));
        }
        if u.terkunci {
            return Ok(Err("Akun terkunci karena sandi salah 5 kali. Minta admin membuka kunci.".into()));
        }
        if !verify(&s2, &text(r, 9)) {
            w.exec("UPDATE dbo.slik_pengguna SET gagal = gagal + 1 WHERE login = @P1", &[&l2])?;
            return Ok(Err("Nama pengguna atau sandi salah.".into()));
        }
        w.exec("UPDATE dbo.slik_pengguna SET gagal = 0, masuk_terakhir = SYSDATETIME() WHERE login = @P1", &[&l2])?;
        Ok(Ok(u))
    })?;
    match &r {
        Ok(u) => log(db, &u.login, "masuk", &format!("Masuk dari {}", pc())),
        Err(e) => log(db, &l, "masuk-gagal", e),
    }
    r
}

pub fn change_password(db: &Db, login: &str, old: &str, new: &str) -> Result<(), String> {
    let h = hash(new)?;
    let (l, o) = (login.to_string(), old.to_string());
    db.call(move |w| {
        let rows = w.rows("SELECT sandi FROM dbo.slik_pengguna WHERE login = @P1", &[&l])?;
        if !rows.first().is_some_and(|r| verify(&o, &text(r, 0))) {
            return Err("Sandi lama salah.".into());
        }
        w.exec("UPDATE dbo.slik_pengguna SET sandi = @P2, ganti_sandi = 0 WHERE login = @P1", &[&l, &h])?;
        Ok(())
    })?;
    log(db, login, "ganti-sandi", "Sandi diganti sendiri");
    Ok(())
}

pub fn get(db: &Db, login: &str) -> Result<Option<User>, String> {
    let l = login.to_string();
    db.call(move |w| Ok(w.rows(&format!("SELECT {COLS} FROM dbo.slik_pengguna WHERE login = @P1"), &[&l])?.first().map(row)))
}
pub fn list(db: &Db) -> Result<Vec<User>, String> {
    db.call(|w| Ok(w.rows(&format!("SELECT {COLS} FROM dbo.slik_pengguna ORDER BY peran, nama"), &[])?.iter().map(row).collect()))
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
    let x = u.clone();
    db.call(move |w| {
        w.tx(|w| {
            if x.peran == "marketing" {
                let ok = w.rows("SELECT 1 FROM dbo.slik_pengguna WHERE login = @P1 AND peran = 'spv' AND aktif = 1", &[&x.spv])?;
                if ok.is_empty() {
                    return Err("SPV yang dipilih tidak ditemukan atau tidak aktif.".into());
                }
            }
            let exists = !w.rows("SELECT 1 FROM dbo.slik_pengguna WHERE login = @P1", &[&x.login])?.is_empty();
            if baru && exists {
                return Err("Nama pengguna sudah dipakai.".into());
            }
            if !baru && !exists {
                return Err("Pengguna tidak ditemukan.".into());
            }
            if !baru && x.peran != "spv" {
                let team = w.rows("SELECT COUNT(*) FROM dbo.slik_pengguna WHERE spv = @P1 AND aktif = 1", &[&x.login])?;
                if team.first().map(|r| int(r, 0)).unwrap_or(0) > 0 {
                    return Err("Pengguna ini masih menjadi SPV marketing aktif. Pindahkan timnya dulu.".into());
                }
            }
            let aktif = x.aktif as i32;
            if baru {
                w.exec(
                    "INSERT dbo.slik_pengguna(login, nama, peran, ao, spv, sandi, aktif, ganti_sandi) VALUES (@P1, @P2, @P3, @P4, @P5, @P6, @P7, 1)",
                    &[&x.login, &x.nama, &x.peran, &x.ao, &x.spv, h.as_ref().unwrap(), &aktif],
                )?;
            } else {
                w.exec("UPDATE dbo.slik_pengguna SET nama = @P2, peran = @P3, ao = @P4, spv = @P5, aktif = @P6 WHERE login = @P1", &[&x.login, &x.nama, &x.peran, &x.ao, &x.spv, &aktif])?;
                if let Some(h) = &h {
                    w.exec("UPDATE dbo.slik_pengguna SET sandi = @P2, ganti_sandi = 1, gagal = 0 WHERE login = @P1", &[&x.login, h])?;
                }
            }
            Ok(())
        })
    })?;
    let what = if baru { "pengguna-baru" } else { "ubah-pengguna" };
    log(db, &by.login, what, &format!("{} ({}, {}{}{}){}", u.login, u.nama, u.peran, if u.ao.is_empty() { String::new() } else { format!(", AO {}", u.ao) }, if u.spv.is_empty() { String::new() } else { format!(", SPV {}", u.spv) }, if !baru && sandi.is_some() { " · sandi diatur ulang" } else { "" }));
    Ok(())
}
pub fn unlock(db: &Db, by: &User, login: &str) -> Result<(), String> {
    let l = login.to_string();
    db.call(move |w| w.exec("UPDATE dbo.slik_pengguna SET gagal = 0 WHERE login = @P1", &[&l]).map(|_| ()))?;
    log(db, &by.login, "buka-kunci", login);
    Ok(())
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
        let like = format!("%{}%", q.trim());
        Ok(w.rows(
            "SELECT TOP (@P2) CONVERT(varchar(19), waktu, 120), login, pc, aksi, rincian FROM dbo.slik_log WHERE (@P1 = '%%' OR login LIKE @P1 OR aksi LIKE @P1 OR rincian LIKE @P1) ORDER BY id DESC",
            &[&like, &limit],
        )?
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
