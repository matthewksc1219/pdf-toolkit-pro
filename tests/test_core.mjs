// Node tests for PdfCore. Run: node tests/test_core.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.PDFLib = require(path.join(root, 'vendor/pdf-lib.min.js'));
eval(fs.readFileSync(path.join(root, 'src/core.js'), 'utf8'));
const C = globalThis.PdfCore;
const { PDFDocument, StandardFonts } = globalThis.PDFLib;
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }
function throws(fn, name) { try { fn(); ok(false, name); } catch { ok(true, name); } }
const inflate = async (b) => zlib.inflateSync(Buffer.from(b));

async function makePdf(texts) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of texts) {
    const p = doc.addPage([595, 842]);
    p.drawText(t, { x: 50, y: 750, size: 18, font });
  }
  return doc.save();
}
// 1x1 red PNG
const PNG_1PX = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));

const a = await makePdf(['Alpha page one', 'Alpha page two']);
const b = await makePdf(['Beta only page']);

// pure helpers
ok(JSON.stringify(C.parsePageRange('1-2,4', 5)) === '[0,1,3]', 'parsePageRange basic');
ok(JSON.stringify(C.parsePageRange('3-', 5)) === '[2,3,4]', 'parsePageRange open end');
ok(JSON.stringify(C.parsePageRange('2,2,1', 3)) === '[1,0]', 'parsePageRange dedupe order');
throws(() => C.parsePageRange('9', 3), 'parsePageRange out of bounds throws');
throws(() => C.parsePageRange('abc', 3), 'parsePageRange bad input throws');
ok(JSON.stringify(C.parseSplitGroups('1-2;3', 3)) === '[[0,1],[2]]', 'parseSplitGroups');
ok(JSON.stringify(C.moveItem([1, 2, 3], 0, 2)) === '[2,3,1]', 'moveItem');
ok(C.formatPageNumber('Page {n} / {total}', 2, 9) === 'Page 2 / 9', 'formatPageNumber');
ok(C.isPdfBytes(a) && !C.isPdfBytes(new Uint8Array([1, 2, 3, 4, 5])), 'isPdfBytes');
ok(C.humanSize(2048) === '2.0 KB', 'humanSize');
ok(C.extractTextFromContent('(Hello) Tj [(Wor) -200 (ld)] TJ') === 'HelloWor ld', 'extractTextFromContent TJ spacing');
ok(C.decodeLiteral('a\\(b\\)c') === 'a(b)c', 'decodeLiteral escapes');

// merge
const merged = await C.mergePdfs([a, b]);
ok(await C.pageCount(merged) === 3, 'merge page count 3');
let texts = await C.extractText(merged, inflate);
ok(texts[0].includes('Alpha page one') && texts[2].includes('Beta only page'), 'merge order + text extraction');
try { await C.mergePdfs([a]); ok(false, 'merge single file rejected'); } catch { ok(true, 'merge single file rejected'); }

// split
const parts = await C.splitPdf(merged, C.parseSplitGroups('1-2;3', 3));
ok(parts.length === 2 && await C.pageCount(parts[0]) === 2 && await C.pageCount(parts[1]) === 1, 'split groups page counts');
const extracted = await C.extractPages(merged, C.parsePageRange('2-3', 3));
texts = await C.extractText(extracted, inflate);
ok(texts.length === 2 && texts[0].includes('Alpha page two'), 'extract pages range');

// reorder / delete / rotate
const reordered = await C.reorderDeleteRotate(merged, [2, 0], { 2: 90 });
texts = await C.extractText(reordered, inflate);
ok(texts.length === 2 && texts[0].includes('Beta'), 'reorder+delete order');
let infos = await C.pageInfos(reordered);
ok(infos[0].rotation === 90 && infos[1].rotation === 0, 'reorder rotation applied');
const rotated = await C.rotatePages(a, [0, 1], 180);
infos = await C.pageInfos(rotated);
ok(infos.every(i => i.rotation === 180), 'rotate all pages 180');

