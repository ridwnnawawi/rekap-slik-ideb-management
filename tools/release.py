"""Rilis Rekap SLIK & Ideb Management (installer NSIS bertanda tangan untuk menu Update aplikasi).

    python tools/release.py                 -> scan kata terlarang, build rilis bertanda tangan, latest.json, portable .rar,
                                               SHA256SUMS.txt di RILIS/v<versi>/, dan pohon publik _publik/ (riwayat git sendiri)
    python tools/release.py --publish       -> juga push _publik ke GitHub dan buat rilis v<versi> berisi aset di atas
         [--rename-from ideb-recap]            (repo dibuat bila belum ada, atau diganti nama dari repo lama)
    python tools/release.py --test-bundle 9.9.0 <folder>
                                            -> bundle uji bertanda tangan versi lain untuk tests/update.mjs (tanpa build ulang)

Sebelum rilis: naikkan versi di tauri.conf.json + Cargo.toml (+ Cargo.lock lewat cargo build) dan tulis CATATAN-RILIS/v<versi>.txt.
Kunci tanda tangan + sandinya ada di KUNCI-UPDATE/ (gitignored, ACL terkunci); hanya dipakai lewat variabel lingkungan dan tidak
pernah dicetak. Token GitHub: D:/PROGRAM/github-token.txt (hanya dibaca saat --publish, tidak pernah dicetak).
"""
import base64, datetime, hashlib, io, json, os, re, shutil, subprocess, sys, tarfile, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KEYDIR = ROOT / "KUNCI-UPDATE"
KEY, KEYPASS = KEYDIR / "rekap-slik-ideb.key", KEYDIR / "kunci-update.password.txt"
TARGET = Path(os.environ.get("CARGO_TARGET_DIR") or ROOT / "target")
OWNER, REPO = "ridwnnawawi", "rekap-slik-ideb-management"
PRODUCT = "Rekap SLIK & Ideb Management"
ASSET = "Rekap-SLIK-Ideb-Management"        # nama aset tanpa spasi/& (GitHub mengganti spasi dengan titik)
EXE = "rekap-slik-ideb.exe"
PUBLIC = ROOT / "_publik"                    # pohon publik dengan riwayat git sendiri (riwayat lokal master tidak dipublikasi)
TOKEN_FILE = Path(r"D:\PROGRAM\github-token.txt")
RAR = Path(r"C:\Program Files\WinRAR\Rar.exe")
NPX = ["cmd", "/c", "npm", "exec", "--yes", "--package=@tauri-apps/cli@2.13.1", "--", "tauri"]
# Pola kata terlarang (nama kantor, alamat jaringan internal, dll.) TIDAK ditulis di repo publik: dibaca dari file lokal
# yang di-gitignore (tools/kata-terlarang.txt, satu regex). Tanpa file itu rilis berhenti.
FORBIDDEN_FILE = ROOT / "tools" / "kata-terlarang.txt"
# Identifier Tauri netral (id.rekapslik.ideb). Data lama versi kantor dipindah lewat skrip di folder distribusi kantor.
ALLOW = []  # tidak ada pengecualian


def die(msg):
    print("GAGAL:", msg)
    sys.exit(1)


def run(cmd, **kw):
    r = subprocess.run(cmd, cwd=kw.pop("cwd", ROOT), capture_output=True, text=True, **kw)
    if r.returncode:
        die(f"{cmd[0] if isinstance(cmd, list) else cmd} gagal:\n{(r.stdout + r.stderr)[-3000:]}")
    return r.stdout


def version():
    conf = json.loads((ROOT / "tauri.conf.json").read_text(encoding="utf-8"))
    cargo = re.search(r'^version = "([^"]+)"', (ROOT / "Cargo.toml").read_text(encoding="utf-8"), re.M).group(1)
    if conf["version"] != cargo:
        die(f"versi tauri.conf.json {conf['version']} beda dengan Cargo.toml {cargo}")
    return conf["version"]


def forbidden():
    if not FORBIDDEN_FILE.exists():
        die(f"pola kata terlarang belum ada: {FORBIDDEN_FILE}")
    return re.compile(FORBIDDEN_FILE.read_text(encoding="utf-8").strip(), re.I)


