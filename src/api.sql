-- Rekap SLIK skema 3 (2 + lampiran KTP): semua akses aplikasi lewat prosedur api.* dengan token sesi.
-- Login aplikasi (anggota slik_app_role) hanya punya EXECUTE pada skema api; tabel dbo.* tidak bisa dibaca langsung.
-- Ditulis untuk SQL Server 2008 R2 ke atas: tanpa THROW, IIF, CONCAT, OPENJSON, CREATE OR ALTER.
-- Setiap batch dipisah baris "GO" dan dijalankan berurutan oleh aplikasi saat "Siapkan database".
IF OBJECT_ID('dbo.slik_sesi') IS NULL CREATE TABLE dbo.slik_sesi(
  token char(36) NOT NULL PRIMARY KEY, login nvarchar(50) NOT NULL, pc nvarchar(64) NOT NULL DEFAULT '',
  dibuat datetime2(0) NOT NULL DEFAULT SYSDATETIME(), berakhir datetime2(0) NOT NULL);
IF COL_LENGTH('dbo.slik_pengguna', 'terkunci_sampai') IS NULL ALTER TABLE dbo.slik_pengguna ADD terkunci_sampai datetime2(0) NULL;
IF COL_LENGTH('dbo.slik_pengajuan', 'spv') IS NULL ALTER TABLE dbo.slik_pengajuan ADD spv nvarchar(50) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.slik_pengajuan', 'tahap') IS NULL ALTER TABLE dbo.slik_pengajuan ADD tahap int NOT NULL DEFAULT 0;
IF COL_LENGTH('dbo.slik_pengajuan', 'waktu') IS NULL ALTER TABLE dbo.slik_pengajuan ADD waktu varchar(19) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.slik_pengajuan', 'masuk') IS NULL ALTER TABLE dbo.slik_pengajuan ADD masuk varchar(19) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.slik_pengajuan', 'nomor') IS NULL ALTER TABLE dbo.slik_pengajuan ADD nomor int NOT NULL DEFAULT 0;
-- Skema 3: satu file KTP per pengajuan (data pribadi). Ikut terhapus bila pengajuannya dihapus.
IF OBJECT_ID('dbo.slik_ktp') IS NULL CREATE TABLE dbo.slik_ktp(
  pengajuan nvarchar(64) NOT NULL PRIMARY KEY REFERENCES dbo.slik_pengajuan(id) ON DELETE CASCADE,
  nama_file nvarchar(260) NOT NULL, mime varchar(40) NOT NULL, isi varbinary(max) NOT NULL, ukuran bigint NOT NULL,
  sha256 char(64) NOT NULL, diunggah datetime2(0) NOT NULL DEFAULT SYSDATETIME(), diunggah_oleh nvarchar(50) NOT NULL DEFAULT '');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_slik_pengajuan_ao') CREATE INDEX ix_slik_pengajuan_ao ON dbo.slik_pengajuan(ao);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_slik_pengajuan_laporan') CREATE INDEX ix_slik_pengajuan_laporan ON dbo.slik_pengajuan(laporan);
IF NOT EXISTS (SELECT 1 FROM dbo.slik_meta WHERE k = 'garam') INSERT dbo.slik_meta(k, v) VALUES ('garam', CONVERT(varchar(64), HASHBYTES('SHA1', CONVERT(varchar(36), NEWID()) + CONVERT(varchar(36), NEWID())), 2));
IF SCHEMA_ID('api') IS NULL EXEC('CREATE SCHEMA api AUTHORIZATION dbo');
IF DATABASE_PRINCIPAL_ID('slik_app_role') IS NULL CREATE ROLE slik_app_role;
GO
IF OBJECT_ID('dbo.slik_terlihat') IS NOT NULL DROP FUNCTION dbo.slik_terlihat;
GO
-- Pengajuan yang boleh dilihat pengguna: staf semua, marketing AO-nya, SPV timnya.
CREATE FUNCTION dbo.slik_terlihat(@login nvarchar(50), @peran varchar(10), @ao nvarchar(100)) RETURNS TABLE AS RETURN
  SELECT q.id, q.laporan FROM dbo.slik_pengajuan q
  WHERE @peran IN ('admin', 'petugas') OR q.pembuat = @login OR q.spv = @login
     OR (@peran = 'marketing' AND @ao <> '' AND q.ao = @ao)
     OR (@peran = 'spv' AND q.ao IN (SELECT p.ao FROM dbo.slik_pengguna p WHERE p.spv = @login AND p.aktif = 1 AND p.ao <> ''));
