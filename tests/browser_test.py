#!/usr/bin/env python3
"""Browser test + screenshots (mobile/tablet/desktop). Needs playwright chromium.
Generates sample PDFs with node/pdf-lib, uploads, merges, verifies download."""
import os, pathlib, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
os.environ.setdefault("TMPDIR", str(ROOT / ".tmp"))
(ROOT / ".tmp").mkdir(exist_ok=True)
(ROOT / "screenshots").mkdir(exist_ok=True)

# sample PDFs via node
gen = """
const fs=require('fs');global.PDFLib=require('./vendor/pdf-lib.min.js');
(async()=>{const {PDFDocument,StandardFonts}=PDFLib;
for(const [name,texts] of [['sample-a.pdf',['Alpha one','Alpha two']],['sample-b.pdf',['Beta one']]]){
 const d=await PDFDocument.create();const f=await d.embedFont(StandardFonts.Helvetica);
 for(const t of texts){const p=d.addPage([595,842]);p.drawText(t,{x:50,y:750,size:18,font:f});}
 fs.writeFileSync('.tmp/'+name,await d.save());}})();
"""
subprocess.run(["node", "-e", gen], cwd=ROOT, check=True)

from playwright.sync_api import sync_playwright
results = []
def check(name, cond):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name)

with sync_playwright() as p:
    browser = p.chromium.launch()
    # functional test desktop
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    external = []
    page.on("request", lambda r: external.append(r.url) if r.url.startswith("http") else None)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((ROOT / "index.html").as_uri())
    page.wait_for_timeout(600)
    check("page loads, title visible", page.locator("h1").inner_text().strip() != "")
    check("simple mode shows 6 tool cards", page.locator(".tool-card").count() == 6)
    check("no external requests on load", len(external) == 0)
    check("no page errors", len(errors) == 0)
    # merge flow
    page.set_input_files("#fileInput", [str(ROOT / ".tmp/sample-a.pdf"), str(ROOT / ".tmp/sample-b.pdf")])
    page.wait_for_function("document.querySelectorAll('#fileList li').length===2", timeout=15000)
    check("file list shows 2 files with page counts", page.locator("#fileList li").count() == 2)
    with page.expect_download(timeout=15000) as dl_info:
        page.click("#runBtn")
        page.wait_for_selector("#results a.dl", timeout=15000)
        page.click("#results a.dl")
    dl = dl_info.value
    out = ROOT / ".tmp/merged-out.pdf"
    dl.save_as(str(out))
    check("merged download is PDF", out.read_bytes()[:4] == b"%PDF")
    # verify merged page count via node
    cnt = subprocess.run(["node", "-e",
        "global.PDFLib=require('./vendor/pdf-lib.min.js');const fs=require('fs');"
        "PDFLib.PDFDocument.load(fs.readFileSync('.tmp/merged-out.pdf')).then(d=>console.log(d.getPageCount()))"],
        cwd=ROOT, capture_output=True, text=True)
    check("merged PDF has 3 pages", cnt.stdout.strip() == "3")
    # language switch
    page.select_option("#langSel", "en")
    page.wait_for_timeout(300)
    check("English switch works", "Merge" in page.locator(".tool-card").first.inner_text())
    page.select_option("#langSel", "zh-CN")
    page.wait_for_timeout(300)
    check("Simplified switch works", "合并" in page.locator(".tool-card").first.inner_text())
    page.select_option("#langSel", "zh-TW")
    # advanced mode shows 8 cards
    page.click("#modeAdv")
    page.wait_for_timeout(300)
    check("advanced mode shows 9 tool cards", page.locator(".tool-card").count() == 9)
    # extract text flow
    page.locator(".tool-card").nth(7).click()
    page.click("#runBtn")
    page.wait_for_function("document.querySelector('#extractText').value.includes('Alpha')", timeout=15000)
    check("extract text shows Alpha", "Alpha" in page.locator("#extractText").input_value())
    page.locator(".tool-card").nth(8).click()
    page.click("#runBtn")
    page.wait_for_selector("#results a.dl", timeout=15000)
    check("inspect report shown", "chars" in page.locator("#extractText").input_value())
    page.click("#modeSimple")
    page.wait_for_timeout(300)
    page.screenshot(path=str(ROOT / "screenshots/desktop-1280.png"), full_page=False)
    # tablet + mobile
    for name, w, h in [("tablet-820", 820, 1180), ("mobile-390", 390, 844)]:
        pg = browser.new_page(viewport={"width": w, "height": h})
        pg.goto((ROOT / "index.html").as_uri())
        pg.wait_for_timeout(600)
        overflow = pg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
        check(f"{name} no horizontal overflow", not overflow)
        pg.screenshot(path=str(ROOT / f"screenshots/{name}.png"), full_page=False)
        pg.close()
    browser.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results)-len(failed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