def clean(text):
    for a in ALLOW:
        text = text.replace(a, "")
    return text


def scan_tree(files):
    """files: {path relatif: bytes}. Kembalikan daftar temuan kata terlarang (nama file dan isi teks)."""
    bad, FORBIDDEN = [], forbidden()
    for rel, data in files.items():
        if FORBIDDEN.search(rel):
            bad.append("nama file: " + rel)
        if "vendor/" in rel:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for n, line in enumerate(clean(text).splitlines(), 1):
            if FORBIDDEN.search(line):
                bad.append(f"{rel}:{n}: {line.strip()[:120]}")
    return bad


def scan_binary(path):
    data, FORBIDDEN = path.read_bytes(), forbidden()
    hits = set()
    for text in (data.decode("latin-1"), data.decode("utf-16-le", "ignore"), data[1:].decode("utf-16-le", "ignore")):
        for m in FORBIDDEN.finditer(clean(text)):
            hits.add(m.group(0).lower())
    return sorted(hits)


def committed_files():
    """Isi commit HEAD (bukan berkas kerja yang belum di-commit)."""
    raw = subprocess.run(["git", "archive", "--format=tar", "HEAD"], cwd=ROOT, capture_output=True, check=True).stdout
    out = {}
    with tarfile.open(fileobj=io.BytesIO(raw)) as t:
        for m in t.getmembers():
            if m.isfile():
                out[m.name] = t.extractfile(m).read()
    return out


def signing_env():
    if not KEY.exists() or not KEYPASS.exists():
        die(f"kunci tanda tangan update tidak ada di {KEYDIR}")
    env = dict(os.environ)
    env["TAURI_SIGNING_PRIVATE_KEY"] = KEY.read_text(encoding="utf-8").strip()
    env["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"] = KEYPASS.read_text(encoding="utf-8").strip()
    env["CARGO_TARGET_DIR"] = str(TARGET)
    # Jalur folder pengguna/proyek pembangun tidak boleh tertanam di exe (pesan panic menyimpan jalur sumber crate).
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join([f"--remap-path-prefix={Path.home()}=~", f"--remap-path-prefix={ROOT}=."])
    env["PATH"] = str(Path.home() / ".cargo" / "bin") + os.pathsep + env.get("PATH", "")
    return env


def bundle(env, ver=None):
    cmd = NPX + ["bundle", "--bundles", "nsis", "--no-binary-patching"]
    if ver:
        cmd += ["--config", json.dumps({"version": ver})]
    r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True)
    if r.returncode:
        die("bundle gagal:\n" + (r.stdout + r.stderr).replace(env["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"], "***")[-3000:])
    setup = TARGET / "release" / "bundle" / "nsis" / f"{PRODUCT}_{ver or version()}_x64-setup.exe"
    sig = setup.with_name(setup.name + ".sig")
    if not setup.exists() or not sig.exists():
        die(f"installer atau tanda tangannya tidak ditemukan: {setup}")
    return setup, sig


def signed_version(sig_text):
    """Versi di 'trusted comment' tanda tangan minisign (ditulis Tauri CLI)."""
    raw = base64.b64decode(sig_text).decode("utf-8", "replace")
    m = re.search(r"trusted comment:.*?\bversion:([^\s]+)", raw)
    return m.group(1) if m else None