GO
IF OBJECT_ID('dbo.slik_sesi_cek') IS NOT NULL DROP PROCEDURE dbo.slik_sesi_cek;
GO
-- Memeriksa token, memperpanjang 30 menit, dan mengembalikan identitas pengguna.
CREATE PROCEDURE dbo.slik_sesi_cek @token varchar(36), @login nvarchar(50) OUTPUT, @peran varchar(10) OUTPUT, @ao nvarchar(100) OUTPUT AS
BEGIN
  SET NOCOUNT ON;
  SELECT @login = p.login, @peran = p.peran, @ao = p.ao
  FROM dbo.slik_sesi s JOIN dbo.slik_pengguna p ON p.login = s.login
  WHERE s.token = @token AND s.berakhir > SYSDATETIME() AND p.aktif = 1;
  IF @login IS NULL BEGIN RAISERROR('Sesi berakhir. Silakan masuk lagi.', 16, 1); RETURN; END
  UPDATE dbo.slik_sesi SET berakhir = DATEADD(minute, 30, SYSDATETIME()) WHERE token = @token;
END
GO
IF OBJECT_ID('dbo.slik_catat') IS NOT NULL DROP PROCEDURE dbo.slik_catat;
GO
CREATE PROCEDURE dbo.slik_catat @login nvarchar(50), @pc nvarchar(64), @aksi nvarchar(50), @rincian nvarchar(2000) AS
  SET NOCOUNT ON;
  INSERT dbo.slik_log(login, pc, aksi, rincian) VALUES (ISNULL(@login, ''), ISNULL(@pc, ''), @aksi, LEFT(ISNULL(@rincian, ''), 2000));
GO
IF OBJECT_ID('api.status') IS NOT NULL DROP PROCEDURE api.status;
GO
CREATE PROCEDURE api.status AS
  SET NOCOUNT ON;
  SELECT (SELECT TOP 1 v FROM dbo.slik_meta WHERE k = 'skema'), (SELECT COUNT(*) FROM dbo.slik_pengguna);
GO
IF OBJECT_ID('api.masuk_tantangan') IS NOT NULL DROP PROCEDURE api.masuk_tantangan;
GO
-- Garam dan iterasi PBKDF2 untuk login. Login yang tidak ada mendapat garam palsu yang tetap, jadi nama pengguna tidak bisa ditebak.
CREATE PROCEDURE api.masuk_tantangan @login nvarchar(50) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @s varchar(200), @iter varchar(10), @salt varchar(64), @a int, @b int;
  SELECT @s = sandi FROM dbo.slik_pengguna WHERE login = @login;
  IF @s IS NOT NULL AND @s LIKE 'pbkdf2$%$%$%'
  BEGIN
    SET @a = CHARINDEX('$', @s, 8); SET @b = CHARINDEX('$', @s, @a + 1);
    SET @iter = SUBSTRING(@s, 8, @a - 8); SET @salt = SUBSTRING(@s, @a + 1, @b - @a - 1);
  END
  ELSE
  BEGIN
    SET @iter = '120000';
    SET @salt = LOWER(LEFT(CONVERT(varchar(64), HASHBYTES('SHA1', (SELECT TOP 1 v FROM dbo.slik_meta WHERE k = 'garam') + LOWER(ISNULL(@login, ''))), 2), 32));
  END
  SELECT CAST(@iter AS int), @salt;
