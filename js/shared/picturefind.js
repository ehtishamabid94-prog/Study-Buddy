/* Study Buddy picture finder: takes the pictures out of a file, with their place on the page.
   No AI here; processor.js saves what this finds and sends it to Gemini.

   await StudyBuddy.findPictures(bytes, kind, { password, rows, check(), onStart(total), onPage(n, found) })
     rows     the saved pages of the document
     found    { pictures: [...], skipped: { small, plain, linked, charts }, slide }

   Picture: { key, from, whole, blob, thumb, mime, width, height, at, after, heading, hash, dark, lost, note }
     from     "embedded"  taken out of the file, or cut out of its page together with its labels
              "page"      a figure drawn as shapes, so this is an image of the whole page
              "scan"      a page that is one picture      "file"  an uploaded picture
     whole    true for "scan" and "file": the text of the picture is the text of the page
     at       { x, y, w, h } on the page or slide in percent, or null (Word files have no fixed pages)
     after    Word only: the number of text blocks in front of the picture
     hash     equal for the same picture, also on another page
     lost     why the picture cannot be shown. There is no blob then.
     dark     light drawing on a see-through background, so it needs a dark one behind it */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var parser = SB.parser,
    tags = parser.tags;
  var CANNOT = {
    emf: "EMF",
    wmf: "WMF",
    emz: "EMF",
    wmz: "WMF",
    tif: "TIFF",
    tiff: "TIFF",
    pict: "PICT",
    pct: "PICT",
    wdp: "HD Photo",
    jxr: "HD Photo",
    eps: "EPS",
    pcx: "PCX"
  };
  var MIME = {
    "image/x-emf": "emf",
    "image/emf": "emf",
    "image/x-wmf": "wmf",
    "image/wmf": "wmf",
    "image/tiff": "tif",
    "image/pict": "pict",
    "image/x-pict": "pict",
    "image/vnd.ms-photo": "wdp",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/bmp": "bmp",
    "image/webp": "webp",
    "image/svg+xml": "svg"
  };
  function pause() {
    return new Promise(function (ok) {
      var c = new MessageChannel();
      c.port1.onmessage = function () {
        c.port1.close();
        ok();
      };
      c.port2.postMessage(0);
    });
  }
  function round(n) {
    return Math.round(n * 100) / 100;
  }
  async function sha(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
  }
  function cannot(ext) {
    return (
      "This is a picture in " +
      (CANNOT[ext] || ext.toUpperCase()) +
      " format, which a browser cannot show, so it was not read. Save it as PNG in the original file, or save the whole file as PDF, and upload it again."
    );
  }

  /* ================= Pictures as pixels ================= */
  function open(blob) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(blob),
        i = new Image();
      i.onload = function () {
        URL.revokeObjectURL(url);
        ok(i);
      };
      i.onerror = function () {
        URL.revokeObjectURL(url);
        no(new Error("damaged"));
      };
      i.src = url;
    });
  }
  function canvas(w, h) {
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  function toBlob(c, type, q) {
    return new Promise(function (ok, no) {
      c.toBlob(
        function (b) {
          if (b) ok(b);
          else no(new Error("damaged"));
        },
        type,
        q
      );
    });
  }
  /* Looks at a small copy: is it one plain colour, and does it need a dark background? */
  function look(source) {
    /* Fine enough that a few thin pen strokes on a white page still count as something. */
    var S = 256,
      c = canvas(S, S),
      g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(source, 0, 0, S, S);
    var d = g.getImageData(0, 0, S, S).data,
      lo = [255, 255, 255, 255],
      hi = [0, 0, 0, 0],
      light = 0,
      seen = 0,
      clear = 0;
    for (var i = 0; i < d.length; i += 4) {
      for (var k = 0; k < 4; k++) {
        lo[k] = Math.min(lo[k], d[i + k]);
        hi[k] = Math.max(hi[k], d[i + k]);
      }
      if (d[i + 3] < 40) clear++;
      else {
        seen++;
        light += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      }
    }
    return {
      plain:
        !seen ||
        hi.every(function (v, k) {
          return v - lo[k] < 12;
        }),
      dark: clear > S * S * 0.2 && seen > 0 && light / seen > 205
    };
  }
  async function thumb(source, w, h, dark) {
    var k = Math.min(1, 320 / Math.max(w, h)),
      c = canvas(w * k, h * k),
      g = c.getContext("2d");
    g.fillStyle = dark ? "#20333a" : "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(source, 0, 0, c.width, c.height);
    return toBlob(c, "image/jpeg", 0.82);
  }
  /* Too small to hold study content: icons, bullets and lines. */
  function tiny(w, h) {
    return (
      Math.max(w, h) < 64 ||
      Math.min(w, h) < 16 ||
      (Math.max(w, h) / Math.min(w, h) > 15 && Math.min(w, h) < 40)
    );
  }

  /* Checks a picture and prepares it for saving. crop: { l, t, r, b } as parts of 1. Returns "small", "plain" or the picture. */
  async function finish(p, bytes, crop) {
    p.blob = new Blob([bytes], { type: p.mime });
    var i;
    try {
      i = await open(p.blob);
    } catch (e) {
      p.blob = null;
      p.lost = "This picture is damaged in the file, so it cannot be shown or read.";
      return p;
    }
    var w = i.naturalWidth || 1000,
      h = i.naturalHeight || 1000,
      x = 0,
      y = 0;
    if (crop) {
      x = w * crop.l;
      y = h * crop.t;
      w = Math.max(1, w * (1 - crop.l - crop.r));
      h = Math.max(1, h * (1 - crop.t - crop.b));
    }
    if (p.mime !== "image/svg+xml" && tiny(w, h)) return "small";
    var small = canvas(Math.min(w, 700), (Math.min(w, 700) * h) / w);
    small.getContext("2d").drawImage(i, x, y, w, h, 0, 0, small.width, small.height);
    var seen = look(small);
    if (seen.plain) return "plain";
    p.width = Math.round(w);
    p.height = Math.round(h);
    p.dark = seen.dark;
    p.thumb = await thumb(small, small.width, small.height, p.dark);
    /* Very large pictures are saved smaller; cropped ones without the part that is hidden in the file. */
    if (crop || p.blob.size > 3e6 || Math.max(w, h) > 3000) {
      var k = Math.min(1, 2400 / Math.max(w, h)),
        c = canvas(w * k, h * k),
        g = c.getContext("2d"),
        keep = p.mime !== "image/jpeg" && w * h < 1.5e6;
      if (!keep) {
        g.fillStyle = p.dark ? "#20333a" : "#fff";
        g.fillRect(0, 0, c.width, c.height);
      }
      g.imageSmoothingQuality = "high";
      g.drawImage(i, x, y, w, h, 0, 0, c.width, c.height);
      p.blob = await toBlob(c, keep ? "image/png" : "image/jpeg", 0.88);
      p.mime = p.blob.type;
    }
    return p;
  }
  function count(out, what) {
    out.skipped[what] = (out.skipped[what] || 0) + 1;
  }
  function fresh() {
    return { pictures: [], skipped: {}, slide: null };
  }

  /* ================= PowerPoint ================= */
  function attr(node, name) {
    var a = Array.from(node.attributes).filter(function (x) {
      return x.localName === name && x.prefix;
    })[0];
    return a ? a.value : "";
  }
  function child(node, name) {
    return node
      ? Array.from(node.children).filter(function (c) {
          return c.localName === name;
        })[0] || null
      : null;
  }
  function box(x) {
    var o = x && child(x, "off"),
      e = x && child(x, "ext");
    return o && e
      ? {
          x: +o.getAttribute("x"),
          y: +o.getAttribute("y"),
          w: +e.getAttribute("cx"),
          h: +e.getAttribute("cy")
        }
      : null;
  }
  function holder(node) {
    var h = tags(node, "ph")[0];
    return h ? { type: h.getAttribute("type") || "body", idx: h.getAttribute("idx") || "" } : null;
  }

  async function pptx(bytes, ctx) {
    var code = (ctx.trace || SB.code.none).enter("pictures.pptx", SB.code.bytes(bytes.length)),
      o = await parser.openPptx(bytes),
      size = tags(o.main, "sldSz")[0],
      W = +(size && size.getAttribute("cx")) || 9144000,
      H = +(size && size.getAttribute("cy")) || 6858000,
      cache = {},
      hashes = {};
    var old = new Map(
      ctx.rows.map(function (r) {
        return [r.n, r];
      })
    );
    async function part(path) {
      if (!cache[path]) {
        var d = await o.xml(path);
        cache[path] = { path: path, dom: d, rels: d ? await o.rels(path) : {} };
      }
      return cache[path];
    }
    function relOf(p, type) {
      var k = Object.keys(p.rels).filter(function (id) {
        return new RegExp("/" + type + "$").test(p.rels[id].type);
      })[0];
      return k ? p.rels[k].path : "";
    }
    /* A placeholder without its own position takes it from the layout, then from the master. */
    function inherited(node, parents) {
      var h = holder(node);
      if (!h) return null;
      for (var p of parents) {
        var hit =
            p.dom &&
            tags(p.dom, "sp")
              .concat(tags(p.dom, "pic"))
              .filter(function (s) {
                var x = holder(s);
                return (
                  (x && (h.idx ? x.idx === h.idx : x.type === h.type)) ||
                  (x && !h.idx && /title/i.test(x.type) && /title/i.test(h.type))
                );
              })[0],
          b = hit && box(tags(hit, "xfrm")[0]);
        if (b) return b;
      }
      return null;
    }
    function percent(b) {
      if (!b) return null;
      var x = Math.max(0, (b.x / W) * 100),
        y = Math.max(0, (b.y / H) * 100);
      return {
        x: round(x),
        y: round(y),
        w: round(Math.max(1, Math.min(100, ((b.x + b.w) / W) * 100) - x)),
        h: round(Math.max(1, Math.min(100, ((b.y + b.h) / H) * 100) - y))
      };
    }

    /* Everything on one slide, layout or master, groups included. */
    function collect(p, parents, textToo) {
      var out = { pics: [], boxes: [], charts: 0, linked: 0 };
      if (!p.dom) return out;
      function put(blip, b, holderNode) {
        var id = attr(blip, "embed"),
          svg = tags(blip, "svgBlip")[0],
          r = p.rels[id] || (svg && p.rels[attr(svg, "embed")]);
        if (!r || !r.path) {
          if (attr(blip, "link") || (r && !r.path)) out.linked++;
          return;
        }
        var s = child(holderNode, "srcRect"),
          f = function (n) {
            return Math.max(0, Math.min(0.95, (+(s && s.getAttribute(n)) || 0) / 100000));
          },
          crop = s ? { l: f("l"), t: f("t"), r: f("r"), b: f("b") } : null;
        if (
          crop &&
          (crop.l + crop.r + crop.t + crop.b < 0.01 || crop.l + crop.r > 0.98 || crop.t + crop.b > 0.98)
        )
          crop = null;
        out.pics.push({ path: r.path, at: percent(b), crop: crop });
      }
      function fill(node, b) {
        var f = child(node, "blipFill"),
          blip = f && child(f, "blip");
        if (blip) put(blip, b, f);
        return !!blip;
      }
      var bg = tags(p.dom, "bgPr")[0];
      if (bg) fill(bg, { x: 0, y: 0, w: W, h: H });
      (function walk(node, T) {
        function real(b) {
          return b ? { x: T.x + b.x * T.k, y: T.y + b.y * T.m, w: b.w * T.k, h: b.h * T.m } : null;
        }
        Array.from(node.children).forEach(function (c) {
          var name = c.localName,
            pr = child(c, "spPr"),
            b = real(box(child(pr, "xfrm")) || box(child(c, "xfrm"))) || inherited(c, parents);
          if (name === "pic") {
            fill(c, b);
            return;
          }
          if (name === "sp") {
            fill(pr || c, b);
            if (!textToo) return;
            var h = holder(c),
              type = h ? h.type : "";
            if (/^(sldNum|ftr|dt|hdr)$/.test(type)) return;
            var t = o.paragraphs(c),
              sz = tags(c, "rPr")
                .map(function (r) {
                  return +r.getAttribute("sz") || 0;
                })
                .filter(Boolean)[0];
            if (t.length && b)
              out.boxes.push(
                Object.assign(percent(b), {
                  t: t,
                  s: sz ? round((((sz / 100) * 12700) / H) * 100) : 0,
                  title: /title/i.test(type) ? 1 : 0
                })
              );
          } else if (name === "graphicFrame") {
            var inner = tags(c, "pic");
            inner.forEach(function (x) {
              fill(x, b);
            });
            if (!inner.length && tags(c, "chart").length) out.charts++;
            if (textToo && b)
              tags(c, "tbl").forEach(function (t) {
                out.boxes.push(
                  Object.assign(percent(b), {
                    t: tags(t, "tr").map(function (r) {
                      return tags(r, "tc")
                        .map(function (x) {
                          return o.paragraphs(x).join(" ");
                        })
                        .join(" | ");
                    }),
                    s: 0,
                    title: 0
                  })
                );
              });
          } else if (name === "AlternateContent") {
            /* Two versions of the same thing. The newer one counts, unless only the other one has a picture. */
            var a = child(c, "Choice"),
              f = child(c, "Fallback"),
              before = out.pics.length;
            if (a) walk(a, T);
            if (f && out.pics.length === before && tags(f, "pic").length) {
              var keep = out.boxes.length,
                charts = out.charts;
              walk(f, T);
              out.boxes.length = keep;
              out.charts = charts;
            }
          } else if (name === "grpSp") {
            var x = child(child(c, "grpSpPr"), "xfrm"),
              g = box(x),
              co = x && child(x, "chOff"),
              ce = x && child(x, "chExt"),
              t2 = T;
            if (g && co && ce) {
              var kx = g.w / (+ce.getAttribute("cx") || g.w || 1),
                ky = g.h / (+ce.getAttribute("cy") || g.h || 1);
              t2 = {
                k: T.k * kx,
                m: T.m * ky,
                x: T.x + (g.x - +co.getAttribute("x") * kx) * T.k,
                y: T.y + (g.y - +co.getAttribute("y") * ky) * T.m
              };
            }
            walk(c, t2);
          } else if (/^(spTree|cSld|Choice)$/.test(name)) walk(c, T);
        });
      })(p.dom.documentElement, { x: 0, y: 0, k: 1, m: 1 });
      return out;
    }

    code.at("file opened", SB.code.bytes(bytes.length), SB.code.count(o.paths.length, "slide"));
    ctx.onStart(o.paths.length);
    for (var n = 1; n <= o.paths.length; n++) {
      ctx.check();
      var slide = await part(o.paths[n - 1]),
        layout = relOf(slide, "slideLayout"),
        L = layout ? await part(layout) : null,
        master = L ? relOf(L, "slideMaster") : "",
        M = master ? await part(master) : null,
        parents = [L, M].filter(Boolean);
      var own = collect(slide, parents, true),
        res = fresh(),
        k = 0,
        list = own.pics.slice();
      /* The logo and background of the design belong to every slide that uses it. */
      if (L) {
        L.found = L.found || collect(L, [M].filter(Boolean), false).pics;
        list = list.concat(L.found);
      }
      if (M && !(L.dom && L.dom.documentElement.getAttribute("showMasterSp") === "0")) {
        M.found = M.found || collect(M, [], false).pics;
        list = list.concat(M.found);
      }
      res.slide = { ratio: round(W / H), boxes: own.boxes };
      if (own.charts) res.skipped.charts = own.charts;
      if (own.linked) res.skipped.linked = own.linked;
      for (var x of list) {
        var ext = parser.extension(x.path),
          p = {
            key: "p" + ++k,
            from: "embedded",
            whole: false,
            blob: null,
            thumb: null,
            mime: parser.IMAGE[ext] || "",
            width: 0,
            height: 0,
            at: x.at,
            after: null,
            heading: ""
          },
          f = o.zip.file(x.path);
        var id = x.path + (x.crop ? JSON.stringify(x.crop) : ""),
          known = hashes[id];
        if (known) {
          if (known.why) count(res, known.why);
          else {
            p.hash = known.hash;
            p.repeat = true;
            res.pictures.push(p);
          }
          continue;
        }
        var data = f ? await f.async("uint8array") : null;
        p.hash = data ? (await sha(data)) + (x.crop ? JSON.stringify(x.crop) : "") : id;
        hashes[id] = { hash: p.hash };
        if (!data) p.lost = "This picture is missing from the file.";
        else if (CANNOT[ext]) p.lost = cannot(ext);
        else if (!p.mime || p.mime === "image/heic")
          p.lost = "This picture has a format that a browser cannot show, so it was not read.";
        else {
          var r = await finish(p, data, x.crop);
          if (typeof r === "string") {
            hashes[id].why = r;
            count(res, r);
            continue;
          }
        }
        /* Older versions read the picture of a slide without text as the slide itself. */
        var row = old.get(n);
        if (row && row.via === "vision" && row.vision && row.vision.path === x.path) p.whole = true;
        res.pictures.push(p);
      }
      code.at(
        "slide searched",
        "Slide " + n + ", " + SB.code.count(list.length, "picture") + " in the file",
        sayFound(res),
        { n: n }
      );
      await ctx.onPage(n, res);
      await pause();
    }
    code.end("search finished", SB.code.count(o.paths.length, "slide"), "All slides searched");
  }

  /* ================= Word ================= */
  async function docx(bytes, ctx) {
    var code = (ctx.trace || SB.code.none).enter("pictures.docx", SB.code.bytes(bytes.length)),
      d = await parser.docxParts(bytes),
      seen = new Set(),
      late = new Map();
    ctx.onStart(d.rows.length);
    for (var i of d.images)
      if (i && i.bytes) {
        i.hash = await sha(i.bytes);
        seen.add(i.hash);
      }
    code.at(
      "file opened",
      SB.code.bytes(bytes.length),
      SB.code.count(d.images.length, "picture") + " in the text"
    );
    /* Pictures inside a group or a drawing are not reported by the Word reader, so they are looked up in the file itself. */
    var names = new Set(
      new TextDecoder("latin1")
        .decode(bytes.subarray(Math.max(0, bytes.length - 400000)))
        .match(/word\/media\/[\w.\-]+/g) || []
    );
    if (names.size > seen.size) {
      var zip = await (await parser.lib("zip")).loadAsync(bytes),
        doc = zip.file("word/document.xml"),
        rel = zip.file("word/_rels/document.xml.rels"),
        dom = doc && new DOMParser().parseFromString(await doc.async("string"), "application/xml"),
        paths = {};
      if (rel)
        tags(
          new DOMParser().parseFromString(await rel.async("string"), "application/xml"),
          "Relationship"
        ).forEach(function (r) {
          if (r.getAttribute("TargetMode") !== "External")
            paths[r.getAttribute("Id")] = r.getAttribute("Target").replace(/^\/?(word\/)?/, "word/");
        });
      var heading = "",
        flat = function (t) {
          return t.replace(/\s+/g, " ").trim();
        };
      if (dom)
        for (var node of tags(dom, "p")
          .concat(tags(dom, "blip"))
          .sort(function (a, b) {
            return a.compareDocumentPosition(b) & 4 ? -1 : 1;
          })) {
          if (node.localName === "p") {
            var t = flat(
              tags(node, "t")
                .map(function (x) {
                  return x.textContent;
                })
                .join("")
            );
            if (
              t &&
              d.rows.some(function (r) {
                return r.blocks.some(function (b) {
                  return b.type === "heading" && b.text === t;
                });
              })
            )
              heading = t;
            continue;
          }
          var file = zip.file(paths[attr(node, "embed")] || "-");
          if (!file) continue;
          var data = await file.async("uint8array"),
            h = await sha(data);
          if (seen.has(h)) continue;
          seen.add(h);
          var home =
            d.rows.filter(function (r) {
              return (
                heading &&
                r.blocks.some(function (b) {
                  return b.type === "heading" && b.text === heading;
                })
              );
            })[0] || d.rows[0];
          if (!home) continue;
          var ext = parser.extension(file.name);
          d.images.push({ mime: parser.IMAGE[ext] || "image/" + ext, ext: ext, bytes: data, hash: h });
          home.pics = (home.pics || []).concat({
            i: d.images.length - 1,
            after: home.blocks.length,
            heading: heading
          });
        }
    }
    for (var row of d.rows) {
      ctx.check();
      var res = fresh(),
        k = 0;
      for (var m of row.pics || []) {
        var im = d.images[m.i],
          ext2 = im && (im.ext || MIME[im.mime.toLowerCase()] || ""),
          p = {
            key: "p" + ++k,
            from: "embedded",
            whole: false,
            blob: null,
            thumb: null,
            mime: (ext2 && parser.IMAGE[ext2]) || "",
            width: 0,
            height: 0,
            at: null,
            after: m.after,
            heading: m.heading,
            hash: (im && im.hash) || "missing" + m.i
          };
        if (!im || !im.bytes) p.lost = "This picture is missing from the file, or only linked to it.";
        else if (CANNOT[ext2]) p.lost = cannot(ext2);
        else if (!p.mime)
          p.lost = "This picture has a format that a browser cannot show, so it was not read.";
        else if (late.has(p.hash)) {
          if (late.get(p.hash)) {
            count(res, late.get(p.hash));
            continue;
          }
          p.repeat = true;
        } else {
          var r = await finish(p, im.bytes, null);
          if (typeof r === "string") {
            late.set(p.hash, r);
            count(res, r);
            continue;
          }
          late.set(p.hash, "");
        }
        res.pictures.push(p);
      }
      code.at("section searched", "Section " + row.n, sayFound(res), { n: row.n });
      await ctx.onPage(row.n, res);
      await pause();
    }
    code.end("search finished", SB.code.count(d.rows.length, "section"), "All sections searched");
  }

  /* ================= PDF ================= */
  function mul(a, b) {
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5]
    ];
  }
  function bounds(points) {
    var x = points.map(function (p) {
        return p[0];
      }),
      y = points.map(function (p) {
        return p[1];
      }),
      l = Math.min.apply(null, x),
      t = Math.min.apply(null, y);
    return { x: l, y: t, w: Math.max.apply(null, x) - l, h: Math.max.apply(null, y) - t };
  }
  function cut(a, b) {
    if (!a) return b;
    if (!b) return a;
    var x = Math.max(a.x, b.x),
      y = Math.max(a.y, b.y);
    return {
      x: x,
      y: y,
      w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
      h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y)
    };
  }
  function join(a, b) {
    var x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y);
    return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }
  function touch(a, b, gap) {
    return (
      a.x <= b.x + b.w + gap && b.x <= a.x + a.w + gap && a.y <= b.y + b.h + gap && b.y <= a.y + a.h + gap
    );
  }

  /* Follows the drawing commands of a page. Returns the pictures and shapes on it, in points from the top left. */
  function trace(ops, view) {
    var O = window.pdfjsLib.OPS,
      V = view.transform,
      now = { m: [1, 0, 0, 1, 0, 0], clip: null },
      stack = [],
      pics = [],
      shapes = [],
      path = null,
      page = { x: 0, y: 0, w: view.width, h: view.height };
    function to(m, x, y) {
      var t = mul(V, m);
      return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
    }
    function add(m, ref, w, h, mask) {
      var b = bounds([to(m, 0, 0), to(m, 1, 0), to(m, 0, 1), to(m, 1, 1)]),
        seen = cut(cut(b, now.clip), page),
        t = mul(V, m);
      if (seen.w < 1 || seen.h < 1) return;
      /* Turned, mirrored or partly covered pictures are cut out of the drawn page instead. */
      pics.push({
        box: seen,
        ref: ref,
        w: w,
        h: h,
        plain:
          !mask &&
          Math.abs(t[1]) < 0.01 * Math.abs(t[0]) &&
          Math.abs(t[2]) < 0.01 * Math.abs(t[3]) &&
          t[0] > 0 &&
          t[3] < 0 &&
          seen.w > b.w * 0.98 &&
          seen.h > b.h * 0.98
      });
    }
    function paint(filled) {
      if (path) {
        if (path.points.length) {
          var b = cut(cut(bounds(path.points), now.clip), page);
          if (b.w * b.h < page.w * page.h * 0.85)
            shapes.push({
              box: b,
              curves: path.curves,
              slants: path.slants,
              bar: filled && path.rects === 1 && !path.curves && !path.slants
            });
        }
      }
      path = null;
    }
    ops.fnArray.forEach(function (fn, i) {
      var a = ops.argsArray[i];
      if (fn === O.save) stack.push({ m: now.m, clip: now.clip });
      else if (fn === O.restore) now = stack.pop() || now;
      else if (fn === O.transform) now = { m: mul(now.m, a), clip: now.clip };
      else if (fn === O.paintFormXObjectBegin) {
        stack.push({ m: now.m, clip: now.clip });
        now = { m: a[0] ? mul(now.m, a[0]) : now.m, clip: now.clip };
        if (a[1])
          now.clip = cut(
            now.clip,
            bounds([
              to(now.m, a[1][0], a[1][1]),
              to(now.m, a[1][2], a[1][3]),
              to(now.m, a[1][0], a[1][3]),
              to(now.m, a[1][2], a[1][1])
            ])
          );
      } else if (fn === O.paintFormXObjectEnd) now = stack.pop() || now;
      else if (fn === O.constructPath) {
        path = path || { points: [], curves: 0, slants: 0, rects: 0 };
        var k = 0,
          c = a[1],
          last = null;
        a[0].forEach(function (f) {
          var n = { 13: 2, 14: 2, 15: 6, 16: 4, 17: 4, 18: 0, 19: 4 }[f] || 0,
            p = c.slice(k, k + n);
          k += n;
          if (f === O.rectangle) {
            path.points.push(to(now.m, p[0], p[1]), to(now.m, p[0] + p[2], p[1] + p[3]));
            path.rects++;
            return;
          }
          for (var q = 0; q < n; q += 2) path.points.push(to(now.m, p[q], p[q + 1]));
          var end = path.points[path.points.length - 1];
          if (
            n === 2 &&
            f === O.lineTo &&
            last &&
            Math.abs(end[0] - last[0]) > 1.5 &&
            Math.abs(end[1] - last[1]) > 1.5
          )
            path.slants++;
          if (n > 2) path.curves++;
          if (n) last = end;
        });
      } else if (fn === O.clip || fn === O.eoClip) {
        if (path && path.points.length) now = { m: now.m, clip: cut(now.clip, bounds(path.points)) };
      } else if (fn === O.endPath) path = null;
      else if (fn === O.stroke || fn === O.closeStroke) paint(false);
      else if (
        fn === O.fill ||
        fn === O.eoFill ||
        fn === O.fillStroke ||
        fn === O.eoFillStroke ||
        fn === O.closeFillStroke ||
        fn === O.closeEOFillStroke
      )
        paint(true);
      else if (fn === O.paintImageXObject) add(now.m, a[0], a[1], a[2]);
      else if (fn === O.paintInlineImageXObject) add(now.m, a[0], a[0].width, a[0].height);
      else if (fn === O.paintImageMaskXObject) add(now.m, null, a[0].width, a[0].height, true);
      else if (fn === O.paintImageXObjectRepeat)
        for (var r = 0; r < a[3].length; r += 2)
          add(mul(now.m, [a[1], 0, 0, a[2], a[3][r], a[3][r + 1]]), a[0], 0, 0);
      else if (fn === O.paintInlineImageXObjectGroup)
        a[1].forEach(function (g) {
          add(mul(now.m, g.transform), null, g.w, g.h, true);
        });
    });
    return { pics: pics, shapes: shapes };
  }
  /* Some programs save one picture as many strips or tiles. Pieces that touch become one again. */
  function whole(pics) {
    var list = pics.map(function (p) {
        return { box: p.box, parts: [p] };
      }),
      again = true;
    while (again && list.length < 400) {
      again = false;
      for (var i = 0; i < list.length && !again; i++)
        for (var k = i + 1; k < list.length; k++) {
          var a = list[i].box,
            b = list[k].box,
            row = Math.abs(a.y - b.y) < 2 && Math.abs(a.h - b.h) < 2,
            col = Math.abs(a.x - b.x) < 2 && Math.abs(a.w - b.w) < 2,
            same = cut(a, b),
            inside = same.w * same.h > 0.9 * Math.min(a.w * a.h, b.w * b.h);
          if (touch(a, b, 1.5) && (row || col || inside)) {
            list[i] = { box: join(a, b), parts: list[i].parts.concat(list[k].parts) };
            list.splice(k, 1);
            again = true;
            break;
          }
        }
    }
    return list;
  }
  /* Is there a figure made of lines and curves? Tables, underlines and bullets do not count. Returns its place, or null. */
  function figure(shapes, taken, view) {
    var S = 12,
      cols = Math.ceil(view.width / S),
      rowsN = Math.ceil(view.height / S),
      grid = new Int32Array(cols * rowsN),
      use = shapes.filter(function (s) {
        return !taken.some(function (t) {
          var c = cut(s.box, t);
          return c.w * c.h >= 0.9 * s.box.w * s.box.h && touch(s.box, t, 0);
        });
      });
    use.forEach(function (s) {
      for (var y = Math.floor(s.box.y / S); y <= Math.floor((s.box.y + s.box.h) / S); y++)
        for (var x = Math.floor(s.box.x / S); x <= Math.floor((s.box.x + s.box.w) / S); x++)
          if (x >= 0 && y >= 0 && x < cols && y < rowsN) grid[y * cols + x] = -1;
    });
    var areas = [];
    for (var i = 0; i < grid.length; i++)
      if (grid[i] === -1) {
        var id = areas.push({ box: null, weight: 0, bars: [] }),
          todo = [i];
        grid[i] = id;
        while (todo.length) {
          var c = todo.pop(),
            cx = c % cols,
            cy = (c - cx) / cols;
          for (var dy = -1; dy <= 1; dy++)
            for (var dx = -1; dx <= 1; dx++) {
              var nx = cx + dx,
                ny = cy + dy,
                q = ny * cols + nx;
              if (nx >= 0 && ny >= 0 && nx < cols && ny < rowsN && grid[q] === -1) {
                grid[q] = id;
                todo.push(q);
              }
            }
        }
      }
    use.forEach(function (s) {
      var g =
          grid[
            Math.min(rowsN - 1, Math.max(0, Math.floor(s.box.y / S))) * cols +
              Math.min(cols - 1, Math.max(0, Math.floor(s.box.x / S)))
          ],
        a = areas[g - 1];
      if (!a) return;
      a.box = a.box ? join(a.box, s.box) : s.box;
      var big = Math.max(s.box.w, s.box.h) > 11;
      a.weight += Math.min(6, s.slants) + (big ? Math.min(6, s.curves) : 0);
      if (s.bar && s.box.w > 5 && s.box.h > 5) a.bars.push(s.box);
    });
    areas.forEach(function (a) {
      var base = a.bars.filter(function (b) {
          return Math.abs(b.y + b.h - (a.bars[0].y + a.bars[0].h)) < 1.5;
        }),
        tall = new Set(
          base.map(function (b) {
            return Math.round(b.h / 4);
          })
        );
      if (base.length > 2 && tall.size > 2) a.weight += 6;
    });
    var best = areas
      .filter(function (a) {
        return a.box && a.weight >= 5 && a.box.w > 70 && a.box.h > 45;
      })
      .sort(function (a, b) {
        return b.box.w * b.box.h - a.box.w * a.box.h;
      })[0];
    return best
      ? {
          box: best.box,
          sign:
            [best.box.x, best.box.y, best.box.w, best.box.h]
              .map(function (v) {
                return Math.round(v / 8);
              })
              .join() +
            ":" +
            best.weight
        }
      : null;
  }

  /* The picture itself as a canvas, without what is drawn over it. */
  function native(page, ref) {
    if (ref && typeof ref === "object") return Promise.resolve(pixels(ref));
    return new Promise(function (ok) {
      var t = setTimeout(function () {
          ok(null);
        }, 6000),
        store = String(ref).indexOf("g_") === 0 ? page.commonObjs : page.objs;
      try {
        store.get(ref, function (img) {
          clearTimeout(t);
          try {
            ok(pixels(img));
          } catch (e) {
            ok(null);
          }
        });
      } catch (e) {
        clearTimeout(t);
        ok(null);
      }
    });
  }
  function pixels(img) {
    if (!img || !img.width || img.width * img.height > 6e7) return null;
    var c = canvas(img.width, img.height),
      g = c.getContext("2d");
    if (img.bitmap) {
      g.drawImage(img.bitmap, 0, 0);
      return c;
    }
    var d = img.data,
      w = img.width,
      h = img.height,
      out = g.createImageData(w, h),
      o = out.data,
      i,
      n = w * h;
    if (!d) return null;
    if (img.kind === 3) o.set(d.subarray(0, n * 4));
    else if (img.kind === 2)
      for (i = 0; i < n; i++) {
        o[i * 4] = d[i * 3];
        o[i * 4 + 1] = d[i * 3 + 1];
        o[i * 4 + 2] = d[i * 3 + 2];
        o[i * 4 + 3] = 255;
      }
    else if (img.kind === 1) {
      var line = (w + 7) >> 3;
      for (var y = 0; y < h; y++)
        for (var x = 0; x < w; x++) {
          var v = d[y * line + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0;
          i = (y * w + x) * 4;
          o[i] = o[i + 1] = o[i + 2] = v;
          o[i + 3] = 255;
        }
    } else return null;
    g.putImageData(out, 0, 0);
    return c;
  }
  async function sign(c) {
    var s = canvas(24, 24),
      g = s.getContext("2d", { willReadFrequently: true });
    g.drawImage(c, 0, 0, 24, 24);
    var d = g.getImageData(0, 0, 24, 24).data;
    for (var i = 0; i < d.length; i++) d[i] = d[i] >> 3;
    return (await sha(d)) + ":" + c.width + "x" + c.height;
  }
  async function draw(page, width) {
    var v = page.getViewport({ scale: 1 });
    v = page.getViewport({ scale: width / v.width });
    var c = canvas(v.width, v.height);
    /* "print" keeps drawing when the tab is in the background. */
    await page.render({ canvasContext: c.getContext("2d"), viewport: v, intent: "print", background: "#fff" })
      .promise;
    return c;
  }
  async function save(p, c, big) {
    var k = Math.min(1, (big || 2400) / Math.max(c.width, c.height)),
      s = c;
    if (k < 1) {
      s = canvas(c.width * k, c.height * k);
      var g = s.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(c, 0, 0, s.width, s.height);
    }
    var seen = look(s);
    if (seen.plain) return "plain";
    p.dark = seen.dark;
    p.width = c.width;
    p.height = c.height;
    p.thumb = await thumb(s, s.width, s.height, p.dark);
    /* Drawings stay sharp as PNG; photos are much smaller as JPEG. */
    var png = s.width * s.height < 900000 ? await toBlob(s, "image/png") : null;
    p.blob = png && png.size < 350000 ? png : await flat(s, p.dark);
    p.mime = p.blob.type;
    return p;
  }
  async function flat(c, dark) {
    var f = canvas(c.width, c.height),
      g = f.getContext("2d");
    g.fillStyle = dark ? "#20333a" : "#fff";
    g.fillRect(0, 0, f.width, f.height);
    g.drawImage(c, 0, 0);
    return toBlob(f, "image/jpeg", 0.86);
  }

  async function pdf(bytes, ctx) {
    var code = (ctx.trace || SB.code.none).enter("pictures.pdf", SB.code.bytes(bytes.length)),
      doc = await parser.openPdf(bytes, ctx.password),
      rows = new Map(
        ctx.rows.map(function (r) {
          return [r.n, r];
        })
      ),
      figures = new Set(),
      why = {};
    try {
      code.at("file opened", SB.code.bytes(bytes.length), SB.code.count(doc.numPages, "page"));
      ctx.onStart(doc.numPages);
      for (var n = 1; n <= doc.numPages; n++) {
        ctx.check();
        var res = fresh(),
          row = rows.get(n) || {},
          k = 0;
        try {
          if (!row.problem) await onePage(await doc.getPage(n), row, res);
        } catch (e) {
          if (e.code) throw e;
          console.warn("Pictures of page " + n, e);
          res.skipped.damaged = 1;
        }
        code.at("page searched", "Page " + n, sayFound(res), { n: n });
        await ctx.onPage(n, res);
        await pause();
      }
      code.end("search finished", SB.code.count(doc.numPages, "page"), "All pages searched");
    } finally {
      doc.destroy();
    }
    function make(from, view, b) {
      return {
        key: "",
        from: from,
        whole: false,
        blob: null,
        thumb: null,
        mime: "",
        width: 0,
        height: 0,
        at: {
          x: round((b.x / view.width) * 100),
          y: round((b.y / view.height) * 100),
          w: round((b.w / view.width) * 100),
          h: round((b.h / view.height) * 100)
        },
        after: null,
        heading: ""
      };
    }
    async function onePage(page, row, res) {
      var view = page.getViewport({ scale: 1 }),
        all = { x: 0, y: 0, w: view.width, h: view.height },
        n = page.pageNumber,
        longest = Math.max(view.width, view.height),
        k = 0,
        drawn = null;
      var sheet = async function (px) {
        if (!drawn || drawn.width < px * 0.98)
          drawn = await draw(page, Math.min(px, (view.width * 4400) / longest));
        return drawn;
      };
      var t = trace(await page.getOperatorList(), view),
        list = whole(t.pics),
        area = all.w * all.h,
        taken = [],
        biggest = Math.max.apply(
          null,
          [0].concat(
            list.map(function (x) {
              return x.box.w * x.box.h;
            })
          )
        );
      /* A scan covers most of its page, or is the only thing on it. A few pictures on a page with little text are taken one by one instead. */
      if (
        row.vision &&
        (row.vision.done ||
          row.vision.broken ||
          !biggest ||
          biggest > area * 0.45 ||
          (row.chars < 15 &&
            biggest > area * 0.12 &&
            list.filter(function (x) {
              return x.box.w > 40 && x.box.h > 40;
            }).length === 1) ||
          t.shapes.length > 80)
      ) {
        /* The page itself is a picture, so it is not taken apart. */
        var s = make("scan", view, all);
        s.key = "p1";
        s.whole = true;
        s.hash = "scan:" + n;
        if (typeof (await save(s, await sheet((view.width * 2000) / longest), 2000)) !== "string")
          res.pictures.push(s);
        else count(res, "plain");
        page.cleanup();
        return;
      }
      var lines = (row.lines || []).map(function (l) {
        var a = view.convertToViewportPoint(l.x, l.y),
          b = view.convertToViewportPoint(l.x + l.w, l.y + l.s * 0.7);
        return {
          x: Math.min(a[0], b[0]),
          y: Math.min(a[1], b[1]),
          w: Math.abs(a[0] - b[0]),
          h: Math.abs(a[1] - b[1])
        };
      });
      for (var x of list) {
        ctx.check();
        var b = x.box,
          one = x.parts.length === 1 ? x.parts[0] : null;
        if (b.w < 22 || b.h < 14 || (b.w < 40 && b.h < 40)) {
          count(res, "small");
          continue;
        }
        taken.push(b);
        var labels = lines.filter(function (l) {
            var c = cut(l, b);
            return c.w * c.h > 0.6 * l.w * l.h;
          }).length,
          back = b.w * b.h > area * 0.8,
          p = make("embedded", view, b),
          c = one && one.ref ? await native(page, one.ref) : null,
          px = one && one.w ? one.w : 0;
        if (c && tiny(c.width, c.height)) {
          count(res, "small");
          continue;
        }
        p.hash = c ? await sign(c) : "";
        if (p.hash && !labels && why[p.hash]) {
          if (why[p.hash] !== "ok") {
            count(res, why[p.hash]);
            continue;
          }
          p.key = "p" + ++k;
          p.repeat = true;
          res.pictures.push(p);
          continue;
        }
        /* With words on top, such as the labels of a diagram, the picture is cut out of the drawn page so they stay on it. */
        if (!c || !one.plain || (labels && !back)) {
          var full = await sheet(view.width * Math.min(4, Math.max(2, px / b.w || 2))),
            f = full.width / view.width,
            part = canvas(b.w * f, b.h * f);
          part
            .getContext("2d")
            .drawImage(full, b.x * f, b.y * f, b.w * f, b.h * f, 0, 0, part.width, part.height);
          c = part;
          p.hash = await sign(c);
          if (why[p.hash]) {
            if (why[p.hash] !== "ok") {
              count(res, why[p.hash]);
              continue;
            }
            p.key = "p" + ++k;
            p.repeat = true;
            res.pictures.push(p);
            continue;
          }
        }
        var r = await save(p, c);
        why[p.hash] = typeof r === "string" ? r : "ok";
        if (typeof r === "string") {
          count(res, r);
          continue;
        }
        p.key = "p" + ++k;
        res.pictures.push(p);
      }
      var fig = figure(t.shapes, taken, view);
      if (fig) {
        if (figures.has(fig.sign)) count(res, "design");
        else {
          figures.add(fig.sign);
          var g = make("page", view, fig.box);
          g.key = "v1";
          g.hash = "page:" + n;
          g.note =
            "This figure is drawn with lines and shapes, so it cannot be taken out of the file. This is an image of the whole page.";
          if (typeof (await save(g, await sheet((view.width * 2000) / longest), 2000)) !== "string")
            res.pictures.push(g);
        }
      }
      page.cleanup();
    }
  }

  function sayFound(res) {
    var left = Object.keys(res.skipped).reduce(function (n, k) {
      return n + res.skipped[k];
    }, 0);
    return SB.code.count(res.pictures.length, "picture") + (left ? ", " + left + " skipped" : "");
  }

  /* ================= An uploaded picture ================= */
  async function image(bytes, ctx) {
    var code = (ctx.trace || SB.code.none).enter("pictures.image", SB.code.bytes(bytes.length));
    ctx.onStart(1);
    var res = fresh(),
      p = {
        key: "p1",
        from: "file",
        whole: true,
        blob: null,
        thumb: null,
        mime: ctx.mime,
        width: 0,
        height: 0,
        at: { x: 0, y: 0, w: 100, h: 100 },
        after: null,
        heading: "",
        hash: "file"
      };
    if (ctx.mime === "image/heic") {
      p.blob = new Blob([bytes], { type: ctx.mime });
      p.hidden = "Chrome cannot show HEIC photos, but Gemini can read them.";
    }
    /* A picture the student chose is always kept, however small it is. */
    else {
      var i;
      try {
        i = await open(new Blob([bytes], { type: ctx.mime }));
      } catch (e) {
        throw parser.ParseError("corrupt", "This picture is damaged and cannot be opened.");
      }
      var r = await finish(p, bytes, null);
      if (typeof r === "string") {
        p.width = i.naturalWidth;
        p.height = i.naturalHeight;
        p.thumb = await thumb(i, p.width || 1, p.height || 1, false);
      }
    }
    res.pictures.push(p);
    code.end("picture opened", SB.code.bytes(bytes.length), p.width + " by " + p.height + " pixels", {
      n: 1
    });
    await ctx.onPage(1, res);
  }

  SB.findPictures = async function (bytes, kind, ctx) {
    return kind === "pptx"
      ? pptx(bytes, ctx)
      : kind === "docx"
        ? docx(bytes, ctx)
        : kind === "pdf"
          ? pdf(bytes, ctx)
          : image(bytes, ctx);
  };
  SB.findPictures.KINDS = /^(pdf|pptx|docx|image)$/;

  SB.code.show(thisFile, {
    "pictures.pdf": pdf,
    "pictures.pptx": pptx,
    "pictures.docx": docx,
    "pictures.image": image
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
