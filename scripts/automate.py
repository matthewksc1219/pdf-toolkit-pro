#!/usr/bin/env python3
"""One-click pipeline: build -> core tests -> secret scan -> manifest."""
import hashlib, json, pathlib, re, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
subprocess.run([sys.executable, "scripts/build.py"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/test_core.mjs"], cwd=ROOT, check=True)
secret = re.compile(r"(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)")
files = []
for p in sorted(ROOT.rglob("*")):
    if p.is_file() and ".tmp" not in p.parts and p.suffix in {".html", ".js", ".md", ".py", ".mjs", ".json", ".webmanifest", ".yml", ".svg"}:
        data = p.read_bytes()
        if secret.search(data.decode("utf-8", "ignore")):
            print("SECRET FOUND:", p); sys.exit(1)
        files.append({"path": str(p.relative_to(ROOT)), "bytes": len(data),
                      "sha256": hashlib.sha256(data).hexdigest()})
(ROOT / "manifest.json").write_text(json.dumps(
    {"name": "PdfOneStopTools", "version": "1.0.0", "files": files},
    ensure_ascii=False, indent=2), encoding="utf-8")
print(f"pipeline OK: {len(files)} text files, secret scan clean, manifest.json written")
