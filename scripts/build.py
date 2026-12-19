#!/usr/bin/env python3
"""Build single-file index.html: embed vendor pdf-lib (MIT) + src/core.js into src/app.html."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
app = (root / "src/app.html").read_text(encoding="utf-8")
pdflib = (root / "vendor/pdf-lib.min.js").read_text(encoding="utf-8")
core = (root / "src/core.js").read_text(encoding="utf-8")
assert "</script" not in pdflib, "pdf-lib contains </script"
assert "/*__PDFLIB__*/" in app and "/*__CORE__*/" in app
out = app.replace("/*__PDFLIB__*/", pdflib).replace("/*__CORE__*/", core)
(root / "index.html").write_text(out, encoding="utf-8")
print(f"index.html built: {len(out.encode('utf-8'))} bytes")
