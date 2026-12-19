# PDF One-Stop Tools (PDF百寶箱) v1.1.0

On-device PDF tools that never upload your files. Merge, split, delete/reorder pages, rotate, page numbers & watermarks, fill-in text, signatures, images-to-PDF, text extraction and compression — all inside your browser, fully offline-capable. Made for IDs, contracts and medical documents you would rather not upload.

[繁體中文](README.md) · [简体中文](README.zh-CN.md)

## Usage

Open `index.html` in a browser (single file, PDF engine embedded, no network or install needed). Platform decision: GitHub only (repository / Releases; GitHub Pages web version only with Kenny's approval), not Cloudflare.

1. **Choose a task** — simple mode shows six large cards (merge, split, compress, images-to-PDF, page numbers/watermark, fill/sign) in a three-step flow.
2. **Add files** — drag & drop or pick; reorder with up/down buttons.
3. **Do it** — download the result.

Advanced mode adds per-page cards (delete/reorder/rotate with text-layer snippets), text extraction, batch apply, templates, history, and an optional OCR/AI assistant (bring your own key).

## Features

| Tool | Details |
|---|---|
| Merge | Combine PDFs in order |
| Split / extract | Ranges like `1-3,5`; semicolons make separate files `1-2;3-4`; empty = one file per page |
| Delete / reorder / rotate | Per-page cards: move, delete/restore, rotate per page or all |
| Page numbers / watermark | `{n} / {total}` format, five positions, start number, skip cover; watermark text with opacity (Chinese placed as image so it always renders) |
| Fill text / sign | Type text onto a chosen page/position; draw a signature on the pad and place it |
| Images to PDF | JPG/PNG embedded directly, other formats converted via browser; A4 auto-orientation or fit-image |
| Extract text | Reads the text layer per page; copy or download .txt |
| Compress | Light lossless rewrite; strong mode adds image quality reduction. **No size guarantee** — if not smaller, the original is kept |

## Privacy

- Files live only in tab memory; nothing is uploaded or stored. History records tool/name/time/size only.
- One-tap clear removes files, history and AI keys.
- Optional AI keys (max 5) stay on your device (session-only by default; tick to remember) and are never sent to us (there is no server). AI requests go directly to your chosen provider at your cost. Free options first (Hugging Face, OpenRouter free models); local Ollama / LM Studio supported for zero upload. Without a key, all on-device tools still work.

## Honest limits

- Encrypted/corrupt PDFs produce a clear error — **we do not crack passwords**.
- Scanned PDFs have no text layer; this tool does not pretend to do OCR (bring your own AI key for summarising/translating extracted text; OCR depends on your model).
- No Word/Excel conversion.
- Compression cannot guarantee a smaller file; text PDFs are already small.
- Page previews are text-snippet cards, not rendered thumbnails (keeps the single file light and offline).

## Accessibility & languages

Traditional Chinese (default) / Simplified Chinese / English, instant switch, remembered. Three font sizes (standard / large / extra-large for seniors), high contrast, reduce motion, keyboard support, aria labels and live status region. Spacious layout on phone, tablet and desktop.

## Tech & licence

- Pure front-end, zero backend. PDF engine [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), embedded in `index.html` (original + licence in `vendor/`), no CDN.
- Core logic in `src/core.js` (testable functions); `scripts/build.py` injects engine + core into `src/app.html` to build the single-file `index.html`.
- This project is MIT-licensed (`LICENSE`); third-party licences in `THIRD_PARTY_LICENSES.md`.

## Tests

```bash
python3 scripts/build.py
node tests/test_core.mjs        # 43 checks: merge/split/rotate/numbers/watermark/extract/compress/i18n/offline/secret scan
python3 tests/browser_test.py   # 13 checks: real browser flow + 3-size screenshots (playwright chromium)
```

## Publishing suggestion

First choice: GitHub (repository / Releases); a GitHub Pages web version needs Kenny's approval first. Not on Cloudflare. No public release without approval. See `docs/產品比較.md`.

Ads: a closable placeholder slot is reserved (auto-hidden in extra-large font mode, no publisher ID filled in); real ads require account approval and per-release approval; paid version will be ad-free.
