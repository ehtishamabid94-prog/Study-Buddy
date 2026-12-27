/* Mindmap page: an interactive map of the active document or one topic.
   Saved in "results": { type: "mindmap", key, title, root, language, provider, model, createdAt }
   Node: { id, label, note, sources: [{ n, unit, label, text, heading, chunkId }], own, children, collapsed, side, color, dx, dy } */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    M = SB.map,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main"),
    NS = "http://www.w3.org/2000/svg";
  function $(id) {
    return document.getElementById(id);
  }
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }
  var src = null,
    map = null,
    form = { kind: "all", topic: "" },
    job = null,
    picked = null,
    turn = 0,
    loadedId = null,
    reloadDue = false;
  main.innerHTML =
    '<header class="map-head" id="p-head"></header><div id="p-status"></div><div id="p-body"></div>';

  /* ================= Asking the AI ================= */
  function item(extra) {
    return {
      type: "object",
      required: ["label", "note", "source"].concat(
        Object.keys(extra || {}).filter(function (k) {
          return k === "children" && extra.must;
        })
      ),
      properties: Object.assign(
        {
          label: { type: "string", minLength: 1, maxLength: 140 },
          note: { type: "string", maxLength: 500 },
          source: { type: "string" }
        },
        extra && extra.children ? { children: extra.children } : {}
      )
    };
  }
  var LEAF = { type: "array", maxItems: 8, items: item() },
    SUB = { type: "array", maxItems: 8, items: item({ children: LEAF }) };
  var BRANCHES = {
    type: "object",
    required: ["title", "branches"],
    properties: {
      title: { type: "string", minLength: 1, maxLength: 140 },
      branches: { type: "array", minItems: 1, maxItems: 8, items: item({ children: SUB, must: 1 }) }
    }
  };
  var CHILDREN = {
    type: "object",
    required: ["children"],
    properties: { children: { type: "array", minItems: 1, maxItems: 8, items: item({ children: LEAF }) } }
  };
  var RULES =
    'Use only facts from the document. "label" is a short name of 1 to 5 words, never a sentence. "note" explains it in one simple sentence of at most 25 words. "source" is the marker of the passage it comes from, such as "S12". Put no markers in label or note. Never repeat a label.';
  function clean(t) {
    return String(t)
      .replace(/\s*[\[(]\s*S\s*\d+[^\])]*[\])]/gi, "")
      .replace(/\*\*|^#+\s*/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function node(label, note, sources) {
    return {
      id: crypto.randomUUID(),
      label: label,
      note: note || "",
      sources: sources || [],
      children: [],
      collapsed: false,
      dx: 0,
      dy: 0
    };
  }
  /* Turns AI items into nodes. Labels already used on the map are left out. */
  function build(raw, list, used, depth) {
    var out = [];
    (raw || []).forEach(function (r) {
      var label = clean(r.label).slice(0, 90),
        key = label
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
      if (!label || !key || used.has(key)) return;
      used.add(key);
      var note = clean(r.note),
        n = node(label, note, S.sourcesOf(r.source, label + " " + note, list));
      if (depth < M.LEVELS - 1) n.children = build(r.children, list, used, depth + 1);
      out.push(n);
    });
    return out;
  }
  function walk(n, fn, depth, parent) {
    fn(n, depth || 0, parent || null);
    n.children.forEach(function (c) {
      walk(c, fn, (depth || 0) + 1, n);
    });
  }
  function usedLabels(root) {
    var s = new Set();
    walk(root, function (n) {
      s.add(
        n.label
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim()
      );
    });
    return s;
  }
  function size(n) {
    return n.children.length
      ? n.children.reduce(function (s, c) {
          return s + size(c);
        }, 0)
      : 1;
  }
  /* A new main branch gets a free colour and the lighter side. */
  function join(root, b) {
    var on = root.children.map(function (c) {
        return c.color;
      }),
      i = 0;
    while (on.indexOf(i) >= 0) i++;
    b.color = i;
    var w = { left: 0, right: 0 };
    root.children.forEach(function (c) {
      w[c.side] += size(c);
    });
    b.side = w.right <= w.left ? "right" : "left";
    root.children.push(b);
  }

  function chosen() {
    return form.kind === "topic" ? S.topic(src, form.topic) : { label: "Whole document", list: src.passages };
  }
  function keyOf(label) {
    return form.kind === "topic" ? "t:" + label.toLowerCase() : "all";
  }

  async function generate() {
    var about;
    $("p-problem").textContent = "";
    try {
      about = chosen();
      if (!about.list.length) throw new Error("This document has no text to draw.");
    } catch (e) {
      $("p-problem").textContent = e.message;
      if (form.kind === "topic") $("p-topic").focus();
      return;
    }
    var id = src.doc.id + ":mindmap:" + keyOf(about.label),
      old = await db.get("results", id);
    if (
      old &&
      !(await ui.ask({
        title: "Draw this map again?",
        text: ['The saved map for "' + about.label + '" is replaced, with your own changes in it.'],
        buttons: [{ label: "Draw again", value: 1, main: true }]
      }))
    )
      return;
    var control = new AbortController(),
      run = SB.events.run({ documentId: src.doc.id, feature: "mindmap", title: "Drawing a mindmap" }),
      next = null,
      before = map;
    job = { control: control };
    lock(true);
    select(null);
    status("Reading the document", control);
    var code = run.code.enter("mindmap.generate", about.label);
    try {
      var lang = (await ai.getSettings()).language,
        topic = form.kind === "topic",
        total = about.list.reduce(function (s, p) {
          return s + S.cost(p);
        }, 0);
      var opts = function (part, parts) {
        return {
          schema: BRANCHES,
          system: RULES,
          language: lang,
          signal: control.signal,
          run: run,
          label: "Drawing a mindmap",
          maxTokens: lang === "ur" ? 3000 : 2500,
          temperature: 0.3,
          prompt:
            "Make a mindmap of the document" +
            (topic ? ", only about this topic: " + about.label.slice(0, 200) : "") +
            '. "title" is the central idea in 1 to 5 words. Give ' +
            (parts > 1
              ? "2 or 3 main branches for this part of the document (part " + part + " of " + parts + ")"
              : "4 to 6 main branches") +
            ", each with 2 to 4 children. Give a child its own children, 1 to 3 of them, where the document has real detail. Main branches must be different from each other and follow the order of the document." +
            (next
              ? "\nThese branches are on the map already, do not repeat them: " +
                next.children
                  .map(function (c) {
                    return c.label;
                  })
                  .join("; ")
              : "")
        };
      };
      var room = await ai.documentRoom(opts(1, 2)),
        parts = Math.min(3, Math.ceil(total / room)),
        last;
      if (!topic && parts > 1)
        run.note(
          "The document is long, so the map is drawn in " + parts + " parts, from passages spread over it"
        );
      if (topic) parts = 1;
      code.at("parts planned", SB.code.count(total, "token") + " in the text", SB.code.count(parts, "part"));
      for (var i = 0; i < parts; i++) {
        var list =
            parts > 1
              ? about.list.slice(
                  Math.floor((about.list.length * i) / parts),
                  Math.ceil((about.list.length * (i + 1)) / parts)
                )
              : about.list,
          o = opts(i + 1, parts);
        list = S.spread(list, await ai.documentRoom(o));
        status(parts > 1 ? "Drawing part " + (i + 1) + " of " + parts : "Drawing the map", control);
        run.use(S.chunksOf(list), parts > 1 ? "for part " + (i + 1) + " of " + parts : "for the map");
        last = await ai.generateJSON(Object.assign({ document: S.write(list) }, o));
        if (!next) {
          next = node(topic ? about.label : clean(last.data.title).slice(0, 90) || src.doc.name, "");
          next.note = topic ? clean(last.data.title) : "";
        }
        var used = usedLabels(next),
          fresh = build(last.data.branches, list, used, 1);
        fresh.slice(0, M.COLORS - next.children.length).forEach(function (b) {
          join(next, b);
        });
        map = {
          id: id,
          documentId: src.doc.id,
          type: "mindmap",
          key: keyOf(about.label),
          title: about.label,
          root: next,
          language: lang,
          provider: last.provider,
          model: last.model,
          createdAt: Date.now(),
          runId: run.id,
          sig: src.doc.words + ":" + src.doc.chunks
        };
        if (next.children.length) {
          undo.length = 0;
          await save();
          show(true);
        }
        code.at(
          "branches joined",
          "Part " + (i + 1) + " of " + parts,
          SB.code.count(next.children.length, "main branch").replace("branchs", "branches")
        );
        var n = 0;
        walk(next, function () {
          n++;
        });
        run.progress(i + 1, parts, C.count(n, "topic") + " on the map");
      }
      if (!next.children.length)
        throw new ai.AiError("empty", "The AI returned no usable branches. Try again.");
      var count = 0;
      walk(next, function () {
        count++;
      });
      code.end("map finished", about.label, SB.code.count(count, "topic"));
      run.end({ message: "Mindmap finished with " + C.count(count, "topic"), counts: { topics: count } });
      $("p-status").replaceChildren();
    } catch (e) {
      run.fail(e);
      if (e.code === "gone") return;
      if (!e.code) console.error(e);
      var part = next && next.children.length;
      if (!part) map = before;
      if (part) {
        $("p-status").replaceChildren();
        ui.toast(
          (e.code === "cancelled"
            ? "Stopped. "
            : e.message + " " + (e.detail ? e.detail.replace(/\.?$/, ". ") : "")) +
            "The branches drawn so far are saved.",
          e.code === "cancelled" ? "info" : "error",
          12
        );
      } else {
        var st = ai.errorState(e, generate);
        if (e.code === "cancelled") {
          st.kind = "empty";
          st.icon = "pause";
          st.title = "Stopped";
          st.text = "Nothing was changed.";
        }
        ui.state($("p-status"), st);
      }
    } finally {
      done();
    }
  }
  function done() {
    job = null;
    lock(false);
    saved().catch(fail);
    if (reloadDue) {
      reloadDue = false;
      load();
    }
  }
  function status(text, control) {
    if ($("p-now")) {
      $("p-now").textContent = text;
      return;
    }
    $("p-status").innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="p-now" role="status"></strong><p class="hint">Branches appear as soon as they are ready.</p></div><button type="button" class="btn btn-quiet" id="p-stop">Stop</button></div>';
    $("p-now").textContent = text;
    $("p-stop").addEventListener("click", function () {
      control.abort();
    });
  }
  function lock(on) {
    var f = $("p-form");
    if (f) f.inert = on;
    main.classList.toggle("is-drawing", on);
    if (picked) side();
  }

  /* Asks for more detail under one node. */
  async function expand(n) {
    var info = find(n.id);
    if (!info || info.depth >= M.LEVELS - 1 || job) return;
    var control = new AbortController(),
      run = SB.events.run({
        documentId: src.doc.id,
        feature: "mindmap",
        title: "Expanding a topic on the mindmap"
      }),
      m = map;
    job = { control: control, node: n.id };
    lock(true);
    status('Expanding "' + n.label + '"', control);
    var code = run.code.enter("mindmap.expand", n.label);
    try {
      var pages = n.sources.map(function (s) {
          return s.n;
        }),
        list,
        path = trail(n).map(function (x) {
          return x.label;
        });
      try {
        list = S.topic(src, n.label, pages).list;
      } catch (e) {
        list = src.passages;
      }
      var deep = info.depth < M.LEVELS - 2,
        lang = m.language,
        o = {
          schema: CHILDREN,
          system: RULES,
          language: lang,
          signal: control.signal,
          run: run,
          label: "Expanding a topic",
          maxTokens: 1500,
          temperature: 0.4,
          prompt:
            "A mindmap has this topic: " +
            path.join(" > ") +
            '. Give 3 to 5 new children for "' +
            n.label +
            '" with details from the document.' +
            (deep
              ? " Give a child 1 to 3 children of its own where the document has more detail."
              : " Do not give the children any children.") +
            (n.children.length
              ? "\nIt already has: " +
                n.children
                  .map(function (c) {
                    return c.label;
                  })
                  .join("; ") +
                ". Do not repeat them."
              : "")
        };
      list = S.spread(list, await ai.documentRoom(o));
      code.at("passages chosen", n.label, SB.code.count(list.length, "passage"));
      run.use(S.chunksOf(list), 'about "' + n.label + '"');
      var r = await ai.generateJSON(Object.assign({ document: S.write(list) }, o)),
        fresh = build(r.data.children, list, usedLabels(m.root), info.depth + 1);
      if (!fresh.length)
        throw new ai.AiError("empty", "The document has nothing more to add under this topic.");
      if (map !== m || !find(n.id)) throw new ai.AiError("cancelled", "The map changed.");
      remember();
      if (info.depth) n.children = n.children.concat(fresh);
      else
        fresh.forEach(function (b) {
          join(n, b);
        });
      n.collapsed = false;
      await save();
      draw();
      keepVisible(n);
      code.end("topics added", n.label, SB.code.count(fresh.length, "new topic"));
      run.end({
        message: C.count(fresh.length, "topic") + " added under " + n.label,
        counts: { topics: fresh.length }
      });
    } catch (e) {
      run.fail(e);
      if (e.code !== "gone" && e.code !== "cancelled") {
        if (!e.code) console.error(e);
        ui.toast(e.message + (e.detail ? " " + e.detail : ""), "error", 14);
      }
    } finally {
      $("p-status").replaceChildren();
      done();
    }
  }

  /* ================= Page ================= */
  async function load() {
    var mine = ++turn,
      body = $("p-body");
    try {
      var id = await SB.documents.getActiveId(),
        d = id && (await db.get("documents", id));
      if (mine !== turn) return;
      if (!d || d.status !== "ready") {
        src = map = null;
        loadedId = null;
        $("p-head").innerHTML = "<h1>Mindmap</h1><p>See how the topics in your notes connect.</p>";
        $("p-status").replaceChildren();
        var any = (await db.getAll("documents")).some(function (x) {
          return x.status === "ready";
        });
        if (mine !== turn) return;
        ui.state(body, {
          kind: "empty",
          icon: "waypoints",
          title: any ? "Choose a document" : "No document to draw yet",
          text: any
            ? "Pick the active document in the bar at the top."
            : "Upload your notes first. The map shows only what they say.",
          actions: [{ label: "Open Library", href: SB.url("library") }]
        });
        return;
      }
      if (id !== loadedId) {
        body.replaceChildren();
        $("p-status").replaceChildren();
        form = { kind: "all", topic: "" };
        map = null;
        picked = null;
        undo.length = 0;
      }
      src = await S.load(id);
      if (mine !== turn) return;
      var fresh = loadedId !== id;
      loadedId = id;
      head();
      if (fresh) {
        var all = await list();
        if (mine !== turn) return;
        if (all[0]) open(all[0]);
        else blank();
      }
      await saved();
    } catch (e) {
      console.error(e);
      if (mine === turn)
        ui.state(body, {
          kind: "error",
          title: "The mindmap could not be opened",
          text: e.message,
          actions: [{ label: "Try again", onClick: load }]
        });
    }
  }
  function list() {
    return db.getAllBy("results", "documentId", src.doc.id).then(function (r) {
      return r
        .filter(function (x) {
          return x.type === "mindmap";
        })
        .sort(function (a, b) {
          return b.createdAt - a.createdAt;
        });
    });
  }
  function blank() {
    ui.state($("p-body"), {
      kind: "empty",
      icon: "waypoints",
      title: "No map yet",
      text: "Choose the whole document or a topic above, then press Draw map."
    });
  }
  function head() {
    var hs = Array.from(
      new Set(
        src.headings.map(function (h) {
          return h.text;
        })
      )
    ).slice(0, 300);
    $("p-head").innerHTML =
      "<div><h1>Mindmap</h1><p>" +
      esc(src.doc.name) +
      '</p></div><form id="p-form" novalidate><fieldset class="sum-scope fc-pick"><legend class="sr">Draw</legend><div class="tabs">' +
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
      '</div></fieldset><div id="p-topicbox"' +
      (form.kind === "topic" ? "" : " hidden") +
      '><label class="sr" for="p-topic">Topic</label><input class="input" id="p-topic" list="p-heads" maxlength="200" autocomplete="off" placeholder="Topic or heading" aria-describedby="p-problem"><datalist id="p-heads">' +
      hs
        .map(function (h) {
          return '<option value="' + esc(h) + '"></option>';
        })
        .join("") +
      '</datalist></div><button type="submit" class="btn btn-ink">' +
      SB.icon("waypoints", 20) +
      'Draw map</button></form><p class="map-problem" id="p-problem" role="alert"></p><div class="map-saved" id="p-saved"></div>';
    $("p-topic").value = form.topic;
    $("p-form").addEventListener("change", function (e) {
      form.kind = main.querySelector("[name=kind]:checked").value;
      form.topic = $("p-topic").value;
      $("p-topicbox").hidden = form.kind !== "topic";
      if (e.target.id !== "p-topic") {
        $("p-problem").textContent = "";
        if (form.kind === "topic") $("p-topic").focus();
      }
    });
    $("p-form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (job) return;
      form.topic = $("p-topic").value;
      generate().catch(function (x) {
        done();
        fail(x);
      });
    });
  }
  async function saved() {
    if (!src || !$("p-saved")) return;
    var all = await list();
    if (!$("p-saved")) return;
    $("p-saved").innerHTML =
      all.length > 1 || (all.length && !map)
        ? '<span class="sr">Saved maps</span>' +
          all
            .map(function (r) {
              return (
                '<button type="button" data-map="' +
                esc(r.id) +
                '" aria-pressed="' +
                !!(map && map.id === r.id) +
                '" dir="auto">' +
                esc(r.title) +
                "</button>"
              );
            })
            .join("")
        : "";
  }
  function open(m) {
    map = m;
    picked = null;
    undo.length = 0;
    show(false);
  }
  async function save() {
    if (map) await db.putFor(map.documentId, "results", [map]);
  }
  var undo = [];
  function remember() {
    undo.push(JSON.stringify(map.root));
    if (undo.length > 30) undo.shift();
    bar();
  }
  function change(work) {
    remember();
    work();
    save().catch(function (e) {
      ui.toast("Your change could not be saved. " + e.message, "error");
    });
    draw();
    if (picked) side();
  }
  function back() {
    if (!undo.length || job) return;
    map.root = JSON.parse(undo.pop());
    if (picked && !find(picked)) select(null);
    save().catch(fail);
    draw();
    if (picked) side();
    bar();
  }
  function find(id) {
    var out = null;
    if (map)
      walk(map.root, function (n, d, p) {
        if (n.id === id) out = { node: n, depth: d, parent: p };
      });
    return out;
  }
  function trail(n) {
    var out = [],
      i = find(n.id);
    while (i) {
      out.unshift(i.node);
      i = i.parent && find(i.parent.id);
    }
    return out;
  }

  /* ================= Drawing ================= */
  var stage = null,
    world = null,
    plan = [],
    cur = new Map(),
    els = new Map(),
    cam = { x: 0, y: 0, k: 1 },
    camTo = null,
    raf = 0,
    waitFont = false;
  var TOOLS = [
    ["in", "zoom-in", "Zoom in"],
    ["out", "zoom-out", "Zoom out"],
    ["fit", "maximize", "Fit to screen"],
    ["open", "unfold-horizontal", "Expand all"],
    ["close", "fold-horizontal", "Collapse all"],
    ["tidy", "network", "Tidy up"],
    ["undo", "undo-2", "Undo"]
  ];
  function show(grow) {
    if (!$("p-stage")) {
      $("p-body").innerHTML =
        '<div class="map-wrap"><div class="map-stage" id="p-stage"><svg id="p-svg" role="tree" aria-label="Mindmap"><g id="p-world"><g id="p-edges"></g><g id="p-nodes"></g></g></svg><div class="map-tools" role="toolbar" aria-label="Map tools">' +
        TOOLS.map(function (t) {
          return (
            '<button type="button" class="icon-btn" data-tool="' +
            t[0] +
            '" title="' +
            t[2] +
            '" aria-label="' +
            t[2] +
            '">' +
            SB.icon(t[1], 20) +
            "</button>"
          );
        }).join("") +
        '</div><div class="map-out"><button type="button" class="btn btn-quiet" data-tool="png">' +
        SB.icon("image", 18) +
        'PNG</button><button type="button" class="btn btn-quiet" data-tool="svg">' +
        SB.icon("download", 18) +
        'SVG</button><button type="button" class="icon-btn" data-tool="remove" title="Delete this map" aria-label="Delete this map">' +
        SB.icon("trash-2", 20) +
        '</button></div></div><aside class="map-side" id="p-side" aria-label="Topic details" hidden></aside></div><p class="hint">Drag the background to move, scroll or pinch to zoom, and drag a topic to place it. Keys: arrows move between topics, Enter opens details, Space folds, plus and minus zoom.</p>';
      stage = $("p-stage");
      world = $("p-world");
      cur.clear();
      els.clear();
      listen();
      new ResizeObserver(function () {
        if (stage && stage.isConnected && !moved) camera(home(), true);
      }).observe(stage);
    }
    if (!grow) {
      cur.clear();
      els.forEach(function (e) {
        e.g.remove();
        if (e.path) e.path.remove();
      });
      els.clear();
    }
    moved = false;
    side();
    draw();
    camera(home(), !grow || ui.reducedMotion());
    /* Text is measured with the real fonts. If they arrive late, the map is laid out again. */
    if (map && JSON.stringify(map.root).match(/[\u0600-\u06ff]/)) ui.loadUrduFont();
  }
  if (document.fonts)
    document.fonts.addEventListener("loadingdone", function () {
      if (stage && stage.isConnected && map) {
        draw(true);
        if (!moved) camera(home(), true);
      }
    });
  function el(name, attrs) {
    var e = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) {
      e.setAttribute(k, attrs[k]);
    });
    return e;
  }

  function draw(still) {
    if (!map || !stage) return;
    plan = M.layout(map.root);
    var seen = new Set(),
      order = 0;
    plan.forEach(function (p) {
      seen.add(p.node.id);
      var e = els.get(p.node.id),
        l = M.look(p),
        st = M.style(p.depth, p.node.label),
        n = p.node;
      if (!e) {
        /* New nodes start small at their parent, and their branch grows out to its place. */
        var from = p.parent && cur.get(p.parent.node.id);
        e = {
          g: el("g", { "data-id": n.id, role: "treeitem", tabindex: "-1" }),
          path: p.parent ? el("path", { fill: "none", "stroke-linecap": "round" }) : null
        };
        els.set(n.id, e);
        $("p-nodes").appendChild(e.g);
        if (e.path) $("p-edges").appendChild(e.path);
        cur.set(n.id, {
          x: from ? from.x : p.x,
          y: from ? from.y : p.y,
          o: 0,
          wait: ui.reducedMotion() ? 0 : Math.min(900, (p.depth ? p.depth - 1 : 0) * 170 + order++ * 22)
        });
      }
      e.p = p;
      e.leaving = false;
      e.g.setAttribute("aria-level", p.depth + 1);
      e.g.setAttribute("aria-selected", String(picked === n.id));
      if (n.children.length && p.depth) e.g.setAttribute("aria-expanded", String(!n.collapsed));
      else e.g.removeAttribute("aria-expanded");
      e.g.setAttribute(
        "aria-label",
        n.label + (n.collapsed ? ", folded, " + C.count(n.children.length, "topic") + " inside" : "")
      );
      e.g.setAttribute("class", "mn d" + p.depth + (picked === n.id ? " is-on" : ""));
      var sig = JSON.stringify([p.w, p.h, p.lines, l, n.children.length, n.collapsed, p.right]);
      if (e.sig === sig) return;
      e.sig = sig;
      e.g.replaceChildren();
      e.g.appendChild(
        el("rect", {
          class: "ring",
          x: -p.w / 2 - 5,
          y: -p.h / 2 - 5,
          width: p.w + 10,
          height: p.h + 10,
          rx: l.r + 5
        })
      );
      e.g.appendChild(
        el("rect", {
          x: -p.w / 2,
          y: -p.h / 2,
          width: p.w,
          height: p.h,
          rx: l.r,
          fill: l.fill,
          stroke: l.stroke,
          "stroke-width": l.width
        })
      );
      if (l.under)
        e.g.appendChild(
          el("path", {
            d: "M" + (-p.w / 2 + 4) + " " + (p.h / 2 - 1) + "h" + (p.w - 8),
            stroke: l.line,
            "stroke-width": 2.5,
            "stroke-linecap": "round"
          })
        );
      p.lines.forEach(function (t, i) {
        var x = el("text", {
          x: M.textX(p),
          y: M.lineY(p, i),
          "text-anchor": "middle",
          "font-size": st.size,
          "font-weight": st.weight,
          fill: l.text
        });
        x.style.fontFamily = st.font;
        if (/[\u0600-\u06ff]/.test(t)) x.setAttribute("direction", "rtl");
        x.textContent = t;
        e.g.appendChild(x);
      });
      if (n.children.length && p.depth) {
        var tx = (p.right ? 1 : -1) * (p.w / 2 - 15),
          g = el("g", {
            class: "fold",
            "data-fold": n.id,
            "aria-hidden": "true",
            transform: "translate(" + tx + " 0)"
          });
        g.appendChild(el("circle", { r: 20, fill: "transparent" }));
        g.appendChild(el("circle", { r: 10.5, fill: l.text }));
        var c = el("text", {
          y: 4.6,
          "text-anchor": "middle",
          "font-size": 13,
          "font-weight": 800,
          fill: l.fill
        });
        c.style.fontFamily = "Figtree Variable, Figtree, sans-serif";
        c.textContent = n.collapsed ? n.children.length : "–";
        g.appendChild(c);
        e.g.appendChild(g);
      }
      if (e.path) {
        e.path.setAttribute("stroke", l.line);
        e.path.setAttribute("stroke-width", M.stroke(p.depth));
      }
    });
    /* Folded or deleted nodes shrink back into the nearest node that is still there. */
    els.forEach(function (e, id) {
      if (!seen.has(id) && !e.leaving) {
        e.leaving = true;
        e.g.setAttribute("aria-hidden", "true");
        e.g.removeAttribute("role");
        var up = e.p.parent;
        while (up && !seen.has(up.node.id)) up = up.parent;
        e.to = up ? up.node.id : map.root.id;
      }
    });
    var at = els.get(picked) ? picked : map.root.id;
    els.forEach(function (e, id) {
      if (!e.leaving)
        e.g.setAttribute(
          "tabindex",
          id === (stop && els.get(stop) && !els.get(stop).leaving ? stop : at) ? "0" : "-1"
        );
    });
    if (still || ui.reducedMotion()) {
      els.forEach(function (e, id) {
        if (e.leaving) {
          drop(id);
          return;
        }
        var c = cur.get(id);
        c.x = e.p.x;
        c.y = e.p.y;
        c.o = 1;
        c.wait = 0;
      });
      place();
    } else go();
    bar();
  }
  function drop(id) {
    var e = els.get(id);
    e.g.remove();
    if (e.path) e.path.remove();
    els.delete(id);
    cur.delete(id);
  }
  function place() {
    els.forEach(function (e, id) {
      var c = cur.get(id),
        k = 0.3 + 0.7 * c.o;
      e.g.setAttribute(
        "transform",
        "translate(" + c.x.toFixed(2) + " " + c.y.toFixed(2) + ") scale(" + k.toFixed(3) + ")"
      );
      e.g.setAttribute("opacity", c.o.toFixed(3));
      if (e.path) {
        var up = cur.get(e.leaving && !cur.get(e.p.parent.node.id) ? e.to : e.p.parent.node.id);
        if (up) e.path.setAttribute("d", M.path(up, c, e.p.parent.w, e.p.w * k));
        e.path.setAttribute("opacity", Math.min(1, c.o * 1.6).toFixed(3));
      }
    });
    world.setAttribute(
      "transform",
      "translate(" + cam.x.toFixed(2) + " " + cam.y.toFixed(2) + ") scale(" + cam.k.toFixed(4) + ")"
    );
  }
  var before = 0;
  function go() {
    if (raf) return;
    before = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    var dt = Math.min(50, now - before),
      ease = 1 - Math.pow(0.0009, dt / 620),
      busy = false;
    before = now;
    raf = 0;
    Array.from(els.keys()).forEach(function (id) {
      var e = els.get(id),
        c = cur.get(id),
        t = e.leaving ? cur.get(e.to) : e.p,
        o = e.leaving ? 0 : 1;
      if (!t) {
        drop(id);
        return;
      }
      if (drag && drag.moving && drag.set.has(id)) {
        c.o = 1;
        return;
      }
      if (c.wait > 0) {
        c.wait -= dt;
        busy = true;
        var up = e.p.parent && cur.get(e.p.parent.node.id);
        if (up && !c.o) {
          c.x = up.x;
          c.y = up.y;
        }
        return;
      }
      c.x += (t.x - c.x) * ease;
      c.y += (t.y - c.y) * ease;
      c.o += (o - c.o) * ease;
      if (Math.abs(t.x - c.x) + Math.abs(t.y - c.y) < 0.4 && Math.abs(o - c.o) < 0.01) {
        if (e.leaving) {
          drop(id);
          return;
        }
        c.x = t.x;
        c.y = t.y;
        c.o = 1;
      } else busy = true;
    });
    if (camTo) {
      cam.x += (camTo.x - cam.x) * ease;
      cam.y += (camTo.y - cam.y) * ease;
      cam.k += (camTo.k - cam.k) * ease;
      if (Math.abs(camTo.x - cam.x) + Math.abs(camTo.y - cam.y) < 0.4 && Math.abs(camTo.k - cam.k) < 0.001) {
        cam = camTo;
        camTo = null;
      } else busy = true;
    }
    place();
    if (busy || (drag && drag.moving)) raf = requestAnimationFrame(frame);
  }

  /* ================= Camera ================= */
  var moved = false;
  function fit(least) {
    var b = M.bounds(plan),
      w = stage.clientWidth,
      h = stage.clientHeight,
      pad = Math.min(24, w * 0.05),
      box = stage.getBoundingClientRect(),
      t = stage.querySelector(".map-tools").getBoundingClientRect(),
      o = stage.querySelector(".map-out").getBoundingClientRect(),
      low = box.bottom - t.top,
      high = o.bottom < t.top ? o.bottom - box.top : 0,
      mid = high + (h - low - high) / 2;
    /* The space under the two tool bars is left free. */
    var k = Math.min(1.25, (w - pad * 2) / b.width, (h - pad * 2 - low - high) / b.height);
    if (k < least) return { k: least, x: w / 2, y: mid };
    return { k: k, x: w / 2 - ((b.left + b.right) / 2) * k, y: mid - ((b.top + b.bottom) / 2) * k };
  }
  /* First view: everything, unless the labels would be too small to read. */
  function home() {
    return fit(0.45);
  }
  function camera(to, now) {
    if (now || ui.reducedMotion()) {
      cam = to;
      camTo = null;
      place();
    } else {
      camTo = to;
      go();
    }
  }
  function zoom(f, px, py, now) {
    var c = camTo || cam,
      k = Math.min(3, Math.max(0.12, c.k * f));
    px = px === undefined ? stage.clientWidth / 2 : px;
    py = py === undefined ? stage.clientHeight / 2 : py;
    moved = true;
    camera({ k: k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k }, now);
  }
  function keepVisible(n) {
    var p = plan.filter(function (x) {
      return x.node === n || x.node.id === n.id;
    })[0];
    if (!p) return;
    var c = camTo || cam,
      x = p.x * c.k + c.x,
      y = p.y * c.k + c.y,
      hw = (p.w * c.k) / 2 + 24,
      hh = (p.h * c.k) / 2 + 24,
      w = stage.clientWidth,
      h = stage.clientHeight - 60,
      dx = 0,
      dy = 0;
    if (x - hw < 0) dx = hw - x;
    else if (x + hw > w) dx = w - hw - x;
    if (y - hh < 0) dy = hh - y;
    else if (y + hh > h) dy = h - hh - y;
    if (dx || dy) {
      moved = true;
      camera({ k: c.k, x: c.x + dx, y: c.y + dy });
    }
  }

  /* ================= Mouse, touch and keys ================= */
  var drag = null,
    touches = new Map(),
    pinch = null,
    stop = null;
  function listen() {
    var svg = $("p-svg");
    svg.addEventListener(
      "wheel",
      function (e) {
        e.preventDefault();
        var b = svg.getBoundingClientRect(),
          d = e.deltaY * (e.deltaMode === 1 ? 24 : 1);
        zoom(
          Math.exp(-Math.max(-240, Math.min(240, d)) * (e.ctrlKey ? 0.01 : 0.0016)),
          e.clientX - b.left,
          e.clientY - b.top,
          true
        );
      },
      { passive: false }
    );
    svg.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      svg.setPointerCapture(e.pointerId);
      if (touches.size === 2) {
        drag = null;
        var t = Array.from(touches.values());
        pinch = {
          d: Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y),
          k: cam.k,
          x: (t[0].x + t[1].x) / 2,
          y: (t[0].y + t[1].y) / 2,
          cx: cam.x,
          cy: cam.y
        };
        return;
      }
      var g = e.target.closest("[data-id]"),
        f = e.target.closest("[data-fold]");
      drag = {
        id: g ? g.getAttribute("data-id") : null,
        fold: !!f,
        x: e.clientX,
        y: e.clientY,
        cx: cam.x,
        cy: cam.y,
        moving: false
      };
      camTo = null;
    });
    svg.addEventListener("pointermove", function (e) {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        var t = Array.from(touches.values()),
          b = svg.getBoundingClientRect(),
          k = Math.min(3, Math.max(0.12, (pinch.k * Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y)) / pinch.d)),
          mx = (t[0].x + t[1].x) / 2,
          my = (t[0].y + t[1].y) / 2;
        moved = true;
        cam = {
          k: k,
          x: mx - b.left - ((pinch.x - b.left - pinch.cx) * k) / pinch.k,
          y: my - b.top - ((pinch.y - b.top - pinch.cy) * k) / pinch.k
        };
        place();
        return;
      }
      if (!drag) return;
      var dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (!drag.moving) {
        if (Math.hypot(dx, dy) < 6) return;
        drag.moving = true;
        var it = drag.id && find(drag.id);
        drag.node = it && it.depth && !job ? it.node : null;
        drag.set = new Map();
        if (drag.node)
          walk(drag.node, function (n) {
            var c = cur.get(n.id);
            if (c) drag.set.set(n.id, { x: c.x, y: c.y });
          });
        stage.classList.add(drag.node ? "is-moving" : "is-panning");
      }
      if (drag.node) {
        drag.set.forEach(function (s, id) {
          var c = cur.get(id);
          c.x = s.x + dx / cam.k;
          c.y = s.y + dy / cam.k;
        });
        place();
      } else {
        moved = true;
        cam.x = drag.cx + dx;
        cam.y = drag.cy + dy;
        place();
      }
    });
    function up(e) {
      if (!touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      if (pinch) {
        if (touches.size < 2) pinch = null;
        drag = null;
        return;
      }
      var d = drag;
      drag = null;
      stage.classList.remove("is-moving", "is-panning");
      if (!d) return;
      if (d.moving) {
        if (d.node) {
          if (e.type === "pointercancel") {
            go();
            return;
          }
          settle(d.node);
        }
        return;
      }
      if (e.type === "pointercancel") return;
      if (d.fold) fold(d.id);
      else if (d.id) {
        focusNode(d.id);
        select(d.id);
      } else select(null);
    }
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("dblclick", function (e) {
      var g = e.target.closest("[data-id]");
      if (g && !e.target.closest("[data-fold]")) edit(find(g.getAttribute("data-id")).node);
    });
    svg.addEventListener("keydown", keys);
  }
  /* Where the node was dropped becomes its place, or the nearest free place. */
  function settle(n) {
    var c = cur.get(n.id),
      x = c.x,
      y = c.y;
    remember();
    var i = plan.filter(function (p) {
      return p.node.id === n.id;
    })[0];
    n.dx = (n.dx || 0) + x - i.x;
    n.dy = (n.dy || 0) + y - i.y;
    var info = find(n.id);
    /* A main branch dropped on the other side of the centre opens to that side. */
    if (info.depth === 1) {
      var root = plan[0],
        sideNow = x >= root.x ? "right" : "left";
      if (n.side !== sideNow) {
        n.side = sideNow;
        n.dx = n.dy = 0;
        var again = M.layout(map.root).filter(function (p) {
          return p.node.id === n.id;
        })[0];
        n.dx = x - again.x;
        n.dy = y - again.y;
      }
    }
    var got = M.layout(map.root).filter(function (p) {
      return p.node.id === n.id;
    })[0];
    n.dx += got.x - x;
    n.dy += got.y - y;
    save().catch(fail);
    draw();
  }
  function fold(id) {
    var i = find(id);
    if (!i || !i.node.children.length || !i.depth) return;
    change(function () {
      i.node.collapsed = !i.node.collapsed;
    });
  }
  function focusNode(id) {
    stop = id;
    els.forEach(function (e, k) {
      e.g.setAttribute("tabindex", k === id ? "0" : "-1");
    });
    var e = els.get(id);
    if (e) e.g.focus({ preventScroll: true });
  }
  function keys(e) {
    var g = e.target.closest("[data-id]");
    if (!g || e.ctrlKey || e.metaKey || e.altKey) return;
    var id = g.getAttribute("data-id"),
      i = find(id),
      p = plan.filter(function (x) {
        return x.node.id === id;
      })[0],
      to = null;
    if (!i || !p) return;
    var k = e.key,
      out = p.right ? "ArrowRight" : "ArrowLeft",
      inn = p.right ? "ArrowLeft" : "ArrowRight",
      kids = i.node.collapsed ? [] : i.node.children;
    if (!i.depth && /Arrow(Left|Right)/.test(k))
      to = plan
        .filter(function (x) {
          return x.depth === 1 && x.right === (k === "ArrowRight");
        })
        .map(function (x) {
          return x.node;
        })[0];
    else if (k === out) {
      if (i.node.collapsed) fold(id);
      to = kids[0];
    } else if (k === inn) to = i.parent;
    else if (k === "ArrowUp" || k === "ArrowDown") {
      var same = plan
          .filter(function (x) {
            return x.depth === p.depth && x.right === p.right;
          })
          .sort(function (a, b) {
            return a.y - b.y;
          }),
        at = same.indexOf(p) + (k === "ArrowDown" ? 1 : -1);
      to = same[at] && same[at].node;
    } else if (k === "Home") to = map.root;
    else if (k === "Enter") select(id, true);
    else if (k === " ") fold(id);
    else if (k === "F2") edit(i.node);
    else if (k === "Delete" && i.depth && !job) remove(i.node).catch(fail);
    else if (k === "+" || k === "=") zoom(1.25);
    else if (k === "-") zoom(0.8);
    else if (k === "0") {
      moved = false;
      camera(fit(0));
    } else if (k === "Escape") select(null);
    else return;
    e.preventDefault();
    if (to) {
      focusNode(to.id);
      keepVisible(to);
      if (picked) select(to.id);
    }
  }
  document.addEventListener("keydown", function (e) {
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === "z" &&
      map &&
      !e.target.closest("input, textarea, dialog, .crawl")
    ) {
      e.preventDefault();
      back();
    }
  });
  function bar() {
    var b = main.querySelector('[data-tool="undo"]');
    if (b) b.disabled = !undo.length;
  }

  /* ================= Side panel ================= */
  function select(id, focus) {
    picked = id;
    els.forEach(function (e, k) {
      e.g.classList.toggle("is-on", k === id);
      if (!e.leaving) e.g.setAttribute("aria-selected", String(k === id));
    });
    side();
    if (id && focus) {
      var h = $("p-side").querySelector("h2");
      h.tabIndex = -1;
      h.focus();
    }
    if (id && els.get(id)) keepVisible(find(id).node);
  }
  function side() {
    var box = $("p-side"),
      i = picked && find(picked);
    if (!box) return;
    box.hidden = !i;
    box.parentNode.classList.toggle("has-side", !!i);
    if (!i) return;
    var n = i.node,
      deepest = i.depth >= M.LEVELS - 1,
      busy = job && job.node === n.id,
      u = /[\u0600-\u06ff]/.test(n.label + n.note);
    var topic =
        "topic=" +
        encodeURIComponent(n.label) +
        "&pages=" +
        n.sources
          .map(function (s) {
            return s.n;
          })
          .join(","),
      path = trail(n)
        .slice(0, -1)
        .map(function (x) {
          return x.label;
        })
        .join(" > ");
    box.style.setProperty(
      "--b",
      M.color(
        plan
          .filter(function (p) {
            return p.node.id === n.id;
          })
          .map(function (p) {
            return p.color;
          })[0]
      )
    );
    box.innerHTML =
      '<div class="side-top"><h2 dir="auto"' +
      (u ? ' class="is-urdu"' : "") +
      ">" +
      esc(n.label) +
      '</h2><button type="button" class="icon-btn" data-do="close" aria-label="Close details">' +
      SB.icon("x", 22) +
      "</button></div>" +
      (path ? '<p class="hint" dir="auto">' + esc(path) + "</p>" : "") +
      '<p dir="auto" class="side-note' +
      (u ? " is-urdu" : "") +
      '">' +
      esc(
        n.note ||
          (n.own
            ? "You added this topic. Press Edit to write an explanation."
            : i.depth
              ? "No explanation was given."
              : "The central idea of this map.")
      ) +
      "</p>" +
      (n.sources.length
        ? '<div class="side-src">' +
          n.sources
            .map(function (s, k) {
              return (
                '<button type="button" class="src-link" data-src="' +
                k +
                '"><span class="sr">Source: </span>' +
                esc(s.label) +
                "</button>"
              );
            })
            .join(" ") +
          "</div>"
        : i.depth
          ? '<p class="no-cite">' + (n.own ? "Your own topic" : "No source found") + "</p>"
          : "") +
      '<div class="side-acts"><button type="button" class="btn" data-do="expand"' +
      (deepest || job ? " disabled" : "") +
      ">" +
      SB.icon("sparkles", 18) +
      (busy ? "Expanding" : "Expand this topic") +
      "</button>" +
      (deepest ? '<p class="hint">This is the last of the ' + M.LEVELS + " levels.</p>" : "") +
      '<a class="btn btn-quiet" href="' +
      SB.url("flashcards") +
      "#" +
      topic +
      '">' +
      SB.icon("layers", 18) +
      "Make flashcards</a>" +
      '<a class="btn btn-quiet" href="' +
      SB.url("chatbot") +
      "#" +
      topic +
      '">' +
      SB.icon("message-circle", 18) +
      "Ask the chatbot</a>" +
      "</div>" +
      '<div class="side-edit"><button type="button" class="btn btn-quiet" data-do="edit"' +
      (job ? " disabled" : "") +
      ">" +
      SB.icon("pencil", 18) +
      'Edit</button><button type="button" class="btn btn-quiet" data-do="add"' +
      (deepest || job ? " disabled" : "") +
      ">" +
      SB.icon("plus", 18) +
      "Add below</button>" +
      (i.depth
        ? '<button type="button" class="btn btn-quiet" data-do="delete"' +
          (job ? " disabled" : "") +
          ">" +
          SB.icon("trash-2", 18) +
          "Delete</button>"
        : "") +
      "</div>";
  }
  /* parent: a new node under it. Otherwise edits n. */
  function edit(n, parent) {
    if (job) return;
    var d = document.createElement("dialog");
    d.className = "dialog";
    d.setAttribute("aria-labelledby", "x-title");
    d.innerHTML =
      '<h2 id="x-title">' +
      (parent ? "Add a topic" : "Edit topic") +
      '</h2><form class="fc-edit" novalidate><label class="field-label" for="x-label">Name</label><input class="input" id="x-label" maxlength="90" dir="auto" autocomplete="off"><label class="field-label" for="x-note">Explanation (optional)</label><textarea class="input" id="x-note" maxlength="600" dir="auto"></textarea><p class="sum-problem" id="x-problem" role="alert"></p><div class="btn-row"><button type="button" class="btn btn-quiet">Cancel</button><button type="submit" class="btn">Save topic</button></div></form>';
    document.body.appendChild(d);
    var name = d.querySelector("#x-label"),
      note = d.querySelector("#x-note");
    if (n) {
      name.value = n.label;
      note.value = n.note;
    }
    d.querySelector("button").addEventListener("click", function () {
      d.close();
    });
    d.addEventListener("close", function () {
      d.remove();
      if (stop && els.get(stop)) focusNode(stop);
    });
    d.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var t = name.value.replace(/\s+/g, " ").trim();
      if (!t) {
        d.querySelector("#x-problem").textContent = "Give the topic a name.";
        name.focus();
        return;
      }
      var made = null;
      change(function () {
        if (parent) {
          made = node(t, note.value.trim());
          made.own = true;
          if (find(parent.id).depth) parent.children.push(made);
          else join(parent, made);
          parent.collapsed = false;
        } else {
          n.label = t;
          n.note = note.value.trim();
        }
      });
      if (made) {
        stop = made.id;
        select(made.id);
      }
      d.close();
    });
    d.showModal();
    name.focus();
    name.select();
  }
  async function remove(n) {
    var i = find(n.id),
      count = 0;
    if (!i || !i.depth) return;
    walk(n, function () {
      count++;
    });
    if (
      count > 1 &&
      !(await ui.ask({
        title: "Delete this topic?",
        text: [
          '"' +
            n.label +
            '" and the ' +
            C.count(count - 1, "topic") +
            " under it are removed from the map. You can undo this."
        ],
        buttons: [{ label: "Delete", value: 1, danger: true }]
      }))
    )
      return;
    i = find(n.id);
    if (!i) return;
    picked = null;
    stop = i.parent.id;
    change(function () {
      i.parent.children = i.parent.children.filter(function (c) {
        return c.id !== n.id;
      });
    });
    side();
    focusNode(i.parent.id);
  }
  function all(shut) {
    change(function () {
      walk(map.root, function (n, d) {
        if (d) n.collapsed = shut && n.children.length > 0;
      });
    });
    moved = false;
    camera(shut ? fit(0) : home());
    if (
      picked &&
      !plan.some(function (p) {
        return p.node.id === picked;
      })
    )
      select(null);
  }
  async function out(kind) {
    var name = src.doc.name.replace(/\.[^.]+$/, "") + " mindmap" + (map.key === "all" ? "" : " " + map.title),
      blob,
      note = "";
    if (document.fonts) await document.fonts.ready;
    var p = M.layout(map.root);
    if (kind === "png") blob = await M.png(p);
    else {
      var s = await M.svg(p, name);
      blob = s.blob;
      if (!s.fonts) note = " The fonts could not be added, so it may look slightly different.";
    }
    var url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download =
      name
        .replace(/[\\/:*?"<>|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim() +
      "." +
      kind;
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 60000);
    var hidden = 0;
    walk(map.root, function (n) {
      if (n.collapsed && n.children.length) hidden++;
    });
    ui.toast(
      kind.toUpperCase() +
        " created. Look in your downloads." +
        (hidden ? " Folded branches are not in it." : "") +
        note,
      "success",
      6
    );
  }
  main.addEventListener("click", function (e) {
    var t = e.target.closest("[data-tool]"),
      a = e.target.closest("[data-do]"),
      s = e.target.closest("[data-src]"),
      m = e.target.closest("[data-map]"),
      n = picked && find(picked) && find(picked).node;
    if (t) {
      var k = t.getAttribute("data-tool");
      if (k === "in") zoom(1.3);
      if (k === "out") zoom(1 / 1.3);
      if (k === "fit") {
        moved = false;
        camera(fit(0));
      }
      if (job && /open|close|tidy|undo|remove/.test(k)) return;
      if (k === "open") all(false);
      if (k === "close") all(true);
      if (k === "undo") back();
      if (k === "tidy") {
        change(function () {
          walk(map.root, function (x) {
            x.dx = x.dy = 0;
          });
        });
        moved = false;
        camera(home());
      }
      if (k === "png" || k === "svg") out(k).catch(fail);
      if (k === "remove") removeMap().catch(fail);
    }
    if (s && n) S.open(src.doc.id, n.sources[+s.getAttribute("data-src")]).catch(fail);
    if (m && !job)
      db.get("results", m.getAttribute("data-map"))
        .then(function (r) {
          if (r) {
            form = { kind: r.key === "all" ? "all" : "topic", topic: r.key === "all" ? "" : r.title };
            $("p-status").replaceChildren();
            head();
            open(r);
            return saved();
          }
        })
        .catch(fail);
    if (a && n) {
      var w = a.getAttribute("data-do");
      if (w === "close") {
        select(null);
        if (stop) focusNode(stop);
      }
      if (w === "expand") expand(n);
      if (w === "edit") edit(n);
      if (w === "add") edit(null, n);
      if (w === "delete") remove(n).catch(fail);
    }
  });
  async function removeMap() {
    if (
      !(await ui.ask({
        title: "Delete this map?",
        text: ['The map "' + map.title + '" is deleted from this browser, with your changes.'],
        buttons: [{ label: "Delete map", value: 1, danger: true }]
      }))
    )
      return;
    await db.remove("results", map.id);
    map = null;
    picked = null;
    $("p-body").replaceChildren();
    stage = null;
    cur.clear();
    els.clear();
    var l = await list();
    if (l[0]) open(l[0]);
    else blank();
    await saved();
  }

  /* ================= Changes from outside ================= */
  document.addEventListener("sb:active-document", function () {
    if (job) {
      job.control.abort();
      reloadDue = true;
      ui.toast("Stopped, because you chose another document.", "info");
      return;
    }
    clear();
    load();
  });
  function clear() {
    stage = null;
    cur.clear();
    els.clear();
    cancelAnimationFrame(raf);
    raf = 0;
  }
  SB.events.onDocument(async function (id) {
    var active = await SB.documents.getActiveId();
    if (active !== loadedId) {
      if (job) {
        reloadDue = true;
        return;
      }
      clear();
      load();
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
  /* Colours are part of the drawing, so a new theme redraws it. */
  new MutationObserver(function () {
    if (map && stage) {
      draw(true);
      side();
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  load();

  SB.code.show(thisFile, {
    "mindmap.generate": generate,
    "mindmap.expand": expand
  });
})(window.StudyBuddy);