END
GO
IF OBJECT_ID('api.masuk') IS NOT NULL DROP PROCEDURE api.masuk;
GO
-- @kunci = hex PBKDF2 dari sandi (dihitung aplikasi). Kunci sementara 15 menit setelah 5 kali salah.
CREATE PROCEDURE api.masuk @login nvarchar(50), @kunci varchar(128), @pc nvarchar(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @s varchar(200), @aktif bit, @gagal int, @sampai datetime2(0), @ok bit, @token char(36), @jam varchar(5);
  SELECT @s = sandi, @aktif = aktif, @gagal = gagal, @sampai = terkunci_sampai FROM dbo.slik_pengguna WHERE login = @login;
  SET @ok = CASE WHEN @s IS NOT NULL AND LEN(@kunci) >= 32 AND RIGHT(@s, LEN(@kunci) + 1) = '$' + LOWER(@kunci) THEN 1 ELSE 0 END;
  IF @s IS NULL BEGIN EXEC dbo.slik_catat @login, @pc, 'masuk-gagal', 'Nama pengguna tidak dikenal'; RAISERROR('Nama pengguna atau sandi salah.', 16, 1); RETURN; END
  IF @sampai > SYSDATETIME()
  BEGIN
    EXEC dbo.slik_catat @login, @pc, 'masuk-gagal', 'Akun terkunci sementara';
    IF @ok = 1 BEGIN SET @jam = CONVERT(varchar(5), @sampai, 108); RAISERROR('Akun terkunci sementara karena sandi salah 5 kali. Coba lagi setelah pukul %s atau minta admin membuka kunci.', 16, 1, @jam); RETURN; END
    RAISERROR('Nama pengguna atau sandi salah.', 16, 1); RETURN;
  END
  IF @ok = 0
  BEGIN
    IF @gagal + 1 >= 5 UPDATE dbo.slik_pengguna SET gagal = 0, terkunci_sampai = DATEADD(minute, 15, SYSDATETIME()) WHERE login = @login;
    ELSE UPDATE dbo.slik_pengguna SET gagal = gagal + 1 WHERE login = @login;
    EXEC dbo.slik_catat @login, @pc, 'masuk-gagal', 'Sandi salah';
    RAISERROR('Nama pengguna atau sandi salah.', 16, 1); RETURN;
  END
  IF @aktif = 0 BEGIN EXEC dbo.slik_catat @login, @pc, 'masuk-gagal', 'Akun nonaktif'; RAISERROR('Akun ini dinonaktifkan. Hubungi admin.', 16, 1); RETURN; END
  UPDATE dbo.slik_pengguna SET gagal = 0, terkunci_sampai = NULL, masuk_terakhir = SYSDATETIME() WHERE login = @login;
  DELETE dbo.slik_sesi WHERE berakhir < SYSDATETIME();
  SET @token = CONVERT(char(36), NEWID());
  INSERT dbo.slik_sesi(token, login, pc, berakhir) VALUES (@token, @login, ISNULL(@pc, ''), DATEADD(minute, 30, SYSDATETIME()));
  EXEC dbo.slik_catat @login, @pc, 'masuk', 'Masuk';
  SELECT @token, login, nama, peran, ao, spv, CAST(aktif AS int), CAST(ganti_sandi AS int), 0, ISNULL(CONVERT(varchar(19), masuk_terakhir, 120), '')
  FROM dbo.slik_pengguna WHERE login = @login;
END
GO
IF OBJECT_ID('api.keluar') IS NOT NULL DROP PROCEDURE api.keluar;
GO
CREATE PROCEDURE api.keluar @token varchar(36), @pc nvarchar(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50);
  SELECT @login = login FROM dbo.slik_sesi WHERE token = @token;
  IF @login IS NOT NULL EXEC dbo.slik_catat @login, @pc, 'keluar', '';
  DELETE dbo.slik_sesi WHERE token = @token;
END
GO
IF OBJECT_ID('api.saya') IS NOT NULL DROP PROCEDURE api.saya;
GO
CREATE PROCEDURE api.saya @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT login, nama, peran, ao, spv, CAST(aktif AS int), CAST(ganti_sandi AS int), CASE WHEN terkunci_sampai > SYSDATETIME() THEN 1 ELSE 0 END, ISNULL(CONVERT(varchar(19), masuk_terakhir, 120), '')
  FROM dbo.slik_pengguna WHERE login = @login;
END
GO
IF OBJECT_ID('api.ganti_sandi') IS NOT NULL DROP PROCEDURE api.ganti_sandi;
GO
CREATE PROCEDURE api.ganti_sandi @token varchar(36), @kunci_lama varchar(128), @hash_baru varchar(200), @pc nvarchar(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100), @s varchar(200);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT @s = sandi FROM dbo.slik_pengguna WHERE login = @login;
  IF LEN(@kunci_lama) < 32 OR RIGHT(@s, LEN(@kunci_lama) + 1) <> '$' + LOWER(@kunci_lama) BEGIN RAISERROR('Sandi lama salah.', 16, 1); RETURN; END
  IF @hash_baru NOT LIKE 'pbkdf2$%$%$%' BEGIN RAISERROR('Format sandi baru tidak dikenal.', 16, 1); RETURN; END
  UPDATE dbo.slik_pengguna SET sandi = @hash_baru, ganti_sandi = 0 WHERE login = @login;
  EXEC dbo.slik_catat @login, @pc, 'ganti-sandi', 'Sandi diganti sendiri';
END
GO
IF OBJECT_ID('api.pengguna_daftar') IS NOT NULL DROP PROCEDURE api.pengguna_daftar;
GO
-- Admin: semua pengguna. Lainnya: hanya daftar SPV aktif (untuk pilihan), tanpa data lain.
CREATE PROCEDURE api.pengguna_daftar @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran = 'admin'
    SELECT login, nama, peran, ao, spv, CAST(aktif AS int), CAST(ganti_sandi AS int), CASE WHEN terkunci_sampai > SYSDATETIME() THEN 1 ELSE 0 END, ISNULL(CONVERT(varchar(19), masuk_terakhir, 120), '')
    FROM dbo.slik_pengguna ORDER BY peran, nama;
  ELSE
    SELECT login, nama, peran, '', '', 1, 0, 0, '' FROM dbo.slik_pengguna WHERE peran = 'spv' AND aktif = 1 ORDER BY nama;
END
GO
IF OBJECT_ID('api.pengguna_simpan') IS NOT NULL DROP PROCEDURE api.pengguna_simpan;
GO
CREATE PROCEDURE api.pengguna_simpan @token varchar(36), @u nvarchar(50), @nama nvarchar(100), @peran_u varchar(10), @ao_u nvarchar(100), @spv nvarchar(50),
  @aktif int, @hash varchar(200), @baru int, @pc nvarchar(64), @rincian nvarchar(2000) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran <> 'admin' BEGIN RAISERROR('Hanya admin yang boleh melakukan ini.', 16, 1); RETURN; END
  IF @peran_u NOT IN ('admin', 'petugas', 'spv', 'marketing') OR LEN(@u) = 0 OR LEN(@nama) = 0 BEGIN RAISERROR('Isi nama lengkap dan pilih peran.', 16, 1); RETURN; END
  IF @u = @login AND (@aktif = 0 OR @peran_u <> 'admin') BEGIN RAISERROR('Anda tidak bisa menonaktifkan atau menurunkan peran akun sendiri.', 16, 1); RETURN; END
  IF @peran_u = 'marketing' AND (@ao_u = '' OR NOT EXISTS (SELECT 1 FROM dbo.slik_pengguna WHERE login = @spv AND peran = 'spv' AND aktif = 1))
    BEGIN RAISERROR('SPV yang dipilih tidak ditemukan atau tidak aktif.', 16, 1); RETURN; END
  IF @peran_u <> 'marketing' SET @spv = '';
  IF @hash <> '' AND @hash NOT LIKE 'pbkdf2$%$%$%' BEGIN RAISERROR('Format sandi tidak dikenal.', 16, 1); RETURN; END
  IF @baru = 1
  BEGIN
    IF EXISTS (SELECT 1 FROM dbo.slik_pengguna WHERE login = @u) BEGIN RAISERROR('Nama pengguna sudah dipakai.', 16, 1); RETURN; END
    IF @hash = '' BEGIN RAISERROR('Isi sandi awal untuk pengguna baru.', 16, 1); RETURN; END
    INSERT dbo.slik_pengguna(login, nama, peran, ao, spv, sandi, aktif, ganti_sandi) VALUES (@u, @nama, @peran_u, @ao_u, @spv, @hash, @aktif, 1);
    EXEC dbo.slik_catat @login, @pc, 'pengguna-baru', @rincian;
  END
  ELSE
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.slik_pengguna WHERE login = @u) BEGIN RAISERROR('Pengguna tidak ditemukan.', 16, 1); RETURN; END
    IF @peran_u <> 'spv' AND EXISTS (SELECT 1 FROM dbo.slik_pengguna WHERE spv = @u AND aktif = 1)
      BEGIN RAISERROR('Pengguna ini masih menjadi SPV marketing aktif. Pindahkan timnya dulu.', 16, 1); RETURN; END
    UPDATE dbo.slik_pengguna SET nama = @nama, peran = @peran_u, ao = @ao_u, spv = @spv, aktif = @aktif WHERE login = @u;
    IF @hash <> '' UPDATE dbo.slik_pengguna SET sandi = @hash, ganti_sandi = 1, gagal = 0, terkunci_sampai = NULL WHERE login = @u;
    IF @aktif = 0 DELETE dbo.slik_sesi WHERE login = @u;
    EXEC dbo.slik_catat @login, @pc, 'ubah-pengguna', @rincian;
  END