// page numbers + watermark (ASCII font path)
const numbered = await C.addPageNumbers(a, { template: 'Page {n} / {total}', pos: 'bottom-center', start: 1 });
texts = await C.extractText(numbered, inflate);
ok(texts[0].includes('Page 1 / 2') && texts[1].includes('Page 2 / 2'), 'page numbers drawn + extractable');
const skip = await C.addPageNumbers(a, { template: '{n}', skipFirst: true, start: 5 });
texts = await C.extractText(skip, inflate);
ok(!texts[0].includes('5') && texts[1].includes('6'), 'page numbers skip first + start offset');
const wm = await C.addWatermark(a, { text: 'DRAFT COPY', opacity: 0.2 });
texts = await C.extractText(wm, inflate);
ok(texts[0].includes('DRAFT COPY'), 'watermark text drawn');
try { await C.addWatermark(a, { text: '副本' }); ok(false, 'CJK watermark without renderer rejected honestly'); }
catch { ok(true, 'CJK watermark without renderer rejected honestly'); }
const wmImg = await C.addWatermark(a, { pngBytes: PNG_1PX, opacity: 0.3 });
ok(await C.pageCount(wmImg) === 2, 'watermark image (CJK canvas) path valid PDF');
const placed = await C.placePngOnPage(a, PNG_1PX, 1, 0.1, 0.1, 0.3);
ok(await C.pageCount(placed) === 2, 'place PNG (signature/annotation) valid PDF');
try { await C.placePngOnPage(a, PNG_1PX, 9, 0, 0, 0.3); ok(false, 'place PNG bad page rejected'); }
catch { ok(true, 'place PNG bad page rejected'); }

// images to PDF
const imgPdf = await C.imagesToPdf([{ bytes: PNG_1PX, type: 'png' }, { bytes: PNG_1PX, type: 'png' }], { page: 'a4' });
ok(await C.pageCount(imgPdf) === 2, 'imagesToPdf A4 page count');
const imgFit = await C.imagesToPdf([{ bytes: PNG_1PX, type: 'png' }], { page: 'fit' });
ok(await C.pageCount(imgFit) === 1, 'imagesToPdf fit page count');

// extract: no text layer honesty
texts = await C.extractText(imgPdf, inflate);
ok(texts.every(t => t === ''), 'image-only PDF extracts empty (no fake OCR)');

// compress
const comp = await C.compressPdf(merged, { stripMeta: true });
ok(C.isPdfBytes(comp.bytes) && await C.pageCount(comp.bytes) === 3, 'compress output valid PDF same pages');
ok(typeof comp.savedPct === 'number' && comp.before === merged.length, 'compress reports honest sizes');
const jpegList = await C.listJpegImages(merged);
ok(Array.isArray(jpegList) && jpegList.length === 0, 'listJpegImages none in text PDF');
const rec = await C.recompressImages(merged, async () => null);
ok(rec.changed === 0 && C.isPdfBytes(rec.bytes), 'recompressImages no-op safe');

// encrypted / not-pdf honesty
try { await C.pageCount(new Uint8Array([1, 2, 3, 4, 5, 6])); ok(false, 'non-PDF rejected'); }
catch (e) { ok(e.message === 'not-pdf', 'non-PDF rejected'); }


