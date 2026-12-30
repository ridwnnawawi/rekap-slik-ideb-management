//! Made-up results, written in the iDeb layout and read by the normal reader.
use crate::ideb::{read, Report};
use serde_json::{json, Map, Value};

struct F(&'static str, &'static str, &'static str, &'static str, &'static str, f64, f64, f64, &'static str, &'static str, Value);

fn facility(i: usize, f: F) -> Value {
    let F(lender, akad, purpose, start, due, limit, balance, rate, months, cond, collateral) = f;
    let mut m = Map::new();
    // months: oldest to newest, December 2024 to November 2026; '-' means not reported.
    let marks: Vec<char> = months.chars().collect();
    let days = |k: u32| [0, 0, 41, 104, 152, 233][k as usize];
    for (n, c) in marks.iter().rev().enumerate() {
        let at = 2026 * 12 + 10 - n;
        let base = format!("tahunBulan{:02}", n + 1);
        m.insert(base.clone(), json!(format!("{}{:02}", at / 12, at % 12 + 1)));
        if let Some(k) = c.to_digit(10) {
            m.insert(format!("{base}Kol"), json!(k.to_string()));
            m.insert(format!("{base}Ht"), json!(days(k)));
        }
    }
    let k = marks.iter().rev().find_map(|c| c.to_digit(10)).unwrap_or(1);
    let late = if k > 1 && cond == "00" { (balance * 0.06 * (k - 1) as f64).round() } else { 0.0 };
    let extra = json!({
        "ljkKet": lender, "cabangKet": "Kantor Pusat", "noRekening": format!("CONTOH-{:04}", 1207 + i * 391),
        "sifatKreditPembiayaanKet": if due.is_empty() { "Kartu Kredit" } else { "Lainnya" },
        "akadKreditPembiayaanKet": akad, "jenisPenggunaanKet": purpose, "tanggalMulai": start, "tanggalJatuhTempo": due,
        "plafonAwal": limit, "plafon": limit, "bakiDebet": balance, "sukuBungaImbalan": rate, "kualitas": k.to_string(),
        "jumlahHariTunggakan": if cond == "00" { days(k) } else { 0 }, "tunggakanPokok": late, "tunggakanBunga": (late * 0.3).round(),
        "kondisi": cond, "kondisiKet": match cond { "00" => "Fasilitas Aktif", "02" => "Lunas", _ => "Dihapusbukukan" },
        "tanggalKondisi": if cond == "00" { "" } else { "20260320" }, "agunan": collateral,
    });
    m.extend(extra.as_object().unwrap().clone());
    Value::Object(m)
}
fn land(value: f64, owner: &str) -> Value {
    json!([{"jenisAgunanKet": "Tanah dan Bangunan", "nilaiAgunanMenurutLJK": value, "buktiKepemilikan": "SHM CONTOH 00123",
        "namaPemilikAgunan": owner, "alamatAgunan": "Jl. Contoh No. 8", "jenisPengikatanKet": "Hak Tanggungan", "peringkatAgunan": "1"}])
}
fn car(kind: &str, value: f64, owner: &str) -> Value {
    json!([{"jenisAgunanKet": kind, "nilaiAgunanMenurutLJK": value, "buktiKepemilikan": "BPKB CONTOH 4571",
        "namaPemilikAgunan": owner, "alamatAgunan": "Jl. Contoh No. 8", "jenisPengikatanKet": "Fidusia"}])
}
fn person(n: usize, name: &str, birth: &str, job: &str, work: &str, facs: Vec<F>) -> Report {
    let company = birth.is_empty();
    let body = json!({
        "nomorLaporan": format!("CONTOH/{n:03}/2026"), "posisiDataTerakhir": "202611",
        "dataPokokDebitur": [{"namaDebitur": name, "noIdentitas": format!("00000000000000{n:02}"), "npwp": format!("00.000.000.0-000.{n:03}"),
            "jenisKelaminKet": if company { "Persekutuan Komanditer (CV)" } else { "" }, "tempatLahir": "Kota Contoh", "tanggalLahir": birth,
            "alamat": format!("Jl. Contoh No. {}", n * 7), "kelurahan": "Mekar Contoh", "kabKotaKet": "Kab. Contoh", "kodePos": "00000",
            "pekerjaanKet": job, "tempatBekerja": work, "pelaporKet": "Bank Contoh Nusantara"}],
        "fasilitas": {"kreditPembiayan": facs.into_iter().enumerate().map(|(i, f)| facility(n * 3 + i, f)).collect::<Vec<_>>()}
    });
    let mut root = json!({"header": {"tanggalHasil": format!("202612{:02}093000", 24 - n), "nomorBagian": 1, "totalBagian": 1,
        "kodeTujuanPermintaanKet": "Penilaian calon debitur"}});
    root[if company { "perusahaan" } else { "individual" }] = body;
    let mut r = read(root.to_string().as_bytes(), "Data contoh").expect("sample").remove(0);
    r.sample = true;
    r
}

pub fn reports() -> Vec<Report> {
    let (none, a) = (json!([]), "111111111111111111111111");
    let mut v = vec![
        person(1, "Nur Aini Lestari", "19880412", "Pedagang", "Toko Contoh Berkah", vec![
            F("Bank Contoh Nusantara", "Murabahah", "Modal Kerja", "20240915", "20280915", 150e6, 74.5e6, 11.5, "111111223321111111111111", "00", land(420e6, "Nur Aini Lestari")),
            F("Contoh Multifinance", "Pembiayaan Multiguna", "Konsumsi", "20250610", "20280610", 48e6, 27.2e6, 16.0, "------111111122111111111", "00", car("Kendaraan Bermotor", 61e6, "Nur Aini Lestari")),
            F("Bank Contoh Syariah", "", "Konsumsi", "20230101", "", 12e6, 3.4e6, 21.0, a, "00", none.clone()),
            F("BPRS Contoh Amanah", "Murabahah", "Modal Kerja", "20230320", "20260320", 40e6, 0.0, 14.0, "1111111111221111--------", "02", none.clone()),
        ]),
        person(2, "Bagus Prakoso", "19920827", "Pegawai Swasta", "PT Contoh Logistik", vec![
            F("Bank Contoh Nusantara", "Kredit Pemilikan Rumah", "Konsumsi", "20210705", "20360705", 380e6, 291e6, 9.75, a, "00", land(510e6, "Bagus Prakoso")),
            F("Contoh Multifinance", "Pembiayaan Kendaraan", "Konsumsi", "20250214", "20280214", 24e6, 11.3e6, 15.0, "--1111111111111111111111", "00", car("Sepeda Motor", 22e6, "Bagus Prakoso")),
        ]),
        person(3, "CV Tirta Makmur Contoh", "", "Perdagangan Eceran", "", vec![
            F("Bank Contoh Syariah", "Musyarakah", "Modal Kerja", "20240301", "20270301", 850e6, 512e6, 12.0, "111111111122222333222211", "00", land(1.35e9, "Direktur CV Contoh")),
            F("BPRS Contoh Amanah", "Ijarah", "Investasi", "20250820", "20290820", 260e6, 201e6, 13.5, "--------1111111111112222", "00", car("Mesin Produksi", 240e6, "CV Tirta Makmur Contoh")),
        ]),
        person(4, "Hendra Wijayanto", "19790103", "Wiraswasta", "Bengkel Contoh Jaya", vec![
            F("Fintech Contoh Dana", "Pinjaman Tunai", "Konsumsi", "20250405", "20260405", 9e6, 8.1e6, 24.0, "----112233445555--------", "03", none.clone()),
            F("BPRS Contoh Amanah", "Murabahah", "Modal Kerja", "20240710", "20270710", 95e6, 58.8e6, 14.5, "111111111222233344444555", "00", car("Kendaraan Bermotor", 88e6, "Hendra Wijayanto")),
        ]),
        person(5, "Dewi Anggraini", "19960519", "Guru", "Sekolah Contoh", vec![]),
    ];
    let r = &mut v[0].review;
    (r.status, r.income, r.other_income, r.ask_amount, r.ask_tenor, r.ask_margin) = ("ditinjau".into(), 14.5e6, 2e6, 75e6, 36.0, 12.0);
    r.note = "Tunggakan pertengahan 2025 terjadi saat toko direnovasi. Minta bukti pelunasan dan rekening koran 6 bulan.".into();
    v[1].review.status = "layak".into();
    v[3].review.status = "ditolak".into();
    v
}