END
GO
IF OBJECT_ID('api.pengguna_buka') IS NOT NULL DROP PROCEDURE api.pengguna_buka;
GO
CREATE PROCEDURE api.pengguna_buka @token varchar(36), @u nvarchar(50), @pc nvarchar(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran <> 'admin' BEGIN RAISERROR('Hanya admin yang boleh melakukan ini.', 16, 1); RETURN; END
  UPDATE dbo.slik_pengguna SET gagal = 0, terkunci_sampai = NULL WHERE login = @u;
  EXEC dbo.slik_catat @login, @pc, 'buka-kunci', @u;
END
GO
IF OBJECT_ID('api.log_baca') IS NOT NULL DROP PROCEDURE api.log_baca;
GO
CREATE PROCEDURE api.log_baca @token varchar(36), @q nvarchar(200), @batas int AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100), @like nvarchar(210);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran <> 'admin' BEGIN RAISERROR('Hanya admin yang boleh melakukan ini.', 16, 1); RETURN; END
  SET @like = '%' + LTRIM(RTRIM(ISNULL(@q, ''))) + '%';
  SELECT TOP (@batas) CONVERT(varchar(19), waktu, 120), login, pc, aksi, rincian FROM dbo.slik_log
  WHERE (@like = '%%' OR login LIKE @like OR aksi LIKE @like OR rincian LIKE @like) ORDER BY id DESC;
