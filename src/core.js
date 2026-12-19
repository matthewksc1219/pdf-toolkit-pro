/* PdfCore — pure/testable core logic for PDF一站式小工具 v1.0.0
   Works in browser (global PDFLib from embedded pdf-lib 1.17.1, MIT)
   and in Node tests (global.PDFLib set from vendor/pdf-lib.min.js). */
(function (root) {
  'use strict';
  function lib() {
    var L = root.PDFLib;
    if (!L) throw new Error('PDFLib not loaded');
    return L;
  }
  function isPdfBytes(b) {
    return b && b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
  }
  function humanSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }
  /* Parse "1-3,5,8-" (1-based) -> 0-based indices, order preserved, deduped. */
  function parsePageRange(str, total) {
    if (!str || !String(str).trim()) throw new Error('empty-range');
    var out = [], seen = {};
    String(str).split(',').forEach(function (part) {
      part = part.trim(); if (!part) return;
      var m = part.match(/^(\d*)\s*-\s*(\d*)$/);
      if (m) {
        var a = m[1] ? parseInt(m[1], 10) : 1;
        var b = m[2] ? parseInt(m[2], 10) : total;
        if (a < 1 || b < 1 || a > total || b > total) throw new Error('range-out-of-bounds:' + part);
        var step = a <= b ? 1 : -1;
        for (var i = a; step > 0 ? i <= b : i >= b; i += step) {
          if (!seen[i]) { seen[i] = 1; out.push(i - 1); }
        }
      } else if (/^\d+$/.test(part)) {
        var n = parseInt(part, 10);
        if (n < 1 || n > total) throw new Error('range-out-of-bounds:' + part);
        if (!seen[n]) { seen[n] = 1; out.push(n - 1); }
      } else throw new Error('bad-range:' + part);
    });
    if (!out.length) throw new Error('empty-range');
    return out;
  }
  /* Split spec: "1-2;3-4;5-" -> array of index groups. Single group if no ';'. */
  function parseSplitGroups(str, total) {
    return String(str).split(';').map(function (g) { return parsePageRange(g, total); });
  }
  function moveItem(arr, from, to) {
    var a = arr.slice();
    if (from < 0 || from >= a.length || to < 0 || to >= a.length) return a;
    var it = a.splice(from, 1)[0]; a.splice(to, 0, it); return a;
  }
  function formatPageNumber(tpl, n, total) {
    return String(tpl || '{n}').replace(/\{n\}/g, n).replace(/\{total\}/g, total);
  }
  function pageNumberXY(pos, w, h, margin, textW, fontSize) {
    var x = margin, y = margin;
    if (pos.indexOf('center') >= 0) x = (w - textW) / 2;
    if (pos.indexOf('right') >= 0) x = w - margin - textW;
    if (pos.indexOf('top') >= 0) y = h - margin - fontSize;
    return { x: x, y: y };
  }
  async function loadDoc(bytes) {
    if (!isPdfBytes(bytes)) throw new Error('not-pdf');
    try { return await lib().PDFDocument.load(bytes, { ignoreEncryption: false }); }
    catch (e) {
      if (/encrypt/i.test(String(e && e.message))) throw new Error('encrypted-pdf');
      throw new Error('load-failed:' + (e && e.message));
    }
  }
  async function pageCount(bytes) { return (await loadDoc(bytes)).getPageCount(); }
  async function pageInfos(bytes) {
    var doc = await loadDoc(bytes);
    return doc.getPages().map(function (p, i) {
      var s = p.getSize();
      return { index: i, width: Math.round(s.width), height: Math.round(s.height), rotation: p.getRotation().angle };
    });
  }
  async function mergePdfs(buffers) {
    if (!buffers || buffers.length < 2) throw new Error('need-2-files');
    var out = await lib().PDFDocument.create();
    for (var i = 0; i < buffers.length; i++) {
      var src = await loadDoc(buffers[i]);
      var pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach(function (p) { out.addPage(p); });
    }
    return out.save({ useObjectStreams: true });
  }
  async function extractPages(bytes, indices) {
    var src = await loadDoc(bytes);
    var out = await lib().PDFDocument.create();
    var pages = await out.copyPages(src, indices);
    pages.forEach(function (p) { out.addPage(p); });
    return out.save({ useObjectStreams: true });
  }
  async function splitPdf(bytes, groups) {
    var results = [];
    for (var i = 0; i < groups.length; i++) results.push(await extractPages(bytes, groups[i]));
    return results;
  }
  /* order: array of original indices to keep, in new order. rotations: {origIndex: extraDeg} */
  async function reorderDeleteRotate(bytes, order, rotations) {
    if (!order || !order.length) throw new Error('empty-order');
    var src = await loadDoc(bytes);
    var out = await lib().PDFDocument.create();
    var pages = await out.copyPages(src, order);
    pages.forEach(function (p, i) {
      var extra = (rotations && rotations[order[i]]) || 0;
      if (extra) p.setRotation(lib().degrees(((p.getRotation().angle + extra) % 360 + 360) % 360));
      out.addPage(p);
    });
    return out.save({ useObjectStreams: true });
  }
  async function rotatePages(bytes, indices, deg) {
    var doc = await loadDoc(bytes);
    indices.forEach(function (i) {
      var p = doc.getPage(i);
      p.setRotation(lib().degrees(((p.getRotation().angle + deg) % 360 + 360) % 360));
    });
    return doc.save({ useObjectStreams: true });
  }
  function isAscii(s) { return /^[\x00-\x7F]*$/.test(s); }
  /* Page numbers. opts: {template,start,pos,size,skipFirst} ASCII via font;
     non-ASCII template parts need imageRenderer(text)->{png,width,height} (browser canvas). */
  async function addPageNumbers(bytes, opts, imageRenderer) {
    opts = opts || {};
    var doc = await loadDoc(bytes);
    var font = await doc.embedFont(lib().StandardFonts.Helvetica);
    var size = opts.size || 12, margin = opts.margin || 36, start = opts.start || 1;
    var pages = doc.getPages(), total = pages.length;
    for (var i = 0; i < total; i++) {
      if (opts.skipFirst && i === 0) continue;
      var text = formatPageNumber(opts.template || '{n}', start + i, total);
      var p = pages[i], s = p.getSize();
      if (isAscii(text) || !imageRenderer) {
        if (!isAscii(text)) throw new Error('non-ascii-needs-renderer');
        var tw = font.widthOfTextAtSize(text, size);
        var xy = pageNumberXY(opts.pos || 'bottom-center', s.width, s.height, margin, tw, size);
        p.drawText(text, { x: xy.x, y: xy.y, size: size, font: font, color: lib().rgb(0.2, 0.2, 0.2) });
      } else {
        var img = await imageRenderer(text, size);
        var png = await doc.embedPng(img.png);
        var wpt = img.width * 0.75, hpt = img.height * 0.75;
        var xy2 = pageNumberXY(opts.pos || 'bottom-center', s.width, s.height, margin, wpt, hpt);
        p.drawImage(png, { x: xy2.x, y: xy2.y, width: wpt, height: hpt });
      }
    }
    return doc.save({ useObjectStreams: true });
  }
  /* Watermark: opts {text,size,opacity,angle} ASCII font path, or pngBytes image path (CJK via canvas). */
  async function addWatermark(bytes, opts) {
    opts = opts || {};
    var doc = await loadDoc(bytes);
    var opacity = opts.opacity != null ? opts.opacity : 0.18;
    var angle = opts.angle != null ? opts.angle : 45;
    var pages = doc.getPages();
    if (opts.pngBytes) {
      var png = await doc.embedPng(opts.pngBytes);
      pages.forEach(function (p) {
        var s = p.getSize();
        var w = Math.min(s.width * 0.8, png.width * 0.75);
        var h = w * png.height / png.width;
        p.drawImage(png, { x: (s.width - w) / 2, y: (s.height - h) / 2, width: w, height: h, opacity: opacity, rotate: lib().degrees(angle) });
      });
    } else {
      var text = opts.text || 'DRAFT';
      if (!isAscii(text)) throw new Error('non-ascii-needs-renderer');
      var font = await doc.embedFont(lib().StandardFonts.HelveticaBold);
      var size = opts.size || 48;
      pages.forEach(function (p) {
        var s = p.getSize();
        var tw = font.widthOfTextAtSize(text, size);
        p.drawText(text, {
          x: (s.width - tw) / 2, y: s.height / 2, size: size, font: font,
          color: lib().rgb(0.6, 0.6, 0.6), opacity: opacity, rotate: lib().degrees(angle)
        });
      });
    }
    return doc.save({ useObjectStreams: true });
  }
  /* Place a PNG (annotation text rendered by canvas / signature) on one page.
     x,y are fractions 0..1 from bottom-left; widthFrac fraction of page width. */
  async function placePngOnPage(bytes, pngBytes, pageIndex, xFrac, yFrac, widthFrac) {
    var doc = await loadDoc(bytes);
    if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('range-out-of-bounds:page');
    var png = await doc.embedPng(pngBytes);
    var p = doc.getPage(pageIndex), s = p.getSize();
    var w = s.width * (widthFrac || 0.35), h = w * png.height / png.width;
    p.drawImage(png, { x: s.width * (xFrac || 0), y: s.height * (yFrac || 0), width: w, height: h });
    return doc.save({ useObjectStreams: true });
  }
  /* images: [{bytes, type:'jpg'|'png'}]; opts {page:'a4'|'fit', margin} */
  async function imagesToPdf(images, opts) {
    opts = opts || {};
    if (!images || !images.length) throw new Error('need-images');
    var doc = await lib().PDFDocument.create();
    var margin = opts.margin != null ? opts.margin : 36;
    for (var i = 0; i < images.length; i++) {
      var im = images[i];
      var emb = im.type === 'jpg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes);
      if (opts.page === 'fit') {
        var pg = doc.addPage([emb.width * 0.75 + margin * 2, emb.height * 0.75 + margin * 2]);
        pg.drawImage(emb, { x: margin, y: margin, width: emb.width * 0.75, height: emb.height * 0.75 });
      } else {
        var A4 = [595.28, 841.89];
        var landscape = emb.width > emb.height;
        var pw = landscape ? A4[1] : A4[0], ph = landscape ? A4[0] : A4[1];
        var page = doc.addPage([pw, ph]);
        var scale = Math.min((pw - margin * 2) / emb.width, (ph - margin * 2) / emb.height);
        var w = emb.width * scale, h = emb.height * scale;
        page.drawImage(emb, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      }
    }
    return doc.save({ useObjectStreams: true });
  }
  /* ---- Text-layer extraction (basic, honest limits) ---- */
  function decodeLiteral(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var c = str[i];
      if (c === '\\' && i + 1 < str.length) {
        var n = str[++i];
        if (n === 'n') out += '\n'; else if (n === 'r') out += '\r';
        else if (n === 't') out += '\t'; else if (n === '(' || n === ')' || n === '\\') out += n;
        else if (/[0-7]/.test(n)) {
          var oct = n;
          while (oct.length < 3 && /[0-7]/.test(str[i + 1] || '')) oct += str[++i];
          out += String.fromCharCode(parseInt(oct, 8));
        } else out += n;
      } else out += c;
    }
    return out;
  }
  function decodeHex(hex) {
    hex = hex.replace(/\s+/g, '');
    if (hex.length % 2) hex += '0';
    var bytes = [];
    for (var i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.substr(i, 2), 16));
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      var s = '';
      for (var j = 2; j + 1 < bytes.length; j += 2) s += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
      return s;
    }
    return bytes.map(function (b) { return String.fromCharCode(b); }).join('');
  }
  function extractTextFromContent(content) {
    var out = [], i = 0, lastText = '';
    // Token scan for (literal) Tj / [..] TJ / <hex> Tj and T* / Td line breaks
    var re = /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]])*\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj|\bT\*|\bTd\b|\bTD\b/g;
    var m;
    while ((m = re.exec(content)) !== null) {
      var tok = m[0];
      if (tok === 'T*' || tok === 'Td' || tok === 'TD') { out.push('\n'); continue; }
      if (m[1] != null) { out.push(decodeHex(m[1])); continue; }
      if (tok.charAt(0) === '[') {
        var inner = tok.slice(1, tok.lastIndexOf(']'));
        var parts = [], pm, pre = /\((?:\\.|[^\\()])*\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
        while ((pm = pre.exec(inner)) !== null) {
          if (pm[0].charAt(0) === '(') parts.push(decodeLiteral(pm[0].slice(1, -1)));
          else if (pm[1] != null) parts.push(decodeHex(pm[1]));
          else if (pm[2] != null && parseFloat(pm[2]) < -120) parts.push(' ');
        }
        out.push(parts.join(''));
      } else {
        var lit = tok.match(/^\((?:\\.|[^\\()])*\)/)[0];
        out.push(decodeLiteral(lit.slice(1, -1)));
      }
    }
    return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function defaultInflate(bytes) {
    if (typeof DecompressionStream !== 'undefined') {
      var ds = new DecompressionStream('deflate');
      var stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('no-inflate');
  }
  /* inflateFn(bytes)->Promise<Uint8Array> injectable for Node tests (zlib). */
  async function extractText(bytes, inflateFn) {
    var L = lib(), doc = await loadDoc(bytes);
    var inflate = inflateFn || defaultInflate;
    var pages = doc.getPages(), results = [];
    for (var i = 0; i < pages.length; i++) {
      var contents = pages[i].node.Contents();
      var streams = [];
      if (contents) {
        var looked = doc.context.lookup(contents);
        if (looked instanceof L.PDFArray) {
          for (var j = 0; j < looked.size(); j++) streams.push(doc.context.lookup(looked.get(j)));
        } else if (looked) streams.push(looked);
      }
      var text = '';
      for (var k = 0; k < streams.length; k++) {
        var st = streams[k];
        if (!st || !st.getContents) continue;
        var raw = st.getContents();
        var filter = st.dict && st.dict.get(L.PDFName.of('Filter'));
        var fname = filter ? String(filter) : '';
        var data = raw;
        if (/FlateDecode/.test(fname)) {
          try { data = await inflate(raw); } catch (e) { continue; }
        }
        var str = '';
        for (var b = 0; b < data.length; b += 8192) {
          str += String.fromCharCode.apply(null, data.subarray(b, b + 8192));
        }
        var t = extractTextFromContent(str);
        if (t) text += (text ? '\n' : '') + t;
      }
      results.push(text);
    }
    return results;
  }
  /* Compress: honest rewrite. opts {stripMeta}. Returns {bytes,before,after,savedPct}.
     Image recompression is browser-side (canvas) and applied before this via recompressImages. */
  async function compressPdf(bytes, opts) {
    opts = opts || {};
    var doc = await loadDoc(bytes);
    if (opts.stripMeta !== false) {
      try {
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject('');
        doc.setKeywords([]); doc.setProducer('PdfOneStopTools'); doc.setCreator('PdfOneStopTools');
      } catch (e) { /* metadata optional */ }
    }
    var out = await doc.save({ useObjectStreams: true, addDefaultPage: false });
    var before = bytes.length, after = out.length;
    return { bytes: out, before: before, after: after, savedPct: before ? Math.round((1 - after / before) * 1000) / 10 : 0 };
  }
  /* Find embedded JPEG image XObjects (for browser canvas recompression). */
  async function listJpegImages(bytes) {
    var L = lib(), doc = await loadDoc(bytes), found = [];
    doc.context.enumerateIndirectObjects().forEach(function (entry) {
      var ref = entry[0], obj = entry[1];
      if (obj instanceof L.PDFRawStream) {
        var dict = obj.dict;
        var subtype = dict.get(L.PDFName.of('Subtype'));
        var filter = dict.get(L.PDFName.of('Filter'));
        if (subtype && String(subtype) === '/Image' && filter && /DCTDecode/.test(String(filter))) {
          var w = dict.get(L.PDFName.of('Width')), h = dict.get(L.PDFName.of('Height'));
          found.push({ ref: String(ref), width: w ? w.asNumber() : 0, height: h ? h.asNumber() : 0, size: obj.getContents().length });
        }
      }
    });
    return found;
  }
  /* Replace JPEG image streams using async recompress(jpegBytes,w,h)->{bytes,width,height}|null */
  async function recompressImages(bytes, recompress) {
    var L = lib(), doc = await loadDoc(bytes), changed = 0;
    var entries = doc.context.enumerateIndirectObjects();
    for (var i = 0; i < entries.length; i++) {
      var ref = entries[i][0], obj = entries[i][1];
      if (!(obj instanceof L.PDFRawStream)) continue;
      var dict = obj.dict;
      var subtype = dict.get(L.PDFName.of('Subtype'));
      var filter = dict.get(L.PDFName.of('Filter'));
      if (!subtype || String(subtype) !== '/Image' || !filter || !/DCTDecode/.test(String(filter))) continue;
      var w = dict.get(L.PDFName.of('Width')).asNumber();
      var h = dict.get(L.PDFName.of('Height')).asNumber();
      var res = await recompress(obj.getContents(), w, h);
      if (!res || !res.bytes || res.bytes.length >= obj.getContents().length) continue;
      var newDict = doc.context.flateStream ? null : null;
      var stream = L.PDFRawStream.of(dict, res.bytes);
      dict.set(L.PDFName.of('Width'), L.PDFNumber.of(res.width));
      dict.set(L.PDFName.of('Height'), L.PDFNumber.of(res.height));
      dict.set(L.PDFName.of('Length'), L.PDFNumber.of(res.bytes.length));
      doc.context.assign(ref, stream);
      changed++;
    }
    var out = await doc.save({ useObjectStreams: true });
    return { bytes: out, changed: changed };
  }

  /* ---- Document info / privacy clean-up (v1.1.0) ----
     Blank candidate = no extractable text AND no image XObject on the page.
     Conservative: image/scan pages are never flagged; vector-only pages may
     be flagged, so UI labels them candidates and removal is opt-in. */
  function pageImageCount(doc, page) {
    try {
      var L = lib();
      var res = doc.context.lookup(page.node.Resources());
      if (!res || !res.get) return 0;
      var xo = doc.context.lookup(res.get(L.PDFName.of('XObject')));
      if (!xo || !xo.entries) return 0;
      var n = 0;
      xo.entries().forEach(function (e) {
        var obj = doc.context.lookup(e[1]);
        var dict = obj && (obj.dict || obj);
        var sub = dict && dict.get && dict.get(L.PDFName.of('Subtype'));
        if (sub && String(sub) === '/Image') n++;
      });
      return n;
    } catch (e) { return 0; }
  }
  async function documentInfo(bytes, inflateFn) {
    var doc = await loadDoc(bytes);
    var texts = [];
    try { texts = await extractText(bytes, inflateFn); } catch (e) { texts = doc.getPages().map(function () { return ''; }); }
    var pages = doc.getPages().map(function (p, i) {
      var s = p.getSize(), txt = (texts[i] || '').trim();
      var images = pageImageCount(doc, p);
      return { index: i, width: Math.round(s.width), height: Math.round(s.height),
        rotation: p.getRotation().angle, textChars: txt.length,
        snippet: txt.slice(0, 80), imageCount: images,
        blankCandidate: txt.length === 0 && images === 0 };
    });
    function g(fn) { try { return fn() || ''; } catch (e) { return ''; } }
    return { pageCount: doc.getPageCount(), size: bytes.length,
      title: g(function(){return doc.getTitle();}), author: g(function(){return doc.getAuthor();}),
      subject: g(function(){return doc.getSubject();}),
      keywords: g(function(){return doc.getKeywords();}),
      creator: g(function(){return doc.getCreator();}), producer: g(function(){return doc.getProducer();}),
      pages: pages, blankCandidates: pages.filter(function(p){return p.blankCandidate;}).map(function(p){return p.index;}) };
  }
  async function setMetadata(bytes, meta) {
    meta = meta || {};
    var doc = await loadDoc(bytes);
    if (meta.title != null) doc.setTitle(String(meta.title));
    if (meta.author != null) doc.setAuthor(String(meta.author));
    if (meta.subject != null) doc.setSubject(String(meta.subject));
    if (meta.keywords != null) doc.setKeywords(String(meta.keywords).split(/[,，]/).map(function(s){return s.trim();}).filter(Boolean));
    return doc.save({ useObjectStreams: true });
  }
  /* Remove metadata, document JavaScript/OpenAction/AA, embedded-file and
     JavaScript name trees, per-page AA; optionally drop blank candidates.
     Honest scope: does not decrypt, does not add password encryption
     (pdf-lib cannot encrypt), does not alter page content streams. */
  async function sanitizePdf(bytes, opts, inflateFn) {
    opts = opts || {};
    var L = lib(), doc = await loadDoc(bytes), actions = [];
    var catalog = doc.catalog;
    ['OpenAction', 'AA'].forEach(function (k) {
      if (catalog.get(L.PDFName.of(k))) { catalog.delete(L.PDFName.of(k)); actions.push('removed-' + k); }
    });
    var names = doc.context.lookup(catalog.get(L.PDFName.of('Names')));
    if (names && names.get) {
      ['JavaScript', 'EmbeddedFiles'].forEach(function (k) {
        if (names.get(L.PDFName.of(k))) { names.delete(L.PDFName.of(k)); actions.push('removed-names-' + k); }
      });
    }
    var pageAA = 0;
    doc.getPages().forEach(function (p) {
      if (p.node.get(L.PDFName.of('AA'))) { p.node.delete(L.PDFName.of('AA')); pageAA++; }
    });
    if (pageAA) actions.push('removed-page-AA:' + pageAA);
    if (opts.stripMeta !== false) {
      doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]);
      doc.setProducer('PdfOneStopTools'); doc.setCreator('PdfOneStopTools');
      actions.push('stripped-metadata');
    }
    var removedPages = [];
    var outBytes;
    if (opts.removeBlank) {
      var info = await documentInfo(bytes, inflateFn);
      var keep = info.pages.filter(function (p) { return !p.blankCandidate; }).map(function (p) { return p.index; });
      if (keep.length && keep.length < info.pageCount) {
        removedPages = info.blankCandidates;
        var out = await L.PDFDocument.create();
        var copied = await out.copyPages(doc, keep);
        copied.forEach(function (p) { out.addPage(p); });
        out.setProducer('PdfOneStopTools'); out.setCreator('PdfOneStopTools');
        actions.push('removed-blank-candidates:' + removedPages.length);
        outBytes = await out.save({ useObjectStreams: true });
        return { bytes: outBytes, removedPages: removedPages, actions: actions };
      }
      if (!keep.length) actions.push('kept-all-pages-blank');
    }
    outBytes = await doc.save({ useObjectStreams: true });
    return { bytes: outBytes, removedPages: removedPages, actions: actions };
  }
  root.PdfCore = {
    isPdfBytes: isPdfBytes, humanSize: humanSize, parsePageRange: parsePageRange,
    parseSplitGroups: parseSplitGroups, moveItem: moveItem, formatPageNumber: formatPageNumber,
    pageNumberXY: pageNumberXY, pageCount: pageCount, pageInfos: pageInfos,
    mergePdfs: mergePdfs, extractPages: extractPages, splitPdf: splitPdf,
    reorderDeleteRotate: reorderDeleteRotate, rotatePages: rotatePages,
    addPageNumbers: addPageNumbers, addWatermark: addWatermark,
    placePngOnPage: placePngOnPage, imagesToPdf: imagesToPdf,
    extractText: extractText, extractTextFromContent: extractTextFromContent,
    decodeLiteral: decodeLiteral, decodeHex: decodeHex,
    compressPdf: compressPdf, listJpegImages: listJpegImages, recompressImages: recompressImages,
    isAscii: isAscii, documentInfo: documentInfo,
    setMetadata: setMetadata, sanitizePdf: sanitizePdf
  };
})(typeof window !== 'undefined' ? window : globalThis);
