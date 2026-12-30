//! Database kantor (SQL Server). Satu thread pekerja memegang koneksi; perintah lain menitipkan pekerjaan ke sana.
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex},
};
use tiberius::{AuthMethod, Client, Config, EncryptionLevel, Row, ToSql};
use tokio::net::TcpStream;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

#[derive(Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(default)]
pub struct Conn {
    pub server: String,
    pub database: String,
    /// "sql" atau "win"
    pub auth: String,
    pub user: String,
    /// sandi SQL terenkripsi DPAPI (hex). Tidak pernah dikirim ke halaman.
    pub secret: String,
    /// Server lama (SQL 2008 R2 tanpa TLS 1.2): izinkan koneksi tanpa enkripsi. Hanya bila admin memilihnya.
    pub plain: bool,
}
impl Conn {
    pub fn load(file: &Path) -> Option<Conn> {
        let c: Conn = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
        (!c.server.is_empty() && !c.database.is_empty()).then_some(c)
    }
    pub fn save(&self, file: &Path) -> Result<(), String> {
        if let Some(d) = file.parent() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        std::fs::write(file, serde_json::to_vec_pretty(self).unwrap()).map_err(|e| format!("Koneksi tidak bisa disimpan: {e}"))
    }
    pub fn label(&self) -> String {
        format!("{} / {}", self.server, self.database)
    }
}

type Sql = Client<Compat<TcpStream>>;
pub struct Worker {
    rt: tokio::runtime::Runtime,
    client: Option<Sql>,
    conn: Conn,
    token: Arc<Mutex<String>>,
}
type Job = Box<dyn FnOnce(&mut Worker) + Send>;
pub struct Db {
    tx: Mutex<mpsc::Sender<Job>>,
    pub conn: Conn,
    /// Token sesi dari api.masuk; setiap prosedur api.* memeriksanya di server.
    token: Arc<Mutex<String>>,
}

fn target(server: &str) -> (String, Option<u16>, Option<String>) {
    // Awalan protokol gaya SSMS (tcp:, lpc:, np:) tidak dipakai di sini; semua lewat TCP.
    let s = server.trim();
    let s = match s.split_once(':') {
        Some((pre, rest)) if ["tcp", "lpc", "np"].contains(&pre.to_ascii_lowercase().as_str()) => rest,
        _ => s,
    };
    let fix = |h: &str| match h.trim() {
        "." | "(local)" | "" => "localhost".to_string(),
        h => h.to_string(),
    };
    if let Some((h, p)) = s.split_once(',') {
        return (fix(h), p.trim().parse().ok(), None);
    }
    if let Some((h, i)) = s.split_once('\\') {
        return (fix(h), None, Some(i.trim().to_string()));
    }
    (fix(s), Some(1433), None)
}

async fn open(conn: &Conn, database: Option<&str>, level: EncryptionLevel) -> Result<Sql, String> {
    let (host, port, instance) = target(&conn.server);
    let mut cfg = Config::new();
    cfg.host(&host);
    if let Some(p) = port {
        cfg.port(p);
    }
    if let Some(i) = &instance {
        cfg.instance_name(i);
    }
    if let Some(d) = database {
        cfg.database(d);
    }
    cfg.application_name("Rekap SLIK & Ideb Management");
    // Sertifikat server tidak diverifikasi (umumnya self-signed di kantor), tetapi isi koneksi tetap dienkripsi TLS.
    cfg.trust_cert();
    cfg.encryption(level);
    if conn.auth == "win" {
        #[cfg(windows)]
        cfg.authentication(AuthMethod::Integrated);
    } else {
        cfg.authentication(AuthMethod::sql_server(&conn.user, secret::reveal(&conn.secret)?));
    }
    let tcp = if instance.is_some() {
        use tiberius::SqlBrowser;
        tokio::time::timeout(std::time::Duration::from_secs(10), TcpStream::connect_named(&cfg))
            .await
            .map_err(|_| "Server tidak menjawab (10 detik).".to_string())?
            .map_err(|e| format!("Nama instance tidak ditemukan: {e}"))?
    } else {
        tokio::time::timeout(std::time::Duration::from_secs(10), TcpStream::connect(cfg.get_addr()))
            .await
            .map_err(|_| "Server tidak menjawab (10 detik). Periksa alamat dan port.".to_string())?
            .map_err(|e| format!("Server tidak bisa dihubungi: {e}"))?
    };
    tcp.set_nodelay(true).ok();
    Client::connect(cfg, tcp.compat_write()).await.map_err(|e| e.to_string())
}

