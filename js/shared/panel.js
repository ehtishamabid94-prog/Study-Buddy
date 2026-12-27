/* Study Buddy Crawling panel: the right side of the split screen (a bottom sheet on phones).
   It listens to events.js and shows only what the engine really reports. The clock counts
   real time; a replay plays back saved events, slowed down, and says so.

   StudyBuddy.panel.open({ documentId, runId, view: "live" | "report" })   .close()   .replay(documentId, runId) */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ev = SB.events,
    C = SB.crawl,
    esc = ui.escape,
    body = document.body,
    panel = (SB.panel = {});
  var phone = matchMedia("(max-width: 767px)"),
    root = document.createElement("aside");
  root.className = "crawl";
  root.id = "crawl-panel";
  root.hidden = true;
  root.setAttribute("aria-label", "Crawling panel");
  root.innerHTML =
    '<div class="crawl-grip" role="separator" tabindex="0" aria-label="Resize the crawling panel" aria-controls="crawl-panel"><i></i></div>' +
    '<header class="crawl-head"><div><h2>Crawling</h2><p id="c-name"></p></div><button type="button" class="icon-btn" id="c-close" aria-label="Close crawling panel">' +
    SB.icon("x", 22) +
    "</button></header>" +
    '<div class="crawl-body" id="c-body"></div>';
  body.appendChild(root);
  function $(id) {
    return document.getElementById(id);
  }
  var box = $("c-body");

  /* ================= Session: survives moving to another page ================= */
  var mem = { open: false, documentId: null, runId: null, view: "live", dismissed: false };
  try {
    Object.assign(mem, JSON.parse(sessionStorage.getItem("sb:panel") || "{}"));
  } catch (e) {
    /* starts closed */
  }
  function remember() {
    try {
      sessionStorage.setItem("sb:panel", JSON.stringify(mem));
    } catch (e) {
      /* this page only */
    }
  }

  /* ================= Open, close, resize ================= */
  var toggles = Array.from(document.querySelectorAll("[data-crawl-toggle]")),
    opener = null;
  function sync() {
    toggles.forEach(function (b) {
      b.setAttribute("aria-expanded", String(mem.open));
      b.setAttribute("aria-controls", "crawl-panel");
      b.classList.toggle("is-busy", running().length > 0);
    });
  }
  function size(px, save) {
    var tall = phone.matches,
      max = tall ? innerHeight * 0.92 : Math.max(340, innerWidth - 360),
      min = tall ? 180 : 340,
      v = Math.round(Math.min(max, Math.max(min, px)));
    document.documentElement.style.setProperty(tall ? "--sheet" : "--panel", v + "px");
    var g = root.querySelector(".crawl-grip");
    g.setAttribute("aria-orientation", tall ? "horizontal" : "vertical");
    g.setAttribute("aria-valuemin", min);
    g.setAttribute("aria-valuemax", Math.round(max));
    g.setAttribute("aria-valuenow", v);
    if (save) ui.pref(tall ? "sheet" : "panel", String(v));
    return v;
  }
  function fit() {
    size(
      +ui.pref(phone.matches ? "sheet" : "panel") ||
        (phone.matches ? innerHeight * 0.62 : Math.min(620, innerWidth * 0.42))
    );
  }
  function show(open) {
    mem.open = open;
    remember();
    root.hidden = !open;
    body.classList.toggle("has-panel", open);
    if (open) fit();
    sync();
    document.dispatchEvent(new CustomEvent("sb:panel", { detail: { open: open } }));
  }
  var grip = root.querySelector(".crawl-grip");
  grip.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    body.classList.add("is-resizing");
    function move(m) {
      size(phone.matches ? innerHeight - m.clientY : innerWidth - m.clientX);
    }
    function up() {
      grip.removeEventListener("pointermove", move);
      body.classList.remove("is-resizing");
      size(+grip.getAttribute("aria-valuenow"), true);
      document.dispatchEvent(new CustomEvent("sb:panel", { detail: { open: true } }));
      page.redraw();
    }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("lostpointercapture", up, { once: true });
  });
  grip.addEventListener("keydown", function (e) {
    var d = { ArrowLeft: 32, ArrowUp: 32, ArrowRight: -32, ArrowDown: -32 }[e.key],
      now = +grip.getAttribute("aria-valuenow");
    if (e.key === "Home") d = 9999;
    if (e.key === "End") d = -9999;
    if (!d) return;
    e.preventDefault();
    size(now + d, true);
    page.redraw();
  });
  addEventListener("resize", function () {
    if (mem.open) fit();
  });
  toggles.forEach(function (b) {
    b.addEventListener("click", function () {
      if (mem.open) {
        mem.dismissed = running().length > 0;
        panel.close();
      } else {
        mem.dismissed = false;
        opener = b;
        panel.open({});
        $("c-close").focus();
      }
    });
  });
  $("c-close").addEventListener("click", function () {
    mem.dismissed = running().length > 0;
    panel.close();
    (opener || toggles[0] || body).focus();
  });
  root.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !e.defaultPrevented) $("c-close").click();
  });

  /* ================= The page being read ================= */
  var MODES = {
    read: ["sky", "Reading"],
    picture: ["pink", "Reading as a picture"],
    clean: ["coral", "Cleaning"],
    heading: ["marigold", "Heading found"],
    chunk: ["marigold", "Making a chunk"],
    embed: ["mint", "Making an embedding"],
    use: ["mint", "Used by the AI"],
    cite: ["mint", "Source"],
    term: ["marigold", "Keyword"],
    find: ["sky", "Looking for pictures"],
    page: ["mint", "Page"]
  };
  function flat(t) {
    return String(t)
      .normalize("NFKC")
      .replace(/[\s\u00ad‐-]+/g, "")
      .toLowerCase();
  }
  /* Shows one page of a document with the matching text marked. paperOf() returns the element to draw in.
     Also used by source.js, for citations. f: { mode, n, chunkId, text, removed, picture } */
  function pageView(paperOf) {
    var want = null,
      busy = false,
      shown = "",
      book = null,
      bookId = null,
      drawnAt = 0;
    async function openBook(d) {
      if (bookId === d.id) return book;
      if (book) book.close();
      book = null;
      bookId = d.id;
      /* Very large files are shown as text only, to keep memory for the crawl itself. */
      if (!/^(pdf|image)$/.test(d.kind) || d.size > 40e6) return null;
      try {
        var f = await db.get("files", d.id);
        book = await SB.parser.preview(
          new Uint8Array(await f.file.arrayBuffer()),
          d.kind,
          d.mime,
          SB.processor.passwordFor(d.id)
        );
      } catch (e) {
        book = null;
      }
      return book;
    }
    /* The text of a chunk that lies on this page. */
    async function part(f, row) {
      if (!f.chunkId) return f.text;
      var c = await db.get("chunks", f.chunkId);
      if (!c) return f.text;
      return (
        c.segments
          .filter(function (s) {
            return s.page === row.n;
          })
          .map(function (s) {
            return c.text.slice(Math.max(s.start, s.end > c.overlap ? c.overlap : 0), s.end);
          })
          .join("\n") || f.text
      );
    }
    function center(paper) {
      var m = paper.querySelector(".is-on, .hl, .gone");
      if (m) {
        var a = m.getBoundingClientRect(),
          b = paper.getBoundingClientRect();
        paper.scrollTop += a.top - b.top - paper.clientHeight * 0.28;
      } else paper.scrollTop = 0;
    }

    function pdfPage(paper, row, f, text) {
      var w =
          row.width ||
          Math.max.apply(
            null,
            row.lines
              .map(function (l) {
                return l.x + l.w;
              })
              .concat(500)
          ) + 40,
        h = row.height || 800,
        l0 = row.left || 0,
        b0 = row.bottom || 0,
        chunk = flat(text),
        gone = new Set(f.removed),
        sheet = paper.querySelector(".pg");
      if (!sheet || shown !== row.id) {
        paper.innerHTML = '<div class="pg"></div>';
        sheet = paper.firstChild;
        sheet.style.aspectRatio = w + " / " + h;
        row.lines.forEach(function (l) {
          var s = document.createElement("span");
          s.textContent = l.t;
          s.dir = "auto";
          s.style.cssText =
            "left:" +
            ((l.x - l0) / w) * 100 +
            "%;top:" +
            (1 - (l.y - b0 + l.s * 0.92) / h) * 100 +
            "%;width:" +
            (l.w / w) * 100 +
            "%;height:" +
            ((l.s * 1.2) / h) * 100 +
            "%;font-size:" +
            (l.s / w) * 100 +
            "cqw";
          sheet.appendChild(s);
        });
      }
      var spans = sheet.querySelectorAll("span");
      row.lines.forEach(function (l, i) {
        var t = flat(l.t),
          on =
            f.mode === "read"
              ? true
              : f.mode === "clean"
                ? false
                : f.mode === "heading"
                  ? t.length > 1 &&
                    chunk.indexOf(t) >= 0 &&
                    l.t.length < 160 &&
                    t.length >= chunk.length * 0.3
                  : f.mode === "term"
                    ? SB.source.termPattern(text).test(l.t)
                    : t.length > (f.mode === "cite" ? 3 : 1) && chunk.indexOf(t) >= 0;
        spans[i].className = f.mode === "clean" && gone.has(l.t) ? "gone" : on ? "hl" : "";
      });
      if (!row.lines.length && row.vision) sheet.classList.add("whole");
      else sheet.classList.remove("whole");
      return sheet;
    }
    /* Frames around the pictures of a drawn page. */
    function frames(sheet, pics, f) {
      sheet.querySelectorAll(".pic-box").forEach(function (x) {
        x.remove();
      });
      pics.forEach(function (p) {
        if (!p.at || p.whole) return;
        var x = document.createElement("b");
        x.className = "pic-box" + (p.id === f.picture ? " is-on" : "");
        x.style.cssText =
          "left:" +
          Number(p.at.x) +
          "%;top:" +
          Number(p.at.y) +
          "%;width:" +
          Number(p.at.w) +
          "%;height:" +
          Number(p.at.h) +
          "%";
        x.title = "Picture " + p.no;
        sheet.appendChild(x);
      });
    }
    /* A slide, with its text and pictures where they really are. The look of the design (colours, fonts) is not copied. */
    function slidePage(paper, row, f, text, pics, d) {
      var S = row.slide,
        ratio = Number(S.ratio) || 1.78,
        chunk = flat(text),
        stage = document.createElement("div"),
        on = [],
        rest;
      function hit(t, title) {
        var x = flat(t);
        return f.mode === "read"
          ? true
          : f.mode === "clean" || !x
            ? false
            : f.mode === "heading"
              ? !!title && x === chunk
              : f.mode === "term"
                ? SB.source.termPattern(text).test(t)
                : x.length > 1 &&
                  !!chunk &&
                  (chunk.indexOf(x) >= 0 || (x.indexOf(chunk) >= 0 && chunk.length > 12));
      }
      stage.className = "pg slide";
      stage.style.aspectRatio = String(ratio);
      pics
        .slice()
        .sort(function (a, b) {
          return b.at && a.at ? b.at.w * b.at.h - a.at.w * a.at.h : 0;
        })
        .forEach(function (p) {
          if (!p.at) return;
          var u = SB.pictures.url(p, false),
            x = document.createElement("div");
          x.className = "pic-box has-img" + (p.id === f.picture ? " is-on" : "") + (p.dark ? " is-dark" : "");
          x.style.cssText =
            "left:" +
            Number(p.at.x) +
            "%;top:" +
            Number(p.at.y) +
            "%;width:" +
            Number(p.at.w) +
            "%;height:" +
            Number(p.at.h) +
            "%";
          x.title = "Picture " + p.no;
          if (u) {
            var i = new Image();
            i.src = u;
            i.alt = "";
            x.appendChild(i);
          } else x.textContent = "Picture " + p.no + " cannot be shown";
          stage.appendChild(x);
        });
      S.boxes.forEach(function (b) {
        var x = document.createElement("div"),
          long = b.t.join(" ").length + b.t.length * 12,
          own = b.s ? Number(b.s) / ratio : b.title ? 5 : 3,
          fits = Math.sqrt((Number(b.w) * Number(b.h)) / ratio / (0.62 * long));
        x.className = "slide-text" + (b.title ? " is-title" : "");
        x.style.cssText =
          "left:" +
          Number(b.x) +
          "%;top:" +
          Number(b.y) +
          "%;width:" +
          Number(b.w) +
          "%;height:" +
          Number(b.h) +
          "%;font-size:" +
          Math.max(1.2, Math.min(own, fits)).toFixed(2) +
          "cqw";
        b.t.forEach(function (t) {
          var p = document.createElement("p"),
            m = document.createElement(hit(t, b.title) ? "mark" : "span");
          m.textContent = t;
          if (m.localName === "mark") m.className = "hl";
          p.dir = "auto";
          p.appendChild(m);
          x.appendChild(p);
          on.push(flat(t));
        });
        stage.appendChild(x);
      });
      paper.innerHTML = "";
      paper.appendChild(stage);
      rest = (row.blocks || []).filter(function (b) {
        var x = flat(b.text.replace(/^• /, ""));
        return (
          b.type !== "picture" &&
          !on.some(function (t) {
            return t.indexOf(x) >= 0 || (t.length > 3 && x.indexOf(t) >= 0);
          })
        );
      });
      if (rest.length) {
        var under = document.createElement("div");
        under.className = "tx";
        rest.forEach(function (b) {
          var p = document.createElement("p"),
            m = document.createElement(hit(b.text, false) ? "mark" : "span");
          m.textContent = b.text;
          if (m.localName === "mark") m.className = "hl";
          p.dir = "auto";
          p.appendChild(m);
          under.appendChild(p);
        });
        paper.appendChild(under);
      }
    }
    /* Text blocks with every picture after the block it follows. */
    function withPictures(row, pics) {
      var out = [],
        left = pics.filter(function (p) {
          return !p.whole;
        }),
        n = 0;
      function put(test) {
        left = left.filter(function (p) {
          if (!test(p)) return true;
          out.push({ type: "pic", text: "", p: p });
          return false;
        });
      }
      (row.blocks || []).forEach(function (b) {
        if (b.type === "picture") {
          var p = left.filter(function (x) {
            return x.id === b.pic;
          })[0];
          left = left.filter(function (x) {
            return x !== p;
          });
          if (p) out.push({ type: "pic", text: b.text, p: p });
          return;
        }
        put(function (p) {
          return (
            p.after !== null &&
            p.after !== undefined &&
            p.after <= n &&
            !(row.blocks || []).some(function (x) {
              return x.pic === p.id;
            })
          );
        });
        out.push(b);
        n++;
      });
      put(function () {
        return true;
      });
      return out;
    }
    function textPage(paper, row, f, text, pics, d) {
      var blocks = withPictures(row, pics),
        chunk = flat(text),
        first = -1,
        marks = blocks.map(function (b, i) {
          var t = flat(b.text),
            m = null;
          if (b.type === "pic") {
            m =
              b.p.id === f.picture ||
              (t && chunk.length > 3 && /^(chunk|embed|use|cite)$/.test(f.mode) && t.indexOf(chunk) >= 0)
                ? [0, 0]
                : null;
            if (m && first < 0) first = i;
            return m;
          }
          if (f.mode === "read") m = [0, b.text.length];
          else if (f.mode === "heading") {
            if (b.type === "heading" && b.text === text) m = [0, b.text.length];
          } else if (f.mode === "term") {
            var hit = SB.source.termPattern(text).exec(b.text);
            if (hit) m = [hit.index, hit.index + hit[0].length];
          } else if (f.mode !== "clean" && t && chunk) {
            if (chunk.indexOf(t) >= 0) m = [0, b.text.length];
            else {
              /* The chunk is only a part of this long paragraph. */
              var a = b.text.indexOf(text.slice(0, 40).trim()),
                z = b.text.indexOf(text.slice(-40).trim());
              if (a >= 0) m = [a, Math.min(b.text.length, a + text.length)];
              else if (z >= 0) m = [Math.max(0, z + 40 - text.length), z + 40];
            }
          }
          if (m && first < 0) first = i;
          return m;
        });
      var from = Math.max(0, first - 4),
        some = blocks.slice(from, from + 60);
      paper.innerHTML =
        '<div class="tx">' +
        (from ? '<p class="cut">Earlier text is not shown here</p>' : "") +
        some
          .map(function (b, i) {
            if (b.type === "pic") return SB.pictures.figure(b.p, null, !!marks[from + i]);
            var m = marks[from + i],
              t = b.text,
              lo = 0,
              hi = t.length,
              r = /[\u0600-\u06ff]/.test(t.slice(0, 300));
            if (r) ui.loadUrduFont();
            if (m && m[1] - m[0] < t.length) {
              lo = Math.max(0, m[0] - 400);
              hi = Math.min(t.length, m[1] + 400);
            } else hi = Math.min(hi, 3000);
            var inner = m
              ? esc(t.slice(lo, m[0])) +
                '<mark class="hl">' +
                esc(t.slice(m[0], Math.min(m[1], hi))) +
                "</mark>" +
                esc(t.slice(Math.min(m[1], hi), hi))
              : esc(t.slice(lo, hi));
            if (m && f.mode === "term") {
              var rest = t.slice(lo, hi),
                re = SB.source.termPattern(text, true);
              inner = "";
              var at = 0,
                x;
              while ((x = re.exec(rest))) {
                inner += esc(rest.slice(at, x.index)) + '<mark class="hl">' + esc(x[0]) + "</mark>";
                at = x.index + x[0].length;
              }
              inner += esc(rest.slice(at));
            }
            return (
              '<p dir="auto" class="b-' +
              b.type +
              (r ? " is-urdu" : "") +
              '">' +
              (lo ? "… " : "") +
              inner +
              (hi < t.length ? " …" : "") +
              "</p>"
            );
          })
          .join("") +
        (from + 60 < blocks.length ? '<p class="cut">More text follows</p>' : "") +
        (blocks.length
          ? ""
          : '<p class="cut">' +
            (row.vision
              ? "This is a picture. Its text appears after Gemini has read it."
              : "There is no text here.") +
            "</p>") +
        "</div>";
    }
    async function draw(w) {
      var paper = paperOf();
      if (!paper || !w.documentId) return;
      var d = await db.get("documents", w.documentId),
        row = d && (await db.get("pages", d.id + ":" + String(w.f.n).padStart(5, "0")));
      paper = paperOf();
      if (!row || !paper) return;
      var text = await part(w.f, row),
        mode = MODES[w.f.mode],
        pic = d.kind === "image",
        pics = (
          await SB.pictures.list(d.id).catch(function () {
            return [];
          })
        ).filter(function (p) {
          return p.n === row.n || (p.also || []).indexOf(row.n) >= 0;
        });
      paper = paperOf();
      if (!paper) return;
      paper.className = "crawl-paper c-" + mode[0] + (paper.classList.contains("is-low") ? " is-low" : "");
      if (row.lines || pic) {
        if (pic) {
          row = Object.assign({ lines: [] }, row);
        }
        var fresh = shown !== row.id,
          sheet = pdfPage(paper, row, w.f, text);
        shown = row.id;
        frames(sheet, pics, w.f);
        if (!pic || fresh) center(paper);
        /* The real page is drawn behind the highlights. During fast reading only some pages are drawn. */
        if (!sheet.classList.contains("has-page") && (!want || performance.now() - drawnAt > 700)) {
          var b = await openBook(d);
          if (!b) return;
          var art = await b
            .draw(row, Math.min(1100, Math.max(400, paper.clientWidth * (devicePixelRatio || 1))))
            .catch(function () {
              return null;
            });
          if (!art || !sheet.isConnected || shown !== row.id) return;
          drawnAt = performance.now();
          sheet.prepend(art.element);
          sheet.classList.add("has-page");
          if (pic) sheet.style.aspectRatio = "auto";
          if (art.box)
            sheet.querySelectorAll("span").forEach(function (s, i) {
              var p = art.box(row.lines[i]);
              s.style.left = p.left + "%";
              s.style.top = p.top + "%";
              s.style.width = p.width + "%";
              s.style.height = p.height + "%";
            });
          center(paper);
        }
      } else {
        if (row.slide && row.slide.boxes) slidePage(paper, row, w.f, text, pics, d);
        else textPage(paper, row, w.f, text, pics, d);
        shown = row.id;
        center(paper);
      }
    }
    async function loop() {
      if (busy) return;
      busy = true;
      while (want) {
        var w = want;
        want = null;
        try {
          await draw(w);
        } catch (e) {
          console.error("The page could not be shown:", e);
        }
        await new Promise(requestAnimationFrame);
      }
      busy = false;
    }
    var last = null;
    return {
      show: function (documentId, f) {
        if (last && last.f === f && last.documentId === documentId) return;
        last = want = { documentId: documentId, f: f };
        loop();
      },
      redraw: function () {
        if (last) {
          shown = "";
          want = last;
          loop();
        }
      },
      center: function () {
        var p = paperOf();
        if (p && p.firstChild) center(p);
      },
      reset: function () {
        last = want = null;
        shown = "";
      },
      close: function () {
        last = want = null;
        if (book) book.close();
        book = bookId = null;
      }
    };
  }
  SB.pageView = pageView;
  var page = pageView(function () {
    return $("c-paper");
  });

  /* ================= Live view ================= */
  var lives = new Map(),
    current = null,
    doc = null,
    replay = null,
    clock = 0,
    drawn = { log: 0, state: null },
    queued = false,
    follow = true;
  function running() {
    return Array.from(lives.values()).filter(function (s) {
      return s.status === "running";
    });
  }
  var ICON = {
      active: "loader-circle",
      done: "check",
      skipped: "minus",
      failed: "circle-alert",
      "": "circle"
    },
    SAY = { active: "running", done: "done", skipped: "skipped", failed: "failed", "": "not started" };

  /* ================= Document, Code or Both ================= */
  var VIEWS = [
    ["document", "Document"],
    ["code", "Code"],
    ["both", "Both"]
  ];
  /* A phone has no room for both, so it uses the two tabs. The choice for larger screens stays. */
  function side() {
    var v = ui.pref("crawlView");
    if (!/^(document|code|both)$/.test(v || "")) v = "both";
    return phone.matches && v === "both" ? "document" : v;
  }
  function setSide(v) {
    var paper = $("c-paper"),
      view = $("c-view");
    if (v) ui.pref("crawlView", v);
    v = side();
    if (!view || !$("c-code")) return;
    VIEWS.forEach(function (x) {
      view.classList.toggle("is-" + x[0], x[0] === v);
    });
    view.querySelectorAll("[data-side]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-side") === v));
      b.hidden = phone.matches && b.getAttribute("data-side") === "both";
    });
    if (v !== "document") codeOf(current);
    if (paper && v !== "code") {
      page.redraw();
      soon();
    }
  }
  function codeOf(s) {
    if (s)
      SB.codeView.run(s.documentId, s.runId, replay ? "replay" : s.status === "running" ? "running" : "done");
  }
  phone.addEventListener("change", function () {
    setSide();
  });
  /* While the student goes through the steps of the code, the page on top belongs to the chosen step. */
  function stepPage(place) {
    if (!current || !current.documentId || !$("c-paper")) return;
    if (!place) {
      soon();
      return;
    }
    page.show(current.documentId, {
      mode: place.picture ? "picture" : place.heading ? "heading" : place.chunkId ? "chunk" : "read",
      n: place.n,
      chunkId: place.chunkId || null,
      picture: place.picture || null,
      text: place.heading || "",
      removed: []
    });
  }

  function liveMarkup(s) {
    var gen = s.kind === "generate",
      tiles = gen
        ? [
            ["used", "Chunks read"],
            ["time", "Time"],
            ["errors", "Errors"]
          ]
        : [
            [
              "pages",
              { slide: "Slides", sheet: "Sheets", section: "Sections", image: "Pictures" }[s.unit] || "Pages"
            ],
            ["words", "Words"],
            ["chunks", "Chunks"],
            ["embeddings", "Embeddings"],
            ["time", "Time"],
            ["skipped", "Errors or skipped"]
          ];
    return (
      '<div class="kv-tabs" role="group" aria-label="What to show">' +
      VIEWS.map(function (v) {
        return '<button type="button" data-side="' + v[0] + '">' + v[1] + "</button>";
      }).join("") +
      '</div><div id="c-other"></div><div id="c-replay"></div>' +
      (gen ? "" : '<div id="c-ask"></div>') +
      '<p class="crawl-now" id="c-now" role="status"></p>' +
      (s.documentId
        ? '<div class="crawl-paper" id="c-paper" tabindex="0" role="region" aria-label="Page being read"></div>'
        : "") +
      (gen ? "" : '<div id="c-pic" hidden></div><div id="c-pics"></div>') +
      '<div id="c-code"></div>' +
      '<dl class="crawl-tiles' +
      (gen ? " is-gen" : "") +
      '">' +
      tiles
        .map(function (t) {
          return "<div><dt>" + t[1] + '</dt><dd id="n-' + t[0] + '">0</dd></div>';
        })
        .join("") +
      "</dl>" +
      '<ol class="crawl-stages" aria-label="Stages">' +
      (s.feature === "chat" ? ev.ASK_STAGES : gen ? ev.GENERATE_STAGES : ev.STAGES.slice(1))
        .map(function (g) {
          return (
            '<li data-stage="' +
            g.id +
            '"><span class="s-icon"></span><span class="s-name">' +
            g.label +
            '</span><span class="s-info"></span></li>'
          );
        })
        .join("") +
      "</ol>" +
      (gen ? '<div id="c-used"></div>' : "") +
      '<div class="crawl-log-head"><h3>Activity</h3><button type="button" class="btn btn-quiet" id="c-follow" aria-pressed="false"></button></div><ol class="crawl-log" id="c-log" tabindex="0" aria-label="Activity log"></ol><p class="hint" id="c-cut" hidden></p>'
    );
  }
  /* Every line of the log knows which checkpoint wrote it. */
  var lineOf = new WeakMap();
  function openLine(b) {
    var l = lineOf.get(b);
    if (!l) return;
    if (replay && replay.playing) play(false);
    setFollow(false);
    if (side() === "document") setSide(phone.matches ? "code" : "both");
    codeOf(current);
    SB.codeView.open(l.code, l.stage).catch(function (e) {
      console.error(e);
    });
    $("c-code").scrollIntoView({ block: "start", behavior: ui.reducedMotion() ? "auto" : "smooth" });
  }
  function setFollow(yes) {
    follow = yes;
    var b = $("c-follow");
    if (!b) return;
    b.innerHTML = SB.icon(yes ? "pause" : "play", 18) + (yes ? "Pause scrolling" : "Follow again");
    b.setAttribute("aria-pressed", String(!yes));
    if (yes) $("c-log").scrollTop = 1e9;
  }
  function when(at, long) {
    return new Date(at).toLocaleString(
      "en-GB",
      long ? { dateStyle: "medium", timeStyle: "short" } : { timeStyle: "medium" }
    );
  }
  function tabs(s) {
    var h = $("c-tabs"),
      finished = s.kind === "document" && /^(done|attention|failed)$/.test(s.status) && !replay;
    if (!h) return;
    h.hidden = !(finished || mem.view === "report");
    h.querySelectorAll("button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-view") === mem.view));
    });
  }
  function paint() {
    queued = false;
    var s = current;
    if (!s || !mem.open || mem.view !== "live" || !$("c-log")) return;
    if (drawn.state !== s) {
      drawn = { state: s, log: 0 };
      $("c-log").replaceChildren();
    }
    $("c-name").textContent = s.kind === "generate" ? s.title + (s.name ? ", " + s.name : "") : s.name;
    tabs(s);
    if (side() !== "document") codeOf(s);
    var f = s.focus,
      st = s.stages[s.stage] || {},
      label = (
        ev.STAGES.concat(ev.GENERATE_STAGES, ev.ASK_STAGES).filter(function (g) {
          return g.id === s.stage;
        })[0] || {}
      ).label;
    var now =
      s.status === "done"
        ? "Finished in " + C.time(C.elapsed(s, s.lastAt))
        : s.status === "failed"
          ? "Stopped. " + s.message
          : s.status === "attention"
            ? "This file needs your attention"
            : s.stage === "generate"
              ? s.message || "Writing"
              : label
                ? label +
                  (f && f.stage === s.stage && s.stage !== "index" && s.stage !== "save" && s.stage !== "read"
                    ? ", " + f.label
                    : "") +
                  (st.total > 1 ? " (" + C.num(st.done) + " of " + C.num(st.total) + ")" : "")
                : "Starting";
    if ($("c-now").textContent !== now) $("c-now").textContent = now;
    if ($("c-paper")) {
      if (SB.codeView.browsing()) {
        /* the student is looking at another step */
      } else if (f) {
        if (side() !== "code") page.show(s.documentId, f);
      } else if (!$("c-paper").firstChild)
        $("c-paper").innerHTML = '<p class="cut">The first page appears here when it is read</p>';
    }
    var set = function (id, v) {
      var n = $("n-" + id);
      if (n && n.textContent !== v) n.textContent = v;
    };
    set("pages", C.num(s.pages) + (s.total && s.pages < s.total ? " / " + C.num(s.total) : ""));
    set("words", C.num(s.words));
    set("chunks", C.num(s.chunks));
    set("embeddings", C.num(s.embeddings));
    set("skipped", C.num(s.skipped + (s.unread || 0) + (s.status === "failed" ? 1 : 0)));
    set("errors", C.num(s.errors));
    set("used", C.num(s.used.length));
    box.querySelectorAll("[data-stage]").forEach(function (li) {
      var g = s.stages[li.getAttribute("data-stage")] || { state: "" },
        sig = [g.state, g.done, g.total, g.ms].join();
      if (li.getAttribute("data-sig") === sig) return;
      if ((li.getAttribute("data-sig") || "").split(",")[0] !== g.state || !li.hasAttribute("data-sig"))
        li.firstChild.innerHTML =
          SB.icon(ICON[g.state], 18) + '<span class="sr">' + SAY[g.state] + ": </span>";
      li.setAttribute("data-sig", sig);
      li.className = "is-" + (g.state || "idle");
      li.lastChild.textContent =
        g.state === "active"
          ? g.total > 1
            ? Math.floor((g.done / g.total) * 100) + "%"
            : ""
          : g.state === "done"
            ? C.time(g.ms)
            : g.state === "skipped"
              ? "skipped"
              : g.state === "failed"
                ? "failed"
                : "";
    });
    if ($("c-used") && s.used.length && $("c-used").childElementCount !== 1)
      $("c-used").innerHTML = '<h3>Chunks used</h3><ul class="used"></ul>'.replace(/^/, "<div>") + "</div>";
    if ($("c-used") && s.used.length) {
      var ul = $("c-used").querySelector("ul");
      if (ul.childElementCount > s.used.length) ul.replaceChildren();
      s.used.slice(ul.childElementCount).forEach(function (u) {
        var li = document.createElement("li");
        li.textContent = "Chunk " + (u.chunk + 1) + ", " + u.label;
        ul.appendChild(li);
      });
    }
    var log = $("c-log"),
      add = s.log.slice(Math.max(drawn.log, s.log.length - 300)),
      frag = document.createDocumentFragment();
    add.forEach(function (l) {
      var li = document.createElement("li"),
        t = document.createElement("time"),
        x = document.createElement("button");
      if (l.tone) li.className = "is-" + l.tone;
      t.textContent = when(l.at);
      x.textContent = l.text;
      x.dir = "auto";
      x.type = "button";
      x.tabIndex = -1;
      x.title = "Show the code that wrote this line";
      lineOf.set(x, l);
      li.append(t, x);
      frag.appendChild(li);
    });
    if (add.length) {
      log.appendChild(frag);
      drawn.log = s.log.length;
      while (log.childElementCount > 300) log.firstChild.remove();
      if (follow) log.scrollTop = 1e9;
      $("c-cut").hidden = s.log.length <= 300;
      $("c-cut").textContent = "Showing the last 300 of " + C.num(s.log.length) + " lines.";
    }
    tickTime();
    other();
    if ($("c-pics")) pictures(s);
  }
  /* ================= Pictures of the crawl ================= */
  var shownPic = { id: null, until: 0, timer: 0 },
    drawing = 0;
  function stateIn(s) {
    return function (p) {
      return (s.pics[p.id] || {}).state || "found";
    };
  }
  async function pictures(s) {
    var mine = ++drawing,
      box = $("c-pics"),
      card = $("c-pic");
    if (!s.picOrder.length && !s.picSkipped) {
      if (box.firstChild) box.replaceChildren();
      card.hidden = true;
      return;
    }
    var all = await SB.pictures.list(s.documentId).catch(function () {
      return [];
    });
    if (mine !== drawing || current !== s || !$("c-pics")) return;
    box = $("c-pics");
    card = $("c-pic");
    var list = all.filter(function (p) {
        return s.pics[p.id];
      }),
      of = stateIn(s),
      n = SB.pictures.numbers(list, of, s.picSkipped);
    if (!box.firstChild) box.innerHTML = SB.pictures.tiles(n) + '<div class="pi-strip-box"></div>';
    Object.keys(n).forEach(function (k) {
      var e = box.querySelector('[data-pic-n="' + k + '"]'),
        v = C.num(n[k]);
      if (e.textContent !== v) e.textContent = v;
    });
    /* A result stays long enough to be read before the next picture takes its place. The thumbnails always show the real state. */
    var now = performance.now(),
      want = s.stage === "vision" ? s.picture : null,
      hold = shownPic.id && shownPic.id !== want && now < shownPic.until && (!replay || replay.playing),
      id = hold ? shownPic.id : want,
      p = list.filter(function (x) {
        return x.id === id;
      })[0],
      state = p ? of(p) : "";
    if (state === "done" && !(shownPic.id === id && shownPic.done))
      shownPic = { id: id, until: now + 3500, done: true };
    else if (shownPic.id !== id) shownPic = { id: id, until: 0, done: false };
    if (hold || state === "done") {
      clearTimeout(shownPic.timer);
      shownPic.timer = setTimeout(soon, Math.max(50, shownPic.until - now + 30));
    }
    SB.pictures.card(card, p, state, p ? s.pics[id].note : "");
    if ($("c-paper").classList.contains("is-low") !== !!p) {
      $("c-paper").classList.toggle("is-low", !!p);
      page.center();
    }
    SB.pictures.strip(box.querySelector(".pi-strip-box"), list, of, id);
  }
  async function askPictures() {
    if (replay || !current || current.kind !== "document" || !$("c-ask")) return;
    var id = current.documentId,
      d = await db.get("documents", id),
      list = d ? await SB.pictures.list(id) : [];
    if (d && $("c-ask") && current && current.documentId === id) await SB.pictures.ask($("c-ask"), d, list);
  }
  function tickTime() {
    if (current && $("n-time")) {
      var t = C.time(
        C.elapsed(current, replay || current.status !== "running" ? current.lastAt : Date.now())
      );
      if ($("n-time").textContent !== t) $("n-time").textContent = t;
    }
  }
  function soon() {
    if (!queued) {
      queued = true;
      if (document.hidden) queued = false;
      else requestAnimationFrame(paint);
    }
  }
  function other() {
    var o = $("c-other");
    if (!o) return;
    var list = running().filter(function (s) {
        return s !== current && !s.quiet && !s.loading;
      }),
      sig = list
        .map(function (s) {
          return s.runId;
        })
        .join();
    if (o.getAttribute("data-sig") === sig) return;
    o.setAttribute("data-sig", sig);
    o.replaceChildren();
    list.slice(0, 2).forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-quiet";
      b.textContent = "Also running: " + (s.kind === "generate" ? s.title : s.name) + ". Watch it";
      b.addEventListener("click", function () {
        stopReplay();
        watch(s);
      });
      o.appendChild(b);
    });
  }
  function frameUp() {
    if (!$("c-tabs"))
      box.innerHTML =
        '<div class="tabs" id="c-tabs" role="group" aria-label="View" hidden><button type="button" data-view="live">Live view</button><button type="button" data-view="report">Report</button></div><div id="c-view"></div>';
    return $("c-view");
  }
  function drawLive() {
    var s = current;
    page.reset();
    drawn = { log: 0, state: null };
    if (!s) {
      box.innerHTML = "";
      $("c-name").textContent = "";
      ui.state(box, {
        kind: "empty",
        icon: "scan-text",
        title: "Nothing has been crawled yet",
        text: "Upload a document and watch Study Buddy read it here, page by page.",
        actions: [{ label: "Open Library", href: SB.url("library") }]
      });
      return;
    }
    frameUp().innerHTML = liveMarkup(s);
    setFollow(true);
    $("c-follow").addEventListener("click", function () {
      setFollow(!follow);
    });
    $("c-log").addEventListener(
      "wheel",
      function (e) {
        if (e.deltaY < 0 && follow) setFollow(false);
      },
      { passive: true }
    );
    /* One line of the log can be reached with Tab; the arrow keys move from line to line. */
    $("c-log").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b) openLine(b);
    });
    $("c-log").addEventListener("keydown", function (e) {
      var step = { ArrowDown: 1, ArrowUp: -1 }[e.key],
        all = Array.from($("c-log").querySelectorAll("button")),
        at = all.indexOf(document.activeElement);
      if (!step || !all.length) return;
      e.preventDefault();
      setFollow(false);
      all[at < 0 ? all.length - 1 : Math.max(0, Math.min(all.length - 1, at + step))].focus();
    });
    SB.codeView.mount($("c-code"), {
      page: stepPage,
      take: function () {
        if (replay) play(false);
      }
    });
    setSide();
    shownPic = { id: null, until: 0, timer: 0 };
    if (replay) drawReplay();
    paint();
    askPictures().catch(function (e) {
      console.error(e);
    });
  }
  function watch(s) {
    current = s;
    mem.documentId = s.documentId;
    mem.runId = s.runId;
    mem.view = "live";
    remember();
    if (mem.open) drawLive();
  }
  box.addEventListener("click", function (e) {
    var w = e.target.closest("[data-side]");
    if (w) setSide(w.getAttribute("data-side"));
    var v = e.target.closest("[data-view]");
    if (v) {
      mem.view = v.getAttribute("data-view");
      remember();
      if (mem.view === "live") drawLive();
      else drawReport();
    }
    var r = e.target.closest("[data-replay]");
    if (r) panel.replay(r.getAttribute("data-replay"));
  });

  /* ================= Events in ================= */
  async function begin(e) {
    /* A run this page has not seen from the start: catch up from the saved events. */
    var hold = [],
      stop = ev.on(function (x) {
        if (x.runId === e.runId) hold.push(x);
      }),
      s;
    if (e.documentId) {
      var l = await C.load(e.documentId, e.runId);
      s = l && l.state;
    } else {
      s = C.fresh(null, e.runId);
    }
    stop();
    if (!s) {
      lives.delete(e.runId);
      return;
    }
    if (e.stage === "generate" || e.stage === "use") s.kind = "generate";
    C.apply(s, e);
    hold.forEach(function (x) {
      C.apply(s, x);
    });
    s.quiet = !!(e.sample && e.sample.quiet) || !!(lives.get(e.runId) || {}).quiet;
    s.calm = !!(e.sample && e.sample.calm);
    lives.set(e.runId, s);
    sync();
    await react(s, true);
    if (s.status !== "running") finished(s);
  }
  async function react(s, isNew) {
    if (s.quiet) return;
    var auto = true;
    try {
      auto = (await SB.ai.getSettings()).autoPanel !== false;
    } catch (e) {
      /* default */
    }
    if (isNew && !replay && (!current || current.status !== "running" || current === s)) watch(s);
    if (isNew && !mem.open && auto && !s.calm && !mem.dismissed && !document.hidden) {
      show(true);
      drawLive();
    }
  }
  ev.on(function (e) {
    var s = lives.get(e.runId);
    if (!s) {
      lives.set(e.runId, { loading: true, status: "running", quiet: !!(e.sample && e.sample.quiet) });
      begin(e).catch(function (x) {
        lives.delete(e.runId);
        console.error("The crawl could not be shown:", x);
      });
      return;
    }
    if (s.loading) return;
    var before = s.status;
    C.apply(s, e);
    /* A finished crawl that starts again, for example after Continue. */
    if (before !== "running" && s.status === "running") {
      sync();
      react(s, true);
    }
    if (s === current) soon();
    if (before === "running" && s.status !== "running") finished(s);
  });
  async function finished(s) {
    sync();
    var left = running().length;
    if (!left) {
      var docs = await db.getAll("documents").catch(function () {
        return [];
      });
      if (
        !docs.some(function (d) {
          return d.status === "queued";
        })
      ) {
        mem.dismissed = false;
        remember();
        left = 0;
      } else left = 1;
    }
    if (s === current && !replay) {
      paint();
      if (s.kind === "document" && !left && mem.open) {
        await ev.flush();
        setTimeout(function () {
          if (
            current === s &&
            s.status !== "running" &&
            !replay &&
            mem.view === "live" &&
            side() !== "code" &&
            !SB.codeView.busy()
          ) {
            mem.view = "report";
            remember();
            drawReport();
          }
        }, 1200);
      }
    }
    if (s.kind === "generate" && lives.size > 20) lives.delete(s.runId);
  }
  clock = setInterval(function () {
    if (mem.open && current && current.status === "running" && !replay && !document.hidden) tickTime();
  }, 200);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) paint();
  });
  ev.onDocument(async function (id) {
    if (!current || current.documentId !== id) return;
    var d = await db.get("documents", id);
    if (!d) {
      stopReplay();
      lives.forEach(function (s, k) {
        if (s.documentId === id) lives.delete(k);
      });
      current = null;
      mem.documentId = mem.runId = null;
      mem.view = "live";
      remember();
      sync();
      if (mem.open) drawLive();
      return;
    }
    var left = [d.unread, d.choice, d.stopped && d.stopped.code, d.wantPictures].join(),
      moved = current.left !== undefined && current.left !== left;
    current.left = left;
    if (mem.open && mem.view === "live")
      askPictures().catch(function (e) {
        console.error(e);
      });
    else if (mem.open && moved && !/^(queued|processing)$/.test(d.status)) drawReport();
    if (d.name !== current.name) {
      current.name = d.name;
      if (mem.open) $("c-name").textContent = d.name;
    }
  });

  /* ================= Report ================= */
  var reportFor = 0;
  function summaryBox(target, r) {
    /* target shows one of: saved text, working, no key, error */
    var d = r.doc,
      holder = target.querySelector(".r-summary"),
      names = SB.config.ai;
    function done(x) {
      holder.innerHTML = '<p class="r-text"></p><p class="hint"></p>';
      ui.setAiText(holder.firstChild, x.text, x.language);
      holder.lastChild.textContent =
        "Written by " +
        names[x.provider].label +
        " from " +
        (x.used.length === x.chunks
          ? "all " + C.count(x.chunks, "chunk")
          : "parts of " + x.used.length + " of " + C.num(x.chunks) + " chunks, spread over the document") +
        ". AI can make mistakes." +
        (x.truncated ? " The text reached its length limit." : "");
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-quiet";
      b.textContent = "Write it again";
      b.addEventListener("click", function () {
        ask(true);
      });
      holder.appendChild(b);
    }
    async function ask(force) {
      holder.innerHTML =
        '<div class="r-wait"><div class="spinner"></div><p role="status">Choosing chunks to read</p></div>';
      var n = 0;
      var stop = ev.on(
        function (e) {
          var p = holder.querySelector(".r-wait p");
          if (!p) return;
          if (e.stage === "use" && e.type === "progress")
            p.textContent =
              "Reading chunk " +
              (e.place.chunk + 1) +
              ", " +
              e.place.label +
              " (" +
              ++n +
              " of " +
              e.counts.total +
              ")";
          if (e.stage === "generate" && e.type === "note")
            p.textContent = e.message + (n ? ", using " + C.count(n, "chunk") : "");
        },
        { documentId: d.id }
      );
      try {
        done(await C.summarise(d.id, force));
      } catch (e) {
        ui.callout(
          holder,
          e.code === "no-key" ? "info" : "error",
          e.code === "no-key"
            ? "No AI summary yet"
            : e.code === "cancelled"
              ? "Cancelled"
              : "The summary could not be written",
          e.message,
          e.detail
        );
        var row = document.createElement("p");
        row.className = "btn-row";
        row.innerHTML =
          e.code === "no-key"
            ? '<a class="btn btn-quiet" href="' + SB.url("settings") + '">Open Settings</a>'
            : '<button type="button" class="btn btn-quiet">Try again</button>';
        if (e.code !== "no-key")
          row.firstChild.addEventListener("click", function () {
            ask(false);
          });
        holder.appendChild(row);
      } finally {
        stop();
      }
    }
    if (r.summary) done(r.summary);
    else if (d.status !== "ready")
      holder.innerHTML = "<p>" + esc(d.error ? d.error.message : "The crawl has not finished yet.") + "</p>";
    else ask(false);
  }
  /* Used by the panel and by the Crawling page. Resolves to false if there is nothing to show. */
  panel.renderReport = async function (target, documentId, level) {
    var r = await C.report(documentId);
    if (!r) return false;
    var d = r.doc,
      h = "h" + (level || 3),
      topics = r.headings.map(function (x) {
        return x.text;
      }),
      inDoc = function (p) {
        return SB.pictures.stateOf(p, d);
      };
    target.innerHTML =
      '<div class="report"><div class="r-ask"></div>' +
      "<section><" +
      h +
      ">What was crawled</" +
      h +
      '><div class="r-summary"></div>' +
      (topics.length
        ? "<details><summary>" +
          C.count(topics.length, "heading") +
          ' found in the document</summary><ul class="r-topics">' +
          topics
            .slice(0, 200)
            .map(function (t) {
              return '<li dir="auto">' + esc(t) + "</li>";
            })
            .join("") +
          "</ul></details>"
        : "") +
      "</section>" +
      (r.pictures.length
        ? "<section><" +
          h +
          ">Pictures</" +
          h +
          ">" +
          SB.pictures.tiles(SB.pictures.numbers(r.pictures, inDoc, C.picturesSkipped(d.pictures).total)) +
          '<div class="r-pics"></div></section>'
        : "") +
      "<section><" +
      h +
      ">How it was crawled</" +
      h +
      '><ol class="r-steps">' +
      r.steps
        .map(function (s) {
          return "<li><strong>" + esc(s[0]) + "</strong><p>" + esc(s[1]) + "</p></li>";
        })
        .join("") +
      "</ol><p>" +
      (r.ms ? "In total, the crawl worked for " + C.time(r.ms) + "." : "") +
      (r.stops ? " It was continued " + C.count(r.stops, "time") + " after stopping." : "") +
      "</p></section>" +
      "<section><" +
      h +
      ">What was skipped</" +
      h +
      ">" +
      (r.skipped.length
        ? '<ul class="r-skips">' +
          r.skipped
            .map(function (s) {
              return "<li><strong>" + esc(s[0]) + "</strong><p>" + esc(s[1]) + "</p></li>";
            })
            .join("") +
          "</ul>"
        : "<p>Nothing was skipped.</p>") +
      "</section>" +
      '<div class="btn-row"><button type="button" class="btn" data-replay="' +
      esc(d.id) +
      '">' +
      SB.icon("rotate-ccw", 18) +
      "Replay the crawl</button>" +
      (level
        ? ""
        : '<a class="btn btn-quiet" href="' +
          SB.url("crawling") +
          "#crawl=" +
          encodeURIComponent(d.id) +
          '">Open on the Crawling page</a>') +
      '<a class="btn btn-quiet" href="' +
      SB.url("library") +
      "#doc=" +
      encodeURIComponent(d.id) +
      '">Read the document</a></div></div>';
    if (r.pictures.length) {
      SB.pictures.strip(target.querySelector(".r-pics"), r.pictures, inDoc, null);
      await SB.pictures.ask(target.querySelector(".r-ask"), d, r.pictures);
    }
    summaryBox(target, r);
    return r;
  };
  async function drawReport() {
    var mine = ++reportFor,
      view = frameUp(),
      id = mem.documentId,
      d = await db.get("documents", id);
    if (mine !== reportFor) return;
    if (!d) {
      current = null;
      mem.view = "live";
      drawLive();
      return;
    }
    $("c-name").textContent = d.name;
    if (current) tabs(current);
    else $("c-tabs").hidden = false;
    page.reset();
    ui.state(view, { kind: "loading", title: "Preparing the report" });
    try {
      await ev.flush();
      var next = document.createElement("div"),
        ok = await panel.renderReport(next, id);
      if (mine === reportFor && ok) {
        view.replaceChildren(next);
        box.scrollTop = 0;
      }
    } catch (e) {
      console.error(e);
      ui.state(view, {
        kind: "error",
        title: "The report could not be loaded",
        text: e.message,
        actions: [{ label: "Try again", onClick: drawReport }]
      });
    }
  }

  /* ================= Replay: saved events, slowed down so people can follow ================= */
  function stopReplay() {
    if (replay) {
      clearInterval(replay.timer);
      replay = null;
    }
  }
  function seek(ms) {
    var r = replay,
      back = ms < r.at;
    r.at = Math.min(ms, r.length);
    if (back) {
      r.i = 0;
      current = C.fresh(r.doc, r.runId);
    }
    while (r.i < r.events.length && r.times[r.i] <= r.at) C.apply(current, r.events[r.i++]);
    var bar = $("r-bar");
    if (bar) {
      bar.value = Math.round((r.at / r.length) * 1000);
      bar.setAttribute("aria-valuetext", "Event " + r.i + " of " + r.events.length);
      $("r-pos").textContent = C.num(r.i) + " of " + C.count(r.events.length, "event");
    }
    var e = r.events[r.i - 1];
    if (e && side() !== "document") SB.codeView.follow(e.code, e.stage);
    soon();
  }
  function play(yes) {
    var r = replay;
    clearInterval(r.timer);
    r.playing = yes;
    if (yes) SB.codeView.events();
    if (yes && r.at >= r.length) seek(0);
    if (yes) {
      var last = performance.now();
      r.timer = setInterval(function () {
        var n = performance.now();
        seek(r.at + Math.min(400, n - last) * r.speed);
        last = n;
        if (r.at >= r.length) play(false);
      }, 60);
    }
    var b = $("r-play");
    if (b)
      b.innerHTML =
        SB.icon(yes ? "pause" : "play", 18) + (yes ? "Pause" : r.at >= r.length ? "Play again" : "Play");
  }
  function drawReplay() {
    var r = replay;
    $("c-replay").innerHTML =
      '<div class="replay"><p><strong>Replay of ' +
      esc(when(r.events[0].at, true)) +
      "</strong> These are the saved events, slowed down so you can follow them. The times shown are the real ones.</p>" +
      '<input type="range" id="r-bar" min="0" max="1000" value="0" aria-label="Position in the replay"><div class="btn-row"><button type="button" class="btn" id="r-play"></button><label class="sr" for="r-speed">Replay speed</label><select class="input" id="r-speed"><option value="0.5">Half speed</option><option value="1" selected>Normal speed</option><option value="2">Double speed</option><option value="5">5 times faster</option></select><button type="button" class="btn btn-quiet" id="r-end">End replay</button></div><p class="hint" id="r-pos"></p></div>';
    $("r-play").addEventListener("click", function () {
      play(!r.playing);
    });
    $("r-bar").addEventListener("input", function () {
      play(false);
      seek((+$("r-bar").value / 1000) * r.length);
    });
    $("r-speed").value = String(r.speed);
    $("r-speed").addEventListener("change", function () {
      r.speed = +$("r-speed").value;
    });
    $("r-end").addEventListener("click", function () {
      var id = r.doc.id,
        run = r.runId,
        gen = run !== r.doc.runId;
      stopReplay();
      panel.open({ documentId: id, runId: run, view: gen ? "live" : "report" });
    });
    seek(r.at);
    play(r.playing);
  }
  panel.replay = async function (documentId, runId) {
    var l = await C.load(documentId, runId);
    if (!l || !l.events.length) {
      ui.toast("No events were saved for this crawl.", "warn");
      return;
    }
    stopReplay();
    var t = 0,
      times = l.events.map(function (e, i) {
        t += i ? Math.min(1200, Math.max(220, e.at - l.events[i - 1].at)) : 0;
        return t;
      }),
      k = Math.min(1, 45000 / (t || 1));
    replay = {
      doc: l.doc,
      runId: l.state.runId,
      events: l.events,
      times: times.map(function (x) {
        return x * k;
      }),
      length: Math.max(1, t * k),
      at: 0,
      i: 0,
      speed: 1,
      playing: true,
      timer: 0
    };
    current = C.fresh(l.doc, l.state.runId);
    current.kind = l.state.kind;
    current.unit = l.doc.unit || "page";
    mem.documentId = documentId;
    mem.runId = l.state.runId;
    mem.view = "live";
    show(true);
    drawLive();
    box.scrollTop = 0;
    $("r-play").focus({ preventScroll: true });
  };

  /* ================= Open and close from code ================= */
  panel.open = async function (o) {
    o = o || {};
    stopReplay();
    var s = null,
      live = running().filter(function (x) {
        return !x.quiet && !x.loading;
      })[0];
    if (o.documentId || o.runId) s = lives.get(o.runId) || null;
    else if (live) s = live;
    if (!s || s.loading) {
      var id = o.documentId || mem.documentId,
        docs = id
          ? null
          : (
              await db.getAll("documents").catch(function () {
                return [];
              })
            ).sort(function (a, b) {
              return b.updatedAt - a.updatedAt;
            });
      if (!id && docs.length) id = docs[0].id;
      var l = id ? await C.load(id, o.runId || (o.documentId ? null : mem.runId)) : null;
      if (!l && id && !o.documentId)
        l = await C.load(id).catch(function () {
          return null;
        });
      s = l && l.events.length ? l.state : null;
      /* AI work ends when its page is closed. If another tab is still doing it, its next event says so. */
      if (s && s.kind === "generate" && s.status === "running") {
        s.status = "failed";
        s.message = "This was cut off when its page was closed.";
      }
      if (s) {
        if (lives.has(s.runId) && !lives.get(s.runId).loading) s = lives.get(s.runId);
        else lives.set(s.runId, s);
      }
    }
    current = s;
    if (s) {
      mem.documentId = s.documentId;
      mem.runId = s.runId;
    }
    mem.view =
      s && s.kind === "document" && s.status !== "running" && s.status !== "waiting"
        ? o.view || (mem.open ? mem.view : "report")
        : "live";
    show(true);
    if (mem.view === "report") drawReport();
    else drawLive();
  };
  panel.close = function () {
    stopReplay();
    show(false);
    page.reset();
  };

  sync();
  if (mem.open)
    panel.open({ documentId: mem.documentId, runId: mem.runId, view: mem.view }).catch(function (e) {
      console.error(e);
    });
})((window.StudyBuddy = window.StudyBuddy || {}));
