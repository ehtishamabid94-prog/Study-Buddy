/* Study Buddy crawl logic: turns the engine's real events into a state, log lines and a report.
   "Crawl" always means going through an uploaded document, never the internet.

   The live panel, the replay and the report all use apply(), so they always agree.
     state = crawl.fresh(doc, runId);  crawl.apply(state, event);
   No display code here; see panel.js. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var C = (SB.crawl = {}),
    db = SB.db,
    ev = SB.events;

  /* Always a number, also when a changed backup holds text in its place. */
  C.num = function (n) {
    return (Number(n) || 0).toLocaleString("en");
  };
  C.count = function (n, one, many) {
    return C.num(n) + " " + (n === 1 ? one : many || one + "s");
  };
  C.bytes = function (n) {
    return n < 1024
      ? n + " bytes"
      : n < 1048576
        ? Math.round(n / 1024) + " KB"
        : (n / 1048576).toFixed(1) + " MB";
  };
  C.time = function (ms) {
    return ms < 1000
      ? Math.round(ms) + " ms"
      : ms < 60000
        ? (ms / 1000).toFixed(1) + " s"
        : Math.floor(ms / 60000) + " min " + Math.floor((ms % 60000) / 1000) + " s";
  };
  C.unit = function (u) {
    return u || "page";
  };
  function name(p) {
    return (
      p.label ||
      C.unit(p.unit).replace(/^./, function (c) {
        return c.toUpperCase();
      }) +
        " " +
        p.n
    );
  }
  /* [1,2,3,7] becomes "1 to 3 and 7" */
  C.ranges = function (list) {
    var out = [],
      a = list.slice().sort(function (x, y) {
        return x - y;
      });
    for (var i = 0; i < a.length; i++) {
      var s = a[i];
      while (a[i + 1] === a[i] + 1) i++;
      if (a[i] === s + 1) out.push("" + s, "" + a[i]);
      else out.push(s === a[i] ? "" + s : s + " to " + a[i]);
    }
    return out.length > 1 ? out.slice(0, -1).join(", ") + " and " + out[out.length - 1] : out.join("");
  };

  /* ================= State ================= */
  C.fresh = function (doc, runId) {
    var generate = !doc || doc.runId !== runId;
    return {
      runId: runId,
      documentId: doc ? doc.id : null,
      name: doc ? doc.name : "",
      unit: (doc && doc.unit) || "page",
      kind: generate ? "generate" : "document",
      title: "",
      feature: "",
      status: "waiting",
      stage: "",
      stages: {},
      pages: 0,
      total: 0,
      words: 0,
      chunks: 0,
      embeddings: 0,
      skipped: 0,
      errors: 0,
      used: [],
      pics: {},
      picOrder: [],
      picture: null,
      picSkipped: 0,
      picStop: "",
      focus: null,
      startedAt: 0,
      lastAt: 0,
      seen: "",
      log: [],
      message: ""
    };
  };
  function line(s, e, text, tone) {
    s.log.push({ at: e.at, text: text, tone: tone || "", code: e.code || null, stage: e.stage });
  }

  /* Why pictures were left out, in words. c: the counts of an event, or document.pictures. */
  C.picturesSkipped = function (c) {
    var list = [
      ["small", "small icon or line", "small icons or lines", "They are too small to hold study content."],
      [
        "repeated",
        "repeat",
        "repeats",
        "The same picture, for example a logo, was already found. It is read only once."
      ],
      ["plain", "plain background", "plain backgrounds", "They have one colour and show nothing."],
      [
        "design",
        "repeated page design",
        "repeated page designs",
        "The same lines and shapes stand on an earlier page."
      ],
      [
        "linked",
        "linked picture",
        "linked pictures",
        "They are not saved inside the file, only linked to it."
      ]
    ]
      .filter(function (y) {
        return c && c[y[0]];
      })
      .map(function (y) {
        return [C.count(c[y[0]], y[1], y[2]), y[3], c[y[0]]];
      });
    return {
      list: list,
      total: list.reduce(function (n, y) {
        return n + y[2];
      }, 0)
    };
  };

  /* Applies one event. Events must arrive in order; repeated ones are ignored. Returns true if used. */
  C.apply = function (s, e) {
    if (e.runId !== s.runId || (s.seen && e.id <= s.seen)) return false;
    s.seen = e.id;
    s.lastAt = e.at;
    if (!s.startedAt) s.startedAt = e.at;
    var c = e.counts || {},
      p = e.place || (c.page ? { unit: s.unit, n: c.page } : null),
      x = e.sample,
      whole = e.stage === "document" || e.stage === "generate";
    if (p) {
      s.unit = p.unit === "section" || p.unit ? p.unit : s.unit;
    }
    var st = (s.stages[e.stage] = s.stages[e.stage] || {
      state: "",
      done: 0,
      total: 0,
      ms: 0,
      at: e.at,
      message: ""
    });
    if (e.type === "start" || e.type === "resume") {
      st.state = "active";
      st.at = e.at;
      st.prior = c.spent || (e.type === "resume" ? st.ms : 0) || 0;
      st.done = c.done || (e.type === "resume" ? st.done : 0);
      st.total = c.total || st.total;
      st.message = "";
    }
    if (e.type === "progress") {
      st.done = c.done || st.done;
      st.total = c.total || st.total;
    }
    if (e.type === "note" && e.message) st.message = e.message;
    if (/^(end|skip|error)$/.test(e.type)) {
      st.state = { end: "done", skip: "skipped", error: "failed" }[e.type];
      if (e.ms !== null) st.ms = e.ms;
      st.message = e.message || "";
    }
    if (!whole && e.type !== "skip") s.stage = e.stage;
    if (!whole || (e.stage === "generate" && /note|progress/.test(e.type))) s.status = "running";

    var focus = function (mode, extra) {
      if (p)
        s.focus = Object.assign(
          {
            mode: mode,
            stage: e.stage,
            n: p.n,
            unit: p.unit,
            label: name(p),
            chunkId: p.chunkId || null,
            chunk: p.chunk === undefined ? null : p.chunk,
            picture: p.picture || null,
            text: "",
            removed: []
          },
          extra
        );
    };
    /* One picture and what is happening to it: found, waiting, sending, reading, done, failed, notread, skipped, lost */
    var pic = function (state, note) {
      if (!p || !p.picture) return;
      if (!s.pics[p.picture]) {
        s.pics[p.picture] = { no: c.picture, n: p.n };
        s.picOrder.push(p.picture);
      }
      Object.assign(s.pics[p.picture], { state: state, note: note || "" });
    };
    var which =
      p && p.picture && !(x && x.whole) ? "picture " + c.picture + " on " + name(p) : p ? name(p) : "";
    switch (e.stage + " " + e.type) {
      case "document start":
        s.status = "running";
        break;
      case "document resume":
        s.status = "running";
        line(s, e, "Continuing where the crawl stopped", "warn");
        break;
      case "document end":
        s.status = e.message === "Waiting" ? "attention" : "done";
        s.stage = "";
        line(
          s,
          e,
          s.status === "done" ? "Crawl finished" : "The crawl needs your attention",
          s.status === "done" ? "good" : "warn"
        );
        break;
      case "document error":
        s.status = "failed";
        s.message = e.message;
        s.stage = "";
        line(s, e, "The crawl failed. " + e.message, "bad");
        break;

      case "read start":
        line(s, e, "Opening " + (s.name || "the file") + ", " + C.bytes(c.bytes));
        break;
      case "read end":
        line(s, e, "Opened in " + C.time(e.ms), "good");
        break;

      case "extract start":
        line(s, e, "Reading the file");
        break;
      case "extract progress":
        s.pages = c.done;
        s.total = c.total;
        s.words += c.words || 0;
        focus("read");
        if (c.damaged) {
          s.skipped++;
          s.errors++;
          line(s, e, name(p) + " is damaged and was skipped", "bad");
        } else if (c.needsReading)
          line(s, e, name(p) + " looks like a picture. It is kept for picture reading", "warn");
        else if (c.blank) {
          s.skipped++;
          line(s, e, name(p) + " has no text", "warn");
        } else line(s, e, "Read " + name(p) + (c.words ? ": " + C.count(c.words, "word") : ""));
        break;
      case "extract end":
        s.pages = s.total = c.total;
        line(s, e, "Finished reading " + C.count(c.total, C.unit(s.unit)) + " in " + C.time(e.ms), "good");
        break;

      case "pictures start":
        s.picOrder = [];
        s.pics = {};
        s.picSkipped = 0;
        s.picture = null;
        line(s, e, "Looking for pictures");
        break;
      case "pictures note":
        pic(
          x && x.state === "done"
            ? "done"
            : x && x.state === "lost"
              ? "lost"
              : x && x.state === "skipped"
                ? "skipped"
                : "found",
          e.message
        );
        s.picture = p && p.picture;
        focus("find");
        line(s, e, "Found " + which + (e.message ? ". " + e.message : ""), e.message ? "warn" : "");
        break;
      case "pictures progress":
        focus("find");
        var left = C.picturesSkipped(c);
        s.picSkipped += left.total;
        if (left.total)
          line(
            s,
            e,
            name(p) +
              ": skipped " +
              left.list
                .map(function (y) {
                  return y[0];
                })
                .join(", "),
            "warn"
          );
        break;
      case "pictures skip":
        break;
      case "pictures end":
        line(s, e, c.total ? "Found " + C.count(c.total, "picture") : "No pictures found", "good");
        break;

      case "vision note":
        if (x && x.kind === "state") {
          pic(x.state, e.message);
          if (x.state === "skipped") {
            line(s, e, "You skipped picture " + c.picture);
            break;
          }
          if (x.state === "waiting" && !e.message) break;
          s.picture = p.picture;
          focus("picture");
          line(
            s,
            e,
            x.state === "sending"
              ? "Sending " + which + " to Gemini"
              : x.state === "reading"
                ? "Gemini is reading " +
                  (x.whole
                    ? which.replace(/^./, function (z) {
                        return z.toLowerCase();
                      }) + " as a picture"
                    : which)
                : e.message,
            x.state === "waiting" ? "warn" : ""
          );
          break;
        }
        focus("picture");
        line(s, e, e.message, x && x.kind !== "work" ? "warn" : "");
        break;
      case "vision progress":
        focus("picture");
        s.words += c.words || 0;
        pic(c.failed ? "failed" : "done", e.message);
        if (p && p.picture) s.picture = p.picture;
        if (c.failed) {
          s.errors++;
          line(s, e, which + " could not be read. " + e.message, "bad");
        } else if (p && p.picture && !(x && x.whole))
          line(
            s,
            e,
            "Finished " +
              which +
              ": " +
              C.count(c.words, "word") +
              (c.unclear ? ", " + C.count(c.unclear, "unclear part") : "")
          );
        else
          line(
            s,
            e,
            name(p) + " was read as a picture: " + (c.words === undefined ? "done" : C.count(c.words, "word"))
          );
        break;
      case "vision end":
        s.unread = c.unread || 0;
        s.picStop = c.unread ? e.message : "";
        s.picOrder.forEach(function (id) {
          var y = s.pics[id];
          if (/^(found|waiting|sending|reading)$/.test(y.state)) {
            y.state = "notread";
            y.note = e.message;
          }
        });
        if (s.pics[s.picture] && s.pics[s.picture].state === "notread") s.picture = null;
        line(
          s,
          e,
          C.count(c.read, "picture") +
            " read" +
            (c.unread ? ", " + c.unread + " not read. " + e.message : ""),
          c.unread ? "warn" : "good"
        );
        break;

      case "clean start":
        line(s, e, "Cleaning the text");
        break;
      case "clean progress":
        focus("clean", { removed: (x && x.removed) || [] });
        if (c.removedLines) line(s, e, name(p) + ": removed " + C.count(c.removedLines, "repeated line"));
        break;
      case "clean end":
        s.words = c.words;
        line(
          s,
          e,
          "Cleaned: " +
            C.count(c.removedLines, "header or footer line") +
            " removed, " +
            C.count(c.joinedLines, "broken line") +
            " joined",
          "good"
        );
        break;

      case "headings start":
        line(s, e, "Looking for headings");
        break;
      case "headings progress":
        focus("heading", { text: String(x) });
        line(s, e, "Heading on " + name(p) + ": " + x);
        break;
      case "headings end":
        line(
          s,
          e,
          c.total
            ? "Found " + C.count(c.total, "heading")
            : "No headings found, so paragraphs are used instead",
          "good"
        );
        break;

      case "chunk start":
        s.chunks = 0;
        line(s, e, "Splitting the text into chunks");
        break;
      case "chunk progress":
        s.chunks = c.done;
        focus("chunk", { text: String(x || "") });
        line(s, e, "Chunk " + c.done + " made from " + name(p) + ", about " + C.count(c.tokens, "token"));
        break;
      case "chunk end":
        s.chunks = c.total;
        line(s, e, "Made " + C.count(c.total, "chunk"), "good");
        break;

      case "index end":
        line(s, e, "Keyword index built with " + C.count(c.terms, "different word"), "good");
        break;

      case "embed start":
        line(s, e, "Creating embeddings");
        break;
      case "embed resume":
        s.embeddings = c.done || s.embeddings;
        break;
      case "embed note":
        focus("embed");
        line(s, e, e.message, x && x.kind !== "work" ? "warn" : "");
        break;
      case "embed progress":
        s.embeddings = c.done;
        focus("embed");
        line(s, e, C.num(c.done) + " of " + C.count(c.total, "embedding") + " saved");
        break;
      case "embed skip":
        line(s, e, e.message, "warn");
        break;
      case "embed end":
        s.embeddings = c.done;
        line(
          s,
          e,
          c.done === c.total
            ? "All " + C.count(c.total, "embedding") + " are ready"
            : C.num(c.done) + " of " + C.count(c.total, "embedding") + " ready. " + e.message,
          c.done === c.total ? "good" : "warn"
        );
        break;

      case "save start":
        line(s, e, "Saving, and checking what was saved");
        break;
      case "save end":
        line(
          s,
          e,
          "Saved in this browser: " +
            C.count(c.pages, C.unit(s.unit)) +
            ", " +
            C.count(c.chunks, "chunk") +
            ", " +
            C.count(c.embeddings, "embedding"),
          "good"
        );
        break;

      case "generate start":
        s.kind = "generate";
        s.status = "running";
        s.feature = (x && x.feature) || "";
        s.title = (x && x.title) || "AI request";
        line(s, e, s.title);
        break;
      case "use start":
        line(s, e, "Reading " + C.count(c.total, "chunk") + (e.message ? " " + e.message : ""));
        break;
      case "use progress":
        if (
          !s.used.some(function (u) {
            return u.chunkId === p.chunkId;
          })
        )
          s.used.push({ chunk: p.chunk, label: name(p), n: p.n, unit: p.unit, chunkId: p.chunkId });
        focus("use", { text: String(x || "") });
        line(s, e, "Using chunk " + (p.chunk + 1) + ", " + name(p));
        break;
      case "use end":
        s.stage = "generate";
        break;
      case "generate note":
        s.stage = "generate";
        s.message = e.message;
        line(s, e, e.message, x && /wait|fallback/.test(x.kind) ? "warn" : "");
        break;
      case "generate progress":
        s.stage = "generate";
        line(s, e, e.message || C.num(c.done) + " of " + C.num(c.total) + " done");
        break;
      case "generate end":
        s.status = "done";
        s.stage = "";
        s.message = e.message;
        line(s, e, e.message || "Finished", "good");
        break;
      case "generate error":
        s.status = "failed";
        s.stage = "";
        s.message = e.message;
        s.errors++;
        line(s, e, e.message, "bad");
        break;
      default:
        var step = ev.ASK_STAGES.filter(function (g) {
          return g.id === e.stage;
        })[0];
        if (step && (e.type === "end" || e.type === "skip"))
          line(s, e, step.label + ": " + (e.message || "done"), e.type === "end" ? "good" : "");
        if (e.type === "error") {
          s.errors++;
          line(s, e, e.message, "bad");
        }
    }
    return true;
  };

  /* Working time: finished stages, plus the one running now. */
  C.elapsed = function (s, now) {
    if (s.kind === "generate") {
      var g = s.stages.generate;
      return !g ? 0 : g.state === "active" ? now - g.at : g.ms;
    }
    return Object.keys(s.stages).reduce(function (sum, k) {
      var st = s.stages[k];
      return k === "document"
        ? sum
        : sum + (st.state === "active" ? (st.prior || 0) + Math.max(0, now - st.at) : st.ms);
    }, 0);
  };
  C.load = async function (documentId, runId) {
    var doc = await db.get("documents", documentId);
    if (!doc) return null;
    var events = await ev.list(documentId, runId || doc.runId),
      s = C.fresh(doc, runId || doc.runId);
    events.forEach(function (e) {
      C.apply(s, e);
    });
    return { doc: doc, events: events, state: s };
  };

  /* ================= Report: everything here is counted from saved events and pages ================= */
  C.report = async function (documentId) {
    var l = await C.load(documentId);
    if (!l) return null;
    var d = l.doc,
      s = l.state,
      rows = (await db.getAllBy("pages", "documentId", d.id)).sort(function (a, b) {
        return a.n - b.n;
      });
    var end = function (stage) {
      return l.events
        .filter(function (e) {
          return e.stage === stage && e.type === "end";
        })
        .pop();
    };
    var unit = d.unit === "image" ? "picture" : C.unit(d.unit),
      units = function (n) {
        return C.count(n, unit);
      },
      steps = [],
      skipped = [];
    var where = function (list) {
      return unit === "picture"
        ? "The picture"
        : (list.length === 1
            ? unit.replace(/^./, function (c) {
                return c.toUpperCase();
              }) + " "
            : unit.replace(/^./, function (c) {
                return c.toUpperCase();
              }) + "s ") +
            C.ranges(
              list.map(function (r) {
                return r.n;
              })
            );
    };
    var kinds = {
      pdf: "PDF",
      docx: "Word file",
      pptx: "PowerPoint file",
      sheet: "spreadsheet",
      csv: "CSV table",
      image: "picture",
      markdown: "Markdown file",
      html: "HTML file",
      text: "text file"
    };
    var a = end("read"),
      b = end("extract"),
      v = end("vision"),
      c = end("clean"),
      h = end("headings"),
      k = end("chunk"),
      i = end("index"),
      m = end("embed"),
      z = end("save");
    var pics = await SB.pictures.list(d.id),
      sum = d.pictures,
      pictures = rows.filter(function (r) {
        return r.vision;
      }),
      read = pictures.filter(function (r) {
        return r.vision.done;
      }),
      unread = pictures.filter(function (r) {
        return !r.vision.done;
      });

    steps.push([
      "Opened the file",
      "A " +
        (kinds[d.kind] || "file") +
        " of " +
        C.bytes(d.size) +
        (a ? ", opened in " + C.time(a.ms) : "") +
        "."
    ]);
    if (b)
      steps.push([
        "Read " + units(b.counts.total),
        "This took " + C.time(b.ms) + (d.words ? ". The document has " + C.count(d.words, "word") : "") + "."
      ]);
    if (b)
      steps.push([
        pictures.length ? "Used OCR on " + units(read.length) : "No OCR was needed",
        pictures.length
          ? C.count(pictures.length, unit) +
            " had little or no real text, so " +
            (pictures.length === 1 ? "it was" : "they were") +
            " treated as pictures. Gemini read " +
            (read.length === pictures.length
              ? read.length === 1
                ? "it"
                : "all of them"
              : read.length + " of them") +
            (v && read.length ? " in " + C.time(v.ms) : "") +
            "."
          : "Every " +
            unit +
            " with content had real text, so no whole " +
            unit +
            " had to be read as a picture."
      ]);
    if (sum) {
      var readOnes = pics.filter(function (p) {
          return p.status === "done" && !p.whole;
        }),
        inside = pics.filter(function (p) {
          return !p.whole;
        });
      steps.push([
        inside.length
          ? "Found " +
            C.count(inside.length, "picture") +
            " inside the " +
            C.unit(d.unit === "image" ? "page" : d.unit) +
            "s"
          : "Looked for pictures",
        inside.length
          ? "Gemini has read " +
            (readOnes.length === inside.length
              ? inside.length === 1
                ? "it"
                : "all of them"
              : readOnes.length + " of them") +
            '. What it saw is in chunks marked "From a picture".'
          : unit === "picture"
            ? "The file itself is the picture."
            : "There were none" + (pictures.length ? " besides the scanned pages." : ".")
      ]);
    }
    if (c)
      steps.push([
        "Cleaned the text",
        "Removed " +
          C.count(c.counts.removedLines, "repeated header or footer line") +
          " and joined " +
          C.count(c.counts.joinedLines, "broken line") +
          "."
      ]);
    if (h)
      steps.push([
        "Found " + C.count(h.counts.total, "heading"),
        h.counts.total
          ? "Headings tell each chunk which topic it belongs to."
          : "Chunks follow the paragraphs instead."
      ]);
    if (k)
      steps.push([
        "Made " + C.count(k.counts.total, "chunk"),
        k.counts.total === 1
          ? "The text fits in one chunk of about " + C.count(k.counts.largest, "token") + "."
          : "The smallest has about " +
            C.num(k.counts.smallest) +
            " tokens and the largest about " +
            C.num(k.counts.largest) +
            "."
      ]);
    if (i)
      steps.push([
        "Built a keyword index",
        "It holds " + C.count(i.counts.terms, "different word") + ", so you can search without AI."
      ]);
    if (k)
      steps.push(
        d.embedded
          ? [
              "Created " + C.count(d.embedded, "embedding"),
              (d.embedded < d.chunks
                ? "That covers " + d.embedded + " of " + d.chunks + " chunks. "
                : "One for every chunk, for search by meaning. ") +
                "Made with " +
                d.embeddingModel +
                "."
            ]
          : [
              "Created no embeddings",
              "Search by meaning is off. " +
                (d.embedStopped ? d.embedStopped.message : "It needs a Gemini key.")
            ]
      );
    if (z)
      steps.push([
        "Saved and checked everything",
        C.count(z.counts.pages, unit) +
          ", " +
          C.count(z.counts.chunks, "chunk") +
          " and " +
          C.count(z.counts.embeddings, "embedding") +
          " are in this browser."
      ]);

    var damaged = rows.filter(function (r) {
        return r.problem;
      }),
      blank = rows.filter(function (r) {
        return !r.problem && !r.vision && !r.words && !(r.text || "").trim();
      });
    if (damaged.length) skipped.push([where(damaged), "Damaged in the file, so they could not be read."]);
    if (blank.length && b) skipped.push([where(blank), "Blank: no text and no picture to read."]);
    var why = new Map();
    if (sum) unread = [];
    unread.forEach(function (r) {
      var t =
        r.vision.problem ||
        (d.stopped
          ? d.stopped.code === "no-key"
            ? "A picture, and there was no Gemini key to read it."
            : "A picture. Reading stopped: " + d.stopped.message
          : "A picture that has not been read yet.");
      if (!why.has(t)) why.set(t, []);
      why.get(t).push(r);
    });
    why.forEach(function (list, t) {
      skipped.push([where(list), t]);
    });
    if (sum) {
      var groups = new Map(),
        add = function (p, t) {
          if (!groups.has(t)) groups.set(t, []);
          groups.get(t).push(p);
        };
      pics.forEach(function (p) {
        if (p.status !== "done") add(p, SB.pictures.reason(p, d));
      });
      groups.forEach(function (list, t) {
        var w = list.every(function (p) {
          return p.whole;
        });
        skipped.push([
          w
            ? where(list)
            : (list.length === 1 ? "Picture " : "Pictures ") +
              C.ranges(
                list.map(function (p) {
                  return p.no;
                })
              ),
          t
        ]);
      });
      C.picturesSkipped(sum).list.forEach(function (y) {
        skipped.push([y[0], y[1]]);
      });
    }
    (d.warnings || [])
      .filter(function (w) {
        return !/damaged/.test(w);
      })
      .forEach(function (w) {
        skipped.push(["Also", w]);
      });
    var stops = l.events.filter(function (e) {
      return e.stage === "document" && e.type === "resume";
    }).length;
    return {
      doc: d,
      state: s,
      events: l.events,
      pictures: pics,
      steps: steps,
      skipped: skipped,
      stops: stops,
      ms: C.elapsed(s, s.lastAt),
      headings: SB.rag.outline(rows),
      startedAt: s.startedAt || d.createdAt,
      summary: await C.savedSummary(d)
    };
  };

  /* ================= "What was crawled": one short AI request ================= */
  function key(id) {
    return id + ":crawl-summary";
  }
  C.savedSummary = async function (d) {
    var r = await db.get("results", key(d.id));
    return r && r.words === d.words && r.chunks === d.chunks ? r : null;
  };
  /* Parts of chunks spread evenly over the whole document, so one request covers all of it. */
  function choose(chunks) {
    var n = Math.min(16, chunks.length),
      each = Math.floor(2600 / n),
      out = [];
    for (var i = 0; i < n; i++) {
      var c = chunks[Math.floor((i * chunks.length) / n)],
        t = c.text.slice(c.overlap || 0);
      out.push({
        chunk: c,
        text: SB.ai.estimateTokens(t) <= each ? t : SB.ai.splitText(t.slice(0, each * 6), each)[0] || ""
      });
    }
    return out;
  }
  C.summarise = async function (documentId, force) {
    /* Two tabs may show the same report; only one of them asks. */
    var work = async function () {
      var d = await db.get("documents", documentId);
      if (!d) throw new Error("This document was deleted.");
      var old = await C.savedSummary(d);
      if (old && !force) return old;
      if (!(await SB.ai.getKey("groq")) && !(await SB.ai.getKey("gemini")))
        throw new SB.ai.AiError("no-key", "The summary is written by AI, so it needs a Groq or Gemini key.");
      var chunks = (await db.getAllBy("chunks", "documentId", d.id)).sort(function (a, b) {
          return a.index - b.index;
        }),
        parts = choose(chunks),
        rows = (await db.getAllBy("pages", "documentId", d.id)).sort(function (a, b) {
          return a.n - b.n;
        });
      var run = ev.run({
        documentId: d.id,
        feature: "crawl-summary",
        title: "Describing what was crawled",
        quiet: true
      });
      var code = run.code.enter("crawl.summarise", d.name);
      try {
        run.use(
          parts.map(function (p) {
            return p.chunk;
          }),
          "spread over the document"
        );
        var heads = "",
          r;
        SB.rag.outline(rows).some(function (h) {
          heads += "- " + h.text + "\n";
          return heads.length > 1600;
        });
        code.at(
          "excerpts chosen",
          SB.code.count(chunks.length, "chunk"),
          SB.code.count(parts.length, "excerpt")
        );
        r = await SB.ai.generateText({
          run: run,
          label: "Describing " + d.name,
          maxTokens: 350,
          prompt:
            "Tell a student what this document covers, in 60 to 100 words of plain prose without a title or list. Name the main topics in order. The document below is a list of headings followed by excerpts from across the file; do not mention that.",
          document:
            (heads ? "Headings:\n" + heads.slice(0, 1700) + "\n" : "") +
            "Excerpts:\n" +
            parts
              .map(function (p) {
                return p.text;
              })
              .join("\n\n")
        });
        var row = {
          id: key(d.id),
          documentId: d.id,
          type: "crawl-summary",
          runId: run.id,
          text: r.text,
          language: r.language,
          provider: r.provider,
          model: r.model,
          truncated: r.truncated,
          createdAt: Date.now(),
          words: d.words,
          chunks: d.chunks,
          used: parts.map(function (p) {
            return p.chunk.index;
          })
        };
        await db.putFor(d.id, "results", [row]);
        code.end("description saved", r.model, SB.code.count(SB.rag.words(r.text), "word"));
        run.end({ message: "Description written by " + SB.config.ai[r.provider].label });
        return row;
      } catch (e) {
        run.fail(e);
        throw e;
      }
    };
    return navigator.locks ? navigator.locks.request("study-buddy-summary-" + documentId, work) : work();
  };

  SB.code.show(thisFile, {
    "crawl.summarise": C.summarise
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
