/* RAG dashboard: shows how an answer was made, stage by stage.
   Everything here comes from a trace (shared/ask.js): either one that is being made right now, or a saved one.
   Questions asked on this page are saved as traces with chatId "dashboard"; the others belong to a chat. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    A = SB.ask,
    S = SB.source,
    C = SB.crawl,
    rag = SB.rag,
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
  function u(t) {
    return urdu(t) ? " is-urdu" : "";
  }
  function date(t) {
    return new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  }

  /* The nine stages. from: the stage of the trace that holds the data. simple / tech: "What is happening here?" */
  var STAGES = [
    {
      id: "query",
      from: "query",
      label: "User query",
      simple: "Your question arrives. Nothing has been searched yet.",
      tech: "The raw text is trimmed to 1,000 characters, and the documents in scope are listed. No model is called."
    },
    {
      id: "understand",
      from: "understand",
      label: "Query understanding",
      simple: "The AI works out what kind of question this is, before it looks for anything.",
      tech: "One LLM call classifies intent, topic and language at temperature 0. If the reply cannot be used, simple rules decide."
    },
    {
      id: "rewrite",
      from: "rewrite",
      label: "Query rewriting",
      simple: "Your question is rewritten so it makes sense on its own, and other words for it are added.",
      tech: "One LLM call resolves references with the chat history and adds up to 2 search variations. The answer still sees your original words."
    },
    {
      id: "retrieve",
      from: "retrieve",
      label: "Document retrieval",
      simple:
        "Your notes were cut into small pieces, called chunks. Now every chunk is compared with your question in two ways: by meaning and by words.",
      tech: "Cosine similarity on embeddings and BM25 each make a ranking per query. Reciprocal rank fusion (k = 60) joins them, and variations count half."
    },
    {
      id: "chunks",
      from: "retrieve",
      label: "Retrieved chunks",
      simple: "These are the pieces of your notes that matched best. The answer can only come from here.",
      tech: "The top 20 of the fused ranking, loaded with their text. A combined score of 1 means first place in every ranking."
    },
    {
      id: "rerank",
      from: "rerank",
      label: "Reranking",
      simple:
        "The AI reads each piece again and asks: does this really help? The best 5 stay and the others go.",
      tech: "One LLM call scores a relevant excerpt of each chunk from 0 to 10. If that fails, the combined search score decides."
    },
    {
      id: "context",
      from: "context",
      label: "Context construction",
      simple:
        "The chosen pieces are numbered and put on one sheet. This sheet is all the AI may read when it answers.",
      tech: "Overlap and repeats are removed, sources are numbered, and the text is cut to the token budget."
    },
    {
      id: "answer",
      from: "answer",
      label: "LLM generation",
      simple: "The AI writes the answer from that sheet, word by word.",
      tech: "One streamed LLM call at temperature 0.2. If the sources do not hold the answer, the model must say so and write nothing else."
    },
    {
      id: "verify",
      from: "verify",
      label: "Final answer with citations",
      simple: "Every number in the answer is checked. It must point to a piece that was on the sheet.",
      tech: "Citation numbers are parsed and checked against the context. Numbers without a source are removed."
    }
  ];
  var INTENT = {
      define: "You want to know what something is",
      explain: "You want something explained",
      compare: "You want things compared",
      list: "You want a list",
      steps: "You want steps in order",
      calculate: "You want something calculated",
      find: "You are looking for one detail",
      overview: "You ask about the whole document",
      chat: "This is small talk"
    },
    LANG = { en: "English", ur: "Urdu", "roman-ur": "Roman Urdu" };
  var SAY = {
      done: "Done",
      running: "Running",
      fallback: "Fallback used",
      failed: "Failed",
      stopped: "Stopped",
      skipped: "Skipped",
      idle: "Not reached"
    },
    ICON = {
      done: "check",
      running: "loader-circle",
      fallback: "triangle-alert",
      failed: "circle-alert",
      stopped: "square",
      skipped: "minus"
    };

  var trace = null,
    texts = new Map(),
    at = 0,
    tech = ui.pref("rag-view") === "technical",
    job = null,
    replay = null,
    partial = "",
    past = [],
    shownAll = false,
    turn = 0,
    sorted = "";
  main.innerHTML =
    '<section class="rg-top"><h1>See how the AI answers</h1><form id="g-form"><input class="rg-q" id="g-q" maxlength="1000" dir="auto" autocomplete="off" aria-label="Your question" placeholder="Ask your notes a question"><button type="submit" class="btn btn-ink" id="g-go"></button><div class="rg-opts"><select id="g-scope" aria-label="Ask from"></select><select id="g-style" aria-label="Answer style">' +
    A.STYLES.map(function (s) {
      return '<option value="' + s.id + '">' + s.label + "</option>";
    }).join("") +
    "</select></div></form></section>" +
    '<div class="rg-bar"><div><h2 id="g-title" dir="auto"></h2><p id="g-facts"></p></div><div class="btn-row" id="g-acts"></div><div class="tabs" role="group" aria-label="Detail"><button type="button" data-tech="0">Simple</button><button type="button" data-tech="1">Technical</button></div></div><div id="g-play"></div><p class="sr" role="status" id="g-said"></p><ol class="rg-line" id="g-line" aria-label="Stages"></ol><section class="rg-stage" id="g-stage" aria-label="Stage"></section><section class="rg-time" id="g-time" hidden></section><section class="rg-past" id="g-past"></section>';

  /* ================= Reading the trace ================= */
  function rec(i) {
    var from = STAGES[i].from;
    return trace
      ? trace.stages.filter(function (s) {
          return s.id === from;
        })[0] || null
      : null;
  }
  /* In a replay, stages after the current step are not lit yet. */
  function status(i) {
    var r = rec(i);
    if (!r || (replay && i > at)) return "idle";
    if (i === 4 && r.status === "running") return "idle";
    return r.status;
  }
  function took(i) {
    var r = rec(i);
    if (!r || r.status === "running") return null;
    var load = r.output && r.output.loadMs;
    if (i === 3) return load === undefined ? r.ms : Math.max(0, r.ms - load);
    if (i === 4) return load === undefined ? null : load;
    return r.ms;
  }
  function out(name) {
    var r =
      trace &&
      trace.stages.filter(function (s) {
        return s.id === name;
      })[0];
    return (r && r.output) || {};
  }
  /* The full text of every chunk, if its document is still the same. */
  async function loadTexts(t) {
    var r =
        t &&
        t.stages.filter(function (s) {
          return s.id === "retrieve";
        })[0],
      m = new Map();
    for (var c of (r && r.output && r.output.candidates) || []) {
      if (c.gone) continue;
      var row = await db.get("chunks", c.chunkId);
      if (row && row.text.indexOf(c.preview.slice(0, 120)) >= 0)
        m.set(c.chunkId, { text: row.text, page: row.page });
    }
    return m;
  }

  /* ================= The line of stages ================= */
  function line() {
    var el = $("g-line");
    if (!el.childElementCount)
      el.innerHTML = STAGES.map(function (s, i) {
        return (
          '<li><button type="button" data-stage="' +
          i +
          '"><b><span>' +
          (i + 1) +
          "</span><i></i></b><span>" +
          s.label +
          "</span><small></small></button></li>"
        );
      }).join("");
    STAGES.forEach(function (s, i) {
      var li = el.children[i],
        st = status(i),
        b = li.firstChild,
        ms = took(i),
        info = st === "idle" ? "" : st === "done" ? (ms === null ? "Done" : C.time(ms)) : SAY[st];
      if (li.className !== "is-" + st) {
        li.className = "is-" + st;
        b.querySelector("i").innerHTML = ICON[st] ? SB.icon(ICON[st], 20) : "";
      }
      b.querySelector("small").textContent = info;
      b.setAttribute("aria-current", String(i === at));
      b.setAttribute(
        "aria-label",
        "Stage " +
          (i + 1) +
          ", " +
          s.label +
          ": " +
          SAY[st] +
          (ms !== null && st !== "idle" ? ", " + C.time(ms) : "")
      );
    });
  }

  /* ================= One stage ================= */
  function tiles(list) {
    return (
      '<dl class="rg-tiles">' +
      list
        .filter(Boolean)
        .map(function (t) {
          return (
            "<div><dt>" +
            esc(t[0]) +
            '</dt><dd dir="auto" class="' +
            u(String(t[1])).trim() +
            '">' +
            esc(t[1]) +
            "</dd></div>"
          );
        })
        .join("") +
      "</dl>"
    );
  }
  function note(text, kind) {
    return (
      '<p class="rg-note' +
      (kind ? " " + kind : "") +
      '">' +
      SB.icon(kind === "is-plain" ? "info" : "triangle-alert", 20) +
      "<span>" +
      text +
      "</span></p>"
    );
  }
  function place(c) {
    return (c.documentName || "A deleted document") + ", " + c.label;
  }
  function wanted() {
    var q = out("rewrite");
    return new Set(rag.terms([trace.question, q.question || ""].concat(q.variations || []).join(" ")));
  }
  /* Words of the question are marked, compared the same way as the keyword search does. */
  function marked(t, want) {
    return esc(t).replace(/&(?:amp|lt|gt|quot|#39);|[\p{L}\p{N}]+/gu, function (w) {
      if (w[0] === "&") return w;
      var k = rag.terms(w)[0];
      return k && want.has(k) ? "<mark>" + w + "</mark>" : w;
    });
  }
  function card(c, n, text, extra, cls) {
    return (
      '<li class="rg-chunk ' +
      (cls || "") +
      '" data-n="' +
      n +
      '"><div><b>' +
      n +
      "</b><span>" +
      esc(place(c)) +
      "<small>" +
      extra +
      "</small></span>" +
      (c.gone
        ? ""
        : '<button type="button" class="icon-btn" data-open="' +
          esc(c.chunkId) +
          '" title="Open the page" aria-label="Open ' +
          esc(place(c)) +
          '">' +
          SB.icon("book-open", 20) +
          "</button>") +
      '</div><div class="rg-text' +
      u(text.slice(0, 300)) +
      '" dir="auto" tabindex="0" role="group" aria-label="Text of chunk ' +
      n +
      '">' +
      (c.gone ? "The text was removed together with its document." : text) +
      "</div></li>"
    );
  }
  function full(c) {
    var t = texts.get(c.chunkId);
    return t ? t.text : c.preview + (c.preview.length >= 240 ? "…" : "");
  }

  /* Word by word: which words went, which came. */
  function diff(a, b) {
    var x = a.split(/\s+/).filter(Boolean),
      y = b.split(/\s+/).filter(Boolean),
      key = function (w) {
        return w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      },
      m = x
        .map(function () {
          return [];
        })
        .concat([[]]),
      i,
      j;
    for (i = 0; i <= x.length; i++) m[i][y.length] = 0;
    for (j = 0; j <= y.length; j++) m[x.length][j] = 0;
    for (i = x.length - 1; i >= 0; i--)
      for (j = y.length - 1; j >= 0; j--)
        m[i][j] = key(x[i]) === key(y[j]) ? m[i + 1][j + 1] + 1 : Math.max(m[i + 1][j], m[i][j + 1]);
    var l = [],
      r = [],
      changes = 0;
    i = j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && key(x[i]) === key(y[j])) {
        l.push(esc(x[i++]));
        r.push(esc(y[j++]));
      } else if (j >= y.length || (i < x.length && m[i + 1][j] >= m[i][j + 1])) {
        l.push("<del>" + esc(x[i++]) + "</del>");
        changes++;
      } else {
        r.push("<ins>" + esc(y[j++]) + "</ins>");
        changes++;
      }
    }
    return { left: l.join(" "), right: r.join(" "), changes: changes };
  }
  function meter(v, max, text) {
    return v === null || v === undefined
      ? '<span class="rg-none">not found this way</span>'
      : '<span class="rg-meter"><i style="width:' +
          Math.max(0, (v / (max || 1)) * 55).toFixed(1) +
          '%"></i><span>' +
          text +
          "</span></span>";
  }

  var DRAW = {
    query: function (r) {
      var o = r.output || {},
        h = out("understand"),
        had = rec(1);
      return (
        '<div class="rg-say"><p dir="auto" class="' +
        u(trace.question).trim() +
        '">' +
        esc(o.question || trace.question) +
        '</p></div><h4>Where it may look</h4><ul class="rg-list">' +
        trace.documents
          .map(function (d) {
            return "<li>" + esc(d.name) + "</li>";
          })
          .join("") +
        "</ul>" +
        (tech
          ? "<h4>Settings</h4>" +
            tiles([
              [
                "Answer style",
                A.STYLES.filter(function (s) {
                  return s.id === trace.style;
                })[0].label
              ],
              ["Earlier messages it can use", String(had && had.input ? had.input.history : 0)],
              ["Asked", date(trace.at)]
            ])
          : "")
      );
    },
    understand: function (r) {
      var o = r.output || {};
      return tiles([
        [tech ? "intent" : INTENT[o.intent] || "Intent", o.intent || "unknown"],
        ["Topic", o.topic || "none found"],
        ["Language of the question", LANG[o.language] || o.language || "unknown"],
        ["Needs your documents", o.needsDocuments ? "Yes" : "No"]
      ]);
    },
    rewrite: function (r) {
      var o = r.output || {};
      if (r.status === "skipped")
        return note("Small talk needs no search, so nothing was rewritten.", "is-plain");
      var d = diff(out("query").question || trace.question, o.question || "");
      return (
        '<div class="rg-two"><div class="rg-say"><h4>You wrote</h4><p dir="auto" class="' +
        u(d.left).trim() +
        '">' +
        d.left +
        '</p></div><div class="rg-say"><h4>The search used</h4><p dir="auto" class="' +
        u(d.right).trim() +
        '">' +
        d.right +
        "</p></div></div>" +
        (d.changes ? "" : note("Nothing changed: the question was already clear on its own.", "is-plain")) +
        "<h4>Also searched</h4>" +
        (o.variations && o.variations.length
          ? '<ul class="rg-list">' +
            o.variations
              .map(function (v) {
                return '<li dir="auto" class="' + u(v).trim() + '">' + esc(v) + "</li>";
              })
              .join("") +
            "</ul>"
          : "<p>No other wordings were added.</p>")
      );
    },
    retrieve: function (r) {
      var o = r.output || {},
        c = o.candidates || [];
      if (r.status === "skipped") return note("Small talk needs no search.", "is-plain");
      if (!c.length) return note("No chunk matched the question, by meaning or by words.", "is-plain");
      var top = c.reduce(function (m, x) {
          return Math.max(m, x.keyword ? x.keyword.score : 0);
        }, 0),
        n = o.searched;
      return (
        tiles([
          ["chunks searched", n ? C.num(n.chunks) : "Not recorded"],
          ["best matches kept", String(o.found)],
          ["of them found by meaning", String(o.bySemantic)],
          ["of them found by keywords", String(o.byKeyword)]
        ]) +
        "<h4>" +
        (tech ? "Scores per chunk" : "How well each chunk matched") +
        '</h4><table class="rg-scores"><thead><tr><th scope="col">Chunk</th><th scope="col">' +
        (tech ? "Semantic (cosine)" : "By meaning, 0 to 1") +
        '</th><th scope="col">' +
        (tech ? "Keyword (BM25)" : "By keywords") +
        '</th><th scope="col">' +
        (tech ? "Combined (RRF)" : "Together") +
        "</th></tr></thead><tbody>" +
        c
          .map(function (x, i) {
            var s = x.semantic,
              k = x.keyword;
            return (
              '<tr><th scope="row">' +
              (i + 1) +
              ". " +
              esc(place(x)) +
              (tech &&
              x.by.some(function (b) {
                return /page|spread/.test(b);
              })
                ? '<br><small class="rg-none">Also added by ' +
                  (x.by.indexOf("page") >= 0 ? "page number" : "even spread") +
                  "</small>"
                : "") +
              '</th><td data-l="By meaning">' +
              meter(s && s.score, 1, s ? s.score.toFixed(2) + (tech ? ", rank " + s.rank : "") : "") +
              '</td><td data-l="By keywords">' +
              meter(k && k.score, top, k ? k.score.toFixed(2) + (tech ? ", rank " + k.rank : "") : "") +
              '</td><td data-l="Together">' +
              meter(x.combined, 1, x.combined.toFixed(2)) +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table>" +
        (tech
          ? '<h4>Queries that were run</h4><ul class="rg-list">' +
            (o.queries || [])
              .map(function (q, i) {
                return '<li dir="auto">' + esc(q) + (i ? " (weight 0.5)" : " (weight 1)") + "</li>";
              })
              .join("") +
            "</ul>" +
            (n
              ? '<p class="hint">' +
                C.num(n.withEmbeddings) +
                " of " +
                C.count(n.chunks, "chunk") +
                " have an embedding. " +
                C.count(o.considered, "chunk") +
                " appeared in at least one ranking.</p>"
              : "")
          : "")
      );
    },
    chunks: function (r) {
      var c = (r.output || {}).candidates || [],
        want = wanted();
      if (!c.length)
        return note(
          r.status === "skipped" ? "Small talk needs no chunks." : "There are no chunks to show.",
          "is-plain"
        );
      var missing = c.filter(function (x) {
        return !x.gone && !texts.has(x.chunkId);
      }).length;
      return (
        (missing
          ? note(
              C.count(missing, "chunk") +
                (missing === 1 ? " is" : " are") +
                " shown only in part, because the document was processed again after this question.",
              "is-plain"
            )
          : "") +
        '<p class="hint">Words from your question are marked.</p><ul class="rg-chunks">' +
        c
          .map(function (x, i) {
            return card(
              x,
              i + 1,
              marked(full(x), want),
              "Score " +
                x.combined.toFixed(2) +
                (tech ? ", found by " + x.by.join(" and ") + ", chunk " + (x.index + 1) : "")
            );
          })
          .join("") +
        "</ul>"
      );
    },
    rerank: function (r) {
      var old = out("retrieve").candidates || [],
        o = r.output || {};
      if (r.status === "skipped")
        return note(old.length ? "Not needed." : "There were no chunks to put in order.", "is-plain");
      if (r.status === "running") return "<p>The AI is scoring " + C.count(old.length, "chunk") + ".</p>";
      var kept = o.kept || [],
        names = new Map(
          old.map(function (c, i) {
            return [c.chunkId, [i, c]];
          })
        ),
        list = o.order || [];
      if (!list.length) return note("No scores were saved.", "is-plain");
      var early = list.filter(function (x, i) {
        return i < A.SETTINGS.keep && kept.indexOf(x.chunkId) < 0;
      }).length;
      return (
        '<div class="btn-row"><button type="button" class="btn btn-quiet" data-do="move">' +
        SB.icon("rotate-ccw", 18) +
        'Show the move again</button></div><h4>From the search order to the new order</h4><ol class="rg-move" id="g-move" style="height:' +
        (list.length * 52 + 34) +
        'px">' +
        list
          .map(function (x, i) {
            var was = names.get(x.chunkId),
              from = was ? was[0] : i,
              keep = kept.indexOf(x.chunkId) >= 0,
              d = from - i;
            return (
              '<li class="' +
              (keep ? "is-kept" : "is-out") +
              '" data-from="' +
              from +
              '" data-to="' +
              i +
              '" data-gap="' +
              (keep ? 0 : 34) +
              '"><b>' +
              (from + 1) +
              " → " +
              (i + 1) +
              '</b><span title="' +
              esc(place(was ? was[1] : x)) +
              '"><span class="sr">' +
              (d > 0 ? "Moved up " + d : d < 0 ? "Moved down " + -d : "Did not move") +
              ", " +
              (keep ? "kept" : "removed") +
              ": </span>" +
              esc(place(was ? was[1] : x)) +
              "</span><small>" +
              (x.relevance === null
                ? "search score " + x.combined.toFixed(2)
                : (tech ? "relevance " : "") + x.relevance + " of 10") +
              "</small></li>"
            );
          })
          .join("") +
        '<li class="is-line" aria-hidden="true" data-line="' +
        kept.length +
        '">' +
        (kept.length < list.length ? "Removed" : "") +
        "</li></ol>" +
        (r.status === "fallback"
          ? ""
          : '<p class="hint">' +
            (early
              ? C.count(early, "chunk") +
                " in the first " +
                A.SETTINGS.keep +
                " scored below 2, so " +
                (early === 1 ? "it was" : "they were") +
                " removed as well."
              : "The best " + kept.length + " were kept.") +
            "</p>")
      );
    },
    context: function (r) {
      var o = r.output || {},
        s = o.sources || [];
      if (!s.length)
        return note(
          r.status === "skipped" && out("understand").needsDocuments === false
            ? "Small talk needs no sources."
            : "There were no sources to put on the sheet.",
          "is-plain"
        );
      var order = out("rerank").order || [],
        kept = out("rerank").kept || [],
        cand = new Map(
          (out("retrieve").candidates || []).map(function (c) {
            return [c.chunkId, c];
          })
        ),
        dropped = o.dropped || [];
      return (
        "<h4>" +
        C.num(o.tokens) +
        " of " +
        C.num(o.budget) +
        ' tokens used</h4><div class="rg-budget" role="img" aria-label="' +
        C.num(o.tokens) +
        " of " +
        C.num(o.budget) +
        ' tokens used">' +
        s
          .map(function (x) {
            return (
              '<i style="width:' +
              ((x.tokens / o.budget) * 100).toFixed(2) +
              '%" title="Source ' +
              x.n +
              ", " +
              x.tokens +
              ' tokens">' +
              x.n +
              "</i>"
            );
          })
          .join("") +
        "</div>" +
        (tech
          ? ""
          : '<p class="hint">A token is a small piece of text, about four letters. The budget keeps the request within the free limit.</p>') +
        '<h4>Sources on the sheet</h4><ul class="rg-list">' +
        s
          .map(function (x) {
            return (
              "<li><strong>" +
              x.n +
              ".</strong> " +
              esc(place(x)) +
              ", " +
              C.count(x.tokens, "token") +
              (x.cut ? ", cut to fit" : "") +
              "</li>"
            );
          })
          .join("") +
        "</ul><h4>What was left out</h4>" +
        (dropped.length || order.length > kept.length
          ? '<ul class="rg-list">' +
            dropped
              .map(function (d) {
                return (
                  "<li>" +
                  esc(place(cand.get(d.chunkId) || d)) +
                  ": " +
                  esc(d.why.charAt(0).toLowerCase() + d.why.slice(1)) +
                  "</li>"
                );
              })
              .join("") +
            (order.length > kept.length
              ? "<li>" + C.count(order.length - kept.length, "chunk") + " that reranking removed</li>"
              : "") +
            "</ul>"
          : "<p>Nothing.</p>") +
        "<h4>The sheet, exactly as the AI received it</h4>" +
        (o.text
          ? '<div class="rg-full' +
            u(o.text.slice(0, 400)) +
            '" dir="auto" tabindex="0" role="region" aria-label="Final context">' +
            esc(o.text) +
            "</div>"
          : note("The text was removed together with its document.", "is-plain"))
      );
    },
    answer: function (r) {
      var live = r.status === "running",
        o = r.output || {},
        text = live ? partial : replay && typed !== null ? typed : o.text || "";
      if (r.status === "skipped")
        return note(
          "No source was found, so no answer was requested from the AI. This is on purpose: it must not invent one.",
          "is-plain"
        );
      return (
        '<div class="rg-say rg-live' +
        u(text) +
        '" id="g-text" dir="auto" tabindex="0" role="region" aria-label="Text from the AI">' +
        esc(text) +
        "</div>" +
        (o.notFound
          ? note(
              "The sources did not hold the answer, so the AI replied with the agreed code word instead of guessing.",
              "is-plain"
            )
          : "") +
        (o.truncated ? note("The answer reached its length limit and was cut off.") : "") +
        '<div style="margin-top:8px">' +
        tiles([
          ["Model", r.model || (live ? "Waiting" : "Not recorded")],
          live ? null : ["Time to write", C.time(r.ms)],
          live ? null : ["Words", String(rag.words(o.text || ""))],
          tech ? ["Provider", r.provider ? SB.config.ai[r.provider].label : "Not recorded"] : null
        ]) +
        "</div>"
      );
    },
    verify: function (r) {
      var o = r.output || {},
        ctx = out("context").sources || [],
        g = out("answer");
      if (g.notFound)
        return '<div class="msg-none"><strong>Your documents do not contain the answer to this.</strong><p>There is no citation to check, and no source was invented.</p></div>';
      if (r.status === "skipped")
        return (
          '<div class="rg-say"><p dir="auto">' +
          esc(g.text || "") +
          "</p></div>" +
          note("This reply does not come from your documents, so it has no citations.", "is-plain")
        );
      if (!o.text && !o.citations) return "";
      var cites = o.citations || [],
        used = Array.from(
          new Set(
            cites.map(function (c) {
              return c.n;
            })
          )
        ),
        k = 0;
      return (
        (o.removed && o.removed.length
          ? note(
              "Removed " +
                (o.removed.length === 1 ? "the number " : "the numbers ") +
                o.removed.join(", ") +
                ", because no source has " +
                (o.removed.length === 1 ? "it" : "them") +
                "."
            )
          : "") +
        (cites.length ? "" : note("This answer names no source. Check it against your notes.")) +
        '<div class="rg-link" id="g-link"><svg aria-hidden="true"></svg><div class="msg-text' +
        u(o.text) +
        '">' +
        SB.chatFormat(o.text, function (n, i) {
          return (
            '<button type="button" class="src-link s' +
            (((n - 1) % 5) + 1) +
            '" data-chip="' +
            i +
            '" data-n="' +
            n +
            '" aria-label="Citation ' +
            n +
            '">' +
            n +
            "</button>"
          );
        }) +
        '</div><ul class="rg-list">' +
        used
          .map(function (n) {
            var s = ctx.filter(function (x) {
                return x.n === n;
              })[0],
              c = cites.filter(function (x) {
                return x.n === n;
              }),
              first = c[0],
              sup = c
                .map(function (x) {
                  return x.support;
                })
                .filter(function (x) {
                  return x !== null && x !== undefined;
                });
            return card(
              Object.assign({}, first, { documentName: s && s.documentName, gone: first.gone }),
              n,
              esc(first.text),
              "Cited " +
                (c.length === 1 ? "once" : c.length + " times") +
                (tech && sup.length
                  ? ", word overlap " +
                    sup
                      .map(function (x) {
                        return Math.round(x * 100) + "%";
                      })
                      .join(", ")
                  : ""),
              "s" + (((n - 1) % 5) + 1)
            );
          })
          .join("") +
        "</ul></div>" +
        (tech
          ? '<p class="hint">Word overlap is the share of a statement\'s key words that stand in the passage. A low number is a reason to check, not proof of a mistake.</p>'
          : '<p class="hint">Point at a number to follow its line. Press it to see the passage on its page.</p>')
      );
    }
  };

  function stage() {
    var s = STAGES[at],
      r = rec(at),
      st = status(at),
      box = $("g-stage"),
      ms = took(at),
      h =
        '<div class="rg-head"><h3>' +
        (at + 1) +
        ". " +
        s.label +
        "</h3><p>" +
        SAY[st] +
        (ms !== null && st !== "idle" ? ", " + C.time(ms) : "") +
        (tech && r && r.model && at !== 4 && st !== "idle" ? ", " + esc(r.model) : "") +
        '</p></div><p class="rg-what"><strong>What is happening here?</strong> ' +
        (tech ? s.tech : s.simple) +
        "</p>";
    if (st === "idle")
      h +=
        trace && !job
          ? "<p>" +
            (replay
              ? "This stage comes later in the replay."
              : trace.status === "done"
                ? "Not reached."
                : "The question ended before this stage.") +
            "</p>"
          : "<p>" +
            (job ? "Waiting for the stages before it." : "Ask a question to see real data here.") +
            "</p>";
    else {
      if (st === "fallback" || st === "failed" || st === "stopped")
        h +=
          st === "fallback"
            ? note(esc(r.note))
            : note(
                (st === "stopped"
                  ? "You stopped the question here."
                  : "This stage failed, so the stages after it did not run. " +
                    esc(r.note) +
                    (r.detail ? " Details: " + esc(r.detail) : "")) +
                  (/^(no-key|key|model|paid)$/.test(r.code || "")
                    ? ' <a href="' + SB.url("settings") + '">Open Settings</a>'
                    : ""),
                "is-bad"
              );
      else if (r.note && s.id !== "verify" && s.id !== "chunks") h += note(esc(r.note));
      if (r.notes && r.notes.length && s.id !== "chunks")
        h += note("While it ran: " + r.notes.map(esc).join(" "), "is-plain");
      if (st === "running" && !/rerank|answer/.test(s.id)) h += "<p>Working on it.</p>";
      else if (r.output || st === "running")
        h += (st === "failed" || st === "stopped") && s.id !== "answer" ? "" : DRAW[s.id](r);
      if (tech && st !== "running" && s.id !== "chunks")
        h +=
          '<details class="rg-raw"><summary>Saved record of this stage</summary><pre tabindex="0"></pre></details>';
    }
    var focus = document.activeElement && box.contains(document.activeElement);
    box.innerHTML = h;
    if (focus) {
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
    }
    var pre = box.querySelector(".rg-raw pre");
    if (pre)
      pre.parentNode.addEventListener("toggle", function () {
        if (!pre.textContent) pre.textContent = JSON.stringify(r, null, 2);
      });
    if (box.querySelector(".is-urdu")) ui.loadUrduFont();
    if ($("g-move")) move(sorted !== trace.id + (replay ? "r" : ""));
    if ($("g-link")) requestAnimationFrame(wires);
  }
  /* Rows start in the search order, then slide to the new order. */
  function move(play) {
    var ol = $("g-move"),
      y = function (li, k) {
        return (
          "translateY(" +
          (k === "from"
            ? +li.getAttribute("data-from") * 52
            : +li.getAttribute("data-to") * 52 + +li.getAttribute("data-gap")) +
          "px)"
        );
      },
      rows = Array.from(ol.querySelectorAll("[data-from]")),
      end = ol.querySelector("[data-line]"),
      still = ui.reducedMotion() || !play;
    sorted = trace.id + (replay ? "r" : "");
    end.style.transform = "translateY(" + +end.getAttribute("data-line") * 52 + "px)";
    ol.classList.toggle("is-still", true);
    ol.classList.toggle("is-sorted", still);
    rows.forEach(function (li) {
      li.style.transform = y(li, still ? "to" : "from");
    });
    if (still) return;
    void ol.offsetHeight;
    setTimeout(function () {
      if (!ol.isConnected) return;
      ol.classList.remove("is-still");
      ol.classList.add("is-sorted");
      rows.forEach(function (li) {
        li.style.transform = y(li, "to");
      });
    }, 650);
  }
  /* A line from every citation to its chunk. */
  function wires() {
    var box = $("g-link");
    if (!box) return;
    var svg = box.querySelector("svg"),
      b = box.getBoundingClientRect();
    if (getComputedStyle(svg).display === "none") return;
    svg.innerHTML = Array.from(box.querySelectorAll("[data-chip]"), function (chip) {
      var n = chip.getAttribute("data-n"),
        to = box.querySelector('.rg-chunk[data-n="' + n + '"]');
      if (!to) return "";
      var a = chip.getBoundingClientRect(),
        c = to.getBoundingClientRect(),
        x1 = a.left + a.width / 2 - b.left,
        y1 = a.bottom - b.top,
        x2 = c.left - b.left - 2,
        y2 = c.top - b.top + 30,
        drop = Math.max(26, Math.abs(y2 - y1) * 0.5),
        m = Math.max(40, (x2 - x1) * 0.55);
      return (
        '<path class="s' +
        (((n - 1) % 5) + 1) +
        '" data-n="' +
        n +
        '" data-wire="' +
        chip.getAttribute("data-chip") +
        '" d="M' +
        x1.toFixed(1) +
        " " +
        y1.toFixed(1) +
        "C" +
        x1.toFixed(1) +
        " " +
        (y1 + drop).toFixed(1) +
        " " +
        (x2 - m).toFixed(1) +
        " " +
        y2.toFixed(1) +
        " " +
        x2.toFixed(1) +
        " " +
        y2.toFixed(1) +
        '"/>'
      );
    }).join("");
  }
  function light(el) {
    var box = $("g-link");
    if (!box) return;
    var chip = el && el.closest("[data-chip]"),
      c = el && el.closest(".rg-chunk"),
      n = chip ? chip.getAttribute("data-n") : c && box.contains(c) ? c.getAttribute("data-n") : null;
    box.classList.toggle("has-focus", !!n);
    box.querySelectorAll("[data-wire]").forEach(function (p) {
      p.classList.toggle(
        "is-on",
        chip ? p.getAttribute("data-wire") === chip.getAttribute("data-chip") : p.getAttribute("data-n") === n
      );
    });
    box.querySelectorAll(".rg-chunk").forEach(function (k) {
      k.classList.toggle("is-on", !!n && k.getAttribute("data-n") === n);
    });
  }

  /* ================= Time ================= */
  function times() {
    var box = $("g-time");
    box.hidden = !trace || !!job || (!!replay && at < 8);
    if (box.hidden) return;
    var list = STAGES.map(function (s, i) {
        return { i: i, s: s, ms: status(i) === "idle" ? null : took(i), r: rec(i) };
      }),
      all = Math.max(1, trace.ms),
      slow = list.reduce(function (m, x) {
        return x.ms > (m ? m.ms : 0) ? x : m;
      }, null),
      waits = trace.stages.reduce(function (n, s) {
        return (
          n +
          (s.notes || []).filter(function (t) {
            return /Waiting \d+ seconds/.test(t);
          }).length
        );
      }, 0);
    box.innerHTML =
      "<div><h2>Where the time went</h2><strong>" +
      C.time(trace.ms) +
      '<span class="sr"> in total</span></strong></div><ol class="rg-times">' +
      list
        .map(function (x) {
          var from = x.r ? x.r.startedAt - trace.at : 0;
          if (x.i === 4 && x.ms !== null) from += took(3);
          var text =
              x.ms === null
                ? x.r && status(x.i) !== "idle"
                  ? "part of stage 4"
                  : "not reached"
                : C.time(x.ms),
            share = x.ms === null ? "" : Math.round((x.ms / all) * 100);
          return (
            "<li" +
            (slow && x === slow ? ' class="is-slow"' : "") +
            '><button type="button" data-stage="' +
            x.i +
            '" title="' +
            x.s.label +
            ", " +
            text +
            '"><span>' +
            (x.i + 1) +
            ". " +
            x.s.label +
            '</span><span class="rg-track" aria-hidden="true">' +
            (x.ms === null
              ? ""
              : '<i style="left:' +
                Math.min(99, Math.max(0, (from / all) * 100)).toFixed(2) +
                "%;width:" +
                Math.min(100, (x.ms / all) * 100).toFixed(2) +
                '%"></i>') +
            "</span><span>" +
            text +
            (share === "" ? "" : ", " + (share < 1 && x.ms ? "under 1" : share) + "%") +
            "</span></button></li>"
          );
        })
        .join("") +
      "</ol><p>" +
      (slow ? "The slowest stage was " + slow.s.label.toLowerCase().replace("llm", "LLM") + "." : "") +
      (waits ? " This time includes " + C.count(waits, "wait") + " for a free limit." : "") +
      " The longest one is highlighted, and each bar starts when its stage started.</p>";
  }

  /* ================= The page around it ================= */
  function title() {
    var t = $("g-title");
    t.className = trace && urdu(trace.question) ? "is-urdu" : "";
    t.textContent = trace ? trace.question : "No question yet";
    $("g-facts").textContent = job
      ? "Running now"
      : trace
        ? [
            date(trace.at),
            { done: "finished", failed: "failed", stopped: "stopped", running: "running" }[trace.status],
            C.time(trace.ms),
            trace.documents
              .map(function (d) {
                return d.name;
              })
              .join(", ")
          ].join(", ")
        : "Ask one above. You can already open each stage to read what it does.";
    $("g-acts").innerHTML =
      trace && !job && !replay
        ? '<button type="button" class="btn" data-do="replay">' +
          SB.icon("play", 18) +
          "Replay slowly</button>" +
          (trace.chatId && trace.chatId !== "dashboard"
            ? '<a class="btn btn-quiet" href="' +
              SB.url("chatbot") +
              "#chat=" +
              esc(trace.chatId) +
              '">Open the chat</a>'
            : "")
        : "";
    $("g-go").innerHTML = job ? SB.icon("square", 18) + "Stop" : SB.icon("send", 18) + "Ask";
    main.querySelectorAll("[data-tech]").forEach(function (b) {
      b.setAttribute("aria-pressed", String((b.getAttribute("data-tech") === "1") === tech));
    });
  }
  function draw() {
    title();
    player();
    line();
    stage();
    times();
    marks();
  }
  function open(i) {
    if (i < 0 || i > 8) return;
    at = i;
    line();
    stage();
    times();
    if (replay) player();
  }

  /* ================= Replay ================= */
  var typed = null,
    typing = 0;
  function player() {
    var box = $("g-play");
    if (!replay) {
      box.innerHTML = "";
      return;
    }
    if (!box.firstChild)
      box.innerHTML =
        '<div class="rg-play" role="group" aria-label="Replay"><strong></strong><button type="button" class="btn btn-ink" data-do="back">' +
        SB.icon("arrow-left", 18) +
        'Back</button><button type="button" class="btn btn-ink" data-do="pause"></button><button type="button" class="btn btn-ink" data-do="next">Next' +
        SB.icon("arrow-right", 18) +
        '</button><button type="button" class="btn btn-ink" data-do="end">End replay</button></div>';
    box.querySelector("strong").textContent =
      "Replay of saved data, step " + (at + 1) + " of 9. Nothing is sent to the AI.";
    box.querySelector('[data-do="back"]').disabled = at === 0;
    box.querySelector('[data-do="next"]').disabled = at === 8;
    var p = box.querySelector('[data-do="pause"]');
    p.innerHTML = replay.playing
      ? SB.icon("pause", 18) + "Pause"
      : SB.icon("play", 18) + (at === 8 ? "Start again" : "Play");
  }
  function step(i) {
    clearTimeout(replay.timer);
    stopTyping();
    at = i;
    typed = null;
    if (STAGES[i].id === "answer" && status(i) !== "idle") type();
    line();
    stage();
    times();
    player();
    if (at === 8) {
      replay.playing = false;
      player();
    }
    plan();
  }
  /* Long enough to read; the writing stage waits for its text. */
  function plan() {
    clearTimeout(replay.timer);
    if (replay.playing)
      replay.timer = setTimeout(
        function () {
          if (typing) {
            plan();
            return;
          }
          step(at + 1);
        },
        STAGES[at].id === "rerank" ? 8000 : 5500
      );
  }
  function type() {
    var t = ((rec(at) && rec(at).output) || {}).text || "",
      n = 0;
    if (ui.reducedMotion() || !t) return;
    typed = "";
    typing = setInterval(function () {
      if (replay && !replay.playing) return;
      n += Math.max(2, Math.ceil(t.length / 160));
      typed = t.slice(0, n);
      var el = $("g-text");
      if (el) {
        el.textContent = typed;
        el.classList.toggle("is-urdu", urdu(typed));
      }
      if (n >= t.length) stopTyping();
    }, 40);
  }
  function stopTyping() {
    clearInterval(typing);
    typing = 0;
    typed = null;
  }
  function start() {
    if (!trace || job) return;
    endReplay();
    replay = { playing: true, timer: 0 };
    sorted = "";
    $("g-play").innerHTML = "";
    at = 0;
    draw();
    step(0);
    $("g-play").querySelector('[data-do="pause"]').focus();
  }
  function endReplay() {
    if (!replay) return;
    clearTimeout(replay.timer);
    stopTyping();
    replay = null;
  }

  /* ================= Asking ================= */
  var docs = [],
    active = null;
  async function scopes() {
    docs = (await db.getAll("documents")).filter(function (d) {
      return d.status === "ready";
    });
    active = await SB.documents.getActiveId();
    var a = docs.filter(function (d) {
        return d.id === active;
      })[0],
      s = $("g-scope"),
      was = s.value || (a ? "active" : "all");
    s.replaceChildren(
      new Option(
        a ? "Active: " + (a.name.length > 34 ? a.name.slice(0, 32) + "…" : a.name) : "Active document",
        "active"
      ),
      new Option("Whole library (" + docs.length + ")", "all")
    );
    s.value = was;
  }
  async function ask(text) {
    text = text.replace(/\s+/g, " ").trim();
    if (!text) {
      $("g-q").focus();
      return;
    }
    await scopes();
    var list =
      $("g-scope").value === "all"
        ? docs
        : docs.filter(function (d) {
            return d.id === active;
          });
    if (!list.length) {
      ui.toast(
        docs.length
          ? "Choose an active document first, or ask from the whole library."
          : "Upload a document in the Library first.",
        "info"
      );
      return;
    }
    endReplay();
    var before = trace,
      me = (job = { control: new AbortController(), follow: true, latest: 0, since: 0, loop: 0 });
    trace = {
      id: crypto.randomUUID(),
      chatId: "dashboard",
      question: text,
      at: Date.now(),
      ms: 0,
      status: "running",
      style: $("g-style").value,
      documents: list.map(function (d) {
        return { id: d.id, name: d.name };
      }),
      stages: []
    };
    texts = new Map();
    partial = "";
    sorted = "";
    at = 0;
    history.replaceState(null, "", location.pathname + location.search);
    draw();
    var live = trace,
      waiting = false;
    /* The line shows each stage the moment it runs. The opened stage follows, but stays long enough to be seen. */
    var hold = function () {
      var id = STAGES[at].id;
      if (ui.reducedMotion()) return 0;
      /* Once the AI is writing, get there soon: the text is live. */ if (me.latest >= 7 && at < 7)
        return id === "rerank" ? 1750 : 200;
      return { rerank: 2300, chunks: 1100 }[STAGES[at].id] || 750;
    };
    me.loop = setInterval(function () {
      if (!me.follow || at >= me.latest || Date.now() - me.since < hold()) return;
      me.since = Date.now();
      open(at + 1);
    }, 60);
    var after = null;
    try {
      var r = await A.run({
        id: live.id,
        chatId: "dashboard",
        question: text,
        history: [],
        documents: list,
        style: live.style,
        signal: me.control.signal,
        onStage: async function (s) {
          if (live.stages.indexOf(s) < 0) live.stages.push(s);
          var i = STAGES.findIndex(function (x) {
            return x.from === s.id;
          });
          if (s.id === "retrieve" && s.status !== "running") {
            i = 4;
            texts = await loadTexts(live);
            if (trace !== live) return;
          }
          me.latest = Math.max(me.latest, i);
          line();
          if (STAGES[at].from === s.id) stage();
          if (s.status !== "running") $("g-said").textContent = s.label + ": " + SAY[s.status];
        },
        onNote: function (t, kind) {
          if (/wait|fallback/.test(kind)) stage();
        },
        onText: function (t) {
          partial = t;
          if (waiting) return;
          waiting = true;
          setTimeout(function () {
            waiting = false;
            var el = $("g-text");
            if (el && STAGES[at].id === "answer" && trace === live) {
              el.textContent = partial;
              el.classList.toggle("is-urdu", urdu(partial));
            }
          }, 60);
        }
      });
      after = r.trace;
    } catch (e) {
      if (!e.trace) {
        clearInterval(me.loop);
        job = null;
        trace = before;
        draw();
        fail(e);
        return;
      }
      if (!(e instanceof ai.AiError)) console.error(e);
      after = e.trace;
      me.latest = Math.max(
        0,
        STAGES.findIndex(function (x) {
          return x.from === after.stages[after.stages.length - 1].id;
        })
      );
    }
    await db.put("traces", after).catch(fail);
    /* Lets the opened stage catch up before the final picture. */
    while (me.follow && at < me.latest)
      await new Promise(function (ok) {
        setTimeout(ok, 80);
      });
    if (me.follow && STAGES[at].id === "rerank")
      await new Promise(function (ok) {
        setTimeout(ok, hold());
      });
    clearInterval(me.loop);
    if (trace !== live) return;
    trace = after;
    job = null;
    sorted = trace.id;
    draw();
    $("g-said").textContent = after.status === "done" ? "The answer is ready" : "The question ended early";
    await list_();
    location.replace("#trace=" + after.id);
  }

  /* ================= Past questions ================= */
  async function list_() {
    /* Step 10 left the joined context text of deleted documents in old traces. It is removed here. */
    for (var t of await db.getAll("traces"))
      for (var g of t.stages)
        if (
          g.id === "context" &&
          g.output &&
          g.output.text &&
          (g.output.sources || []).some(function (x) {
            return x.gone;
          })
        ) {
          g.output.text = "";
          await db.put("traces", t);
        }
    past = (await db.getAll("traces")).sort(function (a, b) {
      return b.at - a.at;
    });
    pastDraw();
  }
  function pastDraw() {
    var box = $("g-past"),
      some = shownAll ? past : past.slice(0, 8);
    if (!past.length) {
      box.innerHTML =
        '<h2>Past questions</h2><p class="hint">Questions you ask here or in the Chatbot are listed here, saved in this browser only.</p>';
      return;
    }
    box.innerHTML =
      "<h2>Past questions</h2><ul>" +
      some
        .map(function (t) {
          var bad = t.stages.filter(function (s) {
            return s.status === "fallback";
          }).length;
          return (
            '<li data-trace="' +
            t.id +
            '"><div><strong dir="auto">' +
            esc(t.question) +
            "</strong><p>" +
            esc(
              [
                date(t.at),
                t.chatId === "dashboard" ? "asked here" : "from the Chatbot",
                C.time(t.ms),
                t.status === "done" ? "" : t.status,
                bad ? C.count(bad, "fallback") : ""
              ]
                .filter(Boolean)
                .join(", ")
            ) +
            '</p></div><div class="btn-row"><button type="button" class="btn btn-quiet" data-do="show">Open<span class="sr">: ' +
            esc(t.question) +
            '</span></button><button type="button" class="btn btn-quiet" data-do="again">Replay<span class="sr">: ' +
            esc(t.question) +
            "</span></button>" +
            (t.chatId === "dashboard"
              ? '<button type="button" class="icon-btn" data-do="del" title="Delete" aria-label="Delete: ' +
                esc(t.question) +
                '">' +
                SB.icon("trash-2", 18) +
                "</button>"
              : "") +
            "</div></li>"
          );
        })
        .join("") +
      "</ul>" +
      (past.length > some.length
        ? '<button type="button" class="btn btn-quiet" data-do="all">Show all ' + past.length + "</button>"
        : "");
    marks();
  }
  function marks() {
    $("g-past")
      .querySelectorAll("[data-trace]")
      .forEach(function (li) {
        li.classList.toggle("is-on", !!trace && li.getAttribute("data-trace") === trace.id);
      });
  }
  async function show(id, play) {
    if (job) {
      ui.toast("Wait until this question is finished, or press Stop.", "info");
      return;
    }
    var mine = ++turn,
      t = await db.get("traces", id);
    if (mine !== turn) return;
    if (!t) {
      ui.toast("This question is no longer saved. Its chat may have been deleted.", "warn");
      return;
    }
    var m = await loadTexts(t);
    if (mine !== turn || job) return;
    endReplay();
    trace = t;
    texts = m;
    partial = "";
    sorted = t.id;
    var bad = STAGES.findIndex(function (s, i) {
      return /failed|stopped/.test(status(i));
    });
    at = bad >= 0 ? bad : 8;
    draw();
    if (play) start();
  }

  /* ================= Events ================= */
  main.addEventListener("click", function (e) {
    var s = e.target.closest("[data-stage]"),
      t = e.target.closest("[data-tech]"),
      d = e.target.closest("[data-do]"),
      c = e.target.closest("[data-chip]"),
      o = e.target.closest("[data-open]"),
      li = e.target.closest("[data-trace]"),
      k = d && d.getAttribute("data-do");
    if (s) {
      var i = +s.getAttribute("data-stage");
      if (job) job.follow = i >= job.latest;
      if (replay) {
        replay.playing = false;
        step(i);
      } else open(i);
      if (s.closest("#g-time"))
        $("g-line").scrollIntoView({ block: "nearest", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    }
    if (t) {
      tech = t.getAttribute("data-tech") === "1";
      ui.pref("rag-view", tech ? "technical" : "simple");
      title();
      stage();
    }
    if (c || o) {
      var list = out("verify").citations || [],
        x = c ? list[+c.getAttribute("data-chip")] : null,
        id = o && o.getAttribute("data-open");
      if (!x) {
        var w =
            STAGES[at].id === "verify"
              ? list.filter(function (y) {
                  return y.chunkId === id;
                })[0]
              : null,
          cand = (out("retrieve").candidates || []).filter(function (y) {
            return y.chunkId === id;
          })[0];
        x =
          w ||
          (cand && {
            documentId: cand.documentId,
            page: cand.page,
            label: "Page",
            text: texts.has(id) ? texts.get(id).text : cand.preview,
            chunk: cand
          });
        if (x && x.chunk) x.label = cand.label.split(" ")[0].replace(/s$/, "") + " " + cand.page;
      }
      if (x) {
        if (x.gone) ui.toast("This document was deleted, so its passage is gone.", "warn");
        else S.open(x.documentId, { n: x.page, label: x.label, text: x.text, mode: "cite" }).catch(fail);
      }
    }
    if (!d) return;
    if (k === "move") move(true);
    if (k === "replay") start();
    if (k === "next" && at < 8) {
      replay.playing = false;
      step(at + 1);
    }
    if (k === "back" && at > 0) {
      replay.playing = false;
      step(at - 1);
    }
    if (k === "pause") {
      if (at === 8) {
        start();
        return;
      }
      replay.playing = !replay.playing;
      player();
      plan();
    }
    if (k === "end") {
      endReplay();
      at = 8;
      draw();
      var b = main.querySelector('[data-do="replay"]');
      if (b) b.focus();
    }
    if (k === "show" || k === "again") {
      var go = li.getAttribute("data-trace");
      history.replaceState(null, "", "#trace=" + go);
      show(go, k === "again")
        .then(function () {
          $("g-title").scrollIntoView({ block: "start" });
        })
        .catch(fail);
    }
    if (k === "all") {
      shownAll = true;
      pastDraw();
    }
    if (k === "del") {
      var id2 = li.getAttribute("data-trace");
      db.remove("traces", id2)
        .then(function () {
          if (trace && trace.id === id2 && !job) {
            endReplay();
            trace = null;
            at = 0;
            history.replaceState(null, "", location.pathname);
            draw();
          }
          return list_();
        })
        .catch(fail);
    }
  });
  ["pointerover", "focusin"].forEach(function (n) {
    main.addEventListener(n, function (e) {
      if ($("g-link") && $("g-link").contains(e.target)) light(e.target);
    });
  });
  ["pointerout", "focusout"].forEach(function (n) {
    main.addEventListener(n, function (e) {
      if ($("g-link") && $("g-link").contains(e.target)) light(null);
    });
  });
  new ResizeObserver(function () {
    if ($("g-link")) wires();
  }).observe($("g-stage"));
  if (document.fonts) document.fonts.addEventListener("loadingdone", wires);
  $("g-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (job) {
      job.control.abort();
      return;
    }
    ask($("g-q").value).catch(function (x) {
      if (job) clearInterval(job.loop);
      job = null;
      draw();
      fail(x);
    });
  });
  document.addEventListener("sb:active-document", function () {
    scopes().catch(fail);
  });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  /* A question answered in the floating chat or another tab, or a deleted document. */
  var timer = 0;
  function soon() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (job) return;
      Promise.all([scopes(), list_()])
        .then(async function () {
          if (
            trace &&
            !past.some(function (t) {
              return t.id === trace.id;
            })
          ) {
            endReplay();
            trace = null;
            at = 0;
            draw();
          } else if (trace && !replay) {
            trace = await db.get("traces", trace.id);
            texts = await loadTexts(trace);
            draw();
          }
        })
        .catch(fail);
    }, 300);
  }
  SB.events.onDocument(soon);
  addEventListener("hashchange", function () {
    var m = /^#trace=([\w-]+)$/.exec(location.hash);
    if (m && (!trace || trace.id !== m[1])) {
      show(m[1]).then(list_).catch(fail);
      scrollTo(0, 0);
    }
  });
  (async function () {
    draw();
    await scopes();
    await list_();
    var m = /^#trace=([\w-]+)$/.exec(location.hash);
    if (
      m &&
      past.some(function (t) {
        return t.id === m[1];
      })
    )
      await show(m[1]);
    else {
      if (m) {
        history.replaceState(null, "", location.pathname);
        ui.toast(
          past.length
            ? "That question is no longer saved, so this is your latest one."
            : "That question is no longer saved.",
          "info",
          8
        );
      }
      if (past[0]) await show(past[0].id);
    }
    if (!docs.length) ui.toast("Upload a document in the Library, then ask it a question here.", "info");
  })().catch(function (e) {
    console.error(e);
    ui.state($("g-stage"), {
      kind: "error",
      title: "The dashboard could not be opened",
      text: e.message,
      actions: [
        {
          label: "Reload",
          onClick: function () {
            location.reload();
          }
        }
      ]
    });
  });
})(window.StudyBuddy);
