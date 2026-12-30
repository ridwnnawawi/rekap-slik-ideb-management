//! Reads iDeb (SLIK result) text files into one plain shape.
//! Field names follow the commonly seen iDeb JSON layout; every lookup ignores
//! case and accepts several spellings, because real files vary.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Month {
    pub ym: String,
    pub kol: u8,
    pub days: u32,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Collateral {
    pub kind: String,
    pub value: f64,
    pub proof: String,
    pub owner: String,
    pub address: String,
    pub binding: String,
    pub rank: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Facility {
    pub page: u32,
    pub installment: Option<f64>,
    pub credit_info: String,
    pub kind: String,
    pub lender: String,
    pub branch: String,
    pub account: String,
    pub nature: String,
    pub akad: String,
    pub purpose: String,
    pub sector: String,
    pub start: String,
    pub due: String,
    pub limit_initial: f64,
    pub limit: f64,
    pub balance: f64,
    pub rate: f64,
    pub kol: u8,
    pub days: u32,
    pub arrears_principal: f64,
    pub arrears_margin: f64,
    pub penalty: f64,
    pub restructures: u32,
    pub restructure_date: String,
    pub condition: String,
    pub condition_date: String,
    pub active: bool,
    pub written_off: bool,
    pub history: Vec<Month>,
    pub collateral: Vec<Collateral>,
    pub guarantors: Vec<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Identity {
    pub name: String,
    pub id_no: String,
    pub npwp: String,
    pub gender: String,
    pub birth_place: String,
    pub birth_date: String,
    pub address: String,
    pub job: String,
    pub workplace: String,
    pub reporter: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Review {
    pub status: String,
    pub note: String,
    pub income: f64,
    pub other_income: f64,
    pub ask_amount: f64,
    pub ask_tenor: f64,
    pub ask_margin: f64,
    /// Installments the analyst typed over the estimate, by facility key.
    pub installments: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Report {
    pub recap: bool,
    pub reported_balance: Option<f64>,
    pub reported_limit: Option<f64>,
    pub reported_worst: u8,
    pub reported_month: String,
    pub id: String,
    pub company: bool,
    pub name: String,
    pub id_no: String,
    pub report_no: String,
    pub purpose: String,
    pub result_date: String,
    pub data_position: String,
    pub parts: Vec<u32>,
    pub total_parts: u32,
    pub source: String,
    pub sample: bool,
    /// Read from a PDF, and what the reader could not confirm there.
    pub from_pdf: bool,
    pub notes: Vec<String>,
    pub identities: Vec<Identity>,
    pub facilities: Vec<Facility>,
    pub review: Review,
}

fn get<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    let o = v.as_object()?;
    keys.iter().find_map(|k| {
        o.iter()
            .find(|(n, x)| n.eq_ignore_ascii_case(k) && !x.is_null())
            .map(|(_, x)| x)
    })
}
fn text(v: &Value, keys: &[&str]) -> String {
    for k in keys {
        let s = match get(v, &[k]) {
            Some(Value::String(s)) => s.trim().to_string(),
            Some(Value::Number(n)) => n.to_string(),
            _ => continue,
        };
        if !s.is_empty() {
            return s;
        }
    }
    String::new()
}
pub fn number(s: &str) -> f64 {
    let mut t: String = s
        .chars()
        .filter(|c| c.is_ascii_digit() || ".,-".contains(*c))
        .collect();
    if t.contains(',') && t.rfind(',') > t.rfind('.') {
        t = t.replace('.', "");
        t = if t.matches(',').count() > 1 {
            t.replace(',', "")
        } else {
            t.replace(',', ".")
        };
    } else {
        t = t.replace(',', "");
        if t.matches('.').count() > 1 {
            t = t.replace('.', "");
        }
    }
    t.parse()
        .ok()
        .filter(|n: &f64| n.is_finite())
        .unwrap_or(0.0)
}
fn num(v: &Value, keys: &[&str]) -> f64 {
    number(&text(v, keys))
}
fn optional_number(v: &Value, key: &str) -> Option<f64> {
    let raw = text(v, &[key]);
    raw.bytes()
        .any(|c| c.is_ascii_digit())
        .then(|| number(&raw))
}

/// "20261130…" or "2026-11-30…" becomes "2026-11-30"; "202611" becomes "2026-11".
pub fn date(s: &str) -> String {
    let iso = s.len() >= 10 && s.is_ascii() && &s[4..5] == "-" && &s[7..8] == "-";
    if iso {
        return s[..10].to_string();
    }
    let digits = s.bytes().take_while(u8::is_ascii_digit).count();
    match digits {
        6 => format!("{}-{}", &s[..4], &s[4..6]),
        n if n >= 8 => format!("{}-{}-{}", &s[..4], &s[4..6], &s[6..8]),
        _ => s.to_string(),
    }
}
fn day(v: &Value, keys: &[&str]) -> String {
    date(&text(v, keys))
}
fn kol(s: &str) -> u8 {
    s.chars()
        .find(char::is_ascii_digit)
        .and_then(|c| c.to_digit(10))
        .filter(|k| (1..=5).contains(k))
        .unwrap_or(0) as u8
}
fn list<'a>(v: &'a Value, keys: &[&str]) -> Vec<&'a Value> {
    match get(v, keys) {
        Some(Value::Array(a)) => a.iter().filter(|x| x.is_object()).collect(),
        Some(o @ Value::Object(_)) => vec![o],
        _ => vec![],
    }
}

fn kind_label(key: &str) -> String {
    let k = key.to_lowercase();
    if k.starts_with("kredit") {
        "Kredit / Pembiayaan"
    } else if k == "lc" || k.contains("irrevocable") {
        "Irrevocable L/C"
    } else if k.contains("garansi") {
        "Bank Garansi"
    } else if k.contains("surat") {
        "Surat Berharga"
    } else {
        "Fasilitas Lain"
    }
    .to_string()
}

fn facility(key: &str, v: &Value) -> Facility {
    let mut history = vec![];
    for i in 1..=24 {
        let base = format!("tahunBulan{i:02}");
        let ym = date(&text(v, &[&base]));
        if !ym.is_ascii() || ym.len() < 7 || ym.as_bytes()[4] != b'-' {
            continue;
        }
        let k = kol(&text(v, &[&format!("{base}Kol")]));
        let days = num(v, &[&format!("{base}Ht")]).max(0.0) as u32;
        if k > 0 {
            history.push(Month {
                ym: ym[..7].into(),
                kol: k,
                days,
            });
        }
    }
    history.sort_by(|a, b| a.ym.cmp(&b.ym));
    history.dedup_by(|a, b| a.ym == b.ym);
    let code = text(v, &["kondisi", "kodeKondisi"]);
    let condition = text(v, &["kondisiKet", "keteranganKondisi", "kondisi", "kodeKondisi"]);
    let low = condition.to_lowercase();
    let active = if code.is_empty() && condition.is_empty() {
        true
    } else {
        let mut words = low.split(|c: char| !c.is_alphabetic());
        let stated_active = words.clone().any(|word| word == "aktif")
            && !words.any(|word| matches!(word, "tidak" | "non"));
        code == "00" || code == "0" || stated_active
    };
    Facility {
        page: num(v, &["halaman"]) as u32,
        installment: optional_number(v, "angsuran"),
        credit_info: text(v, &["infoKredit"]),
        kind: kind_label(key),
        lender: text(v, &["ljkKet", "namaLjk", "pelaporKet", "ljk"]),
        branch: text(v, &["cabangKet", "cabang"]),
        account: text(v, &["noRekening", "nomorRekening", "noRekeningFasilitas"]),
        nature: text(
            v,
            &[
                "sifatKreditPembiayaanKet",
                "sifatKet",
                "jenisKreditPembiayaanKet",
            ],
        ),
        akad: text(
            v,
            &["akadKreditPembiayaanKet", "akadPembiayaanKet", "akadKet"],
        ),
        purpose: text(v, &["jenisPenggunaanKet", "tujuanKet"]),
        sector: text(v, &["sektorEkonomiKet"]),
        start: day(
            v,
            &[
                "tanggalMulai",
                "tanggalAkadAwal",
                "tanggalAwalKredit",
                "tanggalDibentuk",
                "tanggalTerbit",
            ],
        ),
        due: day(v, &["tanggalJatuhTempo"]),
        limit_initial: num(v, &["plafonAwal", "plafon", "nominal"]),
        limit: num(v, &["plafon", "plafonAwal", "nominal", "nilai"]),
        balance: num(v, &["bakiDebet", "nominal", "nilai"]),
        rate: num(v, &["sukuBungaImbalan", "sukuBunga", "imbalan"]),
        kol: kol(&text(v, &["kualitas", "kolektibilitas", "kualitasKet"])),
        days: num(v, &["jumlahHariTunggakan"]).max(0.0) as u32,
        arrears_principal: num(v, &["tunggakanPokok"]),
        arrears_margin: num(v, &["tunggakanBunga", "tunggakanBungaImbalan"]),
        penalty: num(v, &["denda"]),
        restructures: num(v, &["frekuensiRestrukturisasi"]).max(0.0) as u32,
        restructure_date: day(
            v,
            &["tanggalRestrukturisasiAkhir", "tanggalRestrukturisasi"],
        ),
        written_off: low.contains("hapus"),
        active,
        condition,
        condition_date: day(v, &["tanggalKondisi"]),
        history,
        collateral: list(v, &["agunan"])
            .into_iter()
            .map(|a| Collateral {
                kind: text(a, &["jenisAgunanKet", "jenisAgunan"]),
                value: num(
                    a,
                    &[
                        "nilaiAgunanMenurutLJK",
                        "nilaiAgunanLjk",
                        "nilaiAgunan",
                        "nilaiAgunanNjop",
                        "nilaiAgunanIndep",
                    ],
                ),
                proof: text(a, &["buktiKepemilikan", "noBuktiKepemilikan"]),
                owner: text(a, &["namaPemilikAgunan", "namaPemilik"]),
                address: text(a, &["alamatAgunan", "alamat", "lokasiKet"]),
                binding: text(a, &["jenisPengikatanKet", "jenisPengikatan"]),
                rank: text(a, &["peringkatAgunan"]),
            })
            .collect(),
        guarantors: list(v, &["penjamin"])
            .into_iter()
            .map(|g| text(g, &["namaPenjamin", "namaLengkap", "nama"]))
            .filter(|s| !s.is_empty())
            .collect(),
    }
}

fn identity(v: &Value) -> Identity {
    let address = ["alamat", "kelurahan", "kecamatan"]
        .iter()
        .map(|k| text(v, &[k]))
        .chain([text(v, &["kabKotaKet", "kabKota"]), text(v, &["kodePos"])])
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ");
    Identity {
        name: text(v, &["namaDebitur", "namaBadanUsaha", "nama", "namaLengkap"]),
        id_no: text(v, &["noIdentitas", "nomorIdentitas", "nik", "npwp"]),
        npwp: text(v, &["npwp"]),
        gender: text(
            v,
            &[
                "jenisKelaminKet",
                "bentukBuKet",
                "bentukBadanUsahaKet",
                "jenisKelamin",
            ],
        ),
        birth_place: text(v, &["tempatLahir", "tempatPendirian"]),
        birth_date: day(
            v,
            &["tanggalLahir", "tanggalPendirian", "tanggalAktaPendirian"],
        ),
        address,
        job: text(
            v,
            &[
                "pekerjaanKet",
                "bidangUsahaKet",
                "sektorEkonomiKet",
                "pekerjaan",
            ],
        ),
        workplace: text(v, &["tempatBekerja"]),
        reporter: text(v, &["pelaporKet", "pelapor", "ljkKet"]),
    }
}

/// One file may hold a person, a company, or a list of results.
pub fn read(bytes: &[u8], source: &str) -> Result<Vec<Report>, String> {
    if bytes.starts_with(b"%PDF") {
        return Err("PDF ini tidak bisa dibuka sebagai teks iDeb.".into());
    }
    if bytes.starts_with(b"PK") {
        return Err("Ini file ZIP. Ekstrak dulu, lalu buka file teks di dalamnya.".into());
    }
    let raw = String::from_utf8_lossy(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes));
    let root: Value = serde_json::from_str(raw.trim()).map_err(|_| {
        "Isinya bukan teks iDeb yang bisa dibaca. File mungkin terenkripsi atau tidak lengkap."
            .to_string()
    })?;
    let roots = match &root {
        Value::Array(a) => a.iter().collect(),
        v => vec![v],
    };
    let mut out = vec![];
    for r in roots {
        for (keys, company) in [
            (&["individual"][..], false),
            (&["perusahaan", "badanUsaha"][..], true),
        ] {
            for body in list(r, keys) {
                out.push(report(r, body, company, source));
            }
        }
    }
    if out.is_empty() {
        return Err(
            "Tidak ada data debitur di file ini. Pastikan ini hasil iDeb dari SLIK.".into(),
        );
    }
    Ok(out)
}