// document info / sanitize / metadata (v1.1.0)
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]); p1.drawText('Hello info', { x: 50, y: 750, size: 18, font });
  doc.addPage([595, 842]); // blank candidate
  const img = await doc.embedPng(PNG_1PX);
  const p3 = doc.addPage([595, 842]); p3.drawImage(img, { x: 50, y: 700, width: 50, height: 50 });
  doc.setTitle('Secret Title'); doc.setAuthor('Someone'); doc.setKeywords(['alpha', 'beta']);
  const bytes = await doc.save();
  const info = await C.documentInfo(bytes, inflate);
  ok(info.pageCount === 3 && info.title === 'Secret Title' && info.author === 'Someone', 'documentInfo metadata');
  ok(JSON.stringify(info.blankCandidates) === '[1]', 'blank candidate only empty page, image page kept');
  ok(info.pages[0].textChars > 0 && info.pages[2].imageCount === 1, 'documentInfo per-page text/image');
  const clean = await C.sanitizePdf(bytes, { stripMeta: true, removeBlank: true }, inflate);
  ok(await C.pageCount(clean.bytes) === 2 && clean.removedPages.length === 1, 'sanitize removes blank candidate');
  const info2 = await C.documentInfo(clean.bytes, inflate);
  ok(!info2.title && !info2.author, 'sanitize strips metadata');
  const kept = await C.sanitizePdf(bytes, { stripMeta: false, removeBlank: false }, inflate);
  ok(await C.pageCount(kept.bytes) === 3, 'sanitize opt-out keeps pages');
  const blankOnly = await (async () => { const d = await PDFDocument.create(); d.addPage([200, 200]); return d.save(); })();
  const cleanBlank = await C.sanitizePdf(blankOnly, { removeBlank: true }, inflate);
  ok(await C.pageCount(cleanBlank.bytes) === 1, 'sanitize never removes last page');
  const meta = await C.setMetadata(clean.bytes, { title: '新標題', author: 'Kenny', keywords: 'a, b' });
  const info3 = await C.documentInfo(meta, inflate);
  ok(info3.title === '新標題' && info3.author === 'Kenny', 'setMetadata CJK title/author');
}

// ---- static checks on built index.html ----
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
ok(html.length > 500000, 'index.html embeds pdf-lib (single file, >500KB)');
ok(!/<script[^>]+src=/i.test(html), 'no external script (no CDN)');
ok(!/<link[^>]+href="https?:/i.test(html), 'no external stylesheet/font');
ok(!/<img[^>]+src="https?:/i.test(html), 'no external images');
// external anchors allowed only to provider help pages (scan app source;
// vendor pdf-lib contains inert URL strings in comments, never fetched)
const anchors = [...fs.readFileSync(path.join(root, 'src/app.html'), 'utf8').matchAll(/https:\/\/[a-z0-9.-]+/gi)].map(m => m[0]);
const allowed = ['https://ollama.com', 'https://lmstudio.ai', 'https://huggingface.co', 'https://router.huggingface.co', 'https://openrouter.ai', 'https://api.example.com'];
const bad = [...new Set(anchors)].filter(u => !allowed.includes(u));
ok(bad.length === 0, 'only provider help/API URLs present: ' + (bad.join(',') || 'clean'));
// i18n completeness: same keys in all 3 languages
const appSrc = fs.readFileSync(path.join(root, 'src/app.html'), 'utf8');
function langKeys(name) {
  const start = appSrc.indexOf("'" + name + "':{") >= 0 ? appSrc.indexOf("'" + name + "':{") : appSrc.indexOf(name + ':{');
  const seg = appSrc.slice(start, appSrc.indexOf('\n}', start));
  return new Set([...seg.matchAll(/(?:^|[,{]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)].map(m => m[1]));
}
const kTW = langKeys('zh-TW'), kCN = langKeys('zh-CN'), kEN = langKeys('en');
const missing = [...kTW].filter(k => !kCN.has(k) || !kEN.has(k));
ok(kTW.size > 90, 'i18n zh-TW keys > 90 (' + kTW.size + ')');
ok(missing.length === 0, 'i18n zh-CN/en complete vs zh-TW' + (missing.length ? ' missing: ' + missing.join(',') : ''));
// secret scan (own files)
const secretRe = /(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
let secretFound = false;
for (const f of ['src/app.html', 'src/core.js', 'index.html', 'sw.js', 'manifest.webmanifest']) {
  if (secretRe.test(fs.readFileSync(path.join(root, f), 'utf8'))) secretFound = true;
}
ok(!secretFound, 'secret scan clean');

ok(!/adSlot|adsense|廣告示範|示範位|去廣告/i.test(html + appSrc), 'no ad slot / AdSense / ad-removal switch (ad-free)');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