END
GO
IF OBJECT_ID('api.catat') IS NOT NULL DROP PROCEDURE api.catat;
GO
CREATE PROCEDURE api.catat @token varchar(36), @pc nvarchar(64), @aksi nvarchar(50), @rincian nvarchar(2000) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  EXEC dbo.slik_catat @login, @pc, @aksi, @rincian;
END
GO
IF OBJECT_ID('api.pengajuan_kunci') IS NOT NULL DROP PROCEDURE api.pengajuan_kunci;
GO
-- Dipanggil di awal transaksi: mengunci nomor revisi supaya penyimpanan berurutan.
CREATE PROCEDURE api.pengajuan_kunci @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT v FROM dbo.slik_meta WITH (UPDLOCK, HOLDLOCK) WHERE k = 'rev';
END
GO
IF OBJECT_ID('api.pengajuan_rev') IS NOT NULL DROP PROCEDURE api.pengajuan_rev;
GO
CREATE PROCEDURE api.pengajuan_rev @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT v FROM dbo.slik_meta WHERE k = 'rev';
END
GO
IF OBJECT_ID('api.pengajuan_rev_naik') IS NOT NULL DROP PROCEDURE api.pengajuan_rev_naik;
GO
CREATE PROCEDURE api.pengajuan_rev_naik @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  UPDATE dbo.slik_meta SET v = CAST(CAST(v AS bigint) + 1 AS nvarchar(20)) WHERE k = 'rev';
  SELECT v FROM dbo.slik_meta WHERE k = 'rev';
