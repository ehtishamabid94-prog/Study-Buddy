/* Study Buddy events: what the processing engine is really doing, as it happens.

   StudyBuddy.events.on(function (e) { ... }, { documentId, stage })   returns a function that stops listening
   await StudyBuddy.events.list(documentId, runId)                     saved events, oldest first; runId is optional
   StudyBuddy.events.onDocument(function (documentId) { ... })         a document was added, changed or deleted

   EVERY FEATURE THAT GENERATES SOMETHING uses a run, so the Crawling panel can show it:
     var run = StudyBuddy.events.run({ documentId, feature: "flashcards", title: "Making flashcards" });
     run.use(chunks);                       the chunks it is about to read, as saved in the "chunks" store
     await StudyBuddy.ai.generateJSON({ ..., run: run });     requests, waiting and fallback are reported for you
     run.progress(done, total, "text");     optional
     run.end({ counts: { cards: 20 } });    or run.fail(error)

   Event: { id, documentId, runId, stage, type, at, ms, counts, sample, message, place }
     stage    one of events.STAGES (a document crawl) or events.GENERATE_STAGES
     type     start, resume, progress, note, end, skip, error
     place    where in the document: { unit, n, label, chunkId, chunk, picture } or null
     at       time in milliseconds since 1970
     ms       on "end": working time of the stage, including time before an interruption
     counts   numbers such as { done, total, words }; names depend on the stage
     sample   a small piece of the real data. It is document text, so escape it before showing it.
   Events also reach other open tabs, and are deleted together with their document. */