/// Seluruh koneksi wajib terenkripsi TLS. Tanpa enkripsi hanya bila admin mencentang "server lama" (Conn::plain).
async fn connect(conn: &Conn, database: Option<&str>) -> Result<Sql, String> {
    // Jaringan kantor kadang memutus sambungan baru; coba ulang sebentar sebelum menyerah.
    let mut last = String::new();
    for i in 0..4 {
        match connect_once(conn, database).await {
            Ok(c) => return Ok(c),
            Err(e) if e.contains("10054") || e.contains("forcibly closed") || e.contains("reset by peer") => {
                last = e;
                tokio::time::sleep(std::time::Duration::from_millis(500 * (i + 1))).await;
            }
            Err(e) => return Err(e),
        }
    }
    Err(friendly(&last))
}
async fn connect_once(conn: &Conn, database: Option<&str>) -> Result<Sql, String> {
    if conn.plain {
        return open(conn, database, EncryptionLevel::NotSupported).await.map_err(|e| friendly(&e));
    }
    match open(conn, database, EncryptionLevel::Required).await {
        Ok(c) => Ok(c),
        Err(e) if e.contains("TLS") || e.contains("tls") || e.contains("handshake") || e.contains("SSL") || e.contains("ncrypt") || e.contains("encrypt") => Err(format!(
            "Koneksi terenkripsi ke server gagal ({}). Pasang update TLS 1.2 di SQL Server, atau untuk server lama centang \"Server lama tanpa enkripsi\" di Pengaturan koneksi.",
            friendly(&e)
        )),
        Err(e) => Err(friendly(&e)),
    }
}
/// Pesan RAISERROR dari prosedur api.* (kode 50000) ditampilkan apa adanya.
pub fn friendly(e: &str) -> String {
    if let Some(i) = e.find("Token error: '") {
        let rest = &e[i + 14..];
        if let Some(j) = rest.find("' on server") {
            if e.contains("code: 50000") {
                return rest[..j].to_string();
            }
        }
    }
    if e.contains("Could not find stored procedure 'api.") {
        return "Database belum diperbarui untuk versi aplikasi ini. Admin: buka Pengaturan koneksi (Atur koneksi), isi login admin SQL, lalu klik Siapkan komputer ini sekali.".into();
    }
    if e.contains("permission was denied") {
        return "Login database ini tidak punya izin. Jalankan Siapkan komputer ini dengan login admin SQL.".into();
    }
    if e.contains("Login failed") || e.contains("18456") {
        return "Login SQL atau sandi salah.".into();
    }
    if e.contains("4060") || e.contains("Cannot open database") {
        return "Database tidak ditemukan atau login tidak punya akses ke database itu.".into();
    }
    e.to_string()
}