END
GO
IF OBJECT_ID('api.pengajuan_daftar') IS NOT NULL DROP PROCEDURE api.pengajuan_daftar;
GO
-- Hanya baris yang boleh dilihat pengguna yang keluar dari database.
CREATE PROCEDURE api.pengajuan_daftar @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT q.data, q.nomor FROM dbo.slik_pengajuan q JOIN dbo.slik_terlihat(@login, @peran, @ao) t ON t.id = q.id;
END
GO
IF OBJECT_ID('api.pengajuan_simpan') IS NOT NULL DROP PROCEDURE api.pengajuan_simpan;
GO
-- Aturan alur dipegang server:
--   petugas/admin: semua; marketing: pengajuan baru miliknya (tahap 0), mengubahnya selama tahap 0, dan serah terima hasil AO-nya (3 -> 4);
--   SPV: memutuskan pengajuan timnya (0 -> 1 disetujui, 0 -> -1 ditolak). Nomor urut register diberikan server saat masuk antrean.
CREATE PROCEDURE api.pengajuan_simpan @token varchar(36), @id nvarchar(64), @ao_q nvarchar(100), @identitas varchar(22), @laporan nvarchar(400), @data nvarchar(max),
  @pembuat nvarchar(50), @spv nvarchar(50), @tahap int, @waktu varchar(19), @masuk varchar(19), @nomor int AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100), @ada bit = 0, @o_ao nvarchar(100), @o_id varchar(22), @o_lap nvarchar(400),
    @o_pembuat nvarchar(50), @o_spv nvarchar(50), @o_tahap int, @o_nomor int, @boleh bit = 0;
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT @ada = 1, @o_ao = ao, @o_id = identitas, @o_lap = laporan, @o_pembuat = pembuat, @o_spv = spv, @o_tahap = tahap, @o_nomor = nomor
  FROM dbo.slik_pengajuan WITH (UPDLOCK) WHERE id = @id;
  IF @peran IN ('admin', 'petugas') SET @boleh = 1;
  ELSE IF @peran = 'marketing'
  BEGIN
    IF @ada = 0 AND @pembuat = @login AND @ao_q = @ao AND @tahap = 0 SET @boleh = 1;
    IF @ada = 1 AND @o_pembuat = @login AND @pembuat = @login AND @o_tahap = 0 AND @tahap = 0 AND @ao_q = @o_ao SET @boleh = 1;
    IF @ada = 1 AND @o_ao = @ao AND @o_tahap IN (2, 3) AND @tahap = 4 AND @ao_q = @o_ao AND @laporan = @o_lap AND @identitas = @o_id AND @pembuat = @o_pembuat SET @boleh = 1;
  END
  ELSE IF @peran = 'spv'
  BEGIN
    IF @ada = 1 AND @o_tahap = 0 AND @tahap IN (1, -1) AND @ao_q = @o_ao AND @identitas = @o_id AND @laporan = @o_lap AND @pembuat = @o_pembuat
       AND (@o_spv = @login OR @o_ao IN (SELECT p.ao FROM dbo.slik_pengguna p WHERE p.spv = @login AND p.aktif = 1 AND p.ao <> '')) SET @boleh = 1;
  END
  -- Pengajuan baru/ubahan marketing tidak boleh membawa isian tahap lanjut di data JSON-nya (melompati SPV).
  IF @peran = 'marketing' AND @tahap = 0 AND (@data NOT LIKE '%"arrived":""%' OR @data NOT LIKE '%"started":""%' OR @data NOT LIKE '%"reference":""%'
     OR @data NOT LIKE '%"ready":""%' OR @data NOT LIKE '%"received":""%' OR @data NOT LIKE '%"rejected":""%' OR @data NOT LIKE '%"approver":""%'
     OR @data NOT LIKE '%"report":""%' OR @data NOT LIKE '%"creator":"' + REPLACE(@login, '"', '') + '"%') SET @boleh = 0;
  IF @boleh = 0 BEGIN RAISERROR('Anda tidak berhak mengubah pengajuan ini.', 16, 1); RETURN; END
  IF @waktu <> '' AND EXISTS (SELECT 1 FROM dbo.slik_pengajuan WHERE identitas = @identitas AND waktu = @waktu AND id <> @id)
    BEGIN RAISERROR('Nomor identitas dan waktu pengajuan sudah tercatat.', 16, 1); RETURN; END
  IF @nomor = 0 AND ISNULL(@o_nomor, 0) > 0 SET @nomor = @o_nomor;
  IF @nomor = 0 AND @tahap >= 1 AND @masuk <> ''
  BEGIN
    SELECT @nomor = ISNULL(MAX(nomor), 0) + 1 FROM dbo.slik_pengajuan WITH (UPDLOCK, HOLDLOCK) WHERE LEFT(masuk, 7) = LEFT(@masuk, 7);
    SET @data = REPLACE(@data, '"no":0,', '"no":' + CAST(@nomor AS varchar(10)) + ',');
  END
  IF @ada = 1
    UPDATE dbo.slik_pengajuan SET ao = @ao_q, identitas = @identitas, laporan = @laporan, data = @data, spv = @spv, tahap = @tahap, waktu = @waktu, masuk = @masuk,
      nomor = @nomor, diubah = SYSDATETIME(), diubah_oleh = @login WHERE id = @id;
  ELSE
    INSERT dbo.slik_pengajuan(id, pembuat, ao, identitas, laporan, data, spv, tahap, waktu, masuk, nomor, diubah_oleh)
    VALUES (@id, @pembuat, @ao_q, @identitas, @laporan, @data, @spv, @tahap, @waktu, @masuk, @nomor, @login);
  SELECT @nomor;
END
GO
IF OBJECT_ID('api.laporan_daftar') IS NOT NULL DROP PROCEDURE api.laporan_daftar;
GO
CREATE PROCEDURE api.laporan_daftar @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran IN ('admin', 'petugas') SELECT id, data FROM dbo.slik_laporan;
  ELSE SELECT l.id, l.data FROM dbo.slik_laporan l WHERE l.id IN (SELECT t.laporan FROM dbo.slik_terlihat(@login, @peran, @ao) t WHERE t.laporan <> '');
