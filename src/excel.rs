use crate::ideb::{Facility, Report};
use rust_xlsxwriter::{Color, Format, Workbook, Worksheet, XlsxError};
use std::collections::BTreeMap;
use std::path::Path;

pub fn status_label(s: &str) -> &'static str {
    match s {
        "ditinjau" => "Sedang ditinjau",
        "layak" => "Layak",
        "bahas" => "Perlu dibahas",
        "ditolak" => "Ditolak",
        _ => "Belum ditinjau",
    }
}
pub fn worst(r: &Report) -> u8 {
    if r.reported_worst > 0 {
        return r.reported_worst;
    }
    r.facilities
        .iter()
        .flat_map(|f| {
            f.history
                .iter()
                .map(|m| m.kol)
                .chain(f.active.then_some(f.kol))
        })
        .max()
        .unwrap_or(0)
}
pub(crate) fn sheet<'a>(
    b: &'a mut Workbook,
    name: &str,
    heads: &[(&str, f64)],
) -> Result<&'a mut Worksheet, XlsxError> {
    let bold = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x0F766E));
    let s = b.add_worksheet().set_name(name)?;
    for (c, (h, w)) in heads.iter().enumerate() {
        s.write_with_format(0, c as u16, *h, &bold)?;
        s.set_column_width(c as u16, *w)?;
    }
    s.set_freeze_panes(1, 1)?;
    s.set_row_height(0, 22)?;
    Ok(s)
}