impl Worker {
    fn client(&mut self) -> Result<&mut Sql, String> {
        if self.client.is_none() {
            let c = self.rt.block_on(connect(&self.conn, Some(&self.conn.database)))?;
            self.client = Some(c);
        }
        Ok(self.client.as_mut().unwrap())
    }
    fn fail(&mut self, e: tiberius::error::Error) -> String {
        // Koneksi putus: buang supaya perintah berikutnya menyambung ulang.
        if matches!(e, tiberius::error::Error::Io { .. }) {
            self.client = None;
        }
        friendly(&e.to_string())
    }
    pub fn rows(&mut self, sql: &str, p: &[&dyn ToSql]) -> Result<Vec<Row>, String> {
        self.client()?;
        let Worker { rt, client, .. } = self;
        let c = client.as_mut().unwrap();
        let r = rt.block_on(async { c.query(sql, p).await?.into_first_result().await });
        r.map_err(|e| self.fail(e))
    }
    pub fn exec(&mut self, sql: &str, p: &[&dyn ToSql]) -> Result<u64, String> {
        self.client()?;
        let Worker { rt, client, .. } = self;
        let c = client.as_mut().unwrap();
        let r = rt.block_on(async { c.execute(sql, p).await.map(|x| x.total()) });
        r.map_err(|e| self.fail(e))
    }
    pub fn batch(&mut self, sql: &str) -> Result<(), String> {
        self.client()?;
        let Worker { rt, client, .. } = self;
        let c = client.as_mut().unwrap();
        let r = rt.block_on(async { c.simple_query(sql).await?.into_results().await.map(|_| ()) });
        r.map_err(|e| self.fail(e))
    }
    /// Memanggil prosedur api.<name> dengan token sesi sebagai parameter pertama.
    pub fn api(&mut self, name: &str, args: &[&dyn ToSql]) -> Result<Vec<Row>, String> {
        let token = self.token.lock().map(|t| t.clone()).unwrap_or_default();
        let mut p: Vec<&dyn ToSql> = vec![&token];
        p.extend_from_slice(args);
        self.call_api(name, &p)
    }
    /// Prosedur api.* tanpa token (masuk, tantangan, status).
    pub fn call_api(&mut self, name: &str, p: &[&dyn ToSql]) -> Result<Vec<Row>, String> {
        debug_assert!(name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'));
        let list: Vec<String> = (1..=p.len()).map(|i| format!("@P{i}")).collect();
        self.rows(&format!("EXEC api.{name} {}", list.join(", ")), p)
    }
    /// Menjalankan `f` dalam satu transaksi; gagal = semua dibatalkan.
    pub fn tx<T>(&mut self, f: impl FnOnce(&mut Worker) -> Result<T, String>) -> Result<T, String> {
        self.batch("SET XACT_ABORT ON; BEGIN TRAN")?;
        match f(self) {
            Ok(v) => {
                self.batch("COMMIT")?;
                Ok(v)
            }
            Err(e) => {
                let _ = self.batch("IF @@TRANCOUNT > 0 ROLLBACK");
                Err(e)
            }
        }
    }
}

pub fn text(r: &Row, i: usize) -> String {
    r.try_get::<&str, _>(i).ok().flatten().unwrap_or_default().to_string()
}
pub fn int(r: &Row, i: usize) -> i64 {
    if let Ok(Some(v)) = r.try_get::<i32, _>(i) {
        return v as i64;
    }
    if let Ok(Some(v)) = r.try_get::<i64, _>(i) {
        return v;
    }
    if let Ok(Some(v)) = r.try_get::<bool, _>(i) {
        return v as i64;
    }
    if let Ok(Some(v)) = r.try_get::<u8, _>(i) {
        return v as i64;
    }
    0
}
pub fn bytes(r: &Row, i: usize) -> Vec<u8> {
    r.try_get::<&[u8], _>(i).ok().flatten().map(<[u8]>::to_vec).unwrap_or_default()
}

impl Db {
    pub fn start(conn: Conn) -> Db {
        let (tx, rx) = mpsc::channel::<Job>();
        let c = conn.clone();
        let token = Arc::new(Mutex::new(String::new()));
        let t2 = token.clone();
        std::thread::Builder::new()
            .name("slik-db".into())
            .spawn(move || {
                let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().expect("runtime");
                let mut w = Worker { rt, client: None, conn: c, token: t2 };
                while let Ok(job) = rx.recv() {
                    job(&mut w);
                }
            })
            .expect("thread database");
        Db { tx: Mutex::new(tx), conn, token }
    }
    pub fn set_token(&self, t: &str) {
        if let Ok(mut x) = self.token.lock() {
            *x = t.to_string();
        }
    }
    pub fn token(&self) -> String {
        self.token.lock().map(|t| t.clone()).unwrap_or_default()
    }
    pub fn call<T: Send + 'static>(&self, f: impl FnOnce(&mut Worker) -> Result<T, String> + Send + 'static) -> Result<T, String> {
        let (s, r) = mpsc::channel();
        self.tx
            .lock()
            .map_err(|_| "Database terkunci.")?
            .send(Box::new(move |w| {
                let _ = s.send(f(w));
            }))
            .map_err(|_| "Koneksi database berhenti. Buka ulang aplikasi.")?;
        r.recv().map_err(|_| "Koneksi database berhenti. Buka ulang aplikasi.".to_string())?
    }
}

#[derive(Serialize)]
pub struct Probe {
    pub ok: bool,
    pub message: String,
    pub version: String,
    pub databases: Vec<String>,
    pub exists: bool,
    pub ready: bool,
    pub users: i64,
    /// Versi skema tabel/prosedur (2 = akses lewat api.*, 3 = lampiran KTP). Di bawah SKEMA = perlu Siapkan database ulang.
    pub skema: i64,
    /// Login sysadmin/db_owner: tidak boleh disimpan sebagai login harian PC pemakai.
    pub kuat: bool,
}