fn report(root: &Value, body: &Value, company: bool, source: &str) -> Report {
    let empty = Value::Null;
    let head = get(root, &["header"]).unwrap_or(&empty);
    let summary = get(body, &["ringkasanFasilitas"]).unwrap_or(&empty);
    let recap = body
        .get("formatRekap")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let search = get(body, &["parameterPencarian"]).unwrap_or(&empty);
    let identities: Vec<_> = list(body, &["dataPokokDebitur", "dataPokok"])
        .into_iter()
        .map(identity)
        .collect();
    let first = |f: fn(&Identity) -> &String, keys: &[&str]| {
        identities
            .iter()
            .map(f)
            .find(|s| !s.is_empty())
            .cloned()
            .unwrap_or_else(|| text(search, keys))
    };
    let name = first(|i| &i.name, &["namaDebitur", "namaBadanUsaha", "nama"]);
    let id_no = first(|i| &i.id_no, &["noIdentitas", "nomorIdentitas", "npwp"]);
    let report_no = text(body, &["nomorLaporan", "noLaporan"]);
    let request = text(head, &["idPermintaan", "kodeReferensiPengguna"]);
    let result_date = Some(day(head, &["tanggalHasil"]))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| day(body, &["tanggalPermintaan"]));
    let mut facilities = vec![];
    if let Some(Value::Object(groups)) = get(body, &["fasilitas"]) {
        for (key, v) in groups {
            if let Value::Array(a) = v {
                facilities.extend(a.iter().filter(|x| x.is_object()).map(|x| facility(key, x)));
            }
        }
    }
    let id = if !report_no.is_empty() {
        report_no.clone()
    } else if !request.is_empty() {
        format!("{request}/{id_no}")
    } else {
        format!("{id_no}/{name}/{result_date}")
    };
    Report {
        recap,
        reported_balance: optional_number(summary, "bakiDebetTotal"),
        reported_limit: optional_number(
            summary,
            if recap {
                "plafonAwalTotal"
            } else {
                "plafonEfektifTotal"
            },
        ),
        reported_worst: kol(&text(summary, &["kualitasTerburuk"])),
        reported_month: day(summary, &["kualitasBulanDataTerburuk"]),
        id,
        company,
        report_no,
        id_no,
        result_date,
        name: if name.is_empty() {
            "Tanpa nama".into()
        } else {
            name
        },
        purpose: text(
            head,
            &[
                "kodeTujuanPermintaanKet",
                "tujuanPermintaanKet",
                "kodeTujuanPermintaan",
            ],
        ),
        data_position: day(body, &["posisiDataTerakhir"]),
        parts: vec![(num(head, &["nomorBagian"]) as u32).max(1)],
        total_parts: (num(head, &["totalBagian"]) as u32).max(1),
        source: source.into(),
        sample: false,
        from_pdf: false,
        notes: vec![],
        identities,
        facilities,
        review: Review::default(),
    }
}