END
GO
IF OBJECT_ID('api.laporan_simpan') IS NOT NULL DROP PROCEDURE api.laporan_simpan;
GO
-- Staf menyimpan hasil iDeb. Marketing/SPV hanya boleh menyimpan catatan analisis pada hasil yang boleh dilihatnya.
CREATE PROCEDURE api.laporan_simpan @token varchar(36), @id nvarchar(400), @nama nvarchar(300), @data nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran NOT IN ('admin', 'petugas') AND NOT EXISTS (SELECT 1 FROM dbo.slik_terlihat(@login, @peran, @ao) t WHERE t.laporan = @id)
    BEGIN RAISERROR('Hasil ini bukan milik Anda.', 16, 1); RETURN; END
  UPDATE dbo.slik_laporan SET nama = @nama, data = @data, diubah = SYSDATETIME(), diubah_oleh = @login WHERE id = @id;
  IF @@ROWCOUNT = 0
  BEGIN
    IF @peran NOT IN ('admin', 'petugas') BEGIN RAISERROR('Hanya petugas SLIK yang menambah hasil.', 16, 1); RETURN; END
    INSERT dbo.slik_laporan(id, nama, data, diubah_oleh) VALUES (@id, @nama, @data, @login);
  END
END
GO
IF OBJECT_ID('api.laporan_hapus') IS NOT NULL DROP PROCEDURE api.laporan_hapus;
GO
CREATE PROCEDURE api.laporan_hapus @token varchar(36), @id nvarchar(400) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran NOT IN ('admin', 'petugas') BEGIN RAISERROR('Hanya petugas SLIK yang boleh melakukan ini.', 16, 1); RETURN; END
  DELETE dbo.slik_berkas WHERE laporan = @id; DELETE dbo.slik_laporan WHERE id = @id;
END
GO
IF OBJECT_ID('api.pengaturan_baca') IS NOT NULL DROP PROCEDURE api.pengaturan_baca;
GO
CREATE PROCEDURE api.pengaturan_baca @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT v FROM dbo.slik_meta WHERE k = 'settings';
END
GO
IF OBJECT_ID('api.pengaturan_simpan') IS NOT NULL DROP PROCEDURE api.pengaturan_simpan;
GO
CREATE PROCEDURE api.pengaturan_simpan @token varchar(36), @v nvarchar(max) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  -- Pengaturan bersama hanya diubah staf; perubahan dari peran lain diabaikan (berlaku di PC itu saja selama sesi).
  IF @peran NOT IN ('admin', 'petugas') RETURN;
  UPDATE dbo.slik_meta SET v = @v WHERE k = 'settings';
  IF @@ROWCOUNT = 0 INSERT dbo.slik_meta(k, v) VALUES ('settings', @v);
END
GO
IF OBJECT_ID('api.berkas_daftar') IS NOT NULL DROP PROCEDURE api.berkas_daftar;
GO
CREATE PROCEDURE api.berkas_daftar @token varchar(36) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran IN ('admin', 'petugas') SELECT laporan, nama_file FROM dbo.slik_berkas;
  ELSE SELECT b.laporan, b.nama_file FROM dbo.slik_berkas b WHERE b.laporan IN (SELECT t.laporan FROM dbo.slik_terlihat(@login, @peran, @ao) t WHERE t.laporan <> '');
END
GO
IF OBJECT_ID('api.berkas_simpan') IS NOT NULL DROP PROCEDURE api.berkas_simpan;
GO
CREATE PROCEDURE api.berkas_simpan @token varchar(36), @laporan nvarchar(400), @nama nvarchar(260), @isi varbinary(max), @ukuran bigint AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran NOT IN ('admin', 'petugas') BEGIN RAISERROR('Hanya petugas SLIK yang boleh melakukan ini.', 16, 1); RETURN; END
  DELETE dbo.slik_berkas WHERE laporan = @laporan;
  INSERT dbo.slik_berkas(laporan, nama_file, isi, ukuran, diunggah_oleh) VALUES (@laporan, @nama, @isi, @ukuran, @login);
END
GO
IF OBJECT_ID('api.berkas_ambil') IS NOT NULL DROP PROCEDURE api.berkas_ambil;
GO
CREATE PROCEDURE api.berkas_ambil @token varchar(36), @laporan nvarchar(400) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF @peran NOT IN ('admin', 'petugas') AND NOT EXISTS (SELECT 1 FROM dbo.slik_terlihat(@login, @peran, @ao) t WHERE t.laporan = @laporan)
    BEGIN RAISERROR('Hasil ini bukan milik Anda.', 16, 1); RETURN; END
  SELECT nama_file, isi FROM dbo.slik_berkas WHERE laporan = @laporan;
