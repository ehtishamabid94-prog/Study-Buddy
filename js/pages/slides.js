/* Slides page: outline first, then slides, an editor, present mode and a PowerPoint file.
   Saved in "results": { type: "slides", stage: "outline" | "ready", title, about, audience, theme, language, slides, ... }
   Each slide is described in shared/slidekit.js. While it waits to be written it has pending: true and brief. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    K = SB.slides,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main");
  function $(id) {
    return document.getElementById(id);
  }
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }
  function urdu(t) {
    return /[\u0600-\u06ff]/.test(t || "");
  }
  var AUDIENCE = [
    ["self", "My own revision", "the student who wrote these notes, for revision"],
    ["class", "Classmates", "classmates who study the same subject"],
    [
      "teacher",
      "Teacher or examiner",
      "a teacher or examiner who marks the talk, so be exact and use the right terms"
    ],
    ["new", "Beginners", "people who are new to the subject, so explain every term in simple words"]
  ];
  var src = null,
    deck = null,
    at = null,
    view = "",
    job = null,
    turn = 0,
    loadedId = null,
    reloadDue = false,
    form = { kind: "all", topic: "", count: 10, audience: "class", theme: "midnight" };
  main.innerHTML = '<div id="d-head"></div><div id="d-status"></div><div id="d-body"></div>';

  /* ================= What the AI is asked for ================= */
  var text = function (max, min) {
      return { type: "string", minLength: min === undefined ? 1 : min, maxLength: max };
    },
    arr = function (item, min, max) {
      return { type: "array", minItems: min, maxItems: max, items: item };
    };
  var obj = function (props) {
    return { type: "object", required: Object.keys(props), properties: props };
  };
  var PARTS = {
    title: [{ text: text(200) }, '"text" is one line that says what the talk is about'],
    section: [{ text: text(220) }, '"text" is one sentence that introduces this part'],
    points: [{ points: arr(text(170), 2, 6) }, '3 to 5 "points", each at most 12 words'],
    two: [
      {
        left: obj({ heading: text(60), points: arr(text(150), 1, 5) }),
        right: obj({ heading: text(60), points: arr(text(150), 1, 5) })
      },
      "two sides to compare, each with a short heading and 2 to 4 points of at most 9 words"
    ],
    table: [
      { table: obj({ columns: arr(text(50), 2, 4), rows: arr(arr(text(110, 0), 2, 4), 2, 7) }) },
      "a table with 2 to 4 columns and 2 to 6 rows; the first column names what is compared; cells have at most 7 words"
    ],
    process: [
      { steps: arr(obj({ name: text(50), text: text(150) }), 3, 6) },
      "3 to 6 steps in the right order, a name of 1 to 3 words and a text of at most 10 words"
    ],
    chart: [
      {
        chart: obj({
          kind: { type: "string", enum: ["bar", "line", "share"] },
          unit: text(60, 0),
          items: arr(obj({ label: text(40), value: { type: "number" } }), 2, 8)
        }),
        text: text(170)
      },
      'numbers copied exactly from the document, all in the same unit; "unit" says what they measure; "line" for change over time, "share" for parts of one whole, otherwise "bar"; "text" is what the chart shows, in at most 14 words'
    ],
    quote: [
      { quote: text(260) },
      '"quote" is one important sentence copied word for word from the document, at most 25 words, in the language of the document'
    ],
    summary: [{ points: arr(text(140), 3, 6) }, '3 to 6 "points" to remember, each at most 10 words']
  };
  function numbers(t) {
    return (String(t).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (x) {
      return Number(x.replace(/,/g, ""));
    });
  }
  /* A chart is only offered when some passage holds several real numbers. */
  function hasNumbers(list) {
    return list.some(function (p) {
      var n = new Set(numbers(p.text));
      return (
        n.size >= 3 &&
        Array.from(n).some(function (x) {
          return x >= 10 || x % 1;
        })
      );
    });
  }
  function who() {
    return AUDIENCE.filter(function (a) {
      return a[0] === (deck ? deck.audience : form.audience);
    })[0][2];
  }
  function clean(t) {
    return String(t == null ? "" : t)
      .replace(/\s*[\[(]\s*S\s*\d+[^\])]*[\])]/gi, "")
      .replace(/\*\*|^#+\s*/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function deep(v) {
    if (typeof v === "string") return clean(v);
    if (Array.isArray(v)) return v.map(deep);
    if (v && typeof v === "object") {
      var o = {};
      Object.keys(v).forEach(function (k) {
        o[k] = deep(v[k]);
      });
      return o;
    }
    return v;
  }
  function blank(layout, title) {
    return {
      id: crypto.randomUUID(),
      layout: layout,
      flip: false,
      title: title || "",
      notes: "",
      sources: []
    };
  }
  function labelOf(id) {
    return K.LAYOUTS.filter(function (l) {
      return l.id === id;
    })[0].label;
  }
  function docName() {
    return src.doc.name;
  }
  function pick() {
    return deck.topic ? S.topic(src, deck.topic).list : src.passages;
  }

  /* ---------- Step 1: the outline ---------- */
  async function plan() {
    var about,
      topic = form.kind === "topic";
    $("d-problem").textContent = "";
    try {
      about = topic ? S.topic(src, form.topic) : { label: "", list: src.passages };
      if (!about.list.length) throw new Error("This document has no text to use.");
    } catch (e) {
      $("d-problem").textContent = e.message;
      if (topic) $("d-topic").focus();
      return;
    }
    var control = new AbortController(),
      run = SB.events.run({ documentId: src.doc.id, feature: "slides", title: "Planning a presentation" });
    job = { control: control };
    lock();
    status("Planning the outline", "You check the outline before any slide is written.");
    var code = run.code.enter("slides.plan", SB.code.count(form.count, "slide") + " wanted");
    try {
      var n = form.count,
        charts = hasNumbers(about.list),
        kinds = K.LAYOUTS.map(function (l) {
          return l.id;
        }).filter(function (l) {
          return l !== "chart" || charts;
        }),
        lang = (await ai.getSettings()).language;
      var o = {
        schema: obj({
          title: text(110),
          slides: arr(
            obj({
              layout: { type: "string", enum: kinds },
              title: text(110),
              brief: text(260),
              source: text(60, 0)
            }),
            Math.max(3, Math.ceil(n * 0.7)),
            n + 4
          )
        }),
        language: lang,
        signal: control.signal,
        run: run,
        label: "Planning a presentation",
        temperature: 0.3,
        maxTokens: 1000 + n * 95,
        system:
          'You plan clear presentations. Use only facts from the document. "source" holds the markers of the passages a slide needs, such as "S12, S13". Put no markers anywhere else.',
        prompt:
          "Plan a presentation with exactly " +
          n +
          " slides" +
          (topic ? ", only about this topic: " + about.label.slice(0, 200) : " about the whole document") +
          ". The audience: " +
          AUDIENCE.filter(function (a) {
            return a[0] === form.audience;
          })[0][2] +
          '. "title" names the slide in at most 7 words. "brief" says in at most 18 words what the slide must cover. Slide 1 has the layout "title" and the last slide "summary". For the others vary the layout and choose what fits the content: "points" for facts, "two" to set two things against each other, "table" to compare several things, "process" for steps in order, "quote" for one sentence worth remembering' +
          (n >= 10 ? ', "section" to open a new part' : "") +
          (charts ? ', "chart" only where one passage has at least three numbers in the same unit' : "") +
          ". Never use the same layout three times in a row. Every slide covers something new, in the order of the document."
      };
      var list = S.spread(about.list, await ai.documentRoom(o));
      if (list.length < about.list.length)
        run.note("The document is long, so the outline is planned from passages spread over it");
      code.at(
        "passages chosen",
        SB.code.count(about.list.length, "passage"),
        SB.code.count(list.length, "passage") + " fit in one request"
      );
      run.use(S.chunksOf(list), "for the outline");
      var r = await ai.generateJSON(Object.assign({ document: S.write(list) }, o)),
        slides = r.data.slides.map(function (x) {
          var s = blank(x.layout, clean(x.title).slice(0, 110));
          s.brief = clean(x.brief);
          s.pending = true;
          s.sources = S.sourcesOf(x.source, s.title + " " + s.brief, list);
          return s;
        });
      while (slides.length > n) slides.splice(slides.length - 2, 1);
      slides[0].layout = "title";
      slides[slides.length - 1].layout = "summary";
      code.at("outline built", r.model, SB.code.count(slides.length, "slide"));
      deck = {
        id: src.doc.id + ":slides:" + crypto.randomUUID(),
        documentId: src.doc.id,
        type: "slides",
        stage: "outline",
        title: clean(r.data.title),
        topic: topic ? about.label : "",
        audience: form.audience,
        theme: form.theme,
        language: lang,
        slides: slides,
        provider: r.provider,
        model: r.model,
        createdAt: Date.now(),
        runId: run.id
      };
      await save();
      code.end("outline saved", deck.title, SB.code.count(slides.length, "slide"));
      run.end({
        message: "Outline ready with " + C.count(slides.length, "slide"),
        counts: { slides: slides.length }
      });
      $("d-status").replaceChildren();
      job = null;
      show("outline");
      $("o-title").focus();
      if (slides.length < n)
        ui.toast(
          "The AI planned " + slides.length + " slides instead of " + n + ". You can add more.",
          "warn",
          12
        );
    } catch (e) {
      stopped(run, e, plan, "No outline was made.");
    } finally {
      done();
    }
  }

  /* ---------- Step 2: the slides, a few at a time ---------- */
  function group(list) {
    var out = [];
    list.forEach(function (s, i) {
      if (i % 4 === 0) out.push([]);
      out[out.length - 1].push(s);
    });
    return out;
  }
  /* The cited passages first, then the best matches for each slide in turn, while they fit. */
  function passagesFor(slides, list, room) {
    var on = new Set(),
      sum = 0,
      add = function (p) {
        if (!p || on.has(p) || sum + S.cost(p) > room) return;
        on.add(p);
        sum += S.cost(p);
      };
    slides.forEach(function (s) {
      s.sources.forEach(function (x) {
        add(
          src.passages.filter(function (p) {
            return p.n === x.n && p.text === x.text;
          })[0]
        );
      });
    });
    var best = slides.map(function (s) {
      return s.layout === "title" || s.layout === "section" ? [] : S.match(list, s.title + " " + s.brief);
    });
    for (var i = 0; i < 12; i++)
      best.forEach(function (b) {
        if (b[i]) add(b[i].passage);
      });
    if (on.size < 3) list.slice(0, 6).forEach(add);
    return Array.from(on).sort(function (a, b) {
      return a.id - b.id;
    });
  }
  async function write() {
    var d = deck,
      todo = d.slides.filter(function (s) {
        return s.pending;
      });
    if (!todo.length || job) return;
    var control = new AbortController(),
      run = SB.events.run({ documentId: src.doc.id, feature: "slides", title: "Writing slides" });
    job = { control: control };
    d.stage = "ready";
    show("editor");
    lock();
    status("Writing the slides", "Slides appear as soon as they are ready.");
    var code = run.code.enter("slides.write", SB.code.count(todo.length, "slide") + " to write");
    try {
      await save();
      var list = pick(),
        groups = group(todo),
        finished = 0;
      for (var g = 0; g < groups.length; g++) {
        var part = groups[g],
          props = {};
        part.forEach(function (s, i) {
          props["s" + (i + 1)] = obj(
            Object.assign({}, PARTS[s.layout][0], { notes: text(1200), source: text(60, 0) })
          );
        });
        var o = {
          schema: obj(props),
          language: d.language,
          signal: control.signal,
          run: run,
          label: "Writing slides",
          temperature: 0.35,
          maxTokens: 900 + part.length * 420,
          system:
            'You write presentation slides. Use only facts from the document. Slides hold few words: short phrases, no full stops at the end of points. The details go in "notes": 2 to 4 plain sentences the speaker can say. "source" holds the markers of the passages used, such as "S12, S13". Put no markers anywhere else.',
          prompt:
            'The presentation is called "' +
            d.title +
            '". The audience: ' +
            who() +
            ". Write these " +
            part.length +
            " slides:\n" +
            part
              .map(function (s, i) {
                return (
                  "s" +
                  (i + 1) +
                  ', "' +
                  s.title +
                  '". It covers: ' +
                  (s.brief || s.title) +
                  ". Content: " +
                  PARTS[s.layout][1] +
                  "."
                );
              })
              .join("\n")
        };
        var room = Math.min(2700, await ai.documentRoom(o)),
          some = passagesFor(part, list, room);
        status("Writing slides " + (finished + 1) + " to " + (finished + part.length) + " of " + todo.length);
        code.at(
          "passages chosen",
          SB.code.count(part.length, "slide"),
          SB.code.count(some.length, "passage")
        );
        run.use(S.chunksOf(some), "for " + C.count(part.length, "slide"));
        var r = await ai.generateJSON(Object.assign({ document: S.write(some) }, o));
        part.forEach(function (s, i) {
          fill(s, deep(r.data["s" + (i + 1)]), some, run);
          s.flip = d.slides.indexOf(s) % 2 === 1;
        });
        finished += part.length;
        d.model = r.model;
        d.provider = r.provider;
        await save();
        code.at(
          "slides filled and saved",
          SB.code.count(part.length, "slide"),
          finished + " of " + todo.length + " written"
        );
        run.progress(finished, todo.length, finished + " of " + C.count(todo.length, "slide") + " written");
        if (deck === d) {
          rail();
          if (
            part.some(function (s) {
              return s.id === at;
            })
          )
            stage();
        }
      }
      code.end("presentation finished", d.title, SB.code.count(d.slides.length, "slide"));
      run.end({
        message: "Presentation finished with " + C.count(d.slides.length, "slide"),
        counts: { slides: d.slides.length }
      });
      $("d-status").replaceChildren();
    } catch (e) {
      stopped(
        run,
        e,
        write,
        d.slides.some(function (s) {
          return !s.pending;
        })
          ? "The finished slides are saved. You can write the rest later."
          : "Your outline is saved."
      );
    } finally {
      done();
      if (deck === d && view === "editor") {
        rail();
        stage();
        fields();
      }
    }
  }
  function fill(s, a, list, run) {
    var n = deck.slides.indexOf(s) + 1;
    ["text", "points", "left", "right", "table", "steps", "quote"].forEach(function (k) {
      if (a[k] !== undefined) s[k] = a[k];
    });
    s.notes = a.notes;
    var found = S.sourcesOf(a.source, s.title + " " + s.notes, list);
    if (found.length) s.sources = found;
    delete s.pending;
    if (s.table)
      s.table.rows = s.table.rows.map(function (r) {
        return s.table.columns.map(function (c, i) {
          return r[i] || "";
        });
      });
    if (a.chart) {
      /* Only numbers that really stand in the document are drawn, and the page they come from is a source. */
      var want = a.chart.items,
        score = list
          .map(function (p) {
            var have = numbers(p.text);
            return {
              p: p,
              have: have,
              hits: want.filter(function (x) {
                return have.indexOf(x.value) >= 0 || have.indexOf(-x.value) >= 0;
              }).length
            };
          })
          .sort(function (x, y) {
            return y.hits - x.hits;
          })[0],
        good = want.filter(function (x) {
          return (
            score && (score.have.indexOf(x.value) >= 0 || (x.value < 0 && score.have.indexOf(-x.value) >= 0))
          );
        });
      if (good.length >= 2) {
        s.chart = {
          kind: good.length < want.length && a.chart.kind === "share" ? "bar" : a.chart.kind,
          unit: a.chart.unit,
          items: good
        };
        if (good.length < want.length)
          run.note(
            "Slide " +
              n +
              ": " +
              C.count(want.length - good.length, "number") +
              " left out, not found in the document"
          );
        if (
          !s.sources.some(function (x) {
            return x.n === score.p.n;
          })
        )
          s.sources = [S.asSource(score.p)].concat(s.sources).slice(0, 3);
      } else {
        s.layout = "points";
        s.points = sentences(s.notes, 4);
        delete s.text;
        run.note(
          "Slide " + n + " is a points slide, because the numbers for its chart are not in the document"
        );
      }
    }
    if (s.quote) {
      var q = K.plain(s.quote),
        hit = list.filter(function (p) {
          return (" " + K.plain(p.text) + " ").indexOf(" " + q + " ") >= 0;
        })[0];
      if (hit)
        s.sources = [S.asSource(hit)]
          .concat(
            s.sources.filter(function (x) {
              return x.n !== hit.n;
            })
          )
          .slice(0, 3);
      else
        run.note(
          "Slide " + n + ": the sentence is not word for word in the document, so it has no quotation marks"
        );
    }
  }
  function sentences(t, n) {
    return (t.match(/[^.!?۔]+[.!?۔]*/g) || [t])
      .map(function (x) {
        return x.trim().replace(/[.۔]$/, "");
      })
      .filter(Boolean)
      .slice(0, n);
  }

  function stopped(run, e, again, kept) {
    run.fail(e);
    if (e.code === "gone") return;
    if (!e.code) console.error(e);
    var st = ai.errorState(e, again);
    if (e.code === "cancelled") {
      st.kind = "empty";
      st.icon = "pause";
      st.title = "Stopped";
      st.text = kept;
    } else st.text = (st.text ? st.text + " " : "") + kept;
    if (e.code === "cancelled" && again === write) st.actions = [];
    ui.state($("d-status"), st);
  }
  function done() {
    job = null;
    lock();
    if (view !== "new") saved().catch(fail);
    if (reloadDue) {
      reloadDue = false;
      load();
    }
  }
  function lock() {
    ["d-form", "o-form", "e-panel", "e-tools"].forEach(function (i) {
      if ($(i)) $(i).inert = !!job;
    });
    if ($("d-saved")) $("d-saved").inert = !!job;
  }
  function status(a, b) {
    if ($("d-now")) {
      $("d-now").textContent = a;
      return;
    }
    $("d-status").innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="d-now" role="status"></strong><p class="hint">' +
      esc(b || "") +
      '</p></div><button type="button" class="btn btn-quiet" id="d-stop">Stop</button></div>';
    $("d-now").textContent = a;
    $("d-stop").addEventListener("click", function () {
      if (job) job.control.abort();
    });
  }

  /* ================= Page ================= */
  async function load() {
    var mine = ++turn;
    try {
      var id = await SB.documents.getActiveId(),
        d = id && (await db.get("documents", id));
      if (mine !== turn) return;
      if (!d || d.status !== "ready") {
        src = deck = null;
        loadedId = null;
        view = "";
        $("d-head").innerHTML =
          '<header class="set-head sum-head"><h1>Slides</h1><p>Turn your notes into a presentation you can edit, present and download.</p></header>';
        $("d-status").replaceChildren();
        var any = (await db.getAll("documents")).some(function (x) {
          return x.status === "ready";
        });
        if (mine !== turn) return;
        ui.state($("d-body"), {
          kind: "empty",
          icon: "presentation",
          title: any ? "Choose a document" : "No document yet",
          text: any
            ? "Pick the active document in the bar at the top."
            : "Upload your notes first. The slides use only what they say.",
          actions: [{ label: "Open Library", href: SB.url("library") }]
        });
        return;
      }
      if (id !== loadedId) {
        $("d-status").replaceChildren();
        deck = null;
        at = null;
        undo.length = 0;
        form.kind = "all";
        form.topic = "";
      }
      src = await S.load(id);
      if (mine !== turn) return;
      if (loadedId === id) {
        await saved();
        return;
      }
      loadedId = id;
      var all = await list();
      if (mine !== turn) return;
      if (all[0]) open(all[0]);
      else show("new");
    } catch (e) {
      console.error(e);
      if (mine === turn)
        ui.state($("d-body"), {
          kind: "error",
          title: "The Slides page could not be opened",
          text: e.message,
          actions: [{ label: "Try again", onClick: load }]
        });
    }
  }
  function list() {
    return db.getAllBy("results", "documentId", src.doc.id).then(function (r) {
      return r
        .filter(function (x) {
          return x.type === "slides";
        })
        .sort(function (a, b) {
          return b.createdAt - a.createdAt;
        });
    });
  }
  function open(d) {
    deck = d;
    at = d.slides[0] ? d.slides[0].id : null;
    undo.length = 0;
    tag = "";
    show(d.stage === "outline" ? "outline" : "editor");
  }
  function show(v) {
    view = v;
    $("d-body").className = "is-" + v;
    if (v === "new") maker();
    if (v === "outline") outline();
    if (v === "editor") editor();
    if (deck && JSON.stringify(deck.slides).match(/[\u0600-\u06ff]/)) ui.loadUrduFont();
    lock();
    saved().catch(fail);
  }
  async function saved() {
    if (!src || !$("d-saved")) return;
    var all = await list();
    if (!$("d-saved")) return;
    $("d-saved").innerHTML =
      all.length && (view === "new" || all.length > 1)
        ? '<span class="sr">Saved presentations</span>' +
          all
            .map(function (r) {
              return (
                '<button type="button" data-deck="' +
                esc(r.id) +
                '" aria-pressed="' +
                !!(view !== "new" && deck && deck.id === r.id) +
                '" dir="auto">' +
                esc(r.title) +
                "<span>" +
                (r.stage === "outline" ? "outline" : C.count(r.slides.length, "slide")) +
                "</span></button>"
              );
            })
            .join("")
        : "";
  }
  /* Writes soon after the last change, and at once when the page closes. */
  var timer = 0,
    dirty = null;
  async function save() {
    clearTimeout(timer);
    var d = dirty || deck;
    dirty = null;
    if (d) await db.putFor(d.documentId, "results", [d]);
  }
  function later() {
    if (dirty && dirty !== deck) save().catch(fail);
    dirty = deck;
    clearTimeout(timer);
    timer = setTimeout(function () {
      save().catch(function (e) {
        ui.toast("Your change could not be saved. " + e.message, "error");
      });
    }, 250);
  }
  addEventListener("pagehide", function () {
    if (dirty) save();
  });

  function swatches(name, value) {
    return K.THEMES.map(function (t) {
      var show = { title: "Aa", text: "", layout: "title", id: "x", sources: [] };
      return (
        '<label class="choice"><input type="radio" name="' +
        name +
        '" value="' +
        t.id +
        '"' +
        (value === t.id ? " checked" : "") +
        '><span class="choice-body"><span class="th" aria-hidden="true">' +
        K.html(K.plan(show, { theme: t.id })) +
        "</span><strong>" +
        t.name +
        '</strong></span><span class="tick">' +
        SB.icon("check", 16) +
        "</span></label>"
      );
    }).join("");
  }
  function maker() {
    var hs = Array.from(
      new Set(
        src.headings.map(function (h) {
          return h.text;
        })
      )
    ).slice(0, 300);
    $("d-head").innerHTML =
      '<header class="set-head sum-head"><h1>Slides</h1><p>' +
      esc(docName()) +
      '</p></header><div class="map-saved deck-saved" id="d-saved"></div>';
    $("d-body").innerHTML =
      '<form class="sum-form deck-form" id="d-form" novalidate><div class="fc-row"><fieldset class="sum-scope deck-pick"><legend class="field-label">About</legend><div class="tabs">' +
      [
        ["all", "Whole document"],
        ["topic", "One topic"]
      ]
        .map(function (o) {
          return (
            '<label><input type="radio" name="kind" value="' +
            o[0] +
            '"' +
            (form.kind === o[0] ? " checked" : "") +
            "><span>" +
            o[1] +
            "</span></label>"
          );
        })
        .join("") +
      '</div></fieldset><div id="d-topicbox"' +
      (form.kind === "topic" ? "" : " hidden") +
      '><label class="field-label" for="d-topic">Topic</label><input class="input" id="d-topic" list="d-heads" maxlength="200" autocomplete="off" placeholder="Topic or heading" aria-describedby="d-problem"><datalist id="d-heads">' +
      hs
        .map(function (h) {
          return '<option value="' + esc(h) + '"></option>';
        })
        .join("") +
      "</datalist></div></div>" +
      '<div class="fc-row"><div class="deck-count"><label class="field-label" for="d-count">Number of slides: <output id="d-out"></output></label><input type="range" id="d-count" min="5" max="20" step="1"></div><div><label class="field-label" for="d-audience">Audience</label><select class="input" id="d-audience">' +
      AUDIENCE.map(function (a) {
        return '<option value="' + a[0] + '">' + a[1] + "</option>";
      }).join("") +
      "</select></div></div>" +
      '<fieldset><legend class="field-label">Slide theme</legend><div class="deck-themes">' +
      swatches("theme", form.theme) +
      '</div></fieldset><p class="sum-problem" id="d-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">' +
      SB.icon("list-ordered", 20) +
      'Plan the outline</button><p class="hint" id="d-cost"></p></div></form>';
    var f = $("d-form"),
      read = function () {
        form.kind = f.elements.kind.value;
        form.topic = $("d-topic").value;
        form.count = +$("d-count").value;
        form.audience = $("d-audience").value;
        form.theme = f.elements.theme.value;
        $("d-out").textContent = form.count;
        $("d-topicbox").hidden = form.kind !== "topic";
        $("d-cost").textContent =
          "You check the outline first. The outline takes 1 AI request, the slides about " +
          Math.ceil(form.count / 4) +
          " more.";
      };
    $("d-topic").value = form.topic;
    $("d-count").value = form.count;
    $("d-audience").value = form.audience;
    read();
    f.addEventListener("input", read);
    f.addEventListener("change", function (e) {
      read();
      if (e.target.name === "kind") {
        $("d-problem").textContent = "";
        if (form.kind === "topic") $("d-topic").focus();
      }
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (job) return;
      read();
      plan().catch(function (x) {
        done();
        fail(x);
      });
    });
  }
  function options(value, list) {
    return (list || K.LAYOUTS)
      .map(function (l) {
        return (
          '<option value="' + l.id + '"' + (l.id === value ? " selected" : "") + ">" + l.label + "</option>"
        );
      })
      .join("");
  }

  /* ---------- Outline ---------- */
  function outline() {
    $("d-head").innerHTML =
      '<header class="deck-head"><div><h1>Check the outline</h1><p>' +
      esc(docName()) +
      '</p></div><button type="button" class="btn btn-ink" data-do="new">' +
      SB.icon("plus", 18) +
      'New presentation</button></header><div class="map-saved deck-saved" id="d-saved"></div>';
    $("d-body").innerHTML =
      '<form id="o-form" novalidate><label class="field-label" for="o-title">Presentation title</label><input class="input o-big" id="o-title" maxlength="110" dir="auto"><ol class="o-list" id="o-list"></ol><div class="btn-row"><button type="button" class="btn btn-quiet" data-do="o-add">' +
      SB.icon("plus", 18) +
      'Add a slide</button></div><p class="sum-problem" id="o-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">' +
      SB.icon("check-check", 20) +
      '<span id="o-go"></span></button><button type="button" class="btn btn-quiet" data-do="drop">' +
      SB.icon("trash-2", 18) +
      'Delete outline</button><p class="hint">Nothing is written until you approve. Change, move, add or delete slides first.</p></div></form>';
    $("o-title").value = deck.title;
    rows();
    $("o-form").addEventListener("input", function (e) {
      var li = e.target.closest("li");
      if (e.target.id === "o-title") deck.title = e.target.value;
      else if (li) {
        var s = deck.slides[+li.getAttribute("data-i")];
        s[e.target.getAttribute("data-o")] = e.target.value;
        if (e.target.getAttribute("data-o") === "layout") li.className = "l-" + s.layout;
      }
      later();
    });
    $("o-form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (job) return;
      var bad = deck.slides.findIndex(function (s) {
          return !s.title.trim();
        }),
        p = $("o-problem");
      p.textContent = "";
      if (!deck.title.trim()) {
        p.textContent = "Give the presentation a title.";
        $("o-title").focus();
        return;
      }
      if (deck.slides.length < 1) {
        p.textContent = "Add at least one slide.";
        return;
      }
      if (bad >= 0) {
        p.textContent = "Slide " + (bad + 1) + " needs a title.";
        $("o-list").children[bad].querySelector("input").focus();
        return;
      }
      deck.title = deck.title.trim();
      at = deck.slides[0].id;
      write().catch(function (x) {
        done();
        fail(x);
      });
    });
  }
  function rows(focus) {
    var n = deck.slides.length;
    $("o-go").textContent = "Approve and write " + C.count(n, "slide");
    $("o-list").innerHTML = deck.slides
      .map(function (s, i) {
        return (
          '<li data-i="' +
          i +
          '" class="l-' +
          s.layout +
          '"><b aria-hidden="true">' +
          (i + 1) +
          '</b><div class="o-main"><label><span class="sr">Title of slide ' +
          (i + 1) +
          '</span><input class="input" data-o="title" maxlength="110" dir="auto" value="' +
          esc(s.title) +
          '" placeholder="Slide title"></label><label><span class="sr">What slide ' +
          (i + 1) +
          ' covers</span><textarea class="input" data-o="brief" maxlength="300" rows="2" dir="auto" placeholder="What this slide covers">' +
          esc(s.brief) +
          '</textarea></label></div><div class="o-side"><label><span class="sr">Layout of slide ' +
          (i + 1) +
          '</span><select class="input" data-o="layout">' +
          options(s.layout) +
          '</select></label><div class="o-acts"><button type="button" class="icon-btn" data-do="o-up" aria-label="Move slide ' +
          (i + 1) +
          ' up"' +
          (i ? "" : " disabled") +
          ">" +
          SB.icon("arrow-up", 20) +
          '</button><button type="button" class="icon-btn" data-do="o-down" aria-label="Move slide ' +
          (i + 1) +
          ' down"' +
          (i < n - 1 ? "" : " disabled") +
          ">" +
          SB.icon("arrow-down", 20) +
          '</button><button type="button" class="icon-btn" data-do="o-del" aria-label="Delete slide ' +
          (i + 1) +
          '">' +
          SB.icon("trash-2", 20) +
          "</button></div></div></li>"
        );
      })
      .join("");
    if (focus) {
      var li = $("o-list").children[focus[0]],
        b = li && li.querySelector(focus[1]);
      if (b && b.disabled) b = li.querySelector(".o-acts button:not(:disabled)");
      if (b) b.focus();
    }
  }

  /* ---------- Editor ---------- */
  function now() {
    return deck.slides.filter(function (s) {
      return s.id === at;
    })[0];
  }
  function editor() {
    if (!now() && deck.slides[0]) at = deck.slides[0].id;
    $("d-head").innerHTML =
      '<header class="deck-head"><div><h1 dir="auto" id="e-name"></h1><p>' +
      esc(docName()) +
      '</p></div><div class="btn-row"><button type="button" class="btn btn-ink" data-do="present">' +
      SB.icon("monitor-play", 20) +
      'Present</button><button type="button" class="btn btn-ink" data-do="pptx">' +
      SB.icon("download", 20) +
      'PowerPoint</button><button type="button" class="btn btn-ink" data-do="new">' +
      SB.icon("plus", 20) +
      'New</button></div></header><div class="map-saved deck-saved" id="d-saved"></div>';
    $("d-body").innerHTML =
      '<div id="e-rest"></div><div class="desk"><nav class="rail" aria-label="Slides"><ol id="e-rail"></ol></nav><div class="deck-mid"><div id="e-stage"></div><div class="deck-tools" id="e-tools" role="toolbar" aria-label="Slide tools">' +
      [
        ["add", "plus", "Add a slide"],
        ["copy", "copy", "Duplicate slide"],
        ["up", "arrow-up", "Move slide earlier"],
        ["down", "arrow-down", "Move slide later"],
        ["del", "trash-2", "Delete slide"],
        ["undo", "undo-2", "Undo"]
      ]
        .map(function (t) {
          return (
            '<button type="button" class="icon-btn" data-do="' +
            t[0] +
            '" title="' +
            t[2] +
            '" aria-label="' +
            t[2] +
            '">' +
            SB.icon(t[1], 20) +
            "</button>"
          );
        })
        .join("") +
      '</div><div id="e-notes"></div></div><div class="deck-panel" id="e-panel"></div></div>';
    $("e-name").textContent = deck.title;
    rail();
    stage();
    fields();
  }
  function rail() {
    if (!$("e-rail")) return;
    var wait = deck.slides.filter(function (s) {
        return s.pending;
      }).length,
      top = $("e-rail").parentNode.scrollTop;
    $("e-rail").innerHTML = deck.slides
      .map(function (s, i) {
        return (
          '<li draggable="' +
          !job +
          '" data-i="' +
          i +
          '"><button type="button" class="thumb" data-slide="' +
          s.id +
          '"' +
          (s.id === at ? ' aria-current="true"' : "") +
          ' aria-label="Slide ' +
          (i + 1) +
          ": " +
          esc(s.title || "no title") +
          (s.pending ? ", not written yet" : "") +
          '"><b>' +
          (i + 1) +
          '</b><span aria-hidden="true">' +
          face(s, i) +
          "</span></button></li>"
        );
      })
      .join("");
    $("e-rail").parentNode.scrollTop = top;
    $("e-rest").innerHTML =
      wait && !job
        ? '<div class="callout callout-warn">' +
          SB.icon("info", 22) +
          "<div><strong>" +
          (wait === 1 ? "1 slide is" : wait + " slides are") +
          ' not written yet</strong><p><button type="button" class="btn" data-do="rest">Write the rest</button></p></div></div>'
        : "";
  }
  function face(s, i, editing) {
    return s.pending
      ? '<div class="sl sl-wait"><div>' +
          (job && editing ? '<span class="spinner"></span>' : "") +
          "<strong>" +
          esc(s.title) +
          "</strong><span>" +
          (job ? "Waiting to be written" : "Not written yet") +
          "</span></div></div>"
      : K.html(K.plan(s, deck, i + 1), editing);
  }
  function stage() {
    var s = now(),
      box = $("e-stage");
    if (!box) return;
    if (!s) {
      ui.state(box, {
        kind: "empty",
        icon: "presentation",
        title: "No slides left",
        text: "Add a slide to go on.",
        actions: [
          {
            label: "Add a slide",
            onClick: function () {
              act("add");
            }
          }
        ]
      });
      $("e-notes").replaceChildren();
      return;
    }
    var i = deck.slides.indexOf(s);
    box.innerHTML =
      '<div class="stage" role="group" aria-label="Slide ' +
      (i + 1) +
      " of " +
      deck.slides.length +
      '">' +
      face(s, i, true) +
      "</div>";
    tight(s, i);
    tools();
  }
  function tight(s, i) {
    var p = $("e-tight");
    if (p) p.hidden = s.pending || !K.plan(s, deck, i + 1).crowded;
  }
  function tools() {
    var i = deck.slides.indexOf(now()),
      set = function (k, off) {
        var b = main.querySelector('#e-tools [data-do="' + k + '"]');
        if (b) b.disabled = off;
      };
    set("up", i <= 0);
    set("down", i < 0 || i >= deck.slides.length - 1);
    set("copy", i < 0);
    set("del", i < 0);
    set("undo", !undo.length);
  }

  function area(label, path, value, more) {
    return (
      '<label class="field-label" for="f-' +
      path +
      '">' +
      label +
      '</label><textarea class="input" id="f-' +
      path +
      '" data-f="' +
      path +
      '" dir="auto" ' +
      (more || 'rows="3" maxlength="400"') +
      ">" +
      esc(value) +
      "</textarea>"
    );
  }
  function line(label, path, value, more, hide) {
    return (
      "<label" +
      (hide ? "" : ' class="field-label" for="f-' + path + '"') +
      ">" +
      (hide ? '<span class="sr">' + label + "</span>" : label + "</label>") +
      '<input class="input" id="f-' +
      path +
      '" data-f="' +
      path +
      '" dir="auto" autocomplete="off" ' +
      (more || 'maxlength="120"') +
      ' value="' +
      esc(value == null ? "" : value) +
      '">' +
      (hide ? "</label>" : "")
    );
  }
  function points(label, path, value) {
    return area(label, path, (value || []).join("\n"), 'data-lines rows="6" maxlength="1100"');
  }
  function fields() {
    var s = now(),
      box = $("e-panel");
    if (!box) return;
    var h =
      '<fieldset><legend class="field-label">Theme</legend><div class="deck-themes is-small">' +
      swatches("e-theme", deck.theme) +
      "</div></fieldset>";
    box.classList.toggle("is-empty", !s || !!s.pending);
    if (s && s.pending) h = '<p class="hint">You can edit this slide after it is written.</p>' + h;
    else if (s) {
      var more = "",
        t = s.table,
        c = s.chart;
      if (s.layout === "title" || s.layout === "section")
        more = area(
          s.layout === "title" ? "Subtitle" : "Introduction",
          "text",
          s.text || "",
          'rows="2" maxlength="220"'
        );
      if (s.layout === "points" || s.layout === "summary")
        more = points("Points, one on each line", "points", s.points);
      if (s.layout === "two")
        more = ["left", "right"]
          .map(function (k) {
            var x = s[k] || (s[k] = { heading: "", points: [] }),
              n = k === "left" ? "Left" : "Right";
            return (
              line(n + " heading", k + ".heading", x.heading, 'maxlength="60"') +
              points(n + " points, one on each line", k + ".points", x.points).replace('rows="6"', 'rows="4"')
            );
          })
          .join("");
      if (s.layout === "table")
        more =
          '<p class="field-label" id="t-cap">Table</p><div class="t-edit" role="group" aria-labelledby="t-cap" style="--n:' +
          t.columns.length +
          '">' +
          t.columns
            .map(function (v, i) {
              return line("Heading of column " + (i + 1), "table.columns." + i, v, 'maxlength="60"', true);
            })
            .join("") +
          t.rows
            .map(function (r, a) {
              return t.columns
                .map(function (_, i) {
                  return line(
                    "Row " + (a + 1) + ", column " + (i + 1),
                    "table.rows." + a + "." + i,
                    r[i],
                    'maxlength="120"',
                    true
                  );
                })
                .join("");
            })
            .join("") +
          '</div><div class="btn-row t-acts">' +
          [
            ["row+", "Add row", t.rows.length > 8],
            ["row-", "Remove last row", t.rows.length < 2],
            ["col+", "Add column", t.columns.length > 4],
            ["col-", "Remove last column", t.columns.length < 3]
          ]
            .map(function (b) {
              return (
                '<button type="button" class="btn btn-quiet" data-do="' +
                b[0] +
                '"' +
                (b[2] ? " disabled" : "") +
                ">" +
                b[1] +
                "</button>"
              );
            })
            .join("") +
          "</div>";
      if (s.layout === "process")
        more =
          '<p class="field-label">Steps</p>' +
          s.steps
            .map(function (x, i) {
              return (
                '<div class="st"><b aria-hidden="true">' +
                (i + 1) +
                "</b><div>" +
                line(
                  "Name of step " + (i + 1),
                  "steps." + i + ".name",
                  x.name,
                  'maxlength="60" placeholder="Name"',
                  true
                ) +
                '<label><span class="sr">Text of step ' +
                (i + 1) +
                '</span><textarea class="input" id="f-steps.' +
                i +
                '.text" data-f="steps.' +
                i +
                '.text" rows="2" maxlength="180" dir="auto">' +
                esc(x.text) +
                '</textarea></label></div><button type="button" class="icon-btn" data-do="st-" data-n="' +
                i +
                '" aria-label="Remove step ' +
                (i + 1) +
                '"' +
                (s.steps.length < 2 ? " disabled" : "") +
                ">" +
                SB.icon("x", 18) +
                "</button></div>"
              );
            })
            .join("") +
          '<button type="button" class="btn btn-quiet" data-do="st+"' +
          (s.steps.length > 5 ? " disabled" : "") +
          ">Add step</button>";
      if (s.layout === "chart")
        more =
          '<label class="field-label" for="f-chart.kind">Chart type</label><select class="input" id="f-chart.kind" data-f="chart.kind">' +
          options(K.chartData(s).items.length ? c.kind : "bar", [
            { id: "bar", label: "Bars" },
            { id: "line", label: "Line, for change over time" },
            { id: "share", label: "Ring, for parts of a whole" }
          ]) +
          "</select>" +
          line("What the numbers measure", "chart.unit", c.unit, 'maxlength="60"') +
          '<p class="field-label">Numbers</p>' +
          c.items
            .map(function (x, i) {
              return (
                '<div class="cv">' +
                line(
                  "Name of value " + (i + 1),
                  "chart.items." + i + ".label",
                  x.label,
                  'maxlength="40" placeholder="Name"',
                  true
                ) +
                line(
                  "Value " + (i + 1),
                  "chart.items." + i + ".value",
                  x.value,
                  'type="number" step="any" placeholder="0"',
                  true
                ) +
                '<button type="button" class="icon-btn" data-do="cv-" data-n="' +
                i +
                '" aria-label="Remove value ' +
                (i + 1) +
                '"' +
                (c.items.length < 3 ? " disabled" : "") +
                ">" +
                SB.icon("x", 18) +
                "</button></div>"
              );
            })
            .join("") +
          '<button type="button" class="btn btn-quiet" data-do="cv+"' +
          (c.items.length > 9 ? " disabled" : "") +
          ">Add number</button>" +
          (c.own
            ? '<p class="hint">You changed these numbers by hand. The notes of the slide say so.</p>'
            : "") +
          area("What it shows", "text", s.text || "", 'rows="2" maxlength="200"');
      if (s.layout === "quote")
        more =
          area("Quote", "quote", s.quote || "", 'rows="4" maxlength="320"') +
          '<p class="hint" id="q-note"></p>' +
          line("Name or source", "by", s.by || "");
      h =
        '<label class="field-label" for="e-layout">Layout</label><select class="input" id="e-layout">' +
        options(s.layout) +
        '</select><p class="deck-tight" id="e-tight" hidden>This slide is crowded, so its text is small. Move details to the notes.</p>' +
        area("Title", "title", s.title, 'rows="2" maxlength="140"') +
        more +
        h;
    }
    box.innerHTML = h;
    var n = $("e-notes");
    if (n)
      n.innerHTML =
        !s || s.pending
          ? ""
          : area("Speaker notes", "notes", s.notes || "", 'rows="5" maxlength="4000"') +
            '<div class="deck-src"><span>Sources</span>' +
            (s.sources.length
              ? s.sources
                  .map(function (x, k) {
                    return (
                      '<button type="button" class="src-link" data-src="' +
                      k +
                      '">' +
                      esc(x.label) +
                      "</button>"
                    );
                  })
                  .join(" ")
              : '<span class="no-cite">None, you wrote this slide</span>') +
            "</div>";
    main.querySelectorAll("#d-body [data-f]").forEach(function (e) {
      if (urdu(e.value)) e.classList.add("is-urdu");
    });
    quoteNote();
    if (s) tight(s, deck.slides.indexOf(s));
    lock();
  }
  function quoteNote() {
    var q = $("q-note"),
      s = now();
    if (q)
      q.textContent = K.exact(s)
        ? "These words are in your document, so they are shown in quotation marks."
        : "These exact words are not in the sources of this slide, so they have no quotation marks.";
  }

  /* ================= Editing ================= */
  var undo = [],
    tag = "";
  function remember(t) {
    if (t && t === tag) return;
    tag = t || "";
    undo.push(JSON.stringify({ slides: deck.slides, theme: deck.theme, at: at }));
    if (undo.length > 40) undo.shift();
  }
  function changed(all) {
    later();
    if (all) {
      rail();
      stage();
      fields();
    } else {
      stage();
      thumb();
    }
  }
  function thumb() {
    var i = deck.slides.indexOf(now()),
      b = $("e-rail").children[i];
    if (b) {
      b.querySelector("button > span").innerHTML = face(now(), i);
      b.querySelector("button").setAttribute(
        "aria-label",
        "Slide " + (i + 1) + ": " + (now().title || "no title")
      );
    }
  }
  function back() {
    if (!undo.length || job) return;
    var o = JSON.parse(undo.pop());
    tag = "";
    deck.slides = o.slides;
    deck.theme = o.theme;
    at = o.at;
    changed(true);
  }
  function put(s, path, value) {
    var k = path.split("."),
      o = s;
    while (k.length > 1) o = o[k.shift()];
    o[k[0]] = value;
  }
  main.addEventListener("input", function (e) {
    var p = e.target.getAttribute("data-f"),
      s = view === "editor" && deck && now();
    if (!p || !s) return;
    remember(s.id + p);
    var v = e.target.value;
    if (e.target.hasAttribute("data-lines"))
      v = v
        .split("\n")
        .map(function (x) {
          return x.replace(/^\s*[-•*]\s+/, "").trim();
        })
        .filter(Boolean)
        .slice(0, 12);
    if (/^chart\.items.*value$/.test(p)) v = v === "" ? "" : Number(v);
    put(s, p, v);
    if (/^chart\.items/.test(p)) s.chart.own = true;
    e.target.classList.toggle("is-urdu", urdu(e.target.value));
    if (p === "quote") quoteNote();
    if (p === "notes") later();
    else changed(false);
    tools();
  });
  main.addEventListener("change", function (e) {
    if (view !== "editor" || !deck) return;
    var s = now();
    if (e.target.id === "e-layout") {
      remember();
      K.convert(s, e.target.value);
      changed(true);
      $("e-layout").focus();
    }
    if (e.target.name === "e-theme") {
      remember();
      deck.theme = e.target.value;
      later();
      rail();
      stage();
    }
    if (
      e.target.getAttribute("data-f") === "chart.kind" &&
      e.target.value === "share" &&
      K.chartData(s).kind !== "share"
    )
      ui.toast("A ring needs 2 to 6 numbers, none below zero. Bars are shown instead.", "info");
  });
  function move(from, to) {
    if (to < 0 || to >= deck.slides.length || from === to || job) return;
    remember();
    deck.slides.splice(to, 0, deck.slides.splice(from, 1)[0]);
    changed(true);
    seen();
  }
  function go(id, focus) {
    at = id;
    tag = "";
    rail();
    stage();
    fields();
    seen();
    if (focus) {
      var b = main.querySelector('[data-slide="' + id + '"]');
      if (b) b.focus({ preventScroll: true });
    }
  }
  function seen() {
    var b = main.querySelector('.rail [aria-current="true"]'),
      r = $("e-rail") && $("e-rail").parentNode;
    if (!b || !r) return;
    var a = b.getBoundingClientRect(),
      c = r.getBoundingClientRect();
    if (a.top < c.top || a.bottom > c.bottom) r.scrollTop += a.top - c.top - 20;
    if (a.left < c.left || a.right > c.right) r.scrollLeft += a.left - c.left - 20;
  }
  function act(k, b) {
    var s = now(),
      i = deck.slides.indexOf(s),
      n = b && +b.getAttribute("data-n"),
      t = s && s.table;
    if (k === "add") {
      remember();
      var x = blank("points", "");
      x.points = [];
      deck.slides.splice(i + 1, 0, x);
      at = x.id;
      changed(true);
      seen();
      $("f-title").focus();
    }
    if (k === "copy") {
      remember();
      var c = JSON.parse(JSON.stringify(s));
      c.id = crypto.randomUUID();
      deck.slides.splice(i + 1, 0, c);
      at = c.id;
      changed(true);
      seen();
    }
    if (k === "del") {
      remember();
      deck.slides.splice(i, 1);
      at = (deck.slides[i] || deck.slides[i - 1] || { id: null }).id;
      changed(true);
      ui.toast("Slide deleted. Press Undo to bring it back.", "info", 6);
    }
    if (k === "up") move(i, i - 1);
    if (k === "down") move(i, i + 1);
    if (k === "undo") back();
    if (/^(row|col|st|cv)[+-]$/.test(k)) {
      remember();
      if (k === "row+")
        t.rows.push(
          t.columns.map(function () {
            return "";
          })
        );
      if (k === "row-") t.rows.pop();
      if (k === "col+") {
        t.columns.push("New column");
        t.rows.forEach(function (r) {
          r.push("");
        });
      }
      if (k === "col-") {
        t.columns.pop();
        t.rows.forEach(function (r) {
          r.length = t.columns.length;
        });
      }
      if (k === "st+") s.steps.push({ name: "New step", text: "" });
      if (k === "st-") s.steps.splice(n, 1);
      if (k === "cv+") {
        s.chart.items.push({ label: "", value: "" });
        s.chart.own = true;
      }
      if (k === "cv-") {
        s.chart.items.splice(n, 1);
        s.chart.own = true;
      }
      changed(true);
      var f = main.querySelector('#e-panel [data-do="' + k + '"]:not(:disabled)') || $("e-layout");
      if (f) f.focus();
    }
  }
  main.addEventListener("click", function (e) {
    var b = e.target.closest("[data-do]"),
      t = e.target.closest("[data-slide]"),
      d = e.target.closest("[data-deck]"),
      k = e.target.closest(".stage [data-key]"),
      c = e.target.closest("[data-src]"),
      a = b && b.getAttribute("data-do");
    if (t) go(t.getAttribute("data-slide"), true);
    if (c) S.open(src.doc.id, now().sources[+c.getAttribute("data-src")]).catch(fail);
    if (d && !job)
      save()
        .then(function () {
          return db.get("results", d.getAttribute("data-deck"));
        })
        .then(function (r) {
          if (r) {
            $("d-status").replaceChildren();
            open(r);
          }
        })
        .catch(fail);
    if (k && !job) {
      var f = $("f-" + k.getAttribute("data-key"));
      if (f) f.focus();
    }
    if (!a) return;
    if (a === "present") {
      present(deck.slides.indexOf(now()));
      return;
    }
    if (a === "pptx") {
      download(b).catch(fail);
      return;
    }
    if (job) {
      if (a === "new") ui.toast("Wait until the slides are written, or press Stop.", "info");
      return;
    }
    if (a === "new") {
      save().catch(fail);
      $("d-status").replaceChildren();
      show("new");
      scrollTo(0, 0);
      return;
    }
    if (a === "rest") {
      write().catch(function (x) {
        done();
        fail(x);
      });
      return;
    }
    if (a === "drop") {
      drop().catch(fail);
      return;
    }
    if (view === "outline") {
      var li = b.closest("li"),
        i = li ? +li.getAttribute("data-i") : -1,
        sl = deck.slides;
      if (a === "o-add") {
        var s = blank("points", "");
        s.pending = true;
        s.brief = "";
        sl.splice(sl.length && sl[sl.length - 1].layout === "summary" ? sl.length - 1 : sl.length, 0, s);
        rows([sl.indexOf(s), "input"]);
      }
      if (a === "o-up") {
        sl.splice(i - 1, 0, sl.splice(i, 1)[0]);
        rows([i - 1, '[data-do="o-up"]']);
      }
      if (a === "o-down") {
        sl.splice(i + 1, 0, sl.splice(i, 1)[0]);
        rows([i + 1, '[data-do="o-down"]']);
      }
      if (a === "o-del") {
        sl.splice(i, 1);
        rows([Math.min(i, sl.length - 1), '[data-do="o-del"]']);
      }
      later();
      return;
    }
    if (view === "editor") act(a, b);
  });
  async function drop() {
    if (
      !(await ui.ask({
        title: "Delete this " + (deck.stage === "outline" ? "outline" : "presentation") + "?",
        text: ['"' + deck.title + '" is deleted from this browser.'],
        buttons: [{ label: "Delete", value: 1, danger: true }]
      }))
    )
      return;
    clearTimeout(timer);
    dirty = null;
    await db.remove("results", deck.id);
    deck = null;
    var l = await list();
    if (l[0]) open(l[0]);
    else show("new");
  }
  /* Drag a small slide to a new place. The arrow buttons do the same for touch and keyboard. */
  var held = -1;
  main.addEventListener("dragstart", function (e) {
    var li = e.target.closest && e.target.closest(".rail li");
    if (li) {
      held = +li.getAttribute("data-i");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "");
      li.classList.add("is-held");
    }
  });
  /* A drop between two slides counts for the nearest one. */
  function target(e) {
    var box = e.target.closest && e.target.closest(".rail");
    if (!box || held < 0) return null;
    var li = null,
      near = 1e9;
    box.querySelectorAll("li").forEach(function (l) {
      var q = l.getBoundingClientRect(),
        d = Math.hypot(e.clientX - q.left - q.width / 2, e.clientY - q.top - q.height / 2);
      if (d < near) {
        near = d;
        li = l;
      }
    });
    if (!li) return null;
    var r = li.getBoundingClientRect(),
      flat = getComputedStyle($("e-rail")).flexDirection === "row";
    return { li: li, after: flat ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2 };
  }
  function unmark() {
    main.querySelectorAll(".rail li").forEach(function (l) {
      l.classList.remove("to-before", "to-after", "is-held");
    });
  }
  main.addEventListener("dragover", function (e) {
    var t = target(e);
    if (!t) return;
    e.preventDefault();
    main.querySelectorAll(".to-before, .to-after").forEach(function (l) {
      l.classList.remove("to-before", "to-after");
    });
    t.li.classList.add(t.after ? "to-after" : "to-before");
  });
  main.addEventListener("drop", function (e) {
    var t = target(e);
    if (!t) return;
    e.preventDefault();
    var to = +t.li.getAttribute("data-i") + (t.after ? 1 : 0),
      from = held;
    held = -1;
    if (to > from) to--;
    unmark();
    at = deck.slides[from].id;
    if (to === from) {
      go(at);
      return;
    }
    move(from, to);
  });
  main.addEventListener("dragend", function () {
    held = -1;
    unmark();
  });
  document.addEventListener("keydown", function (e) {
    if (view !== "editor" || e.target.closest("dialog, .crawl")) return;
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === "z" &&
      !e.target.closest("input, textarea")
    ) {
      e.preventDefault();
      back();
      return;
    }
    var t = e.target.closest(".thumb");
    if (!t) return;
    var i = deck.slides.findIndex(function (s) {
        return s.id === t.getAttribute("data-slide");
      }),
      d = /ArrowDown|ArrowRight/.test(e.key) ? 1 : /ArrowUp|ArrowLeft/.test(e.key) ? -1 : 0;
    if (d) {
      e.preventDefault();
      if (e.altKey) {
        at = deck.slides[i].id;
        move(i, i + d);
        go(at, true);
      } else if (deck.slides[i + d]) go(deck.slides[i + d].id, true);
    }
    if (e.key === "Delete" && !job) {
      at = deck.slides[i].id;
      act("del");
      if (at) go(at, true);
    }
  });

  /* ================= PowerPoint ================= */
  async function download(b) {
    var ready = deck.slides.filter(function (s) {
        return !s.pending;
      }),
      left = deck.slides.length - ready.length;
    if (!ready.length) {
      ui.toast("No slide is written yet.", "info");
      return;
    }
    b.disabled = true;
    try {
      var blob = await K.pptx(Object.assign({}, deck, { slides: ready }), docName()),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download =
        (deck.title
          .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 100) || "Presentation") + ".pptx";
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 60000);
      ui.toast(
        "PowerPoint file created. Look in your downloads." +
          (left ? " It leaves out " + C.count(left, "slide") + " not written yet." : ""),
        "success",
        8
      );
    } catch (e) {
      if (!e.code) console.error(e);
      ui.toast("The PowerPoint file could not be made. " + e.message, "error", 12);
    } finally {
      b.disabled = false;
    }
  }

  /* ================= Present ================= */
  function present(from) {
    var list = deck.slides.filter(function (s) {
      return !s.pending;
    });
    if (!list.length) {
      ui.toast("No slide is written yet.", "info");
      return;
    }
    var i = Math.max(0, list.indexOf(deck.slides[from])),
      notes = false,
      full = false,
      d = document.createElement("dialog");
    d.className = "show";
    d.setAttribute("aria-label", "Presentation");
    d.innerHTML =
      '<div class="show-in" tabindex="-1"><div class="show-slide" id="p-slide"></div><div class="show-notes" id="p-notes" hidden dir="auto"></div><div class="show-bar"><button type="button" class="icon-btn" data-p="prev" aria-label="Previous slide">' +
      SB.icon("arrow-left", 24) +
      '</button><span id="p-n" role="status"></span><button type="button" class="icon-btn" data-p="next" aria-label="Next slide">' +
      SB.icon("arrow-right", 24) +
      '</button><button type="button" class="btn btn-quiet" data-p="notes" aria-pressed="false">Notes</button><button type="button" class="icon-btn" data-p="full" aria-label="Full screen">' +
      SB.icon("maximize", 22) +
      '</button><button type="button" class="icon-btn" data-p="close" aria-label="Stop presenting">' +
      SB.icon("x", 24) +
      "</button></div></div>";
    document.body.appendChild(d);
    var box = d.firstChild,
      hide = 0,
      q = function (s) {
        return d.querySelector(s);
      };
    function paint(way) {
      var s = list[i],
        el = q("#p-slide");
      el.innerHTML = K.html(K.plan(s, deck, deck.slides.indexOf(s) + 1));
      if (way && !ui.reducedMotion())
        el.firstChild.animate(
          [
            { transform: "translateX(" + way * 7 + "%)", opacity: 0 },
            { transform: "none", opacity: 1 }
          ],
          { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }
        );
      q("#p-n").innerHTML =
        '<span class="sr">Slide </span>' +
        (i + 1) +
        " / " +
        list.length +
        '<span class="sr">: ' +
        esc(s.title) +
        "</span>";
      q("#p-notes").textContent =
        (s.notes || "No notes on this slide.") + "\n\n" + K.sourceLine(s, docName());
      q("#p-notes").classList.toggle("is-urdu", urdu(s.notes));
      q('[data-p="prev"]').disabled = !i;
      q('[data-p="next"]').disabled = i === list.length - 1;
    }
    function step(n) {
      var to = Math.max(0, Math.min(list.length - 1, i + n));
      if (to !== i) {
        var way = to > i ? 1 : -1;
        i = to;
        paint(deck.language === "ur" ? -way : way);
      }
    }
    function bigger() {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (box.requestFullscreen)
        box.requestFullscreen().then(
          function () {
            full = true;
          },
          function () {
            ui.toast("The browser did not allow full screen. Press F11 instead.", "info");
          }
        );
    }
    function wake() {
      box.classList.remove("is-quietly");
      clearTimeout(hide);
      hide = setTimeout(function () {
        if (!box.querySelector(".show-bar :focus-visible") && !box.querySelector(".show-bar:hover"))
          box.classList.add("is-quietly");
      }, 2600);
    }
    function press(k) {
      if (k === "prev") step(-1);
      if (k === "next") step(1);
      if (k === "full") bigger();
      if (k === "close") d.close();
      if (k === "notes") {
        notes = !notes;
        q("#p-notes").hidden = !notes;
        box.classList.toggle("has-notes", notes);
        q('[data-p="notes"]').setAttribute("aria-pressed", String(notes));
      }
    }
    d.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var k = e.key,
        rtl = deck.language === "ur",
        on = e.target.closest("button");
      wake();
      if (
        k === (rtl ? "ArrowLeft" : "ArrowRight") ||
        k === "ArrowDown" ||
        k === "PageDown" ||
        (!on && (k === " " || k === "Enter"))
      )
        step(1);
      else if (
        k === (rtl ? "ArrowRight" : "ArrowLeft") ||
        k === "ArrowUp" ||
        k === "PageUp" ||
        k === "Backspace"
      )
        step(-1);
      else if (k === "Home") step(-99);
      else if (k === "End") step(99);
      else if (/^n$/i.test(k)) press("notes");
      else if (/^f$/i.test(k)) bigger();
      else return;
      e.preventDefault();
    });
    var x0 = null;
    box.addEventListener("pointermove", wake);
    box.addEventListener("pointerdown", function (e) {
      x0 = e.target.closest(".show-slide") ? e.clientX : null;
      wake();
    });
    box.addEventListener("pointerup", function (e) {
      if (x0 === null) return;
      var m = e.clientX - x0,
        r = q("#p-slide").getBoundingClientRect(),
        rtl = deck.language === "ur" ? -1 : 1;
      x0 = null;
      if (Math.abs(m) > 40) step((m < 0 ? 1 : -1) * rtl);
      else step((e.clientX < r.left + r.width * 0.3 ? -1 : 1) * rtl);
    });
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-p]");
      if (b) press(b.getAttribute("data-p"));
    });
    /* Escape leaves full screen first, so leaving it also ends the show. */
    function left() {
      if (full && !document.fullscreenElement) {
        full = false;
        if (d.open) d.close();
      }
    }
    document.addEventListener("fullscreenchange", left);
    d.addEventListener("close", function () {
      clearTimeout(hide);
      document.removeEventListener("fullscreenchange", left);
      if (document.fullscreenElement) document.exitFullscreen();
      d.remove();
      if (view === "editor" && list[i]) go(list[i].id);
      var b = main.querySelector('[data-do="present"]');
      if (b) b.focus({ preventScroll: true });
    });
    d.showModal();
    box.focus();
    paint(0);
    wake();
    bigger();
  }

  /* ================= Changes from outside ================= */
  document.addEventListener("sb:active-document", function () {
    if (job) {
      job.control.abort();
      reloadDue = true;
      ui.toast("Stopped, because you chose another document.", "info");
      return;
    }
    if (dirty) save().catch(fail);
    load();
  });
  SB.events.onDocument(async function (id) {
    var active = await SB.documents.getActiveId();
    if (active !== loadedId) {
      if (job) reloadDue = true;
      else {
        clearTimeout(timer);
        dirty = null;
        load();
      }
      return;
    }
    if (id === loadedId && src) {
      var d = await db.get("documents", id);
      if (d && (d.name !== src.doc.name || d.words !== src.doc.words)) {
        if (job) reloadDue = true;
        else load();
      }
    }
  });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  load();

  SB.code.show(thisFile, {
    "slides.plan": plan,
    "slides.write": write
  });
})(window.StudyBuddy);