pub fn write(reports: &[&Report], to: &Path) -> Result<(), XlsxError> {
    let mut b = Workbook::new();
    let rp = Format::new().set_num_format("#,##0");
    let s = sheet(
        &mut b,
        "Ringkasan",
        &[
            ("Nama", 30.),
            ("No. identitas", 21.),
            ("No. laporan", 32.),
            ("Tanggal hasil", 17.),
            ("Posisi data", 15.),
            ("Berjalan", 13.),
            ("Plafon berjalan", 19.),
            ("Baki debet berjalan", 23.),
            ("Kol terburuk 24 bln", 22.),
            ("Status", 20.),
            ("Catatan", 50.),
            ("Bulan terburuk sumber", 25.),
            ("Kol berjalan terburuk", 24.),
            ("Hari tunggakan maks.", 25.),
            ("Tunggakan pokok", 21.),
            ("Tunggakan bunga", 22.),
            ("Denda", 19.),
            ("Baki debet sumber", 22.),
            ("Plafon sumber", 21.),
            ("Pemeriksaan saldo", 24.),
            ("Sumber dan dasar rekap", 54.),
            ("Catatan impor", 60.),
        ],
    )?;
    for (i, r) in reports.iter().enumerate() {
        let n = i as u32 + 1;
        let live = || r.facilities.iter().filter(|f| f.active);
        for (c, t) in [
            &r.name,
            &r.id_no,
            &r.report_no,
            &r.result_date,
            &r.data_position,
        ]
        .iter()
        .enumerate()
        {
            s.write(n, c as u16, t.as_str())?;
        }
        s.write(n, 5, live().count() as u32)?;
        s.write_with_format(n, 6, live().map(|f| f.limit).sum::<f64>(), &rp)?;
        s.write_with_format(n, 7, live().map(|f| f.balance).sum::<f64>(), &rp)?;
        if worst(r) > 0 {
            s.write(n, 8, worst(r))?;
        }
        s.write(n, 9, status_label(&r.review.status))?;
        s.write(n, 10, r.review.note.as_str())?;
        s.write(n, 11, r.reported_month.as_str())?;
        if let Some(k) = live().map(|f| f.kol).max().filter(|k| *k > 0) {
            s.write(n, 12, k)?;
        }
        if let Some(days) = live().map(|f| f.days).max() {
            s.write(n, 13, days)?;
        }
        if !r.recap {
            s.write_with_format(n, 14, live().map(|f| f.arrears_principal).sum::<f64>(), &rp)?;
        }
        s.write_with_format(n, 15, live().map(|f| f.arrears_margin).sum::<f64>(), &rp)?;
        s.write_with_format(n, 16, live().map(|f| f.penalty).sum::<f64>(), &rp)?;
        if let Some(value) = r.reported_balance {
            s.write_with_format(n, 17, value, &rp)?;
            let matching = (live().map(|f| f.balance).sum::<f64>() - value).abs() < 0.005;
            let status = if r.parts.len() < r.total_parts as usize {
                "Belum lengkap"
            } else if matching {
                "Cocok"
            } else {
                "Berbeda"
            };
            s.write(n, 19, status)?;
        }
        if let Some(value) = r.reported_limit {
            s.write_with_format(n, 18, value, &rp)?;
        }
        let source = if r.recap {
            "Rekap cetak · plafon awal · saldo positif"
        } else if r.sample {
            "Data contoh"
        } else if r.from_pdf {
            "PDF iDeb · plafon efektif · fasilitas aktif"
        } else {
            "Teks iDeb · plafon efektif · fasilitas aktif"
        };
        s.write(n, 20, source)?;
        s.write(n, 21, r.notes.join(" • "))?;
    }
    if !reports.is_empty() {
        s.autofilter(0, 0, reports.len() as u32, 21)?;
    }
    let s = sheet(
        &mut b,
        "Per pelapor",
        &[
            ("Nama", 30.),
            ("No. laporan", 32.),
            ("Pelapor", 45.),
            ("Berjalan", 13.),
            ("Plafon berjalan", 20.),
            ("Baki debet", 19.),
            ("Tunggakan pokok", 22.),
            ("Tunggakan bunga", 22.),
            ("Denda", 17.),
            ("Hari maks.", 14.),
            ("Kol maks.", 14.),
        ],
    )?;
    let mut n = 0;
    for r in reports {
        let mut groups: BTreeMap<&str, Vec<&Facility>> = BTreeMap::new();
        for f in r.facilities.iter().filter(|f| f.active) {
            groups.entry(&f.lender).or_default().push(f);
        }
        for (lender, loans) in groups {
            n += 1;
            s.write(n, 0, r.name.as_str())?;
            s.write(n, 1, r.report_no.as_str())?;
            s.write(n, 2, lender)?;
            s.write(n, 3, loans.len() as u32)?;
            let sum = |field: fn(&Facility) -> f64| loans.iter().map(|f| field(f)).sum::<f64>();
            for (col, value) in [
                (4, sum(|f| f.limit)),
                (5, sum(|f| f.balance)),
                (7, sum(|f| f.arrears_margin)),
                (8, sum(|f| f.penalty)),
            ] {
                s.write_with_format(n, col, value, &rp)?;
            }
            if !r.recap {
                s.write_with_format(n, 6, sum(|f| f.arrears_principal), &rp)?;
            }
            s.write(n, 9, loans.iter().map(|f| f.days).max().unwrap_or_default())?;
            if let Some(k) = loans.iter().map(|f| f.kol).max().filter(|k| *k > 0) {
                s.write(n, 10, k)?;
            }
        }
    }
    if n > 0 {
        s.autofilter(0, 0, n, 10)?;
    }
    let s = sheet(
        &mut b,
        "Fasilitas",
        &[
            ("Nama", 28.),
            ("Pelapor", 28.),
            ("No. rekening", 18.),
            ("Jenis", 20.),
            ("Akad", 24.),
            ("Penggunaan", 16.),
            ("Mulai", 12.),
            ("Jatuh tempo", 12.),
            ("Plafon", 16.),
            ("Baki debet", 16.),
            ("Bunga/imbalan %", 15.),
            ("Kol", 6.),
            ("Hari tunggakan", 14.),
            ("Tunggakan pokok", 22.),
            ("Tunggakan imbalan", 23.),
            ("Denda", 16.),
            ("Restrukturisasi", 18.),
            ("Kondisi", 20.),
            ("Plafon awal", 20.),
            ("Angsuran sumber", 20.),
            ("Info kredit", 45.),
            ("Halaman PDF", 16.),
            ("No. laporan", 32.),
            ("Cabang", 30.),
            ("Jenis kredit", 42.),
            ("Angsuran analis", 21.),
            ("Urutan fasilitas", 19.),
        ],
    )?;
    let rows = || {
        reports
            .iter()
            .flat_map(|r| r.facilities.iter().map(move |f| (r, f)))
    };
    let mut n = 0;
    for r in reports {
        for (i, f) in r.facilities.iter().enumerate() {
            n += 1;
            for (c, t) in [
                &r.name, &f.lender, &f.account, &f.kind, &f.akad, &f.purpose, &f.start, &f.due,
            ]
            .iter()
            .enumerate()
            {
                s.write(n, c as u16, t.as_str())?;
            }
            for (c, v) in [
                (9, f.balance),
                (14, f.arrears_margin),
                (15, f.penalty),
                (18, f.limit_initial),
            ] {
                s.write_with_format(n, c, v, &rp)?;
            }
            if !r.recap {
                s.write_with_format(n, 8, f.limit, &rp)?;
                s.write_with_format(n, 13, f.arrears_principal, &rp)?;
            }
            if let Some(v) = f.installment {
                s.write_with_format(n, 19, v, &rp)?;
            }
            s.write(n, 20, f.credit_info.as_str())?;
            if f.page > 0 {
                s.write(n, 21, f.page)?;
            }
            s.write(n, 22, r.report_no.as_str())?;
            s.write(n, 23, f.branch.as_str())?;
            s.write(n, 24, f.nature.as_str())?;
            let key = format!("{}|{}|{}", i, f.account, f.lender);
            if let Some(v) = r.review.installments.get(&key) {
                s.write_with_format(n, 25, *v, &rp)?;
            }
            s.write(n, 26, i as u32 + 1)?;
            s.write(n, 10, f.rate)?;
            if f.kol > 0 {
                s.write(n, 11, f.kol)?;
            }
            s.write(n, 12, f.days)?;
            s.write(n, 16, f.restructures)?;
            s.write(n, 17, f.condition.as_str())?;
        }
    }
    if n > 0 {
        s.autofilter(0, 0, n, 26)?;
    }
    let s = sheet(
        &mut b,
        "Riwayat 24 bulan",
        &[
            ("Nama", 28.),
            ("Pelapor", 38.),
            ("No. rekening", 18.),
            ("Bulan", 13.),
            ("Kol", 9.),
            ("Hari tunggakan", 19.),
            ("No. laporan", 32.),
            ("Urutan fasilitas", 19.),
        ],
    )?;
    let mut n = 0;
    for r in reports {
        for (i, f) in r.facilities.iter().enumerate() {
            for m in &f.history {
                n += 1;
                for (c, t) in [&r.name, &f.lender, &f.account, &m.ym].iter().enumerate() {
                    s.write(n, c as u16, t.as_str())?;
                }
                s.write(n, 4, m.kol)?;
                s.write(n, 5, m.days)?;
                s.write(n, 6, r.report_no.as_str())?;
                s.write(n, 7, i as u32 + 1)?;
            }
        }
    }
    if n > 0 {
        s.autofilter(0, 0, n, 7)?;
    }
    let s = sheet(
        &mut b,
        "Agunan",
        &[
            ("Nama", 28.),
            ("Pelapor", 28.),
            ("Jenis", 24.),
            ("Nilai", 17.),
            ("Bukti kepemilikan", 24.),
            ("Pemilik", 26.),
            ("Pengikatan", 18.),
            ("Alamat", 40.),
        ],
    )?;
    let mut n = 0;
    for (r, f) in rows() {
        for a in &f.collateral {
            n += 1;
            for (c, t) in [
                (0, &r.name),
                (1, &f.lender),
                (2, &a.kind),
                (4, &a.proof),
                (5, &a.owner),
                (6, &a.binding),
                (7, &a.address),
            ] {
                s.write(n, c, t.as_str())?;
            }
            if !r.recap {
                s.write_with_format(n, 3, a.value, &rp)?;
            }
        }
    }
    b.save(to)
}

#[cfg(test)]
mod tests {
    #[test]
    fn writes_a_workbook() {
        let all = crate::sample::reports();
        let to = std::env::temp_dir().join(format!("idebrecap-test-{}.xlsx", std::process::id()));
        super::write(&all.iter().collect::<Vec<_>>(), &to).unwrap();
        let bytes = std::fs::read(&to).unwrap();
        std::fs::remove_file(&to).unwrap();
        assert!(bytes.starts_with(b"PK") && bytes.len() > 5000);
    }
}