END
GO
IF OBJECT_ID('api.ktp_simpan') IS NOT NULL DROP PROCEDURE api.ktp_simpan;
GO
-- Lampiran KTP: marketing pembuat selama pengajuan belum diputuskan SPV (tahap 0), petugas/admin kapan saja.
-- Jenis file diperiksa dari isinya (JPG FFD8FF, PNG 89504E47, PDF %PDF-), maksimal 5 MB.
CREATE PROCEDURE api.ktp_simpan @token varchar(36), @pengajuan nvarchar(64), @nama nvarchar(260), @mime varchar(40), @isi varbinary(max), @ukuran bigint, @sha256 char(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100), @pembuat nvarchar(50), @tahap int, @pc nvarchar(64), @rincian nvarchar(400);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  SELECT @pembuat = pembuat, @tahap = tahap FROM dbo.slik_pengajuan WITH (UPDLOCK) WHERE id = @pengajuan;
  IF @pembuat IS NULL BEGIN RAISERROR('Pengajuan tidak ditemukan.', 16, 1); RETURN; END
  IF NOT (@peran IN ('admin', 'petugas') OR (@peran = 'marketing' AND @pembuat = @login AND @tahap = 0))
    BEGIN RAISERROR('KTP pengajuan ini tidak bisa diganti lagi. Hubungi petugas SLIK.', 16, 1); RETURN; END
  IF @isi IS NULL OR DATALENGTH(@isi) <> @ukuran OR @ukuran <= 0 OR @ukuran > 5242880
     OR NOT ((@mime = 'image/jpeg' AND SUBSTRING(@isi, 1, 3) = 0xFFD8FF) OR (@mime = 'image/png' AND SUBSTRING(@isi, 1, 8) = 0x89504E470D0A1A0A)
          OR (@mime = 'application/pdf' AND SUBSTRING(@isi, 1, 5) = 0x255044462D))
     OR @sha256 LIKE '%[^0-9a-f]%' OR LEN(@sha256) <> 64
    BEGIN RAISERROR('File KTP harus foto JPG/PNG atau PDF, maksimal 5 MB.', 16, 1); RETURN; END
  DELETE dbo.slik_ktp WHERE pengajuan = @pengajuan;
  INSERT dbo.slik_ktp(pengajuan, nama_file, mime, isi, ukuran, sha256, diunggah_oleh) VALUES (@pengajuan, @nama, @mime, @isi, @ukuran, @sha256, @login);
  SELECT @pc = pc FROM dbo.slik_sesi WHERE token = @token;
  SET @rincian = @pengajuan + N' · ' + ISNULL(@nama, N'');
  EXEC dbo.slik_catat @login, @pc, 'unggah-ktp', @rincian;
END
GO
IF OBJECT_ID('api.ktp_ambil') IS NOT NULL DROP PROCEDURE api.ktp_ambil;
GO
-- Isi KTP hanya untuk yang boleh melihat pengajuannya (dbo.slik_terlihat): marketing pembuat/AO-nya, SPV tim, petugas, admin. Setiap lihat dicatat.
CREATE PROCEDURE api.ktp_ambil @token varchar(36), @pengajuan nvarchar(64) AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @login nvarchar(50), @peran varchar(10), @ao nvarchar(100), @pc nvarchar(64), @rincian nvarchar(400);
  EXEC dbo.slik_sesi_cek @token, @login OUTPUT, @peran OUTPUT, @ao OUTPUT; IF @login IS NULL RETURN;
  IF NOT EXISTS (SELECT 1 FROM dbo.slik_terlihat(@login, @peran, @ao) t WHERE t.id = @pengajuan)
    BEGIN RAISERROR('KTP ini bukan dari pengajuan yang boleh Anda lihat.', 16, 1); RETURN; END
  IF NOT EXISTS (SELECT 1 FROM dbo.slik_ktp WHERE pengajuan = @pengajuan) BEGIN RAISERROR('KTP belum dilampirkan.', 16, 1); RETURN; END
  SELECT @pc = pc FROM dbo.slik_sesi WHERE token = @token;
  SELECT @rincian = @pengajuan + N' · ' + nama_file FROM dbo.slik_ktp WHERE pengajuan = @pengajuan;
  EXEC dbo.slik_catat @login, @pc, 'lihat-ktp', @rincian;
  SELECT nama_file, mime, isi, ukuran, sha256, CONVERT(varchar(19), diunggah, 120), diunggah_oleh FROM dbo.slik_ktp WHERE pengajuan = @pengajuan;
END
GO
GRANT EXECUTE ON SCHEMA::api TO slik_app_role;
