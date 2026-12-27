/* Flashcards page: make cards from a document, manage decks, and study with spaced repetition.
   Views: the list, #deck=ID, #study=ID, #study=due (everything due today), and ?practice in the hash. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    K = SB.cards,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main");
  function $(id) {
    return document.getElementById(id);
  }
  main.innerHTML = '<div id="f-view"></div>';
  var view = $("f-view"),
    turn = 0,
    job = null,
    form = { source: "all", topic: "", count: 10, level: "medium", types: ["qa", "term", "blank"] },
    study = null,
    shown = "",
    hint = null;
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }
  function words(t, tag, cls) {
    var u = /[\u0600-\u06ff]/.test(t);
    if (u) ui.loadUrduFont();
    return (
      "<" +
      tag +
      ' dir="auto" class="' +
      (cls || "") +
      (u ? " is-urdu" : "") +
      '">' +
      esc(t).replace(/_{3,}/g, '<span class="fc-gap"><span class="sr">blank</span></span>') +
      "</" +
      tag +
      ">"
    );
  }
  function dueText(n) {
    return n.total
      ? [
          n.review ? C.count(n.review, "card") + " to review" : "",
          n.fresh ? C.count(n.fresh, "new card") : ""
        ]
          .filter(Boolean)
          .join(" and ")
      : "Nothing due today";
  }

  /* ================= Making cards ================= */
  var LEVELS = {
    easy: ["Easy", "Ask for basic facts, names and definitions that are stated directly."],
    medium: ["Medium", "Ask for understanding: how, why, causes, effects and differences."],
    hard: [
      "Hard",
      "Ask questions that need several facts from the document together: compare, apply, explain in depth. The answer must still be fully in the document."
    ]
  };
  var KINDS = {
    qa: '"qa": front is one clear question, back is a short complete answer',
    term: '"term": front is one term from the document, back is its definition without repeating the term',
    blank:
      '"blank": front is a full sentence with exactly one important word or short phrase replaced by ____, back is only the missing words'
  };
  var SCHEMA = {
    type: "object",
    required: ["cards"],
    properties: {
      cards: {
        type: "array",
        minItems: 1,
        maxItems: 24,
        items: {
          type: "object",
          required: ["type", "front", "back", "source"],
          properties: {
            type: { type: "string", enum: ["qa", "term", "blank"] },
            front: { type: "string", minLength: 2, maxLength: 500 },
            back: { type: "string", minLength: 1, maxLength: 700 },
            source: { type: "string" }
          }
        }
      }
    }
  };

  function share(count, types) {
    return types
      .map(function (t, i) {
        return { type: t, n: Math.floor(count / types.length) + (i < count % types.length ? 1 : 0) };
      })
      .filter(function (x) {
        return x.n;
      });
  }
  function usable(raw, passages, level) {
    var front = raw.front.trim(),
      back = raw.back.trim(),
      type = raw.type,
      clean = function (t) {
        return t
          .replace(/\s*[\[(]\s*S\s*\d+[^\])]*[\])]/gi, "")
          .replace(/\*\*/g, "")
          .trim();
      };
    front = clean(front);
    back = clean(back);
    if (type === "blank") {
      front = front.replace(/_{2,}|\[(blank|\.\.\.)\]|\.{4,}/gi, K.BLANK);
      if (front.indexOf(K.BLANK) < 0) {
        var m = S.termPattern(back).exec(front);
        if (!m) return null;
        front = front.slice(0, m.index) + K.BLANK + front.slice(m.index + m[0].length);
      }
      /* The answer must not stand elsewhere in the sentence. */
      if (S.termPattern(back).test(front.replace(/_{3,}/g, " "))) return null;
    }
    if (!front || !back || front.toLowerCase() === back.toLowerCase()) return null;
    var id = (/(\d+)/.exec(raw.source) || [])[1],
      p =
        passages.filter(function (x) {
          return x.id === +id;
        })[0] || S.closest(front.replace(/_{3,}/g, " ") + " " + back, passages);
    return {
      type: type,
      front: front,
      back: back,
      level: level,
      source: p
        ? {
            n: p.n,
            unit: p.unit,
            label: p.label,
            text: p.text,
            heading: p.heading,
            chunkId: p.chunk ? p.chunk.id : null
          }
        : null
    };
  }

  async function make() {
    var id = await SB.documents.getActiveId(),
      src = await S.load(id),
      spec = JSON.parse(JSON.stringify(form)),
      control = new AbortController(),
      run = null,
      deck = null,
      cards = [],
      dropped = 0,
      asked = 0;
    if (!src) return;
    var list = src.passages,
      name = src.doc.name.replace(/\.[^.]+$/, ""),
      label = "Whole document",
      keys = null;
    $("m-problem").textContent = "";
    try {
      if (!spec.types.length) throw new Error("Choose at least one card type.");
      if (spec.source === "topic") {
        var about = S.topic(src, spec.topic, hint && hint.topic === spec.topic.trim() ? hint.pages : null);
        label = about.label;
        list = about.list;
      }
      if (spec.source === "keywords") {
        keys = await savedWords(id);
        label = "Keywords";
        if (!keys.length) throw new Error("There are no saved keywords for this document.");
        list = list.filter(function (p) {
          return keys.some(function (k) {
            return S.termPattern(k.term).test(p.text);
          });
        });
      }
      if (!list.length) throw new Error("This document has no text to make cards from.");
    } catch (e) {
      $("m-problem").textContent = e.message;
      if (spec.source === "topic") $("m-topic").focus();
      return;
    }

    job = { control: control };
    lock(true);
    $("m-status").innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="m-now" role="status">Preparing</strong><progress max="' +
      spec.count +
      '" value="0" aria-label="Cards made"></progress></div><button type="button" class="btn btn-quiet" id="m-stop">Stop</button></div><ul class="fc-made" id="m-made" aria-label="New cards"></ul>';
    $("m-stop").addEventListener("click", function () {
      control.abort();
    });
    $("m-status").scrollIntoView({ block: "nearest", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    var old = await db.getAllBy("cards", "documentId", id),
      say = function (t) {
        var n = $("m-now");
        if (n) n.textContent = t;
      };
    async function keep(fresh) {
      if (!fresh.length) return;
      if (!deck) deck = await K.createDeck(id, name + ": " + label, "ai");
      var rows = fresh.map(function (c, i) {
        return K.make(deck, c, cards.length + i);
      });
      await K.saveCards(id, rows);
      cards = cards.concat(rows);
      if ($("m-made")) {
        rows.forEach(function (c) {
          $("m-made").insertAdjacentHTML("beforeend", "<li>" + words(c.front, "span") + "</li>");
        });
        view.querySelector("#m-status progress").value = cards.length;
      }
    }
    function accept(raws, passages) {
      var fresh = [];
      raws.forEach(function (r) {
        if (spec.types.indexOf(r.type) < 0) return;
        var c = usable(r, passages, spec.level);
        if (!c) {
          dropped++;
          return;
        }
        if (K.isDuplicate(c, old.concat(cards, fresh))) {
          asked++;
          return;
        }
        if (cards.length + fresh.length < spec.count) fresh.push(c);
      });
      return fresh;
    }
    try {
      run = SB.events.run({
        documentId: id,
        feature: "flashcards",
        title: "Making " + spec.count + " flashcards"
      });
      var code = run.code.enter("flashcards.make", SB.code.count(spec.count, "card") + " wanted");
      var lang = (await ai.getSettings()).language,
        plan = share(spec.count, spec.types);
      if (keys && spec.types.indexOf("term") >= 0) {
        /* Saved keywords already have a definition, so these cards need no AI. */
        var want = plan.filter(function (x) {
            return x.type === "term";
          })[0].n,
          ready = keys.slice(0, spec.types.length === 1 ? spec.count : want).map(function (k) {
            var p =
              src.passages.filter(function (x) {
                return x.n === k.pages[0].n && S.termPattern(k.term).test(x.text);
              })[0] ||
              src.passages.filter(function (x) {
                return S.termPattern(k.term).test(x.text);
              })[0];
            return { type: "term", front: k.term, back: k.definition, source: "S" + (p ? p.id : 0) };
          });
        run.note("Using " + C.count(ready.length, "saved keyword") + " with their definitions");
        run.use(
          S.chunksOf(
            ready
              .map(function (r) {
                return src.passages[+r.source.slice(1) - 1];
              })
              .filter(Boolean)
          ),
          "for the saved keywords"
        );
        await keep(accept(ready, src.passages));
        run.progress(cards.length, spec.count, C.count(cards.length, "card") + " made from saved keywords");
        if (spec.types.length > 1)
          plan = plan.filter(function (x) {
            return x.type !== "term";
          });
      }
      var rounds =
          keys && spec.types.length === 1 && spec.types[0] === "term"
            ? 0
            : Math.ceil((spec.count - cards.length) / 10),
        kinds = plan.map(function (x) {
          return x.type;
        }),
        extra = false;
      for (var r = 0; r < rounds || (!extra && rounds && cards.length < spec.count); r++) {
        /* One extra request makes up for duplicates and unusable cards. */
        if (r >= rounds) extra = true;
        var need = Math.min(10, spec.count - cards.length),
          left = Math.max(1, rounds - r);
        if (!extra) need = Math.min(need, Math.ceil((spec.count - cards.length) / left));
        if (need < 1) break;
        var avoid = old
            .concat(cards)
            .slice(-45)
            .map(function (c) {
              return c.front.slice(0, 90);
            }),
          opts = {
            schema: SCHEMA,
            language: lang,
            signal: control.signal,
            run: run,
            label: "Making flashcards",
            maxTokens: lang === "ur" ? 2600 : 1900,
            temperature: 0.5,
            system:
              "Use only facts from the document. Every card must be correct, clear on its own, and test one thing.",
            prompt:
              "Make " +
              (need + (extra ? 2 : 0)) +
              " study flashcards: " +
              share(need, kinds)
                .map(function (x) {
                  return x.n + " of type " + x.type;
                })
                .join(", ") +
              ".\nCard types:\n" +
              kinds
                .map(function (k) {
                  return "- " + KINDS[k];
                })
                .join("\n") +
              "\nDifficulty: " +
              LEVELS[spec.level][1] +
              '\n"source" is the marker of the passage that holds the answer, such as "S12". Put no markers in front or back.' +
              (spec.source === "topic"
                ? "\nOnly make cards about this topic: " + spec.topic.trim().slice(0, 200)
                : "") +
              (keys
                ? "\nMake cards about these terms: " +
                  keys
                    .slice(0, 25)
                    .map(function (k) {
                      return k.term;
                    })
                    .join(", ")
                : "") +
              (avoid.length
                ? "\nThese cards exist already. Do not repeat them:\n- " + avoid.join("\n- ")
                : "")
          };
        var room = await ai.documentRoom(opts),
          total = list.reduce(function (s, p) {
            return s + S.cost(p);
          }, 0),
          part = list;
        if (total > room && !extra)
          part = list.slice(
            Math.floor((list.length * r) / rounds),
            Math.ceil((list.length * (r + 1)) / rounds)
          );
        part = S.spread(part.length ? part : list, room);
        say(
          cards.length +
            " of " +
            spec.count +
            " cards made. Reading " +
            (part.length === list.length ? "the text" : "part " + Math.min(r + 1, rounds) + " of " + rounds)
        );
        code.at(
          "passages chosen",
          SB.code.count(list.length, "passage"),
          SB.code.count(part.length, "passage") + " fit in one request"
        );
        run.use(
          S.chunksOf(part),
          extra ? "for the last cards" : "for cards " + (cards.length + 1) + " to " + (cards.length + need)
        );
        var a = await ai.generateJSON(Object.assign({ document: S.write(part) }, opts));
        await keep(accept(a.data.cards, part));
        code.at(
          "cards checked and saved",
          SB.code.count(a.data.cards.length, "card") + " came back",
          cards.length + " of " + spec.count + " saved so far"
        );
        run.progress(cards.length, spec.count, cards.length + " of " + spec.count + " cards made and saved");
      }
      if (!cards.length)
        throw new ai.AiError(
          "empty",
          asked
            ? "Every new card was a duplicate of one you already have. Choose another topic or difficulty."
            : "No usable cards came back. Try again."
        );
      code.end(
        "deck finished",
        SB.code.count(cards.length, "card"),
        asked + " duplicates and " + dropped + " unusable cards left out"
      );
      run.end({
        message:
          C.count(cards.length, "flashcard") +
          " made" +
          (asked ? ", " + C.count(asked, "duplicate") + " removed" : ""),
        counts: { cards: cards.length, duplicates: asked }
      });
      finish(
        "success",
        C.count(cards.length, "card") + " ready",
        [
          cards.length < spec.count
            ? "You asked for " + spec.count + ". There was not enough different material for more."
            : "",
          asked ? C.count(asked, "duplicate") + (asked === 1 ? " was" : " were") + " removed." : "",
          dropped ? C.count(dropped, "unusable card") + (dropped === 1 ? " was" : " were") + " left out." : ""
        ]
          .filter(Boolean)
          .join(" ")
      );
    } catch (e) {
      if (run) run.fail(e);
      if (e.code === "gone") return;
      if (!e.code) console.error(e);
      if (cards.length)
        finish(
          e.code === "cancelled" ? "empty" : "error",
          e.code === "cancelled" ? "Stopped" : "Not all cards could be made",
          (e.code === "cancelled" ? "" : e.message + " ") +
            "The " +
            C.count(cards.length, "card") +
            " made so far " +
            (cards.length === 1 ? "is" : "are") +
            " saved.",
          e.detail
        );
      else {
        var st = ai.errorState(e, make);
        if (e.code === "cancelled") {
          st.kind = "empty";
          st.icon = "pause";
          st.title = "Stopped";
          st.text = "No cards were made.";
        }
        ui.state($("m-status"), st);
      }
    } finally {
      job = null;
      lock(false);
      drawDecks().catch(fail);
    }
    function finish(kind, title, text, detail) {
      ui.state($("m-status"), {
        kind: kind,
        icon: kind === "empty" ? "pause" : undefined,
        title: title,
        text: text + (detail ? " Details: " + detail : ""),
        actions: [
          { label: "Study now", href: "#study=" + deck.id },
          { label: "See the cards", href: "#deck=" + deck.id }
        ]
      });
    }
  }
  function lock(on) {
    var f = $("m-form");
    if (f) f.inert = on;
  }
  /* Keywords saved by the Summary page, without repeats. */
  async function savedWords(id) {
    var out = new Map();
    (await db.getAllBy("results", "documentId", id))
      .filter(function (r) {
        return r.type === "keywords";
      })
      .sort(function (a, b) {
        return (a.scopeKey === "all" ? 0 : 1) - (b.scopeKey === "all" ? 0 : 1);
      })
      .forEach(function (r) {
        r.list.forEach(function (k) {
          var key = k.term.toLowerCase();
          if (!out.has(key)) out.set(key, k);
        });
      });
    return Array.from(out.values());
  }

  /* ================= List view ================= */
  async function home() {
    var mine = ++turn;
    document.title = "Flashcards | Study Buddy";
    view.innerHTML =
      '<header class="set-head fc-head"><div><h1>Flashcards</h1><p id="f-due">Checking what is due</p></div><div id="f-go"></div></header><section class="fc-decks" aria-labelledby="d-title"><h2 id="d-title">Your decks</h2><div id="d-list"></div></section><section class="fc-make" aria-labelledby="m-title"><h2 id="m-title">Make new cards</h2><div id="m-body"></div></section>';
    await Promise.all([drawDecks(), drawForm(mine)]);
    if (/^#topic=/.test(location.hash) && $("m-topic")) {
      $("m-title").scrollIntoView();
      $("m-topic").focus({ preventScroll: true });
    }
  }
  async function drawDecks() {
    if (!$("d-list")) return;
    var r = await Promise.all([K.decks(), db.getAll("cards"), db.getAll("documents")]),
      list = $("d-list");
    if (!list) return;
    var decks = r[0],
      all = K.count(r[1]),
      names = new Map(
        r[2].map(function (d) {
          return [d.id, d.name];
        })
      );
    $("f-due").textContent = r[1].length
      ? all.total
        ? dueText(all) + " today"
        : "Nothing is due today. Well done."
      : "Cards you make come back just before you would forget them.";
    $("f-go").innerHTML = all.total
      ? '<a class="btn btn-ink" href="#study=due">Study ' + C.count(all.total, "card") + "</a>"
      : "";
    if (!decks.length) {
      ui.state(list, {
        kind: "empty",
        icon: "layers",
        title: "No decks yet",
        text: "Make your first cards below."
      });
      return;
    }
    var html =
      '<ul class="docs">' +
      decks
        .map(function (d) {
          var mineCards = r[1].filter(function (c) {
              return c.deckId === d.id;
            }),
            n = K.count(mineCards);
          return (
            '<li class="fc-deck"><div><h3><a href="#deck=' +
            d.id +
            '">' +
            esc(d.name) +
            "</a></h3><p>" +
            esc(names.get(d.documentId) || "") +
            ", " +
            C.count(mineCards.length, "card") +
            '</p></div><span class="doc-status is-' +
            (n.total ? "busy" : "ok") +
            '">' +
            (mineCards.length ? dueText(n) : "Empty") +
            '</span><div class="btn-row">' +
            (n.total
              ? '<a class="btn" href="#study=' +
                d.id +
                '">Study<span class="sr">: ' +
                esc(d.name) +
                "</span></a>"
              : "") +
            '<a class="btn btn-quiet" href="#deck=' +
            d.id +
            '">Open<span class="sr">: ' +
            esc(d.name) +
            "</span></a></div></li>"
          );
        })
        .join("") +
      "</ul>";
    if (list.getAttribute("data-html") !== html) {
      list.innerHTML = html;
      list.setAttribute("data-html", html);
    }
  }
  var tick = '<span class="tick" aria-hidden="true">' + SB.icon("check", 16) + "</span>";
  function radios(name, legend, options, value) {
    return (
      '<fieldset class="sum-scope fc-pick"><legend class="field-label">' +
      legend +
      '</legend><div class="tabs">' +
      options
        .map(function (o) {
          return (
            "<label" +
            (o[2] === false ? ' class="is-off"' : "") +
            '><input type="radio" name="' +
            name +
            '" value="' +
            o[0] +
            '"' +
            (String(o[0]) === String(value) ? " checked" : "") +
            (o[2] === false ? " disabled" : "") +
            "><span>" +
            o[1] +
            "</span></label>"
          );
        })
        .join("") +
      "</div></fieldset>"
    );
  }
  async function drawForm(mine) {
    var body = $("m-body"),
      id = await SB.documents.getActiveId(),
      d = id && (await db.get("documents", id));
    if (mine !== turn || !$("m-body")) return;
    if (!d || d.status !== "ready") {
      var any = (await db.getAll("documents")).some(function (x) {
        return x.status === "ready";
      });
      ui.state(body, {
        kind: "empty",
        icon: "file-text",
        title: any ? "Choose a document" : "No document yet",
        text: any
          ? "Pick the active document in the bar at the top."
          : "Upload your notes first. Cards are made only from what they say.",
        actions: [{ label: "Open Library", href: SB.url("library") }]
      });
      return;
    }
    var got = await Promise.all([
      savedWords(id),
      db.getAllBy("pages", "documentId", id),
      ai.getKey("groq"),
      ai.getKey("gemini")
    ]);
    if (mine !== turn || !$("m-body")) return;
    var heads = Array.from(
        new Set(
          SB.rag
            .outline(
              got[1].sort(function (a, b) {
                return a.n - b.n;
              })
            )
            .map(function (h) {
              return h.text;
            })
        )
      ).slice(0, 300),
      keys = got[0].length;
    if (!keys && form.source === "keywords") form.source = "all";
    body.innerHTML =
      '<form id="m-form" class="sum-form" novalidate><p class="hint">From <strong>' +
      esc(d.name) +
      "</strong>, the active document.</p>" +
      radios(
        "source",
        "Make cards from",
        [
          ["all", "Whole document"],
          ["topic", "A topic"],
          ["keywords", "Saved keywords", keys > 0]
        ],
        form.source
      ) +
      (keys
        ? ""
        : '<p class="hint">Keywords are found on the <a class="text-link" href="' +
          SB.url("summary") +
          '">Summary page</a>. There are none for this document yet.</p>') +
      '<div id="m-topicbox" class="fc-topic"' +
      (form.source === "topic" ? "" : " hidden") +
      '><label class="field-label" for="m-topic">Topic</label><input class="input" id="m-topic" list="m-heads" maxlength="200" autocomplete="off" placeholder="Type a topic' +
      (heads.length ? " or pick a heading" : "") +
      '" aria-describedby="m-problem"><datalist id="m-heads">' +
      heads
        .map(function (h) {
          return '<option value="' + esc(h) + '"></option>';
        })
        .join("") +
      "</datalist></div>" +
      '<div class="fc-row">' +
      radios(
        "count",
        "How many",
        [
          [10, "10"],
          [20, "20"],
          [30, "30"]
        ],
        form.count
      ) +
      radios(
        "level",
        "Difficulty",
        Object.keys(LEVELS).map(function (l) {
          return [l, LEVELS[l][0]];
        }),
        form.level
      ) +
      "</div>" +
      '<fieldset class="lang-grid"><legend class="field-label">Card types</legend>' +
      [
        ["qa", "message-circle-question", "What, how and why"],
        ["term", "tag", "A word and its meaning"],
        ["blank", "text-cursor-input", "The missing word in a sentence"]
      ]
        .map(function (t) {
          return (
            '<label class="choice"><input type="checkbox" name="types" value="' +
            t[0] +
            '"' +
            (form.types.indexOf(t[0]) >= 0 ? " checked" : "") +
            '><span class="choice-body sum-type">' +
            SB.icon(t[1], 26) +
            "<span><strong>" +
            K.TYPES[t[0]] +
            "</strong><small>" +
            t[2] +
            "</small></span></span>" +
            tick +
            "</label>"
          );
        })
        .join("") +
      "</fieldset>" +
      '<p class="sum-problem" id="m-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">' +
      SB.icon("layers", 20) +
      'Make cards</button><button type="button" class="btn btn-quiet" data-act="empty-deck">New empty deck</button><p class="hint" id="m-plan"></p></div></form><div id="m-status"></div>';
    $("m-topic").value = form.topic;
    var hasKey = got[2] || got[3];
    planText(hasKey);
    $("m-form").addEventListener("change", function (e) {
      read();
      $("m-topicbox").hidden = form.source !== "topic";
      planText(hasKey);
      if (e.target.id !== "m-topic") $("m-problem").textContent = "";
    });
    $("m-form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (job) return;
      read();
      make().catch(function (x) {
        job = null;
        lock(false);
        fail(x);
      });
    });
  }
  function read() {
    var f = $("m-form"),
      v = function (n) {
        return f.querySelector("[name=" + n + "]:checked").value;
      };
    form = {
      source: v("source"),
      topic: $("m-topic").value,
      count: +v("count"),
      level: v("level"),
      types: Array.from(f.querySelectorAll("[name=types]:checked"), function (i) {
        return i.value;
      })
    };
  }
  function planText(hasKey) {
    var p = $("m-plan"),
      only = form.source === "keywords" && form.types.join() === "term";
    if (only) {
      p.textContent = "Uses the saved definitions, without AI.";
      return;
    }
    if (!hasKey) {
      p.innerHTML =
        'Making cards needs a Groq or Gemini key. <a class="text-link" href="' +
        SB.url("settings") +
        '">Open Settings</a>';
      return;
    }
    var n = Math.ceil(form.count / 10);
    p.textContent =
      "Uses " +
      (n === 1 ? "1 or 2" : n + " or " + (n + 1)) +
      " AI requests. In a long document, cards come from passages spread over it.";
  }

  /* ================= Deck view ================= */
  async function deckView(id) {
    var mine = ++turn,
      deck = await db.get("decks", id);
    if (mine !== turn) return;
    if (!deck) {
      ui.state(view, {
        kind: "error",
        title: "This deck does not exist",
        text: "It may have been deleted.",
        actions: [{ label: "All decks", href: "#" }]
      });
      return;
    }
    var cards = await K.of(id),
      d = await db.get("documents", deck.documentId),
      n = K.count(cards);
    if (mine !== turn) return;
    document.title = deck.name + " | Study Buddy";
    var html =
      '<a class="text-link back" href="#">' +
      SB.icon("arrow-left", 18) +
      'All decks</a><header class="fc-deckhead"><h1>' +
      esc(deck.name) +
      "</h1><p>" +
      esc(d ? d.name : "") +
      ", " +
      C.count(cards.length, "card") +
      ". " +
      (cards.length ? dueText(n) + "." : "") +
      '</p><div class="btn-row">' +
      (n.total
        ? '<a class="btn" href="#study=' + id + '">Study ' + C.count(n.total, "card") + "</a>"
        : cards.length
          ? '<a class="btn" href="#study=' + id + '&practice">Practise anyway</a>'
          : "") +
      [
        ["add", "Add my own card", "pencil", true],
        ["shuffle", "Shuffle", "shuffle", cards.length > 1],
        ["csv", "Export CSV", "download", cards.length > 0],
        ["rename", "Rename", "pencil", true],
        ["delete-deck", "Delete deck", "trash-2", true]
      ]
        .map(function (b) {
          return b[3]
            ? '<button type="button" class="btn btn-quiet" data-act="' +
                b[0] +
                '">' +
                SB.icon(b[2], 18) +
                b[1] +
                "</button>"
            : "";
        })
        .join("") +
      '</div></header><div id="k-list"></div>';
    var focus =
        document.activeElement && view.contains(document.activeElement)
          ? document.activeElement.getAttribute("data-act")
          : null,
      key = JSON.stringify([html, cards]);
    if (shown === key && $("k-list")) return;
    shown = key;
    view.setAttribute("data-deck", id);
    view.innerHTML = html;
    if (!cards.length)
      ui.state($("k-list"), {
        kind: "empty",
        icon: "layers",
        title: "This deck is empty",
        text: "Add your own card, or make cards from a document.",
        actions: [
          {
            label: "Add my own card",
            onClick: function () {
              edit(deck, null).catch(fail);
            }
          }
        ]
      });
    else
      $("k-list").innerHTML =
        '<ol class="fc-cards">' +
        cards
          .map(function (c, i) {
            return (
              '<li data-card="' +
              c.id +
              '"><div class="fc-side">' +
              words(c.front, "p", "fc-q") +
              words(c.back, "p") +
              '</div><div class="fc-info"><span>' +
              K.TYPES[c.type] +
              "</span><span>" +
              K.when(c) +
              (c.lapses ? ", forgotten " + C.count(c.lapses, "time") : "") +
              "</span>" +
              (c.source
                ? '<button type="button" class="src-link" data-act="source"><span class="sr">Source: </span>' +
                  esc(c.source.label) +
                  "</button>"
                : '<span class="no-cite">' + (c.own ? "Your own card" : "No source found") + "</span>") +
              '</div><div class="doc-tools"><button type="button" class="icon-btn" data-act="edit" title="Edit" aria-label="Edit card ' +
              (i + 1) +
              '">' +
              SB.icon("pencil", 20) +
              '</button><button type="button" class="icon-btn" data-act="delete-card" title="Delete" aria-label="Delete card ' +
              (i + 1) +
              '">' +
              SB.icon("trash-2", 20) +
              "</button></div></li>"
            );
          })
          .join("") +
        "</ol>";
    if (focus) {
      var f = view.querySelector('[data-act="' + focus + '"]');
      if (f) f.focus({ preventScroll: true });
    }
  }
  /* Resolves when the card is saved or the dialog is closed. */
  function edit(deck, card) {
    return new Promise(function (done) {
      var d = document.createElement("dialog");
      d.className = "dialog";
      d.setAttribute("aria-labelledby", "e-title");
      d.innerHTML =
        '<h2 id="e-title">' +
        (card ? "Edit card" : "Add my own card") +
        '</h2><form class="fc-edit" novalidate><label class="field-label" for="e-type">Type</label><select class="input" id="e-type">' +
        Object.keys(K.TYPES)
          .map(function (t) {
            return '<option value="' + t + '">' + K.TYPES[t] + "</option>";
          })
          .join("") +
        '</select><label class="field-label" for="e-front" id="e-fl"></label><textarea class="input" id="e-front" maxlength="1000" dir="auto"></textarea><p class="hint" id="e-hint"></p><label class="field-label" for="e-back" id="e-bl"></label><textarea class="input" id="e-back" maxlength="2000" dir="auto"></textarea><p class="sum-problem" id="e-problem" role="alert"></p><div class="btn-row"><button type="button" class="btn btn-quiet" id="e-cancel">Cancel</button><button type="submit" class="btn">Save card</button></div></form>';
      document.body.appendChild(d);
      var q = function (s) {
        return d.querySelector(s);
      };
      function labels() {
        var t = q("#e-type").value;
        q("#e-fl").textContent = { qa: "Question", term: "Term", blank: "Sentence with a blank" }[t];
        q("#e-bl").textContent = { qa: "Answer", term: "Definition", blank: "Missing words" }[t];
        q("#e-hint").textContent =
          t === "blank" ? "Type ____ (four underscores) where the words are missing." : "";
      }
      if (card) {
        q("#e-type").value = card.type;
        q("#e-front").value = card.front;
        q("#e-back").value = card.back;
      }
      labels();
      q("#e-type").addEventListener("change", labels);
      q("#e-cancel").addEventListener("click", function () {
        d.close();
      });
      d.addEventListener("close", function () {
        d.remove();
        done();
      });
      q("form").addEventListener("submit", async function (e) {
        e.preventDefault();
        var data = {
            type: q("#e-type").value,
            front: q("#e-front").value.trim(),
            back: q("#e-back").value.trim()
          },
          bad = "";
        if (data.type === "blank") data.front = data.front.replace(/_{2,}/g, K.BLANK);
        if (!data.front || !data.back) bad = "Fill in both sides of the card.";
        else if (data.type === "blank" && data.front.indexOf(K.BLANK) < 0)
          bad = "Type ____ where the words are missing.";
        try {
          var others = (await K.of(deck.id)).filter(function (c) {
            return !card || c.id !== card.id;
          });
          if (!bad && K.isDuplicate(data, others)) bad = "This deck already has a card like this.";
          if (bad) {
            q("#e-problem").textContent = bad;
            (data.front ? q("#e-back") : q("#e-front")).focus();
            return;
          }
          await K.saveCards(deck.documentId, [
            card
              ? Object.assign({}, card, data, { mix: undefined })
              : K.make(
                  deck,
                  Object.assign(data, { own: true }),
                  others.length
                    ? Math.max.apply(
                        null,
                        others.map(function (c) {
                          return c.order;
                        })
                      ) + 1
                    : 0
                )
          ]);
          ui.toast("Card saved.", "success", 3);
          d.close();
        } catch (x) {
          q("#e-problem").textContent = "The card could not be saved. " + x.message;
        }
      });
      d.showModal();
      (card ? q("#e-front") : q("#e-type")).focus();
    });
  }
  async function act(name, li) {
    if (name === "empty-deck") {
      var doc = await db.get("documents", await SB.documents.getActiveId()),
        n = await ui.ask({
          title: "New empty deck",
          text: ["It belongs to " + doc.name + "."],
          input: { label: "Name", value: "My cards" },
          buttons: [{ label: "Create deck", main: true }]
        });
      if (n) location.hash = "deck=" + (await K.createDeck(doc.id, n)).id;
      return;
    }
    var deck = await db.get("decks", view.getAttribute("data-deck"));
    if (!deck) return;
    var cards = await K.of(deck.id),
      card =
        li &&
        cards.filter(function (c) {
          return c.id === li.getAttribute("data-card");
        })[0];
    if (name === "add") return edit(deck, null);
    if (name === "edit" && card) return edit(deck, card);
    if (name === "source" && card) return S.open(card.documentId, card.source);
    if (name === "rename") {
      var t = await ui.ask({
        title: "Rename deck",
        text: [],
        input: { label: "Name", value: deck.name },
        buttons: [{ label: "Rename", main: true }]
      });
      if (t && t !== deck.name) {
        deck.name = t.slice(0, 120);
        await K.saveDeck(deck);
      }
    }
    if (name === "shuffle") {
      var mix = cards
        .map(function (c) {
          return [Math.random(), c];
        })
        .sort(function (a, b) {
          return a[0] - b[0];
        });
      mix.forEach(function (m, i) {
        m[1].order = i;
        m[1].createdAt = deck.createdAt;
      });
      await K.saveCards(deck.documentId, cards);
      ui.toast("The cards are in a new order.", "success", 3);
    }
    if (name === "csv") {
      var url = URL.createObjectURL(K.csv(deck, cards)),
        a = document.createElement("a");
      a.href = url;
      a.download =
        deck.name
          .replace(/[\\/:*?"<>|]+/g, " ")
          .replace(/\s+/g, " ")
          .trim() + ".csv";
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 60000);
      ui.toast("CSV file created. Look in your downloads.", "success", 4);
    }
    if (
      name === "delete-card" &&
      card &&
      (await ui.ask({
        title: "Delete this card?",
        text: ['"' + card.front.slice(0, 160) + '"', "Your past answers stay in your study history."],
        buttons: [{ label: "Delete card", value: 1, danger: true }]
      }))
    )
      await K.removeCard(card);
    if (
      name === "delete-deck" &&
      (await ui.ask({
        title: "Delete this deck?",
        text: [
          '"' + deck.name + '" and its ' + C.count(cards.length, "card") + " are deleted from this browser.",
          "Your past answers stay in your study history."
        ],
        buttons: [{ label: "Delete deck", value: 1, danger: true }]
      }))
    ) {
      await K.removeDeck(deck);
      ui.toast(deck.name + " was deleted.", "success", 4);
      location.hash = "";
    }
  }

  /* ================= Study view ================= */
  async function studyView(id, practice) {
    var mine = ++turn,
      deck = id === "due" ? null : await db.get("decks", id);
    if (mine !== turn) return;
    if (id !== "due" && !deck) {
      deckView(id);
      return;
    }
    var cards = id === "due" ? await db.getAll("cards") : await K.of(id);
    if (mine !== turn) return;
    var n = K.count(cards),
      back = deck ? "#deck=" + deck.id : "#";
    if (!practice)
      cards = cards.filter(function (c) {
        return c.state === "new" || K.isDue(c);
      });
    cards.forEach(function (c) {
      c.mix = 0;
    });
    document.title = "Study | Study Buddy";
    study = null;
    if (!cards.length) {
      ui.state(view, {
        kind: "success",
        title: "Nothing is due",
        text:
          deck && deck.name
            ? "Come back when cards are due, or practise without changing the schedule."
            : "Come back tomorrow, or make new cards.",
        actions: deck
          ? [
              { label: "Practise anyway", href: "#study=" + deck.id + "&practice" },
              { label: "Back to the deck", href: back }
            ]
          : [{ label: "All decks", href: "#" }]
      });
      return;
    }
    study = {
      deck: deck,
      cards: cards,
      queue: practice ? cards.slice() : null,
      practice: practice,
      total: practice ? cards.length : n.total,
      done: new Set(),
      counts: [0, 0, 0, 0],
      card: null,
      flipped: false,
      last: null,
      at: 0,
      busy: false,
      undo: null,
      back: back,
      start: Date.now()
    };
    view.innerHTML =
      '<div class="study"><header class="study-top"><a class="text-link back" href="' +
      back +
      '">' +
      SB.icon("arrow-left", 18) +
      'Stop studying</a><p id="y-left" role="status"></p><div class="btn-row"><button type="button" class="icon-btn" id="y-undo" title="Undo last answer (U)" aria-label="Undo last answer" disabled>' +
      SB.icon("undo-2", 20) +
      '</button><button type="button" class="icon-btn" id="y-mix" title="Shuffle" aria-label="Shuffle the cards that are left">' +
      SB.icon("shuffle", 20) +
      '</button></div></header><h1 class="sr">Study ' +
      esc(deck ? deck.name : "all due cards") +
      '</h1><progress id="y-bar" max="' +
      study.total +
      '" value="0" aria-label="Cards finished"></progress>' +
      (practice
        ? '<p class="hint">Practice: your answers are saved, but the schedule does not change.</p>'
        : "") +
      '<div class="flip" id="y-flip"><div class="flip-in"><section class="face face-front" aria-label="Front"><p class="face-type"></p><div class="face-text" tabindex="0"></div></section><section class="face face-back" aria-label="Back"><p class="face-type">Answer</p><div class="face-text" tabindex="0"></div><div class="face-foot"></div></section></div><span class="swipe-tag" aria-hidden="true"></span></div>' +
      '<div class="study-act" id="y-act"></div><p class="hint study-keys">Keys: Space turns the card, 1 to 4 answer, U undoes. On a phone, tap to turn, then swipe left for Again or right for Good.</p></div>';
    $("y-undo").addEventListener("click", undo);
    $("y-mix").addEventListener("click", function () {
      study.cards.forEach(function (c) {
        c.mix = Math.random();
      });
      if (study.queue)
        study.queue.sort(function (a, b) {
          return a.mix - b.mix;
        });
      if (!study.flipped) next();
      ui.toast("The cards that are left were shuffled.", "success", 3);
    });
    swipe($("y-flip"));
    next();
    scrollTo(0, 0);
  }
  /* card: shows this one again, after Undo */
  function next(card) {
    var s = study,
      c = card || (s.practice ? s.queue[0] : K.next(s.cards, Date.now(), s.last));
    if (!c) {
      over();
      return;
    }
    s.card = c;
    s.flipped = false;
    s.at = performance.now();
    s.shown = performance.now();
    var box = $("y-flip"),
      size = function (t) {
        return t.length > 260 ? " is-long" : t.length > 90 ? " is-mid" : "";
      };
    box.classList.add("is-swap");
    box.classList.remove("is-flipped");
    box.style.transform = "";
    box.querySelector(".face-front .face-type").textContent = K.TYPES[c.type];
    box.querySelector(".face-front .face-text").innerHTML = words(c.front, "p", size(c.front));
    box.querySelector(".face-front").inert = false;
    box.querySelector(".face-back").inert = true;
    /* The answer is put in only when the card is turned, so it can never be seen early. */
    box.querySelector(".face-back .face-text").replaceChildren();
    box.querySelector(".face-foot").replaceChildren();
    void box.offsetWidth;
    box.classList.remove("is-swap");
    $("y-left").textContent = C.count(Math.max(1, s.total - s.done.size), "card") + " left";
    $("y-bar").value = s.done.size;
    $("y-undo").disabled = !s.undo;
    $("y-act").innerHTML = '<button type="button" class="btn btn-main" id="y-show">Show answer</button>';
    $("y-show").addEventListener("click", function () {
      turnCard();
    });
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))
      $("y-show").focus({ preventScroll: true });
  }
  function turnCard() {
    var s = study,
      box = $("y-flip"),
      c = s && s.card;
    if (!c || s.busy) return;
    var backFace = box.querySelector(".face-back");
    if (s.flipped) {
      var showBack = !box.classList.contains("is-flipped");
      box.classList.toggle("is-flipped", showBack);
      backFace.inert = !showBack;
      box.querySelector(".face-front").inert = showBack;
      return;
    }
    s.flipped = true;
    s.ms = performance.now() - s.shown;
    var size = c.back.length > 260 ? " is-long" : c.back.length > 90 ? " is-mid" : "";
    backFace.querySelector(".face-text").innerHTML =
      c.type === "blank"
        ? words(c.front.replace(K.BLANK, "\u0001"), "p", "face-full" + size).replace(
            "\u0001",
            "<strong>" + esc(c.back) + "</strong>"
          )
        : words(c.back, "p", size);
    backFace.querySelector(".face-foot").innerHTML = c.source
      ? '<button type="button" class="src-link" id="y-source"><span class="sr">Source: </span>' +
        esc(c.source.label) +
        "</button>"
      : '<span class="hint">' + (c.own ? "Your own card" : "No source found") + "</span>";
    if (c.source)
      $("y-source").addEventListener("click", function (e) {
        e.stopPropagation();
        S.open(c.documentId, c.source).catch(fail);
      });
    box.classList.add("is-flipped");
    backFace.inert = false;
    box.querySelector(".face-front").inert = true;
    $("y-act").innerHTML =
      '<div class="rates" role="group" aria-label="How well did you know it?">' +
      K.RATINGS.map(function (r) {
        return (
          '<button type="button" class="rate is-' +
          r.id +
          '" data-rate="' +
          r.id +
          '"><strong>' +
          r.name +
          "</strong><small>" +
          (s.practice ? "&nbsp;" : K.wait(K.schedule(c, r.id))) +
          "</small></button>"
        );
      }).join("") +
      "</div>";
    backFace.querySelector(".face-text").focus({ preventScroll: true });
  }
  async function rate(r) {
    var s = study,
      c = s && s.card;
    if (!c || !s.flipped || s.busy) return;
    s.busy = true;
    try {
      var a = await K.answer(c, r, s.ms, s.practice);
      if (study !== s) return;
      s.undo = { before: c, review: a.review, r: r, was: s.done.has(c.id), last: s.last };
      s.counts[r - 1]++;
      s.last = c.id;
      if (s.practice) {
        s.queue.shift();
        if (r === 1) s.queue.push(c);
        else s.done.add(c.id);
      } else {
        var n = Object.assign({}, a.card, { mix: c.mix });
        s.cards[
          s.cards.findIndex(function (x) {
            return x.id === c.id;
          })
        ] = n;
        if (n.state === "review") s.done.add(c.id);
      }
      s.busy = false;
      next();
    } catch (e) {
      s.busy = false;
      if (e.code === "gone") {
        ui.toast("This card's document was deleted.", "warn");
        location.hash = "";
      } else ui.toast("Your answer was not saved, so the card stays. " + e.message, "error");
      $("y-flip").style.transform = "";
    }
  }
  async function undo() {
    var s = study,
      u = s && s.undo;
    if (!u || s.busy) return;
    s.busy = true;
    try {
      if (s.practice) await db.remove("reviews", u.review.id);
      else await K.undo(u.before, u.review);
      s.undo = null;
      s.counts[u.r - 1]--;
      s.last = u.last;
      if (!u.was) s.done.delete(u.before.id);
      if (s.practice)
        s.queue = [u.before].concat(
          s.queue.filter(function (c) {
            return c.id !== u.before.id;
          })
        );
      else
        s.cards[
          s.cards.findIndex(function (x) {
            return x.id === u.before.id;
          })
        ] = u.before;
      s.busy = false;
      next(u.before);
    } catch (e) {
      s.busy = false;
      fail(e);
    }
  }
  function over() {
    var s = study,
      n = s.counts.reduce(function (a, b) {
        return a + b;
      }, 0),
      cards = s.cards,
      soon = cards
        .filter(function (c) {
          return c.state === "review";
        })
        .sort(function (a, b) {
          return a.due - b.due;
        })[0];
    study = null;
    view.innerHTML =
      '<div class="study-end"><h1>' +
      (s.practice ? "Practice finished" : "Done for today") +
      "</h1><p>" +
      C.count(n, "answer") +
      " saved for " +
      C.count(s.total, "card") +
      " in " +
      C.time(Date.now() - s.start) +
      "." +
      (!s.practice && soon ? " The next card is " + K.when(soon).toLowerCase() + "." : "") +
      '</p><dl class="crawl-tiles end-tiles">' +
      K.RATINGS.map(function (r, i) {
        return "<div><dt>" + r.name + "</dt><dd>" + s.counts[i] + "</dd></div>";
      }).join("") +
      '</dl><div class="btn-row"><a class="btn btn-ink" href="' +
      s.back +
      '">' +
      (s.deck ? "Back to the deck" : "All decks") +
      "</a>" +
      (s.deck
        ? '<a class="btn btn-ink" href="#study=' +
          s.deck.id +
          "&practice=" +
          Date.now() +
          '">Practise all cards</a>'
        : "") +
      "</div></div>";
    var h = view.querySelector("h1");
    h.tabIndex = -1;
    h.focus();
  }
  function swipe(box) {
    var x0 = 0,
      y0 = 0,
      dx = 0,
      on = false,
      moved = false,
      tag = box.querySelector(".swipe-tag");
    box.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, a")) return;
      on = true;
      moved = false;
      x0 = e.clientX;
      y0 = e.clientY;
      dx = 0;
    });
    box.addEventListener("pointermove", function (e) {
      if (!on || e.pointerType === "mouse") return;
      dx = e.clientX - x0;
      if (Math.abs(dx) > 10) moved = true;
      if (!study || !study.flipped || !moved) return;
      box.classList.add("is-drag");
      box.style.transform = "translateX(" + dx + "px) rotate(" + dx / 28 + "deg)";
      tag.textContent = Math.abs(dx) < 40 ? "" : dx < 0 ? "Again" : "Good";
      tag.className = "swipe-tag" + (Math.abs(dx) < 40 ? "" : dx < 0 ? " is-1" : " is-3");
    });
    function stop(e) {
      if (!on) return;
      on = false;
      box.classList.remove("is-drag");
      tag.textContent = "";
      tag.className = "swipe-tag";
      var far = Math.abs(dx) > Math.min(110, box.clientWidth * 0.28);
      box.style.transform = "";
      if (e.type === "pointercancel" || (e.pointerType === "mouse" && String(getSelection()))) return;
      if (moved) {
        if (far && study && study.flipped) rate(dx < 0 ? 1 : 3);
      } else if (Math.abs(e.clientX - x0) < 8 && Math.abs(e.clientY - y0) < 8) turnCard();
    }
    box.addEventListener("pointerup", stop);
    box.addEventListener("pointercancel", stop);
  }
  document.addEventListener("keydown", function (e) {
    if (
      !study ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      document.querySelector("dialog[open]") ||
      e.target.closest("input, textarea, select, .crawl")
    )
      return;
    if (e.key === " " || e.key === "Enter") {
      var b = e.target.closest("button, a");
      if (b && b.id !== "y-show") return;
      if (e.key === "Enter" && !b && study.flipped) return;
      e.preventDefault();
      if (!e.repeat) turnCard();
    } else if (/^[1-4]$/.test(e.key) && study.flipped && !e.repeat) {
      e.preventDefault();
      rate(+e.key);
    } else if (e.key.toLowerCase() === "u" && !e.repeat) undo();
  });

  /* ================= Routing ================= */
  main.addEventListener("click", function (e) {
    var r = e.target.closest("[data-rate]"),
      a = e.target.closest("[data-act]");
    if (r) rate(+r.getAttribute("data-rate"));
    else if (a && !job) act(a.getAttribute("data-act"), a.closest("[data-card]")).catch(fail);
  });
  async function route() {
    var deck = /^#deck=([\w-]+)/.exec(location.hash),
      st = /^#study=([\w-]+)(&practice)?/.exec(location.hash);
    var t = /^#topic=([^&]*)(?:&pages=([\d,]*))?/.exec(location.hash);
    /* Sent by the Mindmap: a topic, and the pages it comes from in case its name is not in the text. */
    if (t) {
      hint = {
        topic: SB.ui.fromHash(t[1]).trim(),
        pages: (t[2] || "").split(",").filter(Boolean).map(Number)
      };
      form.source = "topic";
      form.topic = hint.topic;
    }
    study = null;
    shown = "";
    view.removeAttribute("data-deck");
    if (job) job.control.abort();
    try {
      if (st) await studyView(st[1], !!st[2]);
      else if (deck) await deckView(deck[1]);
      else await home();
    } catch (e) {
      console.error(e);
      ui.state(view, {
        kind: "error",
        title: "Your flashcards could not be loaded",
        text: e.message,
        actions: [{ label: "Try again", onClick: route }]
      });
    }
  }
  addEventListener("hashchange", function () {
    route();
    scrollTo(0, 0);
  });
  var due = 0;
  SB.events.onDocument(function () {
    clearTimeout(due);
    due = setTimeout(function () {
      if (study) return;
      var d = view.getAttribute("data-deck");
      (d ? deckView(d) : $("d-list") ? drawDecks() : Promise.resolve()).catch(fail);
    }, 120);
  });
  document.addEventListener("sb:active-document", function () {
    if ($("m-body") && !study) {
      if (job) {
        job.control.abort();
        ui.toast("Stopped, because you chose another document.", "info");
      }
      drawForm(++turn).catch(fail);
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && $("d-list")) drawDecks().catch(fail);
  });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  ui.state(view, { kind: "loading", title: "Loading your cards" });
  route();

  SB.code.show(thisFile, {
    "flashcards.make": make
  });
})(window.StudyBuddy);
