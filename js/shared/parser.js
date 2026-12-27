/* Study Buddy parser: turns a file into rows, one per page, slide, sheet or section.

   Row: { n, unit, label, lines | blocks, chars, via, vision }
     unit     "page", "slide", "sheet", "section" or "image"
     lines    PDF only: { t text, s font size, x, y, w }. rag.js turns them into blocks.
     blocks   { type: "heading" | "para" | "list" | "table" | "code" | "note", level, text }
     vision   set when the whole page is a picture that Gemini has to read (see picturefind.js for pictures on a page)
     slide    PowerPoint only, added by picturefind.js: { ratio, boxes }, where the text stands on the slide
   Document text is only ever parsed, never run: HTML goes through DOMParser, which does
   not run scripts, and pdf.js is not allowed to build code from fonts. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var parser = (SB.parser = {});
  parser.MAX_BYTES = 100 * 1024 * 1024;

  function ParseError(code, message, detail) {
    var e = new Error(message);
    e.name = "ParseError";
    e.code = code;
    e.detail = detail || "";
    return e;
  }
  parser.ParseError = ParseError;

  /* ================= Libraries: loaded only when a file needs them ================= */
  var PDF = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/";
  var LIBS = {
      pdf: {
        name: "PDF reader",
        global: "pdfjsLib",
        url: PDF + "build/pdf.min.js",
        hash: "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e"
      },
      docx: {
        name: "Word reader",
        global: "mammoth",
        url: "https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js",
        hash: "sha384-bQoq4ieEm8Csj50AInBmWbAeEP4t5EXnDZS9LUXf3XyBh09kWLkOpaMb7BxarpIL"
      },
      zip: {
        name: "Office file reader",
        global: "JSZip",
        url: "https://cdn.jsdelivr.net/npm/jszip@3.10.2/dist/jszip.min.js",
        hash: "sha384-DdGlNq+wVXAn83gXqwyeFHB7iyXy6L0rLrNzgDmhKWPjiJLg9vj6qosYmZmkMfQ+"
      },
      pptx: {
        name: "PowerPoint writer",
        global: "PptxGenJS",
        url: "https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js",
        hash: "sha384-qb0Xhi7LLYpvW1HCK6oMrmDLSY9sy7vwm6ZlV6KjtrlL9yg30+YN4neTwnmX+Kp8"
      },
      /* SheetJS publishes current versions on its own CDN only; the npm copy is old. */
      sheet: {
        name: "spreadsheet reader",
        global: "XLSX",
        url: "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"
      }
    },
    loading = {};
  function lib(id) {
    var l = LIBS[id];
    if (window[l.global]) return Promise.resolve(window[l.global]);
    return (loading[id] =
      loading[id] ||
      new Promise(function (ok, no) {
        var s = document.createElement("script");
        s.src = l.url;
        if (l.hash) {
          s.integrity = l.hash;
          s.crossOrigin = "anonymous";
        }
        s.onload = function () {
          if (window[l.global]) ok(window[l.global]);
          else fail();
        };
        s.onerror = fail;
        function fail() {
          loading[id] = null;
          s.remove();
          no(
            ParseError(
              "library",
              "The " + l.name + " could not be downloaded. Check your internet connection, then try again.",
              l.url
            )
          );
        }
        document.head.appendChild(s);
      }));
  }

  parser.lib = lib;

  /* ================= What kind of file is it? ================= */
  var IMAGE = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    jfif: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    avif: "image/avif",
    svg: "image/svg+xml",
    heic: "image/heic",
    heif: "image/heif"
  };
  var NO_TEXT =
    /^(mp3|m4a|wav|ogg|flac|aac|mp4|mov|avi|mkv|webm|exe|msi|dll|apk|iso|dmg|rar|7z|gz|tar|ttf|otf|woff2?|psd|ai|sketch|fig|db|sqlite)$/;
  function starts(b, sig) {
    return sig.every(function (x, i) {
      return b[i] === x;
    });
  }
  function ascii(b, from, to) {
    return String.fromCharCode.apply(null, b.subarray(from, to));
  }
  parser.extension = function (name) {
    var m = /\.([^.\/\\]+)$/.exec(name);
    return m ? m[1].toLowerCase() : "";
  };

  function decode(b) {
    if (starts(b, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(b);
    if (starts(b, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(b);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch (e) {
      return new TextDecoder("windows-1252").decode(b);
    }
  }
  function looksLikeText(b) {
    if (starts(b, [0xff, 0xfe]) || starts(b, [0xfe, 0xff])) return true;
    var n = Math.min(b.length, 65536),
      bad = 0;
    for (var i = 0; i < n; i++) {
      if (b[i] === 0) return false;
      if (b[i] < 9 || (b[i] > 13 && b[i] < 32 && b[i] !== 27)) bad++;
    }
    return bad / n < 0.01;
  }
  function holds(b, text) {
    /* Looks for UTF-16 text such as "EncryptedPackage" in an old-style Office container. */
    var p = [];
    for (var c of text) p.push(c.charCodeAt(0), 0);
    outer: for (var i = 0; i < b.length - p.length; i++) {
      for (var j = 0; j < p.length; j++) if (b[i + j] !== p[j]) continue outer;
      return true;
    }
    return false;
  }

  /* Returns { kind, mime } or throws a ParseError with a message for the student. */
  parser.identify = async function (name, b) {
    var ext = parser.extension(name),
      office = {
        docx: "Word",
        docm: "Word",
        pptx: "PowerPoint",
        pptm: "PowerPoint",
        xlsx: "Excel",
        xlsm: "Excel"
      };
    if (!b.length) throw ParseError("empty", "This file is empty (0 bytes).");
    var isZip = starts(b, [0x50, 0x4b, 3, 4]),
      isOld = starts(b, [0xd0, 0xcf, 0x11, 0xe0]),
      head = ascii(b, 0, Math.min(1024, b.length));
    if (isOld) {
      if (holds(b, "EncryptedPackage"))
        throw ParseError(
          "password",
          "This " +
            (office[ext] || "Office") +
            " file is password protected. Open it in " +
            (office[ext] || "Office") +
            ", remove the password, save it and upload it again."
        );
      if (ext === "doc" || ext === "docx" || holds(b, "WordDocument"))
        throw ParseError(
          "old",
          "This is an old Word file (.doc). Open it in Word or Google Docs, save it as DOCX, then upload the new file."
        );
      if (ext === "ppt" || ext === "pptx" || holds(b, "PowerPoint Document"))
        throw ParseError(
          "old",
          "This is an old PowerPoint file (.ppt). Open it in PowerPoint or Google Slides, save it as PPTX, then upload the new file."
        );
      if (/^xls/.test(ext) || holds(b, "Workbook"))
        return { kind: "sheet", mime: "application/vnd.ms-excel" };
      throw ParseError("unsupported", "Study Buddy cannot read this type of file.");
    }
    if (ext === "doc" && !/<html/i.test(head))
      throw ParseError(
        "old",
        "Old Word files (.doc) are not supported. Save it as DOCX, then upload the new file."
      );
    if (ext === "ppt")
      throw ParseError(
        "old",
        "Old PowerPoint files (.ppt) are not supported. Save it as PPTX, then upload the new file."
      );
    if (head.indexOf("%PDF-") >= 0) return { kind: "pdf", mime: "application/pdf" };
    if (ext === "pdf")
      throw ParseError(
        "corrupt",
        "This file is damaged or is not really a PDF. Open it on your computer to check, then upload it again."
      );
    if (isZip) {
      var files;
      try {
        files = Object.keys((await (await lib("zip")).loadAsync(b)).files);
      } catch (e) {
        if (e.code) throw e;
        throw ParseError(
          "corrupt",
          "This file is damaged and cannot be opened. Try to export or download it again.",
          String(e.message)
        );
      }
      var has = function (p) {
        return files.some(function (f) {
          return f.indexOf(p) === 0;
        });
      };
      if (has("word/"))
        return {
          kind: "docx",
          mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        };
      if (has("ppt/"))
        return {
          kind: "pptx",
          mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        };
      if (has("xl/"))
        return { kind: "sheet", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
      throw ParseError(
        "unsupported",
        ext === "zip"
          ? "ZIP files are not supported. Extract it first, then upload the files inside."
          : "Study Buddy cannot read ." + ext + " files. Save it as PDF or DOCX and upload that."
      );
    }
    if (office[ext] || ext === "xls") {
      if (ext === "xls" && looksLikeText(b))
        return { kind: /<html|<table/i.test(head) ? "html" : "csv", mime: "text/plain" };
      throw ParseError(
        "corrupt",
        "This " +
          (office[ext] || "Excel") +
          " file is damaged and cannot be opened. Try to export or download it again."
      );
    }
    if (starts(b, [0x89, 0x50, 0x4e, 0x47])) return { kind: "image", mime: "image/png" };
    if (starts(b, [0xff, 0xd8, 0xff])) return { kind: "image", mime: "image/jpeg" };
    if (/^GIF8/.test(head)) return { kind: "image", mime: "image/gif" };
    if (/^RIFF.{4}WEBP/s.test(head)) return { kind: "image", mime: "image/webp" };
    if (/^.{4}ftyp(heic|heix|hevc|mif1|msf1|heim|heis)/s.test(head))
      return { kind: "image", mime: "image/heic" };
    if (/^.{4}ftypavi[fs]/s.test(head)) return { kind: "image", mime: "image/avif" };
    if (/^BM/.test(head) && ext === "bmp") return { kind: "image", mime: "image/bmp" };
    if (ext === "svg" && looksLikeText(b)) return { kind: "image", mime: "image/svg+xml" };
    if (IMAGE[ext]) throw ParseError("corrupt", "This picture is damaged and cannot be opened.");
    if (ext === "rtf" || /^\{\\rtf/.test(head))
      throw ParseError(
        "unsupported",
        "RTF files are not supported. Open it in Word, save it as DOCX and upload that."
      );
    if (NO_TEXT.test(ext) || !looksLikeText(b))
      throw ParseError(
        "unsupported",
        "Study Buddy cannot read " +
          (ext ? "." + ext + " files" : "this type of file") +
          ". Use PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, HTML or a picture."
      );
    if (ext === "csv" || ext === "tsv") return { kind: "csv", mime: "text/csv" };
    if (/^(md|markdown|mdown)$/.test(ext)) return { kind: "markdown", mime: "text/markdown" };
    if (/^x?html?$/.test(ext) || /^\s*(<!doctype html|<html)/i.test(head))
      return { kind: "html", mime: "text/html" };
    return { kind: "text", mime: "text/plain" };
  };

  /* ================= PDF ================= */
  async function openPdf(bytes, password) {
    var pdfjs = await lib("pdf");
    pdfjs.GlobalWorkerOptions.workerSrc = PDF + "build/pdf.worker.min.js";
    try {
      return await pdfjs.getDocument({
        data: bytes.slice(),
        password: password || undefined,
        isEvalSupported: false,
        enableXfa: false,
        cMapUrl: PDF + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: PDF + "standard_fonts/",
        verbosity: 0
      }).promise;
    } catch (e) {
      if (e.name === "PasswordException")
        throw ParseError(
          "password",
          password
            ? "That password did not open the file. Try again."
            : "This PDF is password protected. Enter its password to read it here."
        );
      if (/worker/i.test(e.message))
        throw ParseError(
          "library",
          "The PDF reader could not be downloaded. Check your internet connection, then try again.",
          e.message
        );
      throw ParseError(
        "corrupt",
        "This PDF is damaged and cannot be opened. Try to export or download it again.",
        String(e.message)
      );
    }
  }
  /* Joins pdf.js text pieces into lines. */
  function pdfLines(items) {
    var lines = [],
      cur = null,
      end = 0;
    items.forEach(function (it) {
      if (it.str === undefined) return;
      var t = it.transform,
        size = Math.hypot(t[2], t[3]) || it.height || 1,
        x = t[4],
        y = t[5],
        rtl = it.dir === "rtl";
      if (it.str.trim()) {
        if (cur && Math.abs(y - cur.y) <= 0.5 * Math.max(size, cur.s)) {
          var gap = rtl ? cur.edge - (x + it.width) : x - end;
          if (gap > 0.18 * size && !/\s$/.test(cur.t) && !/^\s/.test(it.str)) cur.t += " ";
          cur.t += it.str;
          cur.s = Math.max(cur.s, size);
          var right = Math.max(cur.x + cur.w, x + it.width);
          cur.x = Math.min(cur.x, x);
          cur.w = right - cur.x;
        } else {
          cur = { t: it.str, s: size, x: x, y: y, w: it.width };
          lines.push(cur);
        }
        cur.edge = x;
        end = x + it.width;
      } else if (cur && it.str && Math.abs(y - cur.y) <= 0.5 * cur.s && !/\s$/.test(cur.t)) cur.t += " ";
    });
    return lines
      .map(function (l) {
        return {
          t: l.t.trim(),
          s: +l.s.toFixed(1),
          x: Math.round(l.x),
          y: Math.round(l.y),
          w: Math.round(l.w)
        };
      })
      .filter(function (l) {
        return l.t;
      });
  }
  async function pdf(bytes, ctx) {
    var code = (ctx.trace || SB.code.none).enter("parser.pdf", SB.code.bytes(bytes.length)),
      doc = await openPdf(bytes, ctx.password),
      OPS = window.pdfjsLib.OPS;
    try {
      code.at("file opened", SB.code.bytes(bytes.length), SB.code.count(doc.numPages, "page"));
      ctx.onStart({ unit: "page", total: doc.numPages });
      for (var n = 1; n <= doc.numPages; n++) {
        if (ctx.have.has(n)) continue;
        ctx.check();
        var row = { n: n, unit: "page", label: "Page " + n, lines: [], chars: 0, via: "text", vision: null };
        try {
          var page = await doc.getPage(n),
            lines = pdfLines((await page.getTextContent()).items),
            text = lines
              .map(function (l) {
                return l.t;
              })
              .join(" ");
          row.lines = lines;
          row.height = Math.round(page.view[3] - page.view[1]);
          row.width = Math.round(page.view[2] - page.view[0]);
          row.left = page.view[0];
          row.bottom = page.view[1];
          row.chars = text.replace(/\s/g, "").length;
          var broken = (text.match(/[\ufffd\ue000-\uf8ff\u0000-\u0008]/g) || []).length > row.chars * 0.3;
          if (row.chars < 60 || broken) {
            /* Little or no real text: is there a picture, or text drawn as shapes? */
            var ops = (await page.getOperatorList()).fnArray,
              shapes = 0,
              picture = ops.some(function (o) {
                if (o === OPS.constructPath) shapes++;
                return (
                  o === OPS.paintImageXObject ||
                  o === OPS.paintInlineImageXObject ||
                  o === OPS.paintImageMaskXObject ||
                  o === OPS.paintImageXObjectRepeat
                );
              });
            if (picture || shapes > 80 || (broken && row.chars))
              row.vision = { from: "pdf", broken: broken && row.chars ? 1 : 0 };
            else if (!row.chars) row.blank = true;
          }
          page.cleanup();
        } catch (e) {
          row.problem = "This page is damaged and could not be read.";
          console.warn("Page " + n, e);
        }
        code.at(
          "page read",
          row.label + ", " + SB.code.count(row.lines.length, "line"),
          row.problem || (row.vision ? "Looks like a picture" : SB.code.count(row.chars, "character")),
          { n: n }
        );
        await ctx.onRow(row);
      }
      code.end("file finished", SB.code.count(doc.numPages, "page"), "Closed again");
    } finally {
      doc.destroy();
    }
  }

  /* ================= HTML and DOCX ================= */
  var SKIP =
      /^(script|style|noscript|template|svg|iframe|object|canvas|nav|button|select|input|textarea|head|audio|video)$/,
    BLOCK =
      /^(p|div|section|article|main|header|footer|aside|ul|ol|li|dl|dt|dd|blockquote|figure|figcaption|address|form|fieldset|details|summary|hr|center)$/;
  /* marks: pictures of a Word file, written by docx() as <img src="sb-pic:3">, become { type: "picture", i: 3 }
     after the paragraph they stand in. sections() takes them out again, so the text itself does not change. */
  function htmlBlocks(root, marks) {
    var out = [],
      buf = "",
      type = "para",
      held = [];
    function flush(next) {
      var t = buf
        .replace(/[ \t\r\f]+/g, " ")
        .replace(/ ?\n ?/g, "\n")
        .trim();
      if (t) out.push({ type: type, text: type === "list" && t !== "•" ? "• " + t : t });
      buf = "";
      type = next || "para";
      held.splice(0).forEach(function (i) {
        out.push({ type: "picture", i: i });
      });
    }
    function mark(img) {
      var m = marks && /^sb-pic:(\d+)$/.exec(img.getAttribute("src") || "");
      if (m) held.push(+m[1]);
    }
    (function walk(node) {
      node.childNodes.forEach(function (c) {
        if (c.nodeType === 3) {
          buf += c.data.replace(/\s+/g, " ");
          return;
        }
        if (c.nodeType !== 1) return;
        var tag = c.localName;
        if (SKIP.test(tag) || c.hasAttribute("hidden")) return;
        if (marks && tag !== "img") {
          if (/^h[1-6]$|^(pre|table)$/.test(tag)) c.querySelectorAll("img").forEach(mark);
        } else if (tag === "img") {
          mark(c);
          return;
        }
        if (tag === "br") buf += "\n";
        else if (/^h[1-6]$/.test(tag)) {
          var mine = held.splice(0);
          flush();
          var h = c.textContent.replace(/\s+/g, " ").trim();
          if (h) out.push({ type: "heading", level: +tag[1], text: h });
          mine.forEach(function (i) {
            out.push({ type: "picture", i: i });
          });
        } else if (tag === "pre") {
          flush();
          if (c.textContent.trim()) out.push({ type: "code", text: c.textContent.replace(/\s+$/, "") });
        } else if (tag === "table") {
          flush();
          var rows = Array.from(c.rows)
            .map(function (r) {
              return Array.from(r.cells).map(function (x) {
                return x.textContent.replace(/\s+/g, " ").trim();
              });
            })
            .filter(function (r) {
              return r.some(Boolean);
            });
          if (rows.length)
            out.push({
              type: "table",
              text: rows
                .map(function (r) {
                  return r.join(" | ");
                })
                .join("\n")
            });
        } else if (BLOCK.test(tag)) {
          flush(tag === "li" ? "list" : "para");
          walk(c);
          flush();
        } else walk(c);
      });
    })(root);
    flush();
    return out;
  }
  function html(text, marks) {
    var d = new DOMParser().parseFromString(text, "text/html");
    return htmlBlocks(d.body, marks);
  }
  /* images: a list that receives { mime, bytes } for every picture, in order; null when only the text is wanted. */
  async function docx(bytes, images, trace) {
    var code = (trace || SB.code.none).enter("parser.docx", SB.code.bytes(bytes.length)),
      mammoth = await lib("docx"),
      pictures = 0,
      r;
    try {
      r = await mammoth.convertToHtml(
        { arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
        {
          convertImage: mammoth.images.imgElement(function (image) {
            var i = pictures++;
            if (!images) return Promise.resolve({ src: "sb-pic:" + i });
            return image
              .readAsArrayBuffer()
              .then(
                function (b) {
                  images[i] = { mime: image.contentType || "", bytes: new Uint8Array(b) };
                },
                function (e) {
                  images[i] = {
                    mime: image.contentType || "",
                    bytes: null,
                    problem: String((e && e.message) || e)
                  };
                }
              )
              .then(function () {
                return { src: "sb-pic:" + i };
              });
          }),
          styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"]
        }
      );
    } catch (e) {
      throw ParseError(
        "corrupt",
        "This Word file is damaged and cannot be opened. Open it in Word, save it again and upload the new file.",
        String(e.message)
      );
    }
    code.at(
      "Word file opened",
      SB.code.bytes(bytes.length),
      "HTML with " + SB.code.count(r.value.length, "character")
    );
    var blocks = html(r.value, true);
    code.end(
      "paragraphs found",
      SB.code.count(r.value.length, "character"),
      SB.code.count(blocks.length, "paragraph")
    );
    return blocks;
  }

  /* ================= Markdown and plain text ================= */
  function inline(t) {
    return t
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__)(?=\S)(.+?)\1/g, "$2")
      .replace(/(^|[\s(])[*_](?=\S)([^*_]+?)[*_](?=$|[\s).,;:!?])/g, "$1$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^\s*>\s?/, "");
  }
  parser.markdown = function (text) {
    var out = [],
      para = [],
      code = null,
      table = [];
    function flush() {
      if (para.length) out.push({ type: "para", text: inline(para.join(" ")) });
      para = [];
      if (table.length) out.push({ type: "table", text: table.join("\n") });
      table = [];
    }
    text
      .replace(/^\ufeff?---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
      .split(/\r?\n/)
      .forEach(function (l) {
        var m;
        if (/^\s*(```|~~~)/.test(l)) {
          if (code) {
            if (code.length) out.push({ type: "code", text: code.join("\n") });
            code = null;
          } else {
            flush();
            code = [];
          }
          return;
        }
        if (code) {
          code.push(l);
          return;
        }
        if (!l.trim()) {
          flush();
          return;
        }
        if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) {
          flush();
          if (m[2]) out.push({ type: "heading", level: m[1].length, text: inline(m[2]) });
          return;
        }
        if (/^\s*(=+|-{3,})\s*$/.test(l) && para.length === 1) {
          out.push({ type: "heading", level: /=/.test(l) ? 1 : 2, text: inline(para[0]) });
          para = [];
          return;
        }
        if (/^\s*([-*_]\s*){3,}$/.test(l)) {
          flush();
          return;
        }
        if (/^\s*\|.*\|\s*$/.test(l)) {
          if (para.length) flush();
          if (!/^[\s|:-]+$/.test(l))
            table.push(
              l
                .trim()
                .replace(/^\||\|$/g, "")
                .split("|")
                .map(function (c) {
                  return inline(c.trim());
                })
                .join(" | ")
            );
          return;
        }
        if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(l))) {
          flush();
          out.push({ type: "list", text: (/\d/.test(m[1]) ? m[1] : "•") + " " + inline(m[2]) });
          return;
        }
        if (/^\s{2,}\S/.test(l) && !para.length && out.length && out[out.length - 1].type === "list") {
          out[out.length - 1].text += " " + inline(l.trim());
          return;
        }
        para.push(l.trim());
      });
    if (code && code.length) out.push({ type: "code", text: code.join("\n") });
    flush();
    return out;
  };
  var BULLET = (parser.BULLET = /^\s*([•●○▪◦‣·■□–*-]|\(?[0-9۰-۹٠-٩]{1,3}[.)۔-]|\(?[a-zA-Z][.)])\s+/);
  parser.isHeadingText = function (t) {
    return (
      t.length <= 90 &&
      !/[.,;:!?۔؟،]$/.test(t) &&
      /\p{L}/u.test(t) &&
      (/^(chapter|unit|section|lesson|part|module|topic|week|appendix|باب|سبق)\b/i.test(t) ||
        /^\d+(\.\d+)+\.?\s+\S/.test(t) ||
        (t === t.toUpperCase() && t !== t.toLowerCase() && /\p{L}{3}/u.test(t)))
    );
  };
  function plain(text) {
    return text
      .replace(/^\ufeff/, "")
      .split(/\r?\n[ \t]*\r?\n/)
      .reduce(function (out, group) {
        var lines = group.split(/\r?\n/).filter(function (l) {
          return l.trim();
        });
        if (lines.length === 1 && parser.isHeadingText(lines[0].trim())) {
          out.push({ type: "heading", level: 2, text: lines[0].trim() });
          return out;
        }
        var cur = "";
        lines.forEach(function (l, i) {
          l = l.replace(/\s+$/, "");
          if (BULLET.test(l)) {
            if (cur) out.push({ type: BULLET.test(cur) ? "list" : "para", text: cur.trim() });
            cur = l;
            return;
          }
          /* A long previous line means the text was wrapped, so this line continues it. */
          cur += (cur ? (lines[i - 1].trim().length > 45 ? " " : "\n") : "") + l.trim();
        });
        if (cur.trim()) out.push({ type: BULLET.test(cur) ? "list" : "para", text: cur.trim() });
        return out;
      }, []);
  }
  /* Files without pages: each heading starts a section; very long sections are divided. */
  function sections(blocks) {
    var rows = [],
      cur = null,
      size = 0,
      early = [];
    blocks.forEach(function (b) {
      /* Pictures never start a section of their own, so section numbers do not depend on them. */
      if (b.type === "picture") {
        var h =
            cur &&
            cur.blocks
              .filter(function (x) {
                return x.type === "heading";
              })
              .pop(),
          m = { i: b.i, after: cur ? cur.blocks.length : 0, heading: h ? h.text : "" };
        if (cur) cur.pics.push(m);
        else early.push(m);
        return;
      }
      if (!cur || b.type === "heading" || size > 9000) {
        if (
          cur &&
          b.type === "heading" &&
          cur.blocks.every(function (x) {
            return x.type === "heading";
          })
        ) {
          /* a title followed by its first subtitle stays together */
        } else {
          cur = {
            n: rows.length + 1,
            unit: "section",
            label: b.type === "heading" ? b.text.slice(0, 120) : "Part " + (rows.length + 1),
            blocks: [],
            pics: early.splice(0),
            via: "text",
            vision: null
          };
          rows.push(cur);
          size = 0;
        }
      }
      cur.blocks.push(b);
      size += b.text.length;
    });
    if (early.length)
      rows.push({
        n: 1,
        unit: "section",
        label: "Part 1",
        blocks: [],
        pics: early,
        via: "text",
        vision: null
      });
    return rows;
  }

  /* ================= PPTX ================= */
  function tags(node, name) {
    return Array.from(node.getElementsByTagNameNS("*", name));
  }
  function resolvePath(base, target) {
    if (target[0] === "/") return target.slice(1);
    var p = base.split("/").slice(0, -1);
    target.split("/").forEach(function (x) {
      if (x === "..") p.pop();
      else if (x !== ".") p.push(x);
    });
    return p.join("/");
  }
  async function openPptx(bytes) {
    var bad = function (d) {
        return ParseError(
          "corrupt",
          "This PowerPoint file is damaged and cannot be opened. Open it in PowerPoint, save it again and upload the new file.",
          d
        );
      },
      zip;
    try {
      zip = await (await lib("zip")).loadAsync(bytes);
    } catch (e) {
      if (e.code) throw e;
      throw bad(String(e.message));
    }
    async function xml(path) {
      var f = zip.file(path);
      if (!f) return null;
      var d = new DOMParser().parseFromString(await f.async("string"), "application/xml");
      if (d.getElementsByTagName("parsererror").length) throw bad(path);
      return d;
    }
    async function rels(path) {
      var d = await xml(path.replace(/([^/]+)$/, "_rels/$1.rels")),
        m = {};
      if (d)
        tags(d, "Relationship").forEach(function (r) {
          m[r.getAttribute("Id")] = {
            type: r.getAttribute("Type") || "",
            path:
              r.getAttribute("TargetMode") === "External"
                ? ""
                : resolvePath(path, r.getAttribute("Target") || "")
          };
        });
      return m;
    }
    function paragraphs(node) {
      return tags(node, "p")
        .map(function (p) {
          return Array.from(p.getElementsByTagNameNS("*", "*"))
            .map(function (x) {
              return x.localName === "t" ? x.textContent : x.localName === "br" ? "\n" : "";
            })
            .join("")
            .trim();
        })
        .filter(Boolean);
    }
    var main = await xml("ppt/presentation.xml");
    if (!main) throw bad("presentation.xml is missing");
    var mainRels = await rels("ppt/presentation.xml");
    var paths = tags(main, "sldId")
      .map(function (s) {
        var id = Array.from(s.attributes).filter(function (a) {
          return a.localName === "id" && a.prefix;
        })[0];
        return id && mainRels[id.value] && mainRels[id.value].path;
      })
      .filter(Boolean);
    if (!paths.length) throw ParseError("empty", "This presentation has no slides.");
    return { zip: zip, xml: xml, rels: rels, paragraphs: paragraphs, main: main, paths: paths, bad: bad };
  }
  async function pptx(bytes, ctx) {
    var o = await openPptx(bytes),
      xml = o.xml,
      rels = o.rels,
      paragraphs = o.paragraphs,
      paths = o.paths,
      bad = o.bad,
      code = (ctx.trace || SB.code.none).enter("parser.pptx", SB.code.bytes(bytes.length));
    code.at("file opened", SB.code.bytes(bytes.length), SB.code.count(paths.length, "slide"));
    ctx.onStart({ unit: "slide", total: paths.length });
    for (var i = 0; i < paths.length; i++) {
      if (ctx.have.has(i + 1)) continue;
      ctx.check();
      var d = await xml(paths[i]),
        rel = await rels(paths[i]),
        title = "",
        blocks = [];
      if (!d) throw bad(paths[i]);
      (function walk(node) {
        Array.from(node.children).forEach(function (c) {
          var name = c.localName;
          if (name === "sp") {
            var ph = tags(c, "ph")[0],
              type = ph ? ph.getAttribute("type") || "body" : "";
            if (/^(sldNum|ftr|dt|hdr)$/.test(type)) return;
            var ps = paragraphs(c);
            if (/^(title|ctrTitle)$/.test(type) && !title) {
              title = ps.join(" ").replace(/\s+/g, " ");
              return;
            }
            ps.forEach(function (t) {
              blocks.push({
                type: ps.length > 1 && type ? "list" : "para",
                text: ps.length > 1 && type ? "• " + t : t
              });
            });
          } else if (name === "graphicFrame")
            tags(c, "tbl").forEach(function (t) {
              blocks.push({
                type: "table",
                text: tags(t, "tr")
                  .map(function (r) {
                    return tags(r, "tc")
                      .map(function (x) {
                        return paragraphs(x).join(" ");
                      })
                      .join(" | ");
                  })
                  .join("\n")
              });
            });
          else if (name === "AlternateContent") {
            if (c.children[0]) walk(c.children[0]);
          } else if (name === "grpSp" || name === "spTree" || name === "cSld" || name === "Choice") walk(c);
        });
      })(d.documentElement);
      for (var id of Object.keys(rel)) {
        if (/diagramData$/.test(rel[id].type)) {
          var g = await xml(rel[id].path);
          if (g)
            paragraphs(g).forEach(function (t) {
              blocks.push({ type: "list", text: "• " + t });
            });
        }
        if (/notesSlide$/.test(rel[id].type)) {
          var nd = await xml(rel[id].path),
            note = nd
              ? tags(nd, "sp")
                  .filter(function (s) {
                    var p = tags(s, "ph")[0];
                    return p && p.getAttribute("type") === "body";
                  })
                  .map(function (s) {
                    return paragraphs(s).join("\n");
                  })
                  .join("\n")
                  .trim()
              : "";
          if (note) blocks.push({ type: "note", text: "Speaker notes: " + note });
        }
      }
      if (title) blocks.unshift({ type: "heading", level: 1, text: title });
      code.at(
        "slide read",
        "Slide " + (i + 1) + ", " + SB.code.count(blocks.length, "piece") + " of text",
        title ? 'Title "' + title.slice(0, 80) + '"' : "No title",
        { n: i + 1 }
      );
      await ctx.onRow({
        n: i + 1,
        unit: "slide",
        label: "Slide " + (i + 1),
        title: title,
        blocks: blocks,
        via: "text",
        vision: null
      });
    }
    code.end("file finished", SB.code.count(paths.length, "slide"), "All slides read");
  }

  /* ================= Spreadsheets ================= */
  /* Also runs inside a worker (heavy.js), so it uses only what is passed in.
     data: text or bytes. have: numbers of finished sheets. tell("start" | "warn" | "row", value) */
  parser.readSheets = function (X, data, have, tell, trace) {
    var code = trace.enter("parser.readSheets", data.length + " bytes or characters"),
      MAX_ROWS = 20000,
      csv = typeof data === "string",
      book = csv
        ? X.read(data, { type: "string", raw: true })
        : X.read(data, { type: "array", cellDates: false });
    code.at("workbook opened", data.length + " bytes or characters", book.SheetNames.length + " sheets");
    tell("start", { unit: "sheet", total: book.SheetNames.length });
    for (var i = 0; i < book.SheetNames.length; i++) {
      if (have.indexOf(i + 1) >= 0) continue;
      var name = book.SheetNames[i],
        rows = X.utils
          .sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: "", blankrows: false })
          .map(function (r) {
            return r.map(function (c) {
              return String(c).replace(/\s+/g, " ").trim();
            });
          })
          .filter(function (r) {
            return r.some(Boolean);
          });
      if (rows.length > MAX_ROWS) {
        tell(
          "warn",
          "Only the first " + MAX_ROWS.toLocaleString("en") + ' rows of "' + name + '" were read.'
        );
        rows = rows.slice(0, MAX_ROWS);
      }
      /* With a header row, every row says what its values mean, so each chunk makes sense alone. */
      var head = rows[0] || [],
        named =
          rows.length > 1 &&
          head.filter(Boolean).length > 1 &&
          head.filter(Boolean).every(function (h) {
            return !/^[-+]?[\d.,%\s]+$/.test(h) && h.length < 60;
          });
      var blocks = csv ? [] : [{ type: "heading", level: 1, text: name }];
      (named ? rows.slice(1) : rows).forEach(function (r) {
        blocks.push({
          type: "table",
          text: named
            ? r
                .map(function (c, k) {
                  return c ? (head[k] ? head[k] + ": " : "") + c : "";
                })
                .filter(Boolean)
                .join(" | ")
            : r.filter(Boolean).join(" | ")
        });
      });
      if (blocks.length === 1 && blocks[0].type === "heading") blocks = [];
      code.at(
        "sheet read",
        "Sheet " + (i + 1) + ", " + rows.length + " rows",
        named ? "The first row holds the names" : "No header row",
        {
          n: i + 1
        }
      );
      tell("row", {
        n: i + 1,
        unit: "sheet",
        label: csv ? "Table" : name,
        blocks: blocks,
        via: "text",
        vision: null
      });
    }
    code.end("workbook finished", book.SheetNames.length + " sheets", "All sheets read");
  };
  async function sheets(bytes, kind, ctx) {
    var data = kind === "csv" ? decode(bytes).replace(/^\ufeff/, "") : bytes,
      have = Array.from(ctx.have),
      heavy = SB.heavy(ctx.check, ctx.trace),
      late = [];
    try {
      var done = await heavy.sheets(LIBS.sheet.url, data, have, async function (k, v) {
        if (k === "start") ctx.onStart(v);
        else if (k === "warn") ctx.warn(v);
        else await ctx.onRow(v);
      });
      if (!done) {
        parser.readSheets(
          await lib("sheet"),
          data,
          have,
          function (k, v) {
            late.push([k, v]);
          },
          ctx.trace || SB.code.none
        );
        for (var x of late) {
          ctx.check();
          if (x[0] === "start") ctx.onStart(x[1]);
          else if (x[0] === "warn") ctx.warn(x[1]);
          else await ctx.onRow(x[1]);
        }
      }
    } catch (e) {
      if (e.code === "library")
        throw ParseError(
          "library",
          "The " +
            LIBS.sheet.name +
            " could not be downloaded. Check your internet connection, then try again.",
          LIBS.sheet.url
        );
      if (e.code && !e.inWorker) throw e;
      if (/password|encrypt/i.test(e.message))
        throw ParseError(
          "password",
          "This Excel file is password protected. Open it in Excel, remove the password, save it and upload it again."
        );
      throw ParseError(
        "corrupt",
        "This spreadsheet is damaged and cannot be opened. Save it again in Excel or Google Sheets and upload the new file.",
        String(e.message)
      );
    } finally {
      heavy.close();
    }
  }

  /* ================= Entry points ================= */
  /* ctx: { trace, password, have: Set of finished row numbers, onStart({unit,total}), onRow(row), warn(text), check() } */
  parser.extract = async function (bytes, kind, ctx) {
    var code = (ctx.trace || SB.code.none).enter("parser.extract", SB.code.bytes(bytes.length));
    code.at("reader chosen", SB.code.bytes(bytes.length), "The reader for " + kind + " files");
    if (kind === "pdf") return pdf(bytes, ctx);
    if (kind === "pptx") return pptx(bytes, ctx);
    if (kind === "sheet" || kind === "csv") return sheets(bytes, kind, ctx);
    if (kind === "image") {
      ctx.onStart({ unit: "image", total: 1 });
      if (!ctx.have.has(1))
        await ctx.onRow({
          n: 1,
          unit: "image",
          label: "Image",
          blocks: [],
          via: "text",
          vision: { from: "file" }
        });
      return;
    }
    var blocks =
      kind === "docx"
        ? await docx(bytes, null, ctx.trace)
        : kind === "html"
          ? html(decode(bytes))
          : kind === "markdown"
            ? parser.markdown(decode(bytes))
            : plain(decode(bytes));
    var rows = sections(blocks);
    code.at(
      "sections made",
      SB.code.count(blocks.length, "paragraph"),
      SB.code.count(rows.length, "section")
    );
    ctx.onStart({ unit: "section", total: rows.length });
    for (var r of rows) {
      if (ctx.have.has(r.n)) continue;
      ctx.check();
      delete r.pics;
      code.at(
        "section ready",
        "Section " + r.n + ", " + SB.code.count(r.blocks.length, "paragraph"),
        r.label.slice(0, 100),
        { n: r.n }
      );
      await ctx.onRow(r);
    }
    code.end("file finished", SB.code.count(rows.length, "section"), "All sections read");
  };
  /* For picturefind.js: the same reading, so page, slide and section numbers always agree. */
  parser.openPdf = openPdf;
  parser.openPptx = openPptx;
  parser.tags = tags;
  parser.IMAGE = IMAGE;
  parser.docxParts = async function (bytes) {
    var images = [],
      rows = sections(await docx(bytes, images));
    return { rows: rows, images: images };
  };

  /* Pictures for Gemini: JPEG, longest side up to 2,000 pixels. */
  function jpeg(canvas) {
    return new Promise(function (ok, no) {
      canvas.toBlob(
        function (b) {
          canvas.width = canvas.height = 0;
          if (b) ok(b);
          else no(ParseError("corrupt", "This picture could not be prepared for reading."));
        },
        "image/jpeg",
        0.88
      );
    });
  }
  /* back: the colour behind see-through parts. */
  function shrink(blob, back) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(blob),
        img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || 1200,
          h = img.naturalHeight || 1200,
          k = Math.min(1, 2000 / Math.max(w, h)),
          c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k));
        c.height = Math.max(1, Math.round(h * k));
        var g = c.getContext("2d");
        g.fillStyle = back || "#fff";
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        jpeg(c).then(ok, no);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        no(ParseError("corrupt", "This picture is damaged and cannot be opened."));
      };
      img.src = url;
    });
  }
  /* Draws pages for the Crawling panel. Resolves to { draw(row, width) -> { element, box(line) } or null, close() }.
     box() gives a line's position on the drawn page in percent: { left, top, width, height }. */
  parser.preview = async function (bytes, kind, mime, password) {
    if (kind === "image" && mime !== "image/heic") {
      var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      return {
        draw: function () {
          return new Promise(function (ok) {
            var i = new Image();
            i.alt = "";
            i.onload = function () {
              ok({ element: i, box: null });
            };
            i.onerror = function () {
              ok(null);
            };
            i.src = url;
          });
        },
        close: function () {
          URL.revokeObjectURL(url);
        }
      };
    }
    if (kind !== "pdf")
      return {
        draw: function () {
          return Promise.resolve(null);
        },
        close: function () {
          /* nothing is open */
        }
      };
    var doc = await openPdf(bytes, password);
    return {
      draw: async function (row, width) {
        var page = await doc.getPage(row.n),
          v = page.getViewport({ scale: 1 });
        v = page.getViewport({ scale: width / v.width });
        var c = document.createElement("canvas");
        c.width = Math.round(v.width);
        c.height = Math.round(v.height);
        await page.render({
          canvasContext: c.getContext("2d"),
          viewport: v,
          intent: "print",
          background: "#fff"
        }).promise;
        page.cleanup();
        return {
          element: c,
          box: function (l) {
            var a = v.convertToViewportPoint(l.x, l.y - l.s * 0.28),
              b = v.convertToViewportPoint(l.x + l.w, l.y + l.s * 0.92);
            return {
              left: (Math.min(a[0], b[0]) / v.width) * 100,
              top: (Math.min(a[1], b[1]) / v.height) * 100,
              width: (Math.abs(a[0] - b[0]) / v.width) * 100,
              height: (Math.abs(a[1] - b[1]) / v.height) * 100
            };
          }
        };
      },
      close: function () {
        doc.destroy();
      }
    };
  };

  parser.shrink = shrink;

  SB.code.show(thisFile, {
    "parser.extract": parser.extract,
    "parser.pdf": pdf,
    "parser.pptx": pptx,
    "parser.docx": docx,
    "parser.readSheets": parser.readSheets
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
