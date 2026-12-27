/* Study Buddy processor: takes a file from upload to a searchable document.

   Stages: read > extract > pictures > vision > clean > headings > chunk > index > embed > save
   Every stage reports real events through events.js and saves its result, so work that is
   interrupted (tab closed, page changed, connection lost) continues where it stopped. This
   file runs on every app page, so changing page does not stop a document. A browser lock
   makes sure that only one tab processes at a time.

   Document: { id, name, kind, ext, mime, size, hash, createdAt, updatedAt, runId,
     status    queued, processing, ready, waiting (needs a Gemini key or another try), failed
     stage, progress { done, total }, done { stage: true }, spent { stage: ms },
     unit, pages, words, chunks, headings, unread (pictures not read yet), scans (how many of those are whole pages), embedded,
     pictures  { found, lost, small, plain, repeated, linked, charts, design } once the file was searched for pictures
     choice    what the student chose for a file with many pictures: "all", "some" or "skip"
     semantic  on, partial, off      embeddingModel, embeddingSize
     warnings  [text]                error { code, message, detail } } */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var P = (SB.processor = {}),
    db = SB.db,
    ev = SB.events,
    parser = SB.parser,
    rag = SB.rag;
  var current = null,
    running = false,
    again = false,
    passwords = {};
  /* The Home page has no document selector, so it only saves the choice. */
  function setActive(id) {
    return SB.documents
      ? SB.documents.setActive(id)
      : db.setMeta("activeDocument", id).then(function () {
          ev.documentChanged(id);
        });
  }
  P.passwordFor = function (id) {
    return passwords[id] || "";
  };
  function place(r) {
    return { unit: r.unit, n: r.n, label: r.label };
  }
  function gone() {
    var e = new Error("This document was deleted.");
    e.code = "gone";
    return e;
  }
  function breathe() {
    return new Promise(function (ok) {
      var c = new MessageChannel();
      c.port1.onmessage = function () {
        c.port1.close();
        ok();
      };
      c.port2.postMessage(0);
    });
  }

  /* ================= Adding files ================= */
  function readBytes(file, onProgress) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
      };
      r.onload = function () {
        ok(new Uint8Array(r.result));
      };
      r.onerror = function () {
        no(
          parser.ParseError(
            "corrupt",
            "This file could not be read from your computer. If it is a folder or an online-only file, download the file first.",
            String((r.error && r.error.message) || "")
          )
        );
      };
      r.readAsArrayBuffer(file);
    });
  }
  function freeName(name, docs) {
    var used = new Set(
        docs.map(function (d) {
          return d.name.toLowerCase();
        })
      ),
      n = 2,
      ext = parser.extension(name),
      base = ext ? name.slice(0, -ext.length - 1) : name,
      out = name;
    while (used.has(out.toLowerCase())) out = base + " (" + n++ + ")" + (ext ? "." + ext : "");
    return out;
  }
  /* Resolves to { state: "added" | "duplicate", document }. Throws an error with a message for the student. */
  P.add = async function (file, onProgress) {
    var start = performance.now(),
      id = crypto.randomUUID(),
      runId = crypto.randomUUID(),
      trace = SB.code.trace({ documentId: id, runId: runId, hold: true }),
      code = trace.enter("processor.add", file.name + ", " + SB.code.bytes(file.size));
    if (!file.size) throw parser.ParseError("empty", "This file is empty (0 bytes).");
    if (file.size > parser.MAX_BYTES)
      throw parser.ParseError("large", "This file is larger than 100 MB. Split it into smaller files.");
    var bytes = await readBytes(file, onProgress),
      kind = await parser.identify(file.name, bytes);
    code.at(
      "file opened",
      SB.code.bytes(bytes.length) + " from your computer",
      "This is a " + kind.kind + " file"
    );
    var hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
    code.at("fingerprint made", SB.code.bytes(bytes.length), hash.slice(0, 16) + "…");
    var docs = await db.getAll("documents"),
      same = docs.filter(function (d) {
        return d.hash === hash;
      })[0];
    if (same) return { state: "duplicate", document: same };
    var now = Date.now(),
      doc = {
        id: id,
        name: freeName(file.name, docs),
        kind: kind.kind,
        ext: parser.extension(file.name),
        mime: kind.mime,
        size: file.size,
        hash: hash,
        createdAt: now,
        updatedAt: now,
        runId: runId,
        status: "queued",
        stage: "",
        progress: null,
        done: {},
        spent: {},
        crashes: 0,
        unit: "",
        pages: 0,
        words: 0,
        chunks: 0,
        unread: 0,
        embedded: 0,
        semantic: "off",
        embeddingModel: "",
        embeddingSize: 0,
        warnings: [],
        error: null,
        pictures: null,
        choice: ""
      };
    await db.put("documents", doc);
    try {
      await db.putFor(id, "files", [{ documentId: id, file: file }]);
    } catch (e) {
      await db.deleteDocument(id);
      throw e;
    }
    code.end("file saved", doc.name, "Saved in this browser, waiting in the queue");
    trace.ready();
    ev.emit(id, doc.runId, "document", "start", {
      counts: { bytes: file.size },
      sample: { name: doc.name, kind: doc.kind }
    });
    ev.emit(id, doc.runId, "read", "start", { counts: { bytes: file.size } });
    ev.emit(id, doc.runId, "read", "end", {
      ms: performance.now() - start,
      counts: { bytes: file.size },
      sample: { name: doc.name, kind: doc.kind, mime: doc.mime }
    });
    ev.documentChanged(id);
    if (navigator.storage && navigator.storage.persist)
      navigator.storage.persist().catch(function () {
        /* only a wish */
      });
    P.wake();
    return { state: "added", document: doc };
  };

  /* ================= Running a document ================= */
  function job(doc) {
    var j = { doc: doc, control: new AbortController(), lastSave: 0 };
    j.trace = SB.code.trace({ documentId: doc.id, runId: doc.runId });
    j.check = function () {
      if (j.control.signal.aborted) throw gone();
    };
    j.save = async function (change) {
      j.check();
      j.doc = await db.patch(doc.id, change);
    };
    j.tell = function (stage, type, data) {
      ev.emit(doc.id, j.doc.runId, stage, type, data);
    };
    /* A resume event carries the number of items already done, so listeners can catch up.
       Runs one stage once. work(report) returns { counts, sample, message } for the end event. */
    j.stage = async function (name, work) {
      if (j.doc.done[name]) return;
      var before = j.doc.spent[name] || 0,
        start = performance.now(),
        begun = !!j.doc.spent[name];
      var spent = function () {
        var s = Object.assign({}, j.doc.spent);
        s[name] = Math.max(1, before + performance.now() - start);
        return s;
      };
      await j.save({ stage: name, progress: null });
      ev.documentChanged(doc.id);
      var store = { extract: "pages", embed: "embeddings" }[name];
      j.tell(name, begun ? "resume" : "start", {
        counts: begun
          ? Object.assign(
              { spent: Math.round(before) },
              store ? { done: await db.countBy(store, "documentId", doc.id) } : {}
            )
          : {}
      });
      var report = async function (done, total, data) {
        data = data || {};
        j.tell(
          name,
          "progress",
          Object.assign({}, data, { counts: Object.assign({ done: done, total: total }, data.counts) })
        );
        if (performance.now() - j.lastSave > 250) {
          j.lastSave = performance.now();
          await j.save({ progress: { done: done, total: total }, spent: spent(), crashes: 0 });
        }
      };
      var r;
      try {
        r = (await work(report)) || {};
      } catch (e) {
        if (e.code !== "gone") {
          j.tell(name, "error", {
            ms: before + performance.now() - start,
            message: e.message,
            sample: e.detail || undefined
          });
        }
        throw e;
      }
      if (r.skipped) {
        j.tell(name, "skip", { message: r.skipped, counts: r.counts });
      } else
        j.tell(name, "end", {
          ms: before + performance.now() - start,
          counts: r.counts,
          sample: r.sample,
          message: r.message
        });
      var done = Object.assign({}, j.doc.done);
      if (!r.unfinished) done[name] = true;
      await j.save(Object.assign({ done: done, spent: spent(), progress: null, crashes: 0 }, r.save));
    };
    /* Lets the AI service report waiting and fallback in this stage. */
    j.run = function (stage) {
      return {
        code: j.trace,
        note: function (text, kind) {
          if (kind !== "ask") j.tell(stage, "note", { message: text, sample: { kind: kind } });
        }
      };
    };
    j.bytes = async function () {
      if (!j.cache) {
        var f = await db.get("files", doc.id);
        if (!f)
          throw parser.ParseError(
            "corrupt",
            "The original file is missing from this browser. Delete this document and upload it again."
          );
        j.cache = await readBytes(f.file);
      }
      return j.cache;
    };
    j.rows = async function () {
      return (await db.getAllBy("pages", "documentId", doc.id)).sort(function (a, b) {
        return a.n - b.n;
      });
    };
    return j;
  }
  function warn(j, text) {
    return j.save(function (d) {
      return d.warnings.indexOf(text) < 0 ? { warnings: d.warnings.concat(text) } : {};
    });
  }

  async function extract(j) {
    if (j.doc.done.extract) return;
    var code = j.trace.enter("processor.extract", j.doc.name);
    await j.stage("extract", async function (report) {
      var rows = await j.rows(),
        have = new Set(
          rows.map(function (r) {
            return r.n;
          })
        ),
        total = 0,
        chars = rows.reduce(function (s, r) {
          return s + r.chars;
        }, 0),
        notes = [],
        damaged = 0;
      await parser.extract(await j.bytes(), j.doc.kind, {
        trace: j.trace,
        password: passwords[j.doc.id],
        have: have,
        check: j.check,
        warn: function (t) {
          notes.push(t);
        },
        onStart: function (s) {
          total = s.total;
          j.unit = s.unit;
        },
        onRow: async function (row) {
          row.id = j.doc.id + ":" + String(row.n).padStart(5, "0");
          row.documentId = j.doc.id;
          if (row.chars === undefined)
            row.chars = (row.blocks || []).reduce(function (s, b) {
              return s + b.text.replace(/\s/g, "").length;
            }, 0);
          if (row.problem) damaged++;
          await db.putFor(j.doc.id, "pages", [row]);
          have.add(row.n);
          chars += row.chars;
          code.at(
            "page saved",
            row.label + ", " + SB.code.count(row.chars, "character"),
            "Saved, " + have.size + " of " + total,
            { n: row.n }
          );
          await report(have.size, total, {
            message: row.problem || "",
            place: place(row),
            counts: {
              page: row.n,
              characters: row.chars,
              words: rag.words(
                (row.lines || row.blocks)
                  .map(function (x) {
                    return x.t || x.text;
                  })
                  .join(" ")
              ),
              needsReading: row.vision ? 1 : 0,
              blank: row.blank || (!row.vision && !row.problem && !row.chars) ? 1 : 0,
              damaged: row.problem ? 1 : 0
            },
            sample: (row.lines || row.blocks)
              .map(function (x) {
                return x.t || x.text;
              })
              .join("\n")
              .slice(0, 400)
          });
          await breathe();
        }
      });
      if (!have.size) throw parser.ParseError("empty", "No text was found in this file.");
      if (damaged === have.size)
        throw parser.ParseError(
          "corrupt",
          "Every page of this file is damaged. Try to export or download it again."
        );
      for (var t of notes) await warn(j, t);
      if (damaged)
        await warn(
          j,
          damaged + (damaged === 1 ? " page is" : " pages are") + " damaged and could not be read."
        );
      rows = await j.rows();
      var pictures = rows.filter(function (r) {
        return r.vision;
      }).length;
      code.end("whole file read", have.size + " of " + total, SB.code.count(chars, "character"));
      return {
        counts: { total: have.size, characters: chars, pictures: pictures },
        sample: rows.slice(0, 3).map(function (r) {
          return r.label;
        }),
        save: { unit: j.unit, pages: have.size }
      };
    });
  }

  /* ================= Pictures ================= */
  /* A picture in the "pictures" store is what picturefind.js returns, plus
     { id, documentId, n (page), unit, label, no (its number in the document), also: [other pages with the same picture],
       status   found, queued (chosen by the student), done, failed, skipped (by the student), lost
       reason { code, message }    text, description, type, facts, unclear, areas, model    once it was read } */
  P.MANY = 5; /* more pictures than this are read only after the student has chosen */
  P.unread = function (p) {
    return p.status !== "done" && p.status !== "skipped" && p.status !== "lost";
  };
  async function picturesOf(j) {
    return (await db.getAllBy("pictures", "documentId", j.doc.id)).sort(function (a, b) {
      return a.no - b.no;
    });
  }
  function tellPicture(j, p, kind, message, extra) {
    j.tell("vision", "note", {
      place: { unit: p.unit, n: p.n, label: p.label, picture: p.id },
      counts: { page: p.n, picture: p.no },
      message: message || "",
      sample: Object.assign({ kind: "state", state: kind, whole: p.whole ? 1 : 0 }, extra)
    });
  }

  async function find(j) {
    if (j.doc.done.pictures) return;
    var code = j.trace.enter("processor.find", j.doc.name);
    await j.stage("pictures", async function (report) {
      if (!SB.findPictures.KINDS.test(j.doc.kind))
        return {
          skipped: "Study Buddy looks for pictures in PDF, PowerPoint and Word files.",
          counts: { total: 0 },
          save: { unread: 0 }
        };
      var rows = await j.rows(),
        byN = new Map(
          rows.map(function (r) {
            return [r.n, r];
          })
        ),
        before = new Map(
          (await picturesOf(j)).map(function (p) {
            return [p.id, p];
          })
        ),
        seen = new Map(),
        total = 0,
        done = 0,
        no = 0,
        full = null;
      var sum = { found: 0, lost: 0, small: 0, plain: 0, repeated: 0, linked: 0, charts: 0, design: 0 },
        keep = new Set();
      try {
        await SB.findPictures(await j.bytes(), j.doc.kind, {
          trace: j.trace,
          password: passwords[j.doc.id],
          mime: j.doc.mime,
          rows: rows,
          check: j.check,
          onStart: function (n) {
            total = n;
          },
          onPage: async function (n, out) {
            var row = byN.get(n),
              counts = {};
            if (!row) return;
            done++;
            Object.keys(out.skipped).forEach(function (k) {
              if (sum[k] !== undefined) sum[k] += out.skipped[k];
              counts[k] = out.skipped[k];
            });
            var unwanted =
              row.vision &&
              !row.vision.done &&
              !out.pictures.some(function (p) {
                return p.whole;
              });
            /* A slide is never read as one picture any more, and an empty scan has nothing to read. */
            if (unwanted) {
              row.vision = null;
              if (!row.chars && !out.pictures.length) row.blank = true;
            }
            if (out.slide) row.slide = out.slide;
            if (out.slide || unwanted) await db.putFor(j.doc.id, "pages", [row]);
            for (var p of out.pictures) {
              var twin = seen.get(p.hash);
              if (twin) {
                sum.repeated++;
                counts.repeated = (counts.repeated || 0) + 1;
                if (twin.n !== n && twin.also.indexOf(n) < 0 && !full) {
                  twin.also.push(n);
                  await db.putFor(j.doc.id, "pictures", [twin]);
                }
                continue;
              }
              if (p.repeat) continue;
              var id = j.doc.id + ":" + String(n).padStart(5, "0") + ":" + p.key,
                old = before.get(id);
              no++;
              sum.found++;
              if (p.lost) sum.lost++;
              var pic = Object.assign(p, {
                id: id,
                documentId: j.doc.id,
                n: n,
                unit: row.unit,
                label: row.unit === "section" ? "Section " + n : row.label,
                no: no,
                also: [],
                status: p.lost ? "lost" : "found",
                reason: null,
                foundAt: Date.now()
              });
              if (old && old.status !== "lost")
                [
                  "status",
                  "reason",
                  "text",
                  "description",
                  "type",
                  "facts",
                  "unclear",
                  "areas",
                  "model",
                  "heading"
                ].forEach(function (k) {
                  if (old[k] !== undefined) pic[k] = old[k];
                });
              /* A page that an earlier version has already read stays read. */
              else if (pic.whole && row.vision && row.vision.done)
                Object.assign(pic, {
                  status: "done",
                  text: (row.blocks || [])
                    .filter(function (b) {
                      return b.type !== "picture";
                    })
                    .map(function (b) {
                      return b.text;
                    })
                    .join("\n"),
                  description: "",
                  type: "",
                  facts: [],
                  unclear: [],
                  areas: [],
                  model: row.vision.model || ""
                });
              delete pic.key;
              seen.set(p.hash, pic);
              keep.add(id);
              if (!full)
                try {
                  await db.putFor(j.doc.id, "pictures", [pic]);
                } catch (e) {
                  if (e.code !== "space") throw e;
                  full = e;
                }
              if (full) {
                sum.found--;
                no--;
                keep.delete(id);
                continue;
              }
              code.at(
                "picture saved",
                row.label + ", " + pic.width + " by " + pic.height + " pixels",
                "Picture " + no + (pic.lost ? ", cannot be shown" : ""),
                { n: n, picture: id }
              );
              j.tell("pictures", "note", {
                place: { unit: row.unit, n: n, label: row.label, picture: id },
                counts: { page: n, picture: no },
                message: pic.lost || "",
                sample: { kind: "found", state: pic.status, from: pic.from, whole: pic.whole ? 1 : 0 }
              });
            }
            code.at("page finished", row.label, SB.code.count(sum.found, "picture") + " found so far", {
              n: n
            });
            await report(done, total, {
              place: place(row),
              counts: Object.assign({ page: n, found: sum.found }, counts)
            });
          }
        });
      } catch (e) {
        if (e.name !== "ParseError" || e.code === "gone") throw e;
        /* The text was read, so the document stays usable without its pictures. */
        await warn(j, "The pictures of this file could not be taken out. " + e.message);
      }
      if (full)
        await warn(j, "Some pictures were not saved, because this browser has no storage space left.");
      var stale = Array.from(before.keys()).filter(function (id) {
        return !keep.has(id);
      });
      if (stale.length && !full) await db.change(j.doc.id, { pictures: { remove: stale } });
      /* The note of earlier versions that pictures in Word files are not read. */
      await j.save(function (d) {
        return {
          warnings: (d.warnings || []).filter(function (w) {
            return !/inside this Word file/.test(w);
          })
        };
      });
      if (sum.charts)
        await warn(
          j,
          sum.charts +
            (sum.charts === 1 ? " chart is" : " charts are") +
            " drawn by PowerPoint itself, so " +
            (sum.charts === 1 ? "it is" : "they are") +
            " not saved as a picture in the file. To have " +
            (sum.charts === 1 ? "it" : "them") +
            " read, save the file as PDF and upload that."
        );
      var left = (await picturesOf(j)).filter(P.unread);
      code.end("search finished", SB.code.count(done, "page"), SB.code.count(sum.found, "picture"));
      return {
        counts: Object.assign({ total: sum.found }, sum),
        save: {
          pictures: sum,
          unread: left.length,
          scans: left.filter(function (p) {
            return p.whole;
          }).length
        }
      };
    });
  }

  /* Errors about one picture skip that picture; anything else (no key, limits, offline) stops this stage. */
  var ONE_PICTURE = /^(blocked|empty|request|too-long|corrupt|json)$/;
  async function vision(j) {
    if (j.doc.done.vision) return;
    var code = j.trace.enter("processor.vision", j.doc.name);
    await j.stage("vision", async function (report) {
      var all = (await picturesOf(j)).filter(function (p) {
          return p.status !== "lost";
        }),
        todo = all.filter(P.unread),
        stop = null,
        failed = 0,
        read = 0;
      if (!all.length)
        return {
          skipped: SB.findPictures.KINDS.test(j.doc.kind)
            ? "There are no scanned pages or pictures to read."
            : "This kind of file has no pictures to read.",
          counts: { total: 0 },
          save: { unread: 0, scans: 0, stopped: null }
        };
      if (!todo.length)
        return {
          skipped: "All pictures that you want to read have been read.",
          counts: { total: all.length },
          save: { unread: 0, scans: 0, stopped: null }
        };
      if (!(await SB.ai.getKey("gemini")))
        stop = new SB.ai.AiError("no-key", "Reading pictures needs a Gemini key.");
      else if (!j.doc.choice && todo.length > P.MANY)
        stop = new SB.ai.AiError(
          "choose",
          todo.length + " pictures were found. Choose which ones Gemini should read."
        );
      if (!stop)
        todo.forEach(function (p) {
          tellPicture(j, p, "waiting", "");
        });
      for (var p of todo) {
        if (stop) break;
        j.check();
        try {
          var image = p.mime === "image/heic" ? p.blob : await parser.shrink(p.blob, p.dark ? "#20333a" : ""),
            name = p.whole ? p.label.toLowerCase() : "picture " + p.no;
          code.at("picture chosen", p.label + ", picture " + p.no, SB.code.bytes(image.size) + " to send", {
            n: p.n,
            picture: p.id
          });
          var r = await SB.ai.readPicture({
            run: { code: j.trace, note: function () {} },
            image: image,
            use: p.whole ? "page" : p.from === "page" ? "figure" : "part",
            label: "Reading " + name + " of " + j.doc.name,
            signal: j.control.signal,
            onState: (function (q) {
              return function (state, message) {
                if (!j.control.signal.aborted) tellPicture(j, q, state, message);
              };
            })(p)
          });
          Object.assign(p, {
            status: "done",
            reason: null,
            text: r.text,
            description: r.description,
            type: r.type,
            facts: r.facts,
            unclear: r.unclear,
            areas: r.areas,
            model: r.model,
            readAt: Date.now()
          });
          var put = { pictures: { put: [p] } },
            characters = (r.text + r.description).replace(/\s/g, "").length;
          if (p.whole) {
            /* The page is this picture, so its text becomes the text of the page. */
            var row = await db.get("pages", j.doc.id + ":" + String(p.n).padStart(5, "0"));
            if (r.text || r.description) {
              row.blocks = (
                row.title && row.unit === "slide" ? [{ type: "heading", level: 1, text: row.title }] : []
              ).concat(parser.markdown(r.text));
              if (r.description && r.type !== "text")
                row.blocks.push({ type: "para", text: "Figure: " + r.description });
              r.facts.forEach(function (f) {
                if (r.type !== "text") row.blocks.push({ type: "list", text: "• " + f });
              });
              row.via = "vision";
              row.chars = characters;
            }
            row.vision = Object.assign({ from: "pdf" }, row.vision, { done: true, model: r.model });
            delete row.vision.problem;
            put.pages = { put: [row] };
          }
          if (r.truncated) await warn(j, p.label + " has more text than could be read in one go.");
          await db.change(j.doc.id, put);
          read++;
          code.at(
            "answer saved",
            "Picture " + p.no + ", " + SB.code.count(rag.words(r.text), "word") + " in it",
            (r.type || "picture") + ", " + SB.code.count(r.facts.length, "key fact"),
            { n: p.n, picture: p.id }
          );
          await report(read + failed, todo.length, {
            place: { unit: p.unit, n: p.n, label: p.label, picture: p.id },
            counts: {
              page: p.n,
              picture: p.no,
              characters: characters,
              words: rag.words(r.text) + (p.whole ? 0 : rag.words(r.description)),
              unclear: r.unclear.length
            },
            sample: { kind: "done", whole: p.whole ? 1 : 0, text: r.text || r.description }
          });
        } catch (e) {
          if (e.code === "gone" || j.control.signal.aborted) throw gone();
          if (!ONE_PICTURE.test(e.code)) {
            stop = e;
            break;
          }
          failed++;
          p.status = "failed";
          p.reason = { code: e.code, message: e.message };
          await db.putFor(j.doc.id, "pictures", [p]);
          await report(read + failed, todo.length, {
            place: { unit: p.unit, n: p.n, label: p.label, picture: p.id },
            counts: { page: p.n, picture: p.no, failed: 1 },
            message: e.message,
            sample: { kind: "failed", whole: p.whole ? 1 : 0 }
          });
        }
      }
      var now = await picturesOf(j),
        left = now.filter(P.unread),
        have = now.filter(function (p) {
          return p.status === "done";
        }).length;
      code.end(
        "pictures finished",
        SB.code.count(all.length, "picture"),
        have + " read, " + left.length + " not read yet"
      );
      return {
        counts: { total: all.length, read: have, unread: left.length, failed: failed },
        message: stop ? stop.message : "",
        unfinished: !!stop,
        save: {
          unread: left.length,
          scans: left.filter(function (p) {
            return p.whole;
          }).length,
          stopped: stop ? { code: stop.code, message: stop.message, detail: stop.detail || "" } : null
        }
      };
    });
  }

  /* What a picture says, as text for chunks, summaries, tests and the chatbot. */
  P.pictureText = function (p) {
    return (
      "From a picture" +
      (p.type ? " (" + p.type + ")" : "") +
      (p.description ? ": " + p.description : "") +
      (p.text ? "\nText in the picture:\n" + p.text : "") +
      ((p.facts || []).length
        ? "\nKey facts:\n" +
          p.facts
            .map(function (f) {
              return "• " + f;
            })
            .join("\n")
        : "") +
      ((p.unclear || []).length ? "\nUnclear in the picture: " + p.unclear.join("; ") : "")
    );
  };
  function without(rows) {
    rows.forEach(function (r) {
      if (r.blocks)
        r.blocks = r.blocks.filter(function (b) {
          return b.type !== "picture";
        });
    });
    return rows;
  }
  /* Puts every picture that was read under the heading it belongs to. */
  function attach(rows, pics) {
    var touched = [],
      byN = new Map(
        rows.map(function (r) {
          return [r.n, r];
        })
      );
    pics.forEach(function (p) {
      var r = byN.get(p.n);
      if (!r || p.whole) return;
      var blocks = (r.blocks = r.blocks || []),
        at = blocks.length,
        heads = blocks
          .map(function (b, i) {
            return b.type === "heading" ? i : -1;
          })
          .filter(function (i) {
            return i >= 0;
          });
      if (p.after !== null && p.after !== undefined) {
        at = 0;
        for (var seen = 0; at < blocks.length; at++) {
          if (blocks[at].type === "picture") continue;
          if (seen === p.after) break;
          seen++;
        }
      } else if (p.at && r.lines && heads.length > 1 && r.height) {
        /* PDF: the last heading that stands above the picture. */
        var y = (1 - p.at.y / 100) * r.height + (r.bottom || 0),
          above = heads.filter(function (i) {
            var l = r.lines.filter(function (x) {
              return x.t && blocks[i].text.indexOf(x.t.replace(/\s+/g, " ").trim()) >= 0;
            })[0];
            return l && l.y >= y - 2;
          }),
          last = above.length ? above[above.length - 1] : -1,
          next = heads.filter(function (i) {
            return i > last;
          })[0];
        at = next === undefined ? blocks.length : next;
      }
      if (!p.heading) {
        for (var i = at - 1; i >= 0; i--)
          if (blocks[i].type === "heading") {
            p.heading = blocks[i].text.slice(0, 120);
            touched.push(p);
            break;
          }
      }
      if (p.status === "done")
        blocks.splice(at, 0, { type: "picture", text: P.pictureText(p), pic: p.id, no: p.no });
    });
    rows.forEach(function (r) {
      if (
        (r.blocks || []).some(function (b) {
          return b.type === "picture";
        })
      ) {
        r.text = r.blocks
          .map(function (b) {
            return b.text;
          })
          .join("\n\n");
        r.words = rag.words(r.text);
      }
    });
    return touched;
  }

  /* Large files are saved in groups, so storage work never blocks the page for long. */
  async function saveRows(j, store, rows) {
    for (var i = 0; i < rows.length; i += 200) {
      await db.putFor(j.doc.id, store, rows.slice(i, i + 200));
      await breathe();
    }
  }

  async function prepare(j) {
    var heavy = SB.heavy(j.check, j.trace);
    try {
      await prepareWith(j, heavy);
    } finally {
      heavy.close();
    }
  }
  async function prepareWith(j, heavy) {
    var rows = null,
      code = j.trace.enter("processor.prepareWith", j.doc.name),
      ofPictures = 0;
    if (!j.doc.done.clean)
      await j.stage("clean", async function () {
        rows = without(await j.rows());
        code.at(
          "pages given to the worker",
          SB.code.count(rows.length, "page"),
          "Cleaning starts in the background"
        );
        var s = await heavy.clean(rows, function (r, i, d) {
          j.tell("clean", "progress", {
            place: place(r),
            counts: {
              done: i + 1,
              total: rows.length,
              page: r.n,
              removedLines: d.removedLines,
              joinedLines: d.joinedLines,
              words: r.words
            },
            sample: { removed: d.removed },
            code: { f: "rag.clean", c: "page cleaned", n: i + 1 }
          });
        });
        var named = attach(rows, await picturesOf(j));
        if (named.length) await db.putFor(j.doc.id, "pictures", named);
        await saveRows(j, "pages", rows);
        var words = rows.reduce(function (n, r) {
          return n + r.words;
        }, 0);
        code.at("cleaned pages saved", SB.code.count(rows.length, "page"), SB.code.count(words, "word"));
        return {
          counts: {
            charactersBefore: s.before,
            charactersAfter: s.after,
            removedLines: s.removed,
            joinedLines: s.joined,
            words: words
          },
          sample: { removed: s.sample },
          save: { words: words }
        };
      });
    if (!j.doc.words) return;
    code.at("headings come next", SB.code.count(j.doc.words, "word"), "Looking for headings");
    await j.stage("headings", async function () {
      rows = rows || (await j.rows());
      var total = rows.length,
        list = rag.outline(
          rows,
          function (h, r, n) {
            j.tell("headings", "progress", {
              place: place(r),
              counts: { done: r.n, total: total, found: n, level: h.level },
              sample: h.text
            });
          },
          j.trace
        );
      return {
        counts: { total: list.length },
        sample: list.slice(0, 12).map(function (h) {
          return h.text;
        }),
        save: { headings: list.length }
      };
    });
    code.at("chunks come next", SB.code.count(j.doc.headings, "heading"), "The worker divides the text");
    if (!j.doc.done.chunk)
      await j.stage("chunk", async function () {
        rows = rows || (await j.rows());
        var chunks = await heavy.chunk(rows, j.doc.id, function (c) {
            j.tell("chunk", "progress", {
              place: ev.placeOf(c),
              counts: { done: c.index + 1, tokens: c.tokens, words: c.words },
              sample: c.text.slice(c.overlap),
              code: c.picture
                ? { f: "rag.chunk", c: "picture chunk made", n: ++ofPictures }
                : { f: "rag.chunk", c: "chunk made", n: c.index + 1 }
            });
          }),
          keep = [];
        /* If pictures were read later, chunks that did not change keep their embeddings. */
        var old = new Map(
            (await db.getAllBy("chunks", "documentId", j.doc.id)).map(function (c) {
              return [c.id, c.path + "\n" + c.text];
            })
          ),
          vectors = new Map();
        (await db.getAllBy("embeddings", "documentId", j.doc.id)).forEach(function (e) {
          if (old.has(e.chunkId)) vectors.set(old.get(e.chunkId), e);
        });
        chunks.forEach(function (c) {
          var e = vectors.get(c.path + "\n" + c.text);
          if (e) keep.push(Object.assign({}, e, { chunkId: c.id }));
        });
        await db.replaceFor(j.doc.id, { chunks: chunks, embeddings: keep });
        code.at("chunks saved", SB.code.count(rows.length, "page"), SB.code.count(chunks.length, "chunk"));
        var t = chunks.map(function (c) {
          return c.tokens;
        });
        return {
          counts: {
            total: chunks.length,
            smallest: Math.min.apply(null, t),
            largest: Math.max.apply(null, t),
            average: Math.round(
              t.reduce(function (a, b) {
                return a + b;
              }, 0) / t.length
            )
          },
          sample: chunks.slice(0, 5).map(function (c) {
            return { place: rag.place(c), heading: c.heading, tokens: c.tokens, text: c.text.slice(0, 160) };
          }),
          save: { chunks: chunks.length, embedded: keep.length }
        };
      });
    code.at("index comes next", SB.code.count(j.doc.chunks, "chunk"), "The worker counts the words");
    await j.stage("index", async function () {
      var chunks = await db.getAllBy("chunks", "documentId", j.doc.id),
        ix = await heavy.index(chunks, j.doc.id);
      await db.putFor(j.doc.id, "keywords", [ix]);
      code.end(
        "keyword index saved",
        SB.code.count(ix.count, "chunk"),
        SB.code.count(ix.terms.length, "different word")
      );
      return {
        counts: { total: ix.count, terms: ix.terms.length },
        sample: ix.terms
          .slice()
          .sort(function (a, b) {
            return b[1].length - a[1].length;
          })
          .slice(0, 8)
          .map(function (t) {
            return t[0];
          })
      };
    });
  }

  async function embed(j) {
    if (j.doc.done.embed) return;
    var code = j.trace.enter("processor.embed", SB.code.count(j.doc.chunks, "chunk"));
    await j.stage("embed", async function (report) {
      var chunks = await db.getAllBy("chunks", "documentId", j.doc.id),
        rows = await db.getAllBy("embeddings", "documentId", j.doc.id);
      if (!(await SB.ai.getKey("gemini")))
        return {
          skipped: "Semantic search is off because there is no Gemini key. Keyword search works.",
          unfinished: true,
          counts: { total: chunks.length, done: rows.length },
          save: { semantic: rows.length ? "partial" : "off", embedded: rows.length, embedStopped: null }
        };
      /* Vectors from different models cannot be mixed: a new model starts again. */
      var wanted = (await SB.ai.getSettings()).embeddingModel || j.doc.embeddingModel,
        stop = null,
        last = null;
      if (
        wanted &&
        rows.some(function (r) {
          return r.model !== wanted;
        })
      ) {
        rows = [];
        await db.replaceFor(j.doc.id, { embeddings: [] });
      }
      var have = new Set(
          rows.map(function (r) {
            return r.chunkId;
          })
        ),
        todo = chunks.filter(function (c) {
          return !have.has(c.id);
        });
      for (var i = 0; i < todo.length && !stop; i += 12) {
        j.check();
        var part = todo.slice(i, i + 12);
        code.at(
          "batch chosen",
          "Chunks " + (part[0].index + 1) + " to " + (part[part.length - 1].index + 1),
          SB.code.count(part.length, "text") + " in one request",
          { n: part[0].page, chunkId: part[0].id }
        );
        j.tell("embed", "note", {
          place: ev.placeOf(part[0]),
          counts: { first: part[0].index + 1, last: part[part.length - 1].index + 1 },
          message:
            "Gemini is making embeddings for " +
            (part.length === 1
              ? "chunk " + (part[0].index + 1)
              : "chunks " + (part[0].index + 1) + " to " + (part[part.length - 1].index + 1)),
          sample: { kind: "work" }
        });
        try {
          var r = await SB.ai.embed(
            part.map(function (c) {
              return c.text;
            }),
            {
              kind: "document",
              model: wanted || undefined,
              titles: part.map(function (c) {
                return j.doc.name + (c.path ? ", " + c.path : "");
              }),
              label: "Embeddings for " + j.doc.name,
              signal: j.control.signal,
              run: j.run("embed")
            }
          );
          await db.putFor(
            j.doc.id,
            "embeddings",
            part.map(function (c, k) {
              return {
                chunkId: c.id,
                documentId: j.doc.id,
                model: r.model,
                size: r.size,
                vector: r.vectors[k]
              };
            })
          );
          part.forEach(function (c) {
            have.add(c.id);
          });
          code.at(
            "embeddings saved",
            SB.code.count(part.length, "chunk"),
            part.length + " lists of " + r.size + " numbers",
            {
              n: part[0].page,
              chunkId: part[0].id
            }
          );
          last = r;
          wanted = r.model;
          if (j.doc.embeddingModel !== r.model)
            await j.save({ embeddingModel: r.model, embeddingSize: r.size });
          await report(have.size, chunks.length, {
            place: ev.placeOf(part[part.length - 1]),
            counts: { batch: part.length, size: r.size },
            sample: {
              chunks: part.map(function (c) {
                return c.id;
              }),
              chunk: part[0].text.slice(0, 160),
              vector: Array.from(r.vectors[0].slice(0, 6), function (x) {
                return +x.toFixed(4);
              })
            }
          });
        } catch (e) {
          if (e.code === "gone" || j.control.signal.aborted) throw gone();
          stop = e;
        }
      }
      var all = have.size === chunks.length;
      code.end("embedding finished", SB.code.count(chunks.length, "chunk"), have.size + " have an embedding");
      return {
        counts: { total: chunks.length, done: have.size, size: last ? last.size : j.doc.embeddingSize },
        message: stop ? stop.message : "",
        unfinished: !all,
        save: {
          embedded: have.size,
          semantic: all ? "on" : have.size ? "partial" : "off",
          embedStopped: stop ? { code: stop.code, message: stop.message, detail: stop.detail || "" } : null
        }
      };
    });
  }

  /* Reads everything back, so "ready" means it really is in the browser's storage. */
  async function save(j) {
    if (j.doc.done.save) return;
    var code = j.trace.enter("processor.save", j.doc.name);
    await j.stage("save", async function () {
      var n = await Promise.all(
          ["pages", "chunks", "embeddings"].map(function (s) {
            return db.countBy(s, "documentId", j.doc.id);
          })
        ),
        ix = await db.get("keywords", j.doc.id);
      if (
        n[0] !== j.doc.pages ||
        n[1] !== j.doc.chunks ||
        n[2] !== j.doc.embedded ||
        !ix ||
        ix.count !== n[1]
      ) {
        /* Start again from the saved pages the next time. */
        await j.save(function (d) {
          var k = Object.assign({}, d.done);
          ["clean", "headings", "chunk", "index", "embed"].forEach(function (s) {
            delete k[s];
          });
          return { done: k };
        });
        var e = new Error("Some of this document was not saved correctly. Try again.");
        e.code = "space";
        throw e;
      }
      code.end(
        "everything is there",
        "Read back from this browser's storage",
        SB.code.count(n[0], "page") +
          ", " +
          SB.code.count(n[1], "chunk") +
          ", " +
          SB.code.count(n[2], "embedding")
      );
      return { counts: { pages: n[0], chunks: n[1], embeddings: n[2], terms: ix.terms.length } };
    });
  }

  async function process(id) {
    var doc = await db.get("documents", id);
    if (!doc) return;
    var j = (current = job(doc)),
      continued = doc.status === "processing",
      code;
    try {
      /* Counters and steps from before an interruption. */
      await SB.code.load(id, doc.runId);
      code = j.trace.enter("processor.process", doc.name);
      if (doc.crashes >= 3) {
        await j.save({
          status: "failed",
          stage: "",
          error: {
            code: "crash",
            message:
              "Processing stopped several times at the same place. The file may be too large for this browser. Try splitting it.",
            detail: ""
          }
        });
        return;
      }
      await j.save({ status: "processing", error: null, crashes: (doc.crashes || 0) + 1 });
      if (continued) j.tell("document", "resume", { counts: { stagesDone: Object.keys(doc.done).length } });
      if (doc.wantPictures) {
        /* The student chose pictures, or asked to search an old document for them. */
        await j.save(function (d) {
          var k = Object.assign({}, d.done);
          (doc.wantPictures === "find" ? ["pictures"] : [])
            .concat(["vision", "clean", "headings", "chunk", "index", "embed", "save"])
            .forEach(function (s) {
              delete k[s];
            });
          return { done: k, wantPictures: null };
        });
      }
      code.at(
        "work planned",
        SB.code.count(Object.keys(j.doc.done).length, "stage") + " done before",
        "The next stage starts"
      );
      await extract(j);
      await find(j);
      await vision(j);
      await prepare(j);
      if (!j.doc.words) {
        if (j.doc.unread) {
          var why = j.doc.stopped;
          await j.save({
            status: "waiting",
            stage: "",
            error: {
              code: why ? why.code : "unread",
              message: !why
                ? "The pictures in this file could not be read."
                : why.code === "choose"
                  ? "This file is made of pictures. " + why.message
                  : why.code === "no-key"
                    ? "This file is made of pictures. Add a Gemini key in Settings so Study Buddy can read it."
                    : "Reading stopped. " + why.message,
              detail: why ? why.detail : ""
            }
          });
          j.tell("document", "end", { counts: { words: 0, unread: j.doc.unread }, message: "Waiting" });
          return;
        }
        var kept = await picturesOf(j);
        if (
          kept.some(function (p) {
            return p.status === "skipped";
          })
        ) {
          await j.save({
            status: "waiting",
            stage: "",
            error: {
              code: "choose",
              message:
                "This file is made of pictures, and you skipped them. Read at least one picture to use this document.",
              detail: ""
            }
          });
          j.tell("document", "end", { counts: { words: 0, unread: 0 }, message: "Waiting" });
          return;
        }
        throw kept.some(function (p) {
          return p.status === "done";
        })
          ? parser.ParseError("empty", "Gemini found no text and nothing to describe in this file.")
          : kept.length
            ? parser.ParseError("empty", kept[0].lost || "No text was found in this file.")
            : parser.ParseError("empty", "No text was found in this file.");
      }
      /* From here on the document can be used; embeddings are an extra. */
      await embed(j);
      await save(j);
      await j.save({ status: "ready", stage: "", progress: null, error: null });
      code.end(
        "document ready",
        SB.code.count(j.doc.words, "word"),
        SB.code.count(j.doc.chunks, "chunk") + ", " + SB.code.count(j.doc.embedded, "embedding")
      );
      j.tell("document", "end", {
        ms: Object.keys(j.doc.spent).reduce(function (s, k) {
          return s + j.doc.spent[k];
        }, 0),
        counts: {
          pages: j.doc.pages,
          words: j.doc.words,
          chunks: j.doc.chunks,
          embeddings: j.doc.embedded,
          unread: j.doc.unread
        }
      });
      delete passwords[id];
      if (!(await db.getMeta("activeDocument"))) await setActive(id);
      SB.ui.toast(j.doc.name + " is ready.", "success", 5);
    } catch (e) {
      if (e.code === "gone") return;
      var known = e.name === "ParseError" || e.name === "AiError" || e.code === "space";
      if (!known) console.error("Processing failed:", e);
      try {
        await j.save({
          status: "failed",
          stage: "",
          progress: null,
          error: {
            code: String(e.code || "error"),
            message: known ? e.message : "Something went wrong while processing this file.",
            detail: e.detail || (known ? "" : String(e.message || e))
          }
        });
        j.tell("document", "error", { message: e.message });
      } catch (e2) {
        if (e2.code !== "gone") console.error(e2);
      }
    } finally {
      current = null;
      await ev.flush();
      await SB.code.flush(doc.runId);
      /* Pictures that were chosen while the text was still being processed. */
      try {
        var late = await db.get("documents", id);
        if (late && late.wantPictures && !/^(queued|processing)$/.test(late.status))
          await db.patch(id, { status: "queued" });
      } catch (e) {
        if (e.code !== "gone") console.error(e);
      }
      ev.documentChanged(id);
    }
  }

  /* ================= Queue: one document at a time, in one tab ================= */
  async function next() {
    var docs = (await db.getAll("documents")).filter(function (d) {
      return d.status === "queued" || d.status === "processing";
    });
    docs.sort(function (a, b) {
      return (
        (a.status === "processing" ? 0 : 1) - (b.status === "processing" ? 0 : 1) || a.createdAt - b.createdAt
      );
    });
    return docs[0];
  }
  async function drain() {
    var d;
    while ((d = await next())) await process(d.id);
  }
  P.wake = async function () {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        /* If another tab is working, this waits, then takes over whatever is left. */
        if (await next()) {
          if (navigator.locks) await navigator.locks.request("study-buddy-processor", drain);
          else await drain();
        }
      } while (again);
    } catch (e) {
      console.error("The processor stopped:", e);
    } finally {
      running = false;
    }
  };

  /* Carries on a waiting, failed or partly finished document. options: { password } */
  P.retry = async function (id, options) {
    if (options && options.password) passwords[id] = options.password;
    await db.patch(id, function (d) {
      var done = Object.assign({}, d.done);
      if (d.unread || !d.done.pictures)
        ["vision", "clean", "headings", "chunk", "index"].forEach(function (s) {
          delete done[s];
        });
      delete done.embed;
      delete done.save;
      return { status: "queued", error: null, crashes: 0, done: done };
    });
    var d = await db.get("documents", id);
    ev.emit(id, d.runId, "document", "resume", { counts: { unread: d.unread, embedded: d.embedded } });
    ev.documentChanged(id);
    /* A password lives in this tab only, so this tab has to do the work. */
    P.wake();
  };
  /* ids: the pictures to read now. rest: "skip" marks all others that are not read yet as skipped, "keep" leaves them. */
  P.readPictures = async function (id, ids, rest) {
    var d = await db.get("documents", id);
    if (!d) throw gone();
    var list = (await db.getAllBy("pictures", "documentId", id)).sort(function (a, b) {
        return a.no - b.no;
      }),
      want = new Set(ids),
      put = [];
    list.forEach(function (p) {
      if (p.status === "lost") return;
      if (want.has(p.id)) {
        p.status = "queued";
        p.reason = null;
        put.push(p);
      } else if (rest === "skip" && P.unread(p)) {
        p.status = "skipped";
        p.reason = { code: "skipped", message: "You chose to skip this picture." };
        put.push(p);
      }
    });
    if (put.length) await db.putFor(id, "pictures", put);
    put
      .filter(function (p) {
        return p.status === "skipped";
      })
      .forEach(function (p) {
        tellPicture(
          {
            tell: function (s, t, x) {
              ev.emit(id, d.runId, s, t, x);
            }
          },
          p,
          "skipped",
          ""
        );
      });
    var left = list.filter(P.unread),
      choice = !ids.length
        ? "skip"
        : list.some(function (p) {
              return p.status === "skipped";
            })
          ? "some"
          : "all";
    await db.patch(id, function (x) {
      var out = {
        choice: rest === "skip" || !x.choice ? choice : x.choice,
        unread: left.length,
        scans: left.filter(function (p) {
          return p.whole;
        }).length,
        stopped: null
      };
      if (ids.length) {
        out.wantPictures = "read";
        if (!/^(queued|processing)$/.test(x.status)) {
          out.status = "queued";
          out.error = null;
          out.crashes = 0;
        }
      } else if (x.status === "waiting")
        out.error = {
          code: "choose",
          message:
            "This file is made of pictures, and you skipped them. Read at least one picture to use this document.",
          detail: ""
        };
      return out;
    });
    if (ids.length) {
      ev.emit(id, d.runId, "document", "resume", { counts: { pictures: ids.length }, message: "pictures" });
    }
    ev.documentChanged(id);
    P.wake();
  };
  /* Searches a document from before this feature for pictures. Its text, summaries, cards and results stay.
     Resolves to "started", or to "no-file" or "other-file" when the original has to be chosen (again). */
  P.findPictures = async function (id, file) {
    var d = await db.get("documents", id);
    if (!d) throw gone();
    var saved = await db.get("files", id);
    if (!saved || !saved.file) {
      if (!file) return "no-file";
      var hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", await readBytes(file))),
        function (b) {
          return b.toString(16).padStart(2, "0");
        }
      ).join("");
      if (hash !== d.hash) return "other-file";
      await db.putFor(id, "files", [{ documentId: id, file: file }]);
    }
    await db.patch(id, { wantPictures: "find", status: "queued", error: null, crashes: 0, stopped: null });
    ev.emit(id, d.runId, "document", "resume", { counts: {}, message: "find" });
    ev.documentChanged(id);
    P.wake();
    return "started";
  };
  P.rename = async function (id, name) {
    await db.patch(id, { name: String(name).trim().slice(0, 200) });
    ev.documentChanged(id);
  };
  P.remove = async function (id) {
    if (current && current.doc.id === id) current.control.abort();
    await db.deleteDocument(id);
    SB.code.forget(id);
    delete passwords[id];
    if ((await db.getMeta("activeDocument")) === id) await setActive(null);
    ev.documentChanged(id);
  };

  SB.code.show(thisFile, {
    "processor.add": P.add,
    "processor.process": process,
    "processor.extract": extract,
    "processor.find": find,
    "processor.vision": vision,
    "processor.prepareWith": prepareWith,
    "processor.embed": embed,
    "processor.save": save
  });

  P.wake();
})((window.StudyBuddy = window.StudyBuddy || {}));