def test_bundle(ver, out):
    """Bundle bertanda tangan versi `ver` dari exe rilis yang sudah ada, untuk tests/update.mjs."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    env = signing_env()
    cur = TARGET / "release" / "bundle" / "nsis" / f"{PRODUCT}_{version()}_x64-setup.exe.sig"
    if not cur.exists():
        die("jalankan release.py dulu (tanda tangan versi sekarang belum ada)")
    setup, sig = bundle(env, ver)
    shutil.copy(setup, out / "new.exe")
    shutil.copy(sig, out / "new.exe.sig")
    shutil.copy(cur, out / "cur.exe.sig")
    (out / "new.version").write_text(ver, encoding="utf-8")
    setup.unlink(); sig.unlink()  # jangan tertinggal di folder bundle rilis
    print(f"bundle uji {ver} di {out} (versi bertanda tangan: {signed_version((out / 'new.exe.sig').read_text().strip())})")


def export_public(ver, files):
    """Pohon publik = isi commit HEAD master, riwayat git sendiri (satu commit per rilis)."""
    PUBLIC.mkdir(exist_ok=True)
    for e in PUBLIC.iterdir():
        if e.name != ".git":
            shutil.rmtree(e) if e.is_dir() else e.unlink()
    for rel, data in files.items():
        p = PUBLIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    fresh = not (PUBLIC / ".git").exists()
    if fresh:
        run(["git", "init", "-q", "-b", "main"], cwd=PUBLIC)
    for k, v in (("user.name", "Ridwan Nawawi"), ("user.email", "45894926+ridwnnawawi@users.noreply.github.com"), ("core.autocrlf", "false")):
        run(["git", "config", k, v], cwd=PUBLIC)
    run(["git", "add", "-A"], cwd=PUBLIC)
    if run(["git", "status", "--porcelain"], cwd=PUBLIC).strip():
        run(["git", "commit", "-q", "-m", f"{PRODUCT} {ver}"], cwd=PUBLIC)
    head = run(["git", "log", "--oneline", "-1"], cwd=PUBLIC).strip()
    count = run(["git", "rev-list", "--count", "HEAD"], cwd=PUBLIC).strip()
    print(f"Pohon publik: {PUBLIC} ({len(files)} file, {count} commit, HEAD {head})")


def main():
    args = sys.argv[1:]
    if "--test-bundle" in args:
        i = args.index("--test-bundle")
        return test_bundle(args[i + 1], args[i + 2])
    ver = version()
    notes_file = ROOT / "CATATAN-RILIS" / f"v{ver}.txt"
    if not notes_file.exists():
        die(f"tulis dulu catatan rilis {notes_file}")
    notes = notes_file.read_text(encoding="utf-8-sig").replace("\r", "").strip()
    if run(["git", "status", "--porcelain", "--untracked-files=no"]).strip():
        print("PERINGATAN: ada perubahan yang belum di-commit; pohon publik memakai commit HEAD.")
    files = committed_files()
    bad = scan_tree(files)
    if bad:
        die("kata terlarang di file yang dilacak git:\n" + "\n".join(bad[:60]))
    print(f"Pindai sumber: {len(files)} file bersih")

    env = signing_env()
    (ROOT / "build.rs").touch()  # UI ditanam saat kompilasi
    r = subprocess.run(["cargo", "build", "--release", "--locked"], cwd=ROOT, env=env, capture_output=True, text=True)
    if r.returncode:
        die("cargo build --release gagal:\n" + r.stderr[-3000:])
    setup, sig = bundle(env)
    sig_text = sig.read_text(encoding="utf-8").strip()
    if signed_version(sig_text) not in (ver, None):
        die(f"tanda tangan untuk versi {signed_version(sig_text)}, bukan {ver}")

    out = ROOT / "RILIS" / f"v{ver}"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    setup_name = f"{ASSET}_{ver}_x64-setup.exe"
    shutil.copy(setup, out / setup_name)
    (out / (setup_name + ".sig")).write_text(sig_text, encoding="utf-8")
    url = f"https://github.com/{OWNER}/{REPO}/releases/download/v{ver}/{setup_name}"
    pub_date = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    entry = {"signature": sig_text, "url": url}
    latest = {"version": ver, "notes": notes, "pub_date": pub_date, "platforms": {"windows-x86_64": entry, "windows-x86_64-nsis": entry}}
    (out / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / "CATATAN-RILIS.txt").write_text(notes + "\n", encoding="utf-8")

    # portable: exe + PANDUAN.md (isi README)
    stage = out / "_portable"
    stage.mkdir()
    shutil.copy(TARGET / "release" / EXE, stage / EXE)
    shutil.copy(ROOT / "README.md", stage / "PANDUAN.md")
    rar = f"{ASSET}-{ver}-portable.rar"
    run([str(RAR), "a", "-ep1", "-idq", str(out / rar), str(stage / EXE), str(stage / "PANDUAN.md")])
    run([str(RAR), "t", "-idq", str(out / rar)])
    for b in (stage / EXE, out / setup_name):
        hits = scan_binary(b)
        if hits:
            die(f"kata terlarang di {b.name}: {hits}")
    shutil.rmtree(stage)

    sums = [(hashlib.sha256((out / f).read_bytes()).hexdigest(), f) for f in (setup_name, setup_name + ".sig", "latest.json", rar)]
    (out / "SHA256SUMS.txt").write_text("".join(f"{h}  {f}\n" for h, f in sums), encoding="utf-8")
    print(f"Rilis v{ver} siap di {out}")
    for f in sorted(out.iterdir()):
        print(f"  {f.name:60} {f.stat().st_size:>12,} byte")
    print(f"  tanda tangan untuk versi: {signed_version(sig_text)}; latest.json -> {url}")

    export_public(ver, files)
    if "--publish" not in args:
        print("\nBelum dipublikasi. Jalankan dengan --publish bila Ridwan sudah setuju.")
        return
    publish(ver, out, notes, args)


def publish(ver, out, notes, args):
    tok = TOKEN_FILE.read_text(encoding="utf-8").strip()

    def api(method, url, data=None, raw=None, ctype="application/json"):
        req = urllib.request.Request(url if url.startswith("http") else "https://api.github.com" + url, method=method,
                                     data=raw if raw is not None else (json.dumps(data).encode() if data is not None else None),
                                     headers={"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json",
                                              "Content-Type": ctype, "User-Agent": "rekap-slik-ideb-release"})
        try:
            with urllib.request.urlopen(req, timeout=900) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    old = args[args.index("--rename-from") + 1] if "--rename-from" in args else None
    desc = "Rekap SLIK & Ideb Management: pengajuan, persetujuan, proses dan rekap hasil iDeb SLIK OJK (Windows, Tauri 2)"
    st, repo = api("GET", f"/repos/{OWNER}/{REPO}")
    if st == 404 and old:
        st, repo = api("PATCH", f"/repos/{OWNER}/{old}", {"name": REPO, "description": desc})
    elif st == 404:
        st, repo = api("POST", "/user/repos", {"name": REPO, "description": desc, "private": False, "has_wiki": False})
    if st not in (200, 201):
        die(f"repo gagal {st}: {repo.get('message')}")
    header = "AUTHORIZATION: basic " + base64.b64encode(f"x-access-token:{tok}".encode()).decode()
    # --force: riwayat publik dimulai dari pohon _publik (riwayat lama repo yang diganti nama ditimpa)
    r = subprocess.run(["git", "-c", "http.extraHeader=" + header, "-c", "credential.helper=", "push", "--force",
                        f"https://github.com/{OWNER}/{REPO}.git", "main:main"], cwd=PUBLIC, capture_output=True, text=True)
    if r.returncode:
        die("push gagal: " + (r.stderr or r.stdout).replace(tok, "***")[-600:])
    print("push ok")
    st, rel = api("GET", f"/repos/{OWNER}/{REPO}/releases/tags/v{ver}")
    if st == 200:
        api("DELETE", f"/repos/{OWNER}/{REPO}/releases/{rel['id']}")
    api("DELETE", f"/repos/{OWNER}/{REPO}/git/refs/tags/v{ver}")
    st, rel = api("POST", f"/repos/{OWNER}/{REPO}/releases", {"tag_name": f"v{ver}", "target_commitish": "main",
                                                              "name": f"{PRODUCT} {ver}", "body": notes, "make_latest": "true"})
    if st != 201:
        die(f"rilis gagal {st}: {rel.get('message')}")
    up = rel["upload_url"].split("{")[0]
    for f in sorted(out.iterdir()):
        if f.is_dir() or f.name == "CATATAN-RILIS.txt":
            continue
        st, a = api("POST", up + "?name=" + urllib.parse.quote(f.name), raw=f.read_bytes(), ctype="application/octet-stream")
        if a.get("name") != f.name:
            die(f"nama aset berubah di GitHub: {f.name} -> {a.get('name')} (status {st})")
        print("  terunggah:", a.get("browser_download_url"))
    print("Terbit:", rel["html_url"])


if __name__ == "__main__":
    main()