/// Menjalankan pekerjaan async di thread sendiri (perintah Tauri sudah berjalan di dalam runtime).
fn alone<T: Send + 'static>(f: impl FnOnce(&tokio::runtime::Runtime) -> T + Send + 'static) -> Result<T, String> {
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?;
        Ok(f(&rt))
    })
    .join()
    .map_err(|_| "Pekerjaan database terhenti.".to_string())?
}

/// Cek koneksi: login ke server, daftar database, dan apakah tabel aplikasi sudah ada.
pub fn probe(conn: &Conn) -> Probe {
    let c = conn.clone();
    alone(move |rt| probe_in(rt, &c)).unwrap_or_else(|e| Probe { ok: false, message: e, version: String::new(), databases: vec![], exists: false, ready: false, users: 0, skema: 0, kuat: false })
}
fn probe_in(rt: &tokio::runtime::Runtime, conn: &Conn) -> Probe {
    let mut p = Probe { ok: false, message: String::new(), version: String::new(), databases: vec![], exists: false, ready: false, users: 0, skema: 0, kuat: false };
    let r: Result<(), String> = rt.block_on(async {
        let mut c = connect(conn, Some("master")).await?;
        let rows = c
            .simple_query("SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(40)), SUSER_SNAME(), CAST(ISNULL(IS_SRVROLEMEMBER('sysadmin'), 0) | ISNULL(IS_SRVROLEMEMBER('dbcreator'), 0) AS int); SELECT name FROM sys.databases WHERE database_id > 4 AND state = 0 ORDER BY name")
            .await
            .map_err(|e| e.to_string())?
            .into_results()
            .await
            .map_err(|e| e.to_string())?;
        p.version = rows[0].first().map(|r| text(r, 0)).unwrap_or_default();
        let login = rows[0].first().map(|r| text(r, 1)).unwrap_or_default();
        // Login yang bisa membuat database dipakai untuk menyiapkan saja, tidak untuk sehari-hari.
        p.kuat = rows[0].first().map(|r| int(r, 2) == 1).unwrap_or(false);
        p.databases = rows[1].iter().map(|r| text(r, 0)).collect();
        p.ok = true;
        p.exists = p.databases.iter().any(|d| d.eq_ignore_ascii_case(&conn.database));
        if conn.database.is_empty() {
            p.message = format!("Terhubung sebagai {login}. Pilih atau ketik nama database.");
            return Ok(());
        }
        if !p.exists {
            p.message = format!("Terhubung sebagai {login}. Database {} belum ada, bisa dibuat saat Siapkan komputer ini.", conn.database);
            return Ok(());
        }
        drop(c);
        let mut c = connect(conn, Some(&conn.database)).await?;
        let r = c
            .simple_query(
                "SELECT CAST(ISNULL(IS_SRVROLEMEMBER('sysadmin'), 0) | ISNULL(IS_MEMBER('db_owner'), 0) AS int),
                        CASE WHEN OBJECT_ID('api.status') IS NOT NULL THEN 2 WHEN OBJECT_ID('dbo.slik_pengguna') IS NOT NULL THEN 1 ELSE 0 END",
            )
            .await
            .map_err(|e| e.to_string())?
            .into_row()
            .await
            .map_err(|e| e.to_string())?;
        p.kuat = p.kuat || r.as_ref().map(|r| int(r, 0) == 1).unwrap_or(false);
        let level = r.as_ref().map(|r| int(r, 1)).unwrap_or(0);
        p.users = -1;
        if level == 2 {
            let s = c.query("EXEC api.status", &[]).await.map_err(|e| friendly(&e.to_string()))?.into_row().await.map_err(|e| friendly(&e.to_string()))?;
            if let Some(s) = s {
                p.skema = text(&s, 0).parse().unwrap_or(0);
                p.users = int(&s, 1);
            }
        } else if level == 1 {
            p.skema = 1;
            let n = c.simple_query("SELECT COUNT(*) FROM dbo.slik_pengguna").await.map_err(|e| e.to_string())?.into_row().await.map_err(|e| e.to_string())?;
            p.users = n.map(|r| int(&r, 0)).unwrap_or(0);
        }
        p.ready = p.skema >= SKEMA;
        p.message = if p.ready {
            format!("Terhubung sebagai {login}. Database siap, {} pengguna terdaftar.", p.users)
        } else if p.skema == 1 {
            format!("Terhubung sebagai {login}. Database versi lama: isi login admin SQL lalu klik Siapkan komputer ini untuk memperbarui keamanannya.")
        } else if p.skema > 1 {
            format!("Terhubung sebagai {login}. Database versi lama (skema {}): isi login admin SQL lalu klik Siapkan komputer ini untuk menambah tabel lampiran KTP.", p.skema)
        } else {
            format!("Terhubung sebagai {login}. Tabel aplikasi belum ada, klik Siapkan komputer ini.")
        };
        Ok(())
    });
    if let Err(e) = r {
        p.ok = false;
        p.message = friendly(&e);
    }
    p
}