#[derive(Debug, PartialEq)]
pub enum Added {
    New,
    Updated,
    Joined,
    Already,
}

/// Adds a result to the library. Big results come in numbered parts, which are joined;
/// opening the same single-part result again refreshes it and keeps the analyst's notes.
pub fn add(all: &mut Vec<Report>, new: Report) -> Added {
    let same_report = all
        .iter()
        .position(|r| r.id == new.id && r.sample == new.sample);
    // Earlier versions missed the report number and debtor on some official PDFs.
    let legacy = || {
        all.iter().position(|r| {
            let same_number = new.report_no.len() >= 8
                && r.report_no.split_whitespace().any(|v| v == new.report_no);
            let same_identity =
                !new.id_no.is_empty() && r.id_no == new.id_no && r.report_no.is_empty();
            r.from_pdf
                && !r.sample
                && r.name == "Tanpa nama"
                && r.source == new.source
                && new.name != "Tanpa nama"
                && (same_number || same_identity)
        })
    };
    let Some(old) = same_report.or_else(legacy).map(|i| &mut all[i]) else {
        all.insert(0, new);
        return Added::New;
    };
    // The text file is exact; a PDF of the same result never replaces it.
    if new.from_pdf && !old.from_pdf {
        return Added::Already;
    }
    if new.recap && !old.recap && old.name != "Tanpa nama" {
        return Added::Already;
    }
    if new.total_parts <= 1 || old.from_pdf {
        let review = std::mem::take(&mut old.review);
        *old = Report { review, ..new };
        return Added::Updated;
    }
    if old.parts.contains(&new.parts[0]) {
        return Added::Already;
    }
    old.parts.extend(&new.parts);
    old.parts.sort();
    old.total_parts = old.total_parts.max(new.total_parts);
    old.facilities.extend(new.facilities);
    old.identities.extend(new.identities);
    Added::Joined
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn facility_status_keeps_paid_and_inactive_distinct() {
        let loan = |v| facility("kreditPembiayan", &v);
        for s in ["Nonaktif", "Tidak aktif", "Non-aktif", "Lunas", "Dihapusbukukan", "Saldo nol"] {
            assert!(!loan(json!({"kondisiKet": s})).active);
        }
        assert!(loan(json!({"kondisiKet": "Fasilitas Aktif"})).active);
        assert!(loan(json!({"kondisi": "00", "bakiDebet": 0})).active);
        assert_eq!(loan(json!({"kodeKondisi": "02"})).condition, "02");
    }
    #[test]
    fn numbers_and_dates() {
        assert_eq!(number("15000000"), 15e6);
        assert_eq!(number("15.000.000,50"), 15000000.5);
        assert_eq!(number("15,000,000.50"), 15000000.5);
        assert_eq!(number("12.5"), 12.5);
        assert_eq!(number("12,5"), 12.5);
        assert_eq!(number(""), 0.0);
        assert_eq!(date("20261130101500"), "2026-11-30");
        assert_eq!(date("2026-11-30T10:00"), "2026-11-30");
        assert_eq!(date("202611"), "2026-11");
        assert_eq!(date("é2026-11-30"), "é2026-11-30");
    }
    #[test]
    fn refuses_other_files() {
        for (b, word) in [
            (&b"%PDF-1.7"[..], "PDF"),
            (b"PK\x03\x04", "ZIP"),
            (b"halo", "terenkripsi"),
            (b"{\"a\":1}", "debitur"),
            (b"", "terenkripsi"),
        ] {
            assert!(read(b, "x").unwrap_err().contains(word));
        }
    }
    fn part(n: u32, total: u32, lender: &str) -> Report {
        let v = json!({"header": {"nomorBagian": n, "totalBagian": total.to_string()},
            "individual": {"nomorLaporan": "R1", "dataPokokDebitur": [{"namaDebitur": "A"}],
            "fasilitas": {"kreditPembiayan": [{"ljkKet": lender, "bakiDebet": 5, "kualitas": "2", "kondisi": "00",
                "tahunBulan01": "202611", "tahunBulan01Kol": "2", "tahunBulan01Ht": "14", "tahunBulan02": "202610", "tahunBulan02Kol": "1"}]}}});
        read(v.to_string().as_bytes(), "f").unwrap().remove(0)
    }
    #[test]
    fn joins_parts_and_keeps_notes() {
        let mut all = vec![];
        assert_eq!(add(&mut all, part(2, 2, "B")), Added::New);
        assert_eq!(add(&mut all, part(1, 2, "A")), Added::Joined);
        assert_eq!(add(&mut all, part(1, 2, "A")), Added::Already);
        assert_eq!(
            (all[0].facilities.len(), all[0].parts.clone()),
            (2, vec![1, 2])
        );
        let mut one = vec![part(1, 1, "A")];
        one[0].review.note = "penting".into();
        assert_eq!(add(&mut one, part(1, 1, "Z")), Added::Updated);
        assert_eq!(
            (
                one[0].review.note.as_str(),
                one[0].facilities[0].lender.as_str()
            ),
            ("penting", "Z")
        );
        let pdf = Report {
            from_pdf: true,
            ..part(1, 1, "PDF")
        };
        assert_eq!(add(&mut one, pdf), Added::Already);
        assert_eq!(one[0].facilities[0].lender, "Z");
        let h = &one[0].facilities[0].history;
        assert_eq!(
            (h[0].ym.as_str(), h[1].ym.as_str(), h[1].days),
            ("2026-10", "2026-11", 14)
        );
    }
    #[test]
    fn samples_read_through_the_same_reader() {
        let all = crate::sample::reports();
        assert_eq!(all.len(), 5);
        assert!(all.iter().all(|r| r.sample && !r.name.is_empty()));
        assert!(all.iter().any(|r| r.company));
        assert_eq!(all[0].facilities[0].history.len(), 24);
        assert!(all
            .iter()
            .flat_map(|r| &r.facilities)
            .any(|f| f.written_off && !f.active));
    }

    #[test]
    fn reimport_recovers_malformed_pdf_footer() {
        let mut old = part(1, 1, "A");
        old.from_pdf = true;
        old.name = "Tanpa nama".into();
        old.report_no = "77/IDEB/UJI/2026 | Operator 01".into();
        old.id = old.report_no.clone();
        old.review.note = "periksa".into();
        let mut all = vec![old];
        let mut fixed = part(1, 1, "B");
        fixed.report_no = "77/IDEB/UJI/2026".into();
        fixed.id = fixed.report_no.clone();
        fixed.from_pdf = true;
        assert_eq!(add(&mut all, fixed), Added::Updated);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].review.note, "periksa");
        assert_eq!(all[0].name, "A");
    }
}