(function (SB) {
  "use strict";
  var ev = (SB.events = {}),
    listeners = [],
    docListeners = [],
    counter = 0,
    buffer = [],
    writing = null;

  ev.STAGES = [
    { id: "document", label: "Whole document" },
    { id: "read", label: "Opening file" },
    { id: "extract", label: "Reading pages" },
    { id: "pictures", label: "Finding pictures" },
    { id: "vision", label: "Reading pictures" },
    { id: "clean", label: "Cleaning" },
    { id: "headings", label: "Finding headings" },
    { id: "chunk", label: "Chunking" },
    { id: "index", label: "Keyword index" },
    { id: "embed", label: "Embedding" },
    { id: "save", label: "Saving" }
  ];
  ev.GENERATE_STAGES = [
    { id: "use", label: "Reading chunks" },
    { id: "generate", label: "Writing" }
  ];

  /* The chatbot has its own stages; see ask.js. */
  ev.ASK_STAGES = [
    { id: "query", label: "Question" },
    { id: "understand", label: "Understanding" },
    { id: "rewrite", label: "Rewriting" },
    { id: "retrieve", label: "Searching" },
    { id: "rerank", label: "Choosing the best" },
    { id: "context", label: "Building the context" },
    { id: "answer", label: "Answering" },
    { id: "verify", label: "Checking citations" }
  ];

  var channel = null;
  try {
    channel = new BroadcastChannel("study-buddy");
    channel.onmessage = function (m) {
      if (m.data.event) deliver(m.data.event);
      else changed(m.data.documentId);
    };
  } catch (e) {
    /* this tab only */
  }

  function safely(fn, x) {
    try {
      fn(x);
    } catch (e) {
      console.error("Event listener failed:", e);
    }
  }
  function deliver(e) {
    listeners.slice().forEach(function (l) {
      if (
        (!l.want.documentId || l.want.documentId === e.documentId) &&
        (!l.want.stage || l.want.stage === e.stage)
      )
        safely(l.fn, e);
    });
  }
  function changed(id) {
    docListeners.slice().forEach(function (fn) {
      safely(fn, id);
    });
  }

  /* Samples stay small: long text is cut and long lists keep their first items. */
  function small(v, depth) {
    if (typeof v === "string") return v.length > 400 ? v.slice(0, 400) + "…" : v;
    if (Array.isArray(v))
      return v.slice(0, 12).map(function (x) {
        return small(x, depth + 1);
      });
    if (v && typeof v === "object" && depth < 3) {
      var o = {};
      Object.keys(v)
        .slice(0, 12)
        .forEach(function (k) {
          o[k] = small(v[k], depth + 1);
        });
      return o;
    }
    return typeof v === "object" ? null : v;
  }

  ev.emit = function (documentId, runId, stage, type, data) {
    data = data || {};
    var now = Date.now(),
      e = {
        id:
          documentId +
          ":" +
          String(now).padStart(14, "0") +
          ":" +
          String(counter++ % 1000000).padStart(6, "0"),
        documentId: documentId,
        runId: runId,
        stage: stage,
        type: type,
        at: now,
        ms: data.ms === undefined ? null : Math.round(data.ms),
        counts: data.counts || {},
        sample: data.sample === undefined ? null : small(data.sample, 0),
        message: data.message || "",
        place: data.place || null,
        /* the checkpoint in the code that reported last, see code.js */
        code: data.code || SB.code.last(runId)
      };
    if (documentId) buffer.push(e);
    deliver(e);
    if (channel) channel.postMessage({ event: e });
    if (!writing) writing = Promise.resolve().then(write);
    return e;
  };
  async function write() {
    while (buffer.length) {
      var groups = new Map();
      buffer.splice(0).forEach(function (e) {
        if (!groups.has(e.documentId)) groups.set(e.documentId, []);
        groups.get(e.documentId).push(e);
      });
      for (var g of groups) {
        /* A deleted document needs no events. */
        try {
          await SB.db.putFor(g[0], "events", g[1]);
        } catch (err) {
          if (err.code !== "gone") console.error("Events were not saved:", err);
        }
      }
    }
    writing = null;
  }
  ev.flush = function () {
    return writing || Promise.resolve();
  };
  ev.on = function (fn, want) {
    var l = { fn: fn, want: want || {} };
    listeners.push(l);
    return function () {
      listeners = listeners.filter(function (x) {
        return x !== l;
      });
    };
  };
  ev.list = async function (documentId, runId) {
    await ev.flush();
    return (await SB.db.getAllBy("events", "documentId", documentId))
      .filter(function (e) {
        return !runId || e.runId === runId;
      })
      .sort(function (a, b) {
        return a.id < b.id ? -1 : 1;
      });
  };
  ev.placeOf = function (chunk) {
    return {
      unit: chunk.unit,
      n: chunk.page,
      label: (chunk.documentName ? chunk.documentName + ", " : "") + SB.rag.place(chunk),
      chunkId: chunk.id,
      chunk: chunk.index,
      picture: chunk.picture || null
    };
  };

  /* ================= Generation runs ================= */
  /* documentId may be null: the run is then shown live but not saved.
     quiet: the run is saved, but does not open the panel or take it over.
     calm: shown if the panel is open, but does not open it. */
  ev.run = function (opts) {
    var id = crypto.randomUUID(),
      doc = opts.documentId || null,
      start = Date.now(),
      used = new Set(),
      over = false;
    var row = {
      id: id,
      documentId: doc,
      feature: opts.feature,
      title: opts.title,
      startedAt: start,
      endedAt: null,
      status: "running",
      counts: {},
      message: ""
    };
    function save() {
      if (doc)
        SB.db
          .putFor(doc, "runs", [Object.assign({}, row)])
          .then(function () {
            ev.documentChanged(doc);
          })
          .catch(function (e) {
            if (e.code !== "gone") console.error("The run was not saved:", e);
          });
    }
    function tell(stage, type, data) {
      return ev.emit(doc, id, stage, type, data);
    }
    function finish(status, type, data) {
      if (over) return;
      over = true;
      row.status = status;
      row.endedAt = Date.now();
      row.counts = data.counts || {};
      row.message = data.message || "";
      tell("generate", type, Object.assign({ ms: row.endedAt - start }, data));
      save();
    }
    tell("generate", "start", {
      sample: {
        feature: opts.feature,
        title: opts.title,
        quiet: opts.quiet ? 1 : 0,
        calm: opts.calm ? 1 : 0
      },
      message: opts.title
    });
    save();
    return {
      id: id,
      code: SB.code.trace({ documentId: doc, runId: id }),
      use: function (chunks, why) {
        tell("use", "start", { counts: { total: chunks.length }, message: why || "" });
        chunks.forEach(function (c, i) {
          used.add(c.id);
          tell("use", "progress", {
            counts: { done: i + 1, total: chunks.length },
            place: ev.placeOf(c),
            sample: c.text.slice(c.overlap || 0)
          });
        });
        tell("use", "end", { ms: Date.now() - start, counts: { total: chunks.length } });
      },
      /* One named stage: var s = run.stage("retrieve", input); s.end({ output, scores, model, counts, message }) or s.skip(why) or s.fail(error) */
      stage: function (name, input) {
        var from = Date.now();
        tell(name, "start", { sample: { input: input } });
        return {
          end: function (d) {
            tell(name, "end", {
              ms: Date.now() - from,
              counts: d.counts,
              message: d.message,
              sample: { input: input, output: d.output, scores: d.scores || null, model: d.model || null }
            });
          },
          skip: function (why) {
            tell(name, "skip", { ms: Date.now() - from, message: why, sample: { input: input } });
          },
          fail: function (e) {
            tell(name, "error", { ms: Date.now() - from, message: e.message, sample: { input: input } });
          }
        };
      },
      /* The AI service calls this. kind: ask, wait, fallback */
      note: function (text, kind) {
        if (!over) tell("generate", "note", { message: text, sample: { kind: kind || "note" } });
      },
      progress: function (done, total, text) {
        tell("generate", "progress", { counts: { done: done, total: total }, message: text || "" });
      },
      end: function (data) {
        data = data || {};
        finish(
          "done",
          "end",
          Object.assign({}, data, { counts: Object.assign({ chunksUsed: used.size }, data.counts) })
        );
      },
      fail: function (e) {
        finish(e.code === "cancelled" ? "cancelled" : "failed", "error", {
          message: e.message,
          sample: e.detail || undefined
        });
      }
    };
  };

  ev.onDocument = function (fn) {
    docListeners.push(fn);
    return function () {
      docListeners = docListeners.filter(function (x) {
        return x !== fn;
      });
    };
  };
  ev.documentChanged = function (id) {
    changed(id);
    if (channel) channel.postMessage({ documentId: id });
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