/// Versi skema yang dibutuhkan aplikasi ini. 3 = tabel lampiran KTP (dbo.slik_ktp, api.ktp_*).
pub const SKEMA: i64 = 3;
const API: &str = include_str!("api.sql");
const SCHEMA: &str = "
IF OBJECT_ID('dbo.slik_meta') IS NULL CREATE TABLE dbo.slik_meta(k varchar(50) NOT NULL PRIMARY KEY, v nvarchar(max) NOT NULL);
IF OBJECT_ID('dbo.slik_pengguna') IS NULL CREATE TABLE dbo.slik_pengguna(
  login nvarchar(50) NOT NULL PRIMARY KEY, nama nvarchar(100) NOT NULL, peran varchar(10) NOT NULL,
  ao nvarchar(100) NOT NULL DEFAULT '', spv nvarchar(50) NOT NULL DEFAULT '', sandi varchar(200) NOT NULL,
  aktif bit NOT NULL DEFAULT 1, ganti_sandi bit NOT NULL DEFAULT 1, gagal int NOT NULL DEFAULT 0,
  dibuat datetime2(0) NOT NULL DEFAULT SYSDATETIME(), masuk_terakhir datetime2(0) NULL);
IF OBJECT_ID('dbo.slik_pengajuan') IS NULL CREATE TABLE dbo.slik_pengajuan(
  id nvarchar(64) NOT NULL PRIMARY KEY, pembuat nvarchar(50) NOT NULL DEFAULT '', ao nvarchar(100) NOT NULL,
  identitas varchar(22) NOT NULL, laporan nvarchar(400) NOT NULL DEFAULT '', data nvarchar(max) NOT NULL,
  diubah datetime2(0) NOT NULL DEFAULT SYSDATETIME(), diubah_oleh nvarchar(50) NOT NULL DEFAULT '');
IF OBJECT_ID('dbo.slik_laporan') IS NULL CREATE TABLE dbo.slik_laporan(
  id nvarchar(400) NOT NULL PRIMARY KEY, nama nvarchar(300) NOT NULL, data nvarchar(max) NOT NULL,
  diubah datetime2(0) NOT NULL DEFAULT SYSDATETIME(), diubah_oleh nvarchar(50) NOT NULL DEFAULT '');
IF OBJECT_ID('dbo.slik_berkas') IS NULL CREATE TABLE dbo.slik_berkas(
  laporan nvarchar(400) NOT NULL PRIMARY KEY, nama_file nvarchar(260) NOT NULL, isi varbinary(max) NOT NULL,
  ukuran bigint NOT NULL, diunggah datetime2(0) NOT NULL DEFAULT SYSDATETIME(), diunggah_oleh nvarchar(50) NOT NULL DEFAULT '');
IF OBJECT_ID('dbo.slik_log') IS NULL CREATE TABLE dbo.slik_log(
  id bigint IDENTITY(1,1) NOT NULL PRIMARY KEY, waktu datetime2(0) NOT NULL DEFAULT SYSDATETIME(),
  login nvarchar(50) NOT NULL, pc nvarchar(64) NOT NULL, aksi nvarchar(50) NOT NULL, rincian nvarchar(2000) NOT NULL);
IF NOT EXISTS (SELECT 1 FROM dbo.slik_meta WHERE k = 'rev') INSERT dbo.slik_meta(k, v) VALUES ('rev', '0');
IF NOT EXISTS (SELECT 1 FROM dbo.slik_meta WHERE k = 'skema') INSERT dbo.slik_meta(k, v) VALUES ('skema', '1');
";

/// Membuat database (bila belum ada), tabel, prosedur api.*, admin pertama, dan login aplikasi berhak rendah.
/// `app`: (login, sandi) untuk PC pemakai — hanya boleh EXECUTE prosedur api.*, tidak bisa membaca tabel.
pub fn prepare(conn: &Conn, admin: Option<(String, String, String)>, app: Option<(String, String)>) -> Result<(), String> {
    let conn = conn.clone();
    alone(move |rt| prepare_in(rt, &conn, admin, app))?
}
fn prepare_in(rt: &tokio::runtime::Runtime, conn: &Conn, admin: Option<(String, String, String)>, app: Option<(String, String)>) -> Result<(), String> {
    rt.block_on(async {
        let mut m = connect(conn, Some("master")).await?;
        let name = conn.database.replace(']', "]]");
        m.simple_query(format!("IF DB_ID(N'{}') IS NULL CREATE DATABASE [{}]", conn.database.replace('\'', "''"), name))
            .await
            .map_err(|e| format!("Database tidak bisa dibuat: {e}"))?
            .into_results()
            .await
            .map_err(|e| format!("Database tidak bisa dibuat: {e}"))?;
        let login_made = app.clone();
        if let Some((login, pass)) = &app {
            let ok = !login.is_empty() && login.len() <= 50 && login.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_');
            if !ok {
                return Err("Nama login aplikasi hanya huruf, angka, dan garis bawah.".into());
            }
            let (l, pw, d) = (login.clone(), pass.replace('\'', "''"), name.clone());
            m.simple_query(format!(
                "IF SUSER_ID(N'{l}') IS NULL CREATE LOGIN [{l}] WITH PASSWORD = N'{pw}', DEFAULT_DATABASE = [{d}], CHECK_POLICY = ON, CHECK_EXPIRATION = OFF
                 ELSE ALTER LOGIN [{l}] WITH PASSWORD = N'{pw}'"
            ))
            .await
            .map_err(|e| format!("Login aplikasi tidak bisa dibuat: {}", friendly(&e.to_string())))?
            .into_results()
            .await
            .map_err(|e| format!("Login aplikasi tidak bisa dibuat: {}", friendly(&e.to_string())))?;
        }
        drop(m);
        let mut c = connect(conn, Some(&conn.database)).await?;
        c.simple_query(SCHEMA).await.map_err(|e| format!("Tabel tidak bisa dibuat: {e}"))?.into_results().await.map_err(|e| e.to_string())?;
        let api = API.replace("\r\n", "\n");
        for batch in api.split("\nGO\n").filter(|b| !b.trim().is_empty()) {
            c.simple_query(batch).await.map_err(|e| format!("Prosedur tidak bisa dibuat: {e}"))?.into_results().await.map_err(|e| format!("Prosedur tidak bisa dibuat: {e}"))?;
        }
        // Isi kolom baru dari data lama (JSON) supaya penyaringan di server langsung berlaku.
        let old = c.query("SELECT id, data FROM dbo.slik_pengajuan", &[]).await.map_err(|e| e.to_string())?.into_first_result().await.map_err(|e| e.to_string())?;
        for r in &old {
            if let Ok(e) = serde_json::from_str::<crate::requests::Entry>(&text(r, 1)) {
                let (id, spv, tahap, waktu, masuk, no) = (text(r, 0), e.spv.clone(), e.stage_no() as i32, e.when().to_string(), e.arrived.clone(), e.no as i32);
                c.execute("UPDATE dbo.slik_pengajuan SET spv = @P2, tahap = @P3, waktu = @P4, masuk = @P5, nomor = @P6 WHERE id = @P1", &[&id, &spv, &tahap, &waktu, &masuk, &no])
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        if let Some((l, _)) = &login_made {
            let l = l.clone();
            c.simple_query(format!(
                "IF DATABASE_PRINCIPAL_ID(N'{l}') IS NULL CREATE USER [{l}] FOR LOGIN [{l}];
                 EXEC sp_addrolemember N'slik_app_role', N'{l}';
                 IF IS_ROLEMEMBER('db_owner', N'{l}') = 1 EXEC sp_droprolemember N'db_owner', N'{l}';"
            ))
            .await
            .map_err(|e| format!("Pengguna database aplikasi tidak bisa dibuat: {e}"))?
            .into_results()
            .await
            .map_err(|e| e.to_string())?;
        }
        c.simple_query(format!("UPDATE dbo.slik_meta SET v = '{SKEMA}' WHERE k = 'skema'")).await.map_err(|e| e.to_string())?.into_results().await.map_err(|e| e.to_string())?;
        if let Some((login, nama, sandi)) = admin {
            let n = c
                .query("SELECT COUNT(*) FROM dbo.slik_pengguna", &[])
                .await
                .map_err(|e| e.to_string())?
                .into_row()
                .await
                .map_err(|e| e.to_string())?
                .map(|r| int(&r, 0))
                .unwrap_or(0);
            if n == 0 {
                let h = crate::akun::hash(&sandi)?;
                c.execute(
                    "INSERT dbo.slik_pengguna(login, nama, peran, sandi, ganti_sandi) VALUES (@P1, @P2, 'admin', @P3, 0)",
                    &[&login, &nama, &h],
                )
                .await
                .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
}

pub fn conn_file(home: &Path) -> PathBuf {
    home.join("koneksi.json")
}

/// Sandi SQL disimpan dengan Windows DPAPI milik akun Windows yang sedang dipakai: akun lain di PC ini tidak bisa membukanya.
/// File lama (DPAPI tingkat komputer) masih bisa dibaca.
pub mod secret {
    pub fn hide(plain: &str) -> Result<String, String> {
        if plain.is_empty() {
            return Ok(String::new());
        }
        let out = dpapi(plain.as_bytes(), true, false)?;
        Ok(out.iter().map(|b| format!("{b:02x}")).collect())
    }
    pub fn reveal(hex: &str) -> Result<String, String> {
        if hex.is_empty() {
            return Ok(String::new());
        }
        let raw: Result<Vec<u8>, _> = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(hex.get(i..i + 2).unwrap_or("x"), 16)).collect();
        let raw = raw.map_err(|_| "Sandi tersimpan rusak. Atur ulang koneksi.")?;
        // ENTROPY_PUBLIK: koneksi.json dari versi publik lama (iDeb Recap) yang dipindahkan ke sini.
        let plain = dpapi(&raw, false, false).or_else(|_| dpapi_with(&raw, false, false, ENTROPY_PUBLIK)).or_else(|_| dpapi(&raw, false, true))?;
        String::from_utf8(plain).map_err(|_| "Sandi tersimpan rusak. Atur ulang koneksi.".into())
    }
    /// Jangan diubah: sandi yang sudah tersimpan di koneksi.json dikunci dengan nilai ini.
    const ENTROPY: &[u8] = b"Rekap SLIK koneksi v2";
    const ENTROPY_PUBLIK: &[u8] = b"iDeb Recap koneksi v2";
    fn dpapi(data: &[u8], protect: bool, machine: bool) -> Result<Vec<u8>, String> {
        dpapi_with(data, protect, machine, ENTROPY)
    }
    #[cfg(windows)]
    fn dpapi_with(data: &[u8], protect: bool, machine: bool, entropy: &[u8]) -> Result<Vec<u8>, String> {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_LOCAL_MACHINE, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
        unsafe {
            let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
            let mut out = CRYPT_INTEGER_BLOB::default();
            let flags = if machine { CRYPTPROTECT_UI_FORBIDDEN | CRYPTPROTECT_LOCAL_MACHINE } else { CRYPTPROTECT_UI_FORBIDDEN };
            let ent_blob = CRYPT_INTEGER_BLOB { cbData: entropy.len() as u32, pbData: entropy.as_ptr() as *mut u8 };
            let ent = if machine { None } else { Some(&ent_blob as *const CRYPT_INTEGER_BLOB) };
            let r = if protect {
                CryptProtectData(&input, windows::core::w!("Rekap SLIK"), ent, None, None, flags, &mut out)
            } else {
                CryptUnprotectData(&input, None, ent, None, None, flags, &mut out)
            };
            r.map_err(|_| "Sandi tersimpan tidak bisa dibuka di komputer ini. Atur ulang koneksi.".to_string())?;
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            let _ = LocalFree(Some(HLOCAL(out.pbData as _)));
            Ok(v)
        }
    }
    #[cfg(not(windows))]
    fn dpapi_with(data: &[u8], _: bool, _: bool, _: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn server_text() {
        assert_eq!(super::target("tcp:10.0.0.5,1433"), ("10.0.0.5".into(), Some(1433), None));
        assert_eq!(super::target(r"lpc:.\SQLEXPRESS"), ("localhost".into(), None, Some("SQLEXPRESS".into())));
        assert_eq!(super::target(r".\SQLTEST"), ("localhost".into(), None, Some("SQLTEST".into())));
        assert_eq!(super::target("srv01"), ("srv01".into(), Some(1433), None));
    }
}
