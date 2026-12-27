/* Summary page: Quick, Detailed and Exam Notes for the active document, with citations and keywords. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main");
  function $(id) {
    return document.getElementById(id);
  }

  /* ================= What is asked for ================= */
  var MARKS = S.RULE + " Use only facts from the document. If something is not in it, leave it out.";
  var TYPES = {
    quick: {
      label: "Quick",
      note: "The whole idea in 5 lines",
      icon: "list-ordered",
      max: 600,
      ask: 'Summarise the document in exactly 5 lines. Start each line with "- ". Each line is one complete sentence of at most 30 words, and ends with its marker. Together the lines must cover the most important ideas of the whole document. Write no heading, introduction or ending.'
    },
    detailed: {
      label: "Detailed",
      note: "Every section, in order",
      icon: "file-text",
      max: 1400,
      stitched: true,
      ask: 'Summarise the document section by section, in its own order. For each section, write one line with "## " and a short section title, then 2 to 5 lines that start with "- ". Each of these lines explains one main point in one or two sentences and ends with its marker. Leave out sections without content. Write no introduction or ending.'
    },
    exam: {
      label: "Exam Notes",
      note: "Definitions, facts and likely questions",
      icon: "graduation-cap",
      max: 1500,
      ask: 'Write exam revision notes. Group them by topic: one line with "## " and the topic, then short lines that start with "- ". Begin a line with **Definition:**, **Key fact:**, **Formula:**, **Steps:** or **Compare:** when it fits. Keep numbers, names and conditions exact. Finish with "## Likely exam questions" and 3 to 5 questions that the document itself answers. Every line that starts with "- " ends with its marker.'
    }
  };
  var NOTES =
    'Write short, complete notes on this part of a longer document. Another step will combine the notes of all parts. Start each line with "- " and end it with its marker. Keep definitions, names, numbers, formulas and the main argument.';
  var TERMS = {
    type: "object",
    required: ["keywords"],
    properties: {
      keywords: {
        type: "array",
        minItems: 1,
        maxItems: 40,
        items: {
          type: "object",
          required: ["term", "definition", "importance"],
          properties: {
            term: { type: "string", minLength: 2, maxLength: 80 },
            definition: { type: "string", minLength: 5, maxLength: 500 },
            importance: { type: "string", enum: ["high", "medium", "low"] }
          }
        }
      }
    }
  };
  var LEVEL = { high: ["Very important", 0], medium: ["Important", 1], low: ["Good to know", 2] };

  /* ================= Page ================= */
  var src = null,
    type = "quick",
    scope = { kind: "all", pages: "", heads: [] },
    result = null,
    words = null,
    term = "",
    job = null,
    loadedId = null,
    turn = 0;
  main.innerHTML =
    '<header class="set-head sum-head"><h1>Summary</h1><p id="s-doc">Short versions of your document. Every point links to the page it comes from.</p></header><div id="s-body"></div>';

  function unit(n) {
    var u = src.doc.unit || "page";
    return n === 1 ? u : u + "s";
  }
  function Unit(n) {
    return unit(n).replace(/^./, function (c) {
      return c.toUpperCase();
    });
  }
  /* "1-3, 7" to a sorted list; throws a message for the student. */
  function readPages(text) {
    var top = src.rows.length,
      out = new Set(),
      t = text.trim();
    if (!t) throw new Error("Type the " + unit(2) + " you want, for example 1-3, 5.");
    t.split(/[,;\s]+(?![-–])/)
      .filter(Boolean)
      .forEach(function (p) {
        var m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(p);
        if (!m) throw new Error('"' + p + '" is not a ' + unit(1) + " number. Use a form like 1-3, 5.");
        var a = +m[1],
          b = +(m[2] || m[1]);
        if (a > b) {
          var c = a;
          a = b;
          b = c;
        }
        if (a < 1 || b > top) throw new Error("This document has " + unit(2) + " 1 to " + top + ".");
        for (; a <= b; a++) out.add(a);
      });
    return Array.from(out).sort(function (a, b) {
      return a - b;
    });
  }
  /* { key, label, list of passages } for the chosen scope */
  function selection(sc) {
    if (sc.kind === "pages") {
      var p = readPages(sc.pages),
        set = new Set(p),
        r = C.ranges(p);
      return {
        key: "p:" + p.join(","),
        label: Unit(p.length) + " " + r,
        list: src.passages.filter(function (x) {
          return set.has(x.n);
        }),
        rows: src.rows.filter(function (x) {
          return set.has(x.n);
        })
      };
    }
    if (sc.kind === "headings") {
      if (!sc.heads.length) throw new Error("Choose at least one heading.");
      var on = new Set();
      sc.heads.forEach(function (i) {
        var h = src.headings[i];
        if (h) for (var k = h.index; k <= h.last; k++) on.add(k);
      });
      var tops = sc.heads.map(function (i) {
          return src.headings[i].text;
        }),
        list = src.passages.filter(function (x) {
          return on.has(x.headingIndex);
        }),
        ns = new Set(
          list.map(function (x) {
            return x.n;
          })
        );
      return {
        key: "h:" + sc.heads.join(","),
        label:
          tops.length > 2
            ? tops.slice(0, 2).join(", ") + " and " + (tops.length - 2) + " more"
            : tops.join(" and "),
        list: list,
        rows: src.rows.filter(function (x) {
          return ns.has(x.n);
        })
      };
    }
    return { key: "all", label: "Whole document", list: src.passages, rows: src.rows };
  }
  function rowId(t, key) {
    return src.doc.id + ":summary:" + t + ":" + key;
  }

  async function load() {
    var mine = ++turn,
      body = $("s-body"),
      id;
    try {
      id = await SB.documents.getActiveId();
      var d = id && (await db.get("documents", id));
      if (mine !== turn) return;
      if (!d || d.status !== "ready") {
        src = result = words = null;
        loadedId = null;
        $("s-doc").textContent =
          "Short versions of your document. Every point links to the page it comes from.";
        var any = (await db.getAll("documents")).some(function (x) {
          return x.status === "ready";
        });
        if (mine !== turn) return;
        ui.state(body, {
          kind: "empty",
          icon: "file-text",
          title: any ? "Choose a document" : "No document to summarise yet",
          text: any
            ? "Pick the active document in the bar at the top, or set one in your Library."
            : "Upload your notes first. The summary is written only from what they say.",
          actions: [{ label: "Open Library", href: SB.url("library") }]
        });
        return;
      }
      if (id !== loadedId) ui.state(body, { kind: "loading", title: "Opening " + d.name });
      var next = await S.load(id);
      if (mine !== turn) return;
      if (id !== loadedId) {
        scope = { kind: "all", pages: "", heads: [] };
        term = "";
      }
      src = next;
      asked();
      loadedId = id;
      $("s-doc").textContent =
        d.name + ", " + C.count(d.words, "word") + ". Every point links to the page it comes from.";
      frame();
      if (scope.kind === "headings")
        scope.heads.forEach(function (i) {
          var c = $("s-heads").querySelector('[value="' + i + '"]');
          if (c) c.checked = true;
        });
      await showSaved();
    } catch (e) {
      console.error(e);
      if (mine === turn)
        ui.state(body, {
          kind: "error",
          title: "This document could not be opened",
          text: e.message,
          actions: [{ label: "Try again", onClick: load }]
        });
    }
  }

  /* Sent by the Planner: #topic=NAME&pages=1,2 chooses the heading, or the pages if the name is not a heading. */
  var asking = true;
  function asked() {
    var t = asking && /^#topic=([^&]*)(?:&pages=([\d,]*))?/.exec(location.hash);
    asking = false;
    if (!t) return;
    var bare = function (x) {
        return x
          .toLowerCase()
          .replace(/^[\d.]+[.:)\s]+/, "")
          .replace(/\s+/g, " ")
          .trim();
      },
      name = "";
    try {
      name = bare(decodeURIComponent(t[1]));
    } catch (e) {
      return;
    }
    var h = src.headings.filter(function (x) {
        return bare(x.text) === name;
      })[0],
      p = (t[2] || "").split(",").filter(Boolean).map(Number);
    if (h) scope = { kind: "headings", pages: "", heads: [h.index] };
    else if (p.length && src.rows.length > 1) scope = { kind: "pages", pages: p.join(", "), heads: [] };
  }
  addEventListener("hashchange", function () {
    if (/^#topic=/.test(location.hash) && !job) {
      asking = true;
      load();
    }
  });

  var tick = '<span class="tick" aria-hidden="true">' + SB.icon("check", 16) + "</span>";
  function frame() {
    var paged = src.rows.length > 1,
      heads = src.headings.length > 0;
    $("s-body").innerHTML =
      '<form class="sum-form" id="s-form" novalidate><fieldset class="lang-grid"><legend class="field-label">Type</legend>' +
      Object.keys(TYPES)
        .map(function (k) {
          return (
            '<label class="choice"><input type="radio" name="type" value="' +
            k +
            '"><span class="choice-body sum-type">' +
            SB.icon(TYPES[k].icon, 26) +
            "<span><strong>" +
            TYPES[k].label +
            "</strong><small>" +
            TYPES[k].note +
            "</small></span></span>" +
            tick +
            "</label>"
          );
        })
        .join("") +
      "</fieldset>" +
      '<fieldset class="sum-scope"><legend class="field-label">Part of the document</legend><div class="tabs">' +
      [
        ["all", "Whole document", true],
        ["pages", "Selected " + unit(2), paged],
        ["headings", "Selected headings", heads]
      ]
        .map(function (o) {
          return (
            "<label" +
            (o[2] ? "" : ' class="is-off"') +
            '><input type="radio" name="scope" value="' +
            o[0] +
            '"' +
            (o[2] ? "" : " disabled") +
            "><span>" +
            o[1] +
            "</span></label>"
          );
        })
        .join("") +
      "</div>" +
      (heads ? "" : '<p class="hint">No headings were found in this document.</p>') +
      '<div id="s-pages" hidden><label class="field-label" for="s-range">' +
      Unit(2) +
      " (1 to " +
      src.rows.length +
      ')</label><input class="input" id="s-range" inputmode="text" autocomplete="off" placeholder="1-3, 5" aria-describedby="s-problem"></div>' +
      '<div id="s-heads" hidden role="group" aria-label="Headings" class="sum-heads">' +
      src.headings
        .slice(0, 400)
        .map(function (h) {
          return (
            '<label style="--l:' +
            Math.min(4, h.level - 1) +
            '"><input type="checkbox" value="' +
            h.index +
            '"><span dir="auto">' +
            esc(h.text) +
            "</span><small>" +
            esc(h.label.length > 14 ? "" : h.label) +
            "</small></label>"
          );
        })
        .join("") +
      "</div>" +
      '<p class="sum-problem" id="s-problem" role="alert"></p></fieldset>' +
      '<div class="sum-go"><button type="submit" class="btn" id="s-write"></button><p class="hint" id="s-plan"></p></div></form>' +
      '<div class="sum-saved" id="s-saved" hidden></div><div id="s-status"></div><div class="sum-cols" id="s-cols" hidden><article class="sum-paper" aria-labelledby="s-title"><div class="sum-bar"><div><h2 id="s-title"></h2><p id="s-meta" class="hint"></p></div><div class="btn-row" id="s-tools"></div></div><div id="s-notes"></div><div id="s-text"></div></article><section class="sum-words" aria-labelledby="w-title"><h2 id="w-title">Important keywords</h2><div id="w-body"></div></section></div>';
    main.querySelector('[name=type][value="' + type + '"]').checked = true;
    main.querySelector('[name=scope][value="' + scope.kind + '"]').checked = true;
    $("s-range").value = scope.pages;
    toggleScope();
  }
  function toggleScope() {
    $("s-pages").hidden = scope.kind !== "pages";
    $("s-heads").hidden = scope.kind !== "headings";
  }
  function current(quiet) {
    try {
      var s = selection(scope);
      if (!s.list.length) throw new Error("There is no text in this part of the document.");
      $("s-problem").textContent = "";
      $("s-range").removeAttribute("aria-invalid");
      return s;
    } catch (e) {
      if (!quiet) $("s-problem").textContent = e.message;
      if (!quiet && scope.kind === "pages") $("s-range").setAttribute("aria-invalid", "true");
      return null;
    }
  }

  async function showSaved() {
    var mine = turn,
      sel = current(true),
      all = (await db.getAllBy("results", "documentId", src.doc.id))
        .filter(function (r) {
          return r.type === "summary";
        })
        .sort(function (a, b) {
          return b.createdAt - a.createdAt;
        });
    if (mine !== turn || job) return;
    result = sel
      ? all.filter(function (r) {
          return r.id === rowId(type, sel.key);
        })[0] || null
      : null;
    words = sel ? (await db.get("results", src.doc.id + ":keywords:" + sel.key)) || null : null;
    if (mine !== turn) return;
    var draft = sel ? await db.get("results", rowId(type, sel.key) + ":draft") : null,
      box = $("s-saved");
    if (draft && draft.sig !== signature(await language())) draft = null;
    if (mine !== turn) return;
    box.hidden = !all.length;
    box.innerHTML = all.length
      ? '<h2 class="field-label">Saved for this document</h2><div>' +
        all
          .map(function (r) {
            return (
              '<button type="button" data-open="' +
              esc(r.id) +
              '" aria-pressed="' +
              !!(result && r.id === result.id) +
              '">' +
              TYPES[r.summaryType].label +
              "<small>" +
              esc(r.scopeLabel) +
              "</small></button>"
            );
          })
          .join("") +
        "</div>"
      : "";
    $("s-write").innerHTML =
      SB.icon(result ? "refresh-cw" : "file-text", 20) +
      (draft ? "Continue at part " + (draft.parts.length + 1) : result ? "Regenerate" : "Write summary");
    $("s-status").replaceChildren();
    $("s-cols").hidden = !result;
    if (result) {
      draw();
      drawWords();
    }
    plan(sel);
  }
  var planning = 0;
  async function plan(sel) {
    var mine = ++planning,
      p = $("s-plan");
    if (!sel) {
      p.textContent = "";
      return;
    }
    try {
      if (!(await ai.getKey("groq")) && !(await ai.getKey("gemini"))) {
        if (mine === planning) {
          p.innerHTML =
            'Writing a summary needs a Groq or Gemini key. <a class="text-link" href="' +
            SB.url("settings") +
            '">Open Settings</a>';
        }
        return;
      }
      var n = await countParts(sel.list, type),
        w = sel.list.reduce(function (s, x) {
          return s + SB.rag.words(x.text);
        }, 0);
      if (sel.key === "all") w = src.doc.words;
      if (mine !== planning) return;
      p.textContent =
        "Reads " +
        C.count(w, "word") +
        (n > 1
          ? " in " +
            n +
            " parts, one after another. It uses at least " +
            (n + (TYPES[type].stitched ? 1 : 2)) +
            " AI requests, and may pause for free limits."
          : ". It uses about 2 AI requests, one of them for keywords.");
    } catch (e) {
      if (mine === planning) p.textContent = "";
    }
  }

  main.addEventListener("change", function (e) {
    var t = e.target;
    if (job) return;
    if (t.name === "type") type = t.value;
    else if (t.name === "scope") {
      scope.kind = t.value;
      $("s-problem").textContent = "";
      toggleScope();
      if (t.value === "pages") $("s-range").focus();
    } else if (t.closest("#s-heads"))
      scope.heads = Array.from($("s-heads").querySelectorAll("input:checked"), function (i) {
        return +i.value;
      });
    else if (t.id !== "s-range") return;
    if (t.id === "s-range") {
      scope.pages = t.value;
      current(false);
    }
    term = "";
    showSaved().catch(fail);
  });
  main.addEventListener("submit", function (e) {
    e.preventDefault();
    if (job) return;
    if (scope.kind === "pages") scope.pages = $("s-range").value;
    if (current(false)) generate();
    else if (scope.kind === "pages") $("s-range").focus();
  });
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }

  /* ================= Drawing ================= */
  /* Several passages on one page share a link, which marks all of them. */
  function chip(part, b) {
    var id = part.cite,
      guess = part.guess,
      p = result.passages[id];
    if (!p) return "";
    var same = b.cites.filter(function (n) {
      return result.passages[n] && result.passages[n].n === p.n;
    });
    if (same[0] !== id) return "";
    id = same.join("+");
    return (
      ' <button type="button" class="src-link' +
      (guess ? " is-guess" : "") +
      '" data-cite="' +
      id +
      '" dir="ltr"' +
      (guess ? ' title="The AI gave no source here. This page was found by matching words."' : "") +
      '><span class="sr">Source: </span>' +
      esc(p.label) +
      "</button>"
    );
  }
  function mark(text, bold) {
    var h = "",
      at = 0,
      m,
      re = term ? S.termPattern(term, true) : null;
    if (re)
      while ((m = re.exec(text))) {
        h += esc(text.slice(at, m.index)) + '<mark class="kw">' + esc(m[0]) + "</mark>";
        at = m.index + m[0].length;
      }
    h += esc(text.slice(at));
    return bold ? "<strong>" + h + "</strong>" : h;
  }
  function draw(live) {
    var l =
        SB.config.languages.filter(function (x) {
          return x.id === result.language;
        })[0] || SB.config.languages[0],
      box = $("s-text");
    if (l.id === "ur") ui.loadUrduFont();
    $("s-title").textContent =
      TYPES[result.summaryType].label + (result.summaryType === "exam" ? "" : " summary");
    $("s-meta").textContent =
      result.scopeLabel +
      (live
        ? ""
        : ". Written by " +
          SB.config.ai[result.provider].label +
          " on " +
          new Date(result.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) +
          (result.partsRead > 1 ? " from " + result.partsRead + " parts" : "") +
          ". AI can make mistakes, so check the sources.");
    box.lang = l.code;
    box.dir = l.dir;
    box.className = "sum-text is-" + result.summaryType + (l.id === "ur" ? " is-urdu" : "");
    var open = false,
      h = "";
    result.blocks.forEach(function (b, i) {
      if (b.type === "heading") {
        h +=
          (open ? "</ul>" : "") +
          "<h3>" +
          b.parts
            .map(function (p) {
              return mark(p.text || "");
            })
            .join("") +
          "</h3>";
        open = false;
        return;
      }
      if (!open) {
        h += "<ul>";
        open = true;
      }
      h +=
        '<li data-i="' +
        i +
        '"><div class="pt"><p>' +
        b.parts
          .map(function (p) {
            return p.cite ? chip(p, b) : mark(p.text, p.bold);
          })
          .join("") +
        (!live && !b.cites.length ? ' <span class="no-cite" dir="ltr">No source found</span>' : "") +
        "</p>" +
        (live
          ? ""
          : '<button type="button" class="icon-btn" data-explain="' +
            i +
            '" title="Explain simpler" aria-label="Explain simpler: ' +
            esc(b.plain.slice(0, 60)) +
            '">' +
            SB.icon("lightbulb", 20) +
            "</button>") +
        "</div>" +
        (b.simple
          ? '<div class="simple"><strong dir="ltr">In simpler words</strong><p>' +
            esc(b.simple) +
            '</p><button type="button" class="icon-btn" data-hide="' +
            i +
            '" aria-label="Remove this explanation">' +
            SB.icon("x", 18) +
            "</button></div>"
          : "") +
        "</li>";
    });
    box.innerHTML = h + (open ? "</ul>" : "");
    if (live) {
      $("s-tools").replaceChildren();
      return;
    }
    var stale = result.sig !== src.doc.words + ":" + src.doc.chunks;
    if (stale)
      ui.callout(
        $("s-notes"),
        "info",
        "This document has changed since",
        "Regenerate the summary to include the new text."
      );
    else if (result.truncated)
      ui.callout(
        $("s-notes"),
        "warn",
        "The end may be missing",
        "The answer reached its length limit. Choose fewer pages for a complete summary."
      );
    else $("s-notes").replaceChildren();
    if (!$("s-tools").firstChild)
      $("s-tools").innerHTML = [
        ["copy", "Copy"],
        ["printer", "Print"],
        ["download", "Download DOCX"]
      ]
        .map(function (b) {
          return (
            '<button type="button" class="btn btn-quiet" data-tool="' +
            b[0] +
            '">' +
            SB.icon(b[0], 18) +
            b[1] +
            "</button>"
          );
        })
        .join("");
  }
  function drawWords(state) {
    var box = $("w-body");
    if (!box) return;
    if (state) {
      state(box);
      return;
    }
    if (!words) {
      box.innerHTML =
        '<p>No keywords yet.</p><button type="button" class="btn btn-quiet" data-words>Find keywords</button>';
      return;
    }
    var l = SB.config.languages.filter(function (x) {
        return x.id === words.language;
      })[0],
      text = result
        ? result.blocks
            .map(function (b) {
              return b.plain;
            })
            .join("\n")
        : "";
    if (l.id === "ur") ui.loadUrduFont();
    box.innerHTML =
      '<p class="hint">Select a term to mark it in the summary.</p><p class="hint" id="w-say" role="status"></p><ul class="kws">' +
      words.list
        .map(function (k, i) {
          var on = k.term === term,
            first = k.pages.slice(0, 5);
          return (
            '<li><button type="button" class="kw-term" data-term="' +
            i +
            '" aria-pressed="' +
            on +
            '" dir="auto">' +
            esc(k.term) +
            '</button><span class="kw-level is-' +
            k.importance +
            '">' +
            LEVEL[k.importance][0] +
            '</span><p dir="' +
            l.dir +
            '" lang="' +
            l.code +
            '"' +
            (l.id === "ur" ? ' class="is-urdu"' : "") +
            ">" +
            esc(k.definition) +
            '</p><div class="kw-pages">' +
            first
              .map(function (p) {
                return (
                  '<button type="button" class="src-link" data-page="' +
                  i +
                  ":" +
                  p.n +
                  '"><span class="sr">' +
                  esc(k.term) +
                  " on </span>" +
                  esc(p.label) +
                  "</button>"
                );
              })
              .join(" ") +
            (k.pages.length > 5
              ? "<details><summary>" +
                (k.pages.length - 5) +
                " more</summary>" +
                k.pages
                  .slice(5, 60)
                  .map(function (p) {
                    return (
                      '<button type="button" class="src-link" data-page="' +
                      i +
                      ":" +
                      p.n +
                      '">' +
                      esc(p.label) +
                      "</button>"
                    );
                  })
                  .join(" ") +
                "</details>"
              : "") +
            '</div><span class="kw-where">' +
            esc(pagesOf(k)) +
            "</span></li>"
          );
        })
        .join("") +
      "</ul>" +
      (words.list.length < 10
        ? '<p class="hint">Only ' +
          C.count(words.list.length, "term") +
          " could be confirmed in this text.</p>"
        : "") +
      '<button type="button" class="btn btn-quiet" data-words>Find keywords again</button>';
    if (term)
      $("w-say").textContent = S.termPattern(term).test(text)
        ? '"' + term + '" is marked in the summary.'
        : '"' + term + '" is not in this summary. Use its page links to see it in your document.';
  }

  /* ================= Writing ================= */
  async function language() {
    return (await ai.getSettings()).language;
  }
  function signature(lang) {
    return [src.doc.words, src.doc.chunks, lang].join(":");
  }
  function options(t, notes) {
    return { system: MARKS, prompt: notes ? NOTES : TYPES[t].ask, maxTokens: notes ? 550 : TYPES[t].max };
  }
  function take(list, from, room) {
    var i = from,
      sum = 0;
    while (i < list.length && (i === from || sum + S.cost(list[i]) <= room)) sum += S.cost(list[i++]);
    return i;
  }
  async function countParts(list, t) {
    var whole = await ai.documentRoom(options(t)),
      total = list.reduce(function (s, p) {
        return s + S.cost(p);
      }, 0);
    if (total <= whole) return 1;
    var room = await ai.documentRoom(options(t, !TYPES[t].stitched)),
      n = 0,
      i = 0;
    while (i < list.length) {
      i = take(list, i, room);
      n++;
    }
    return n;
  }
  function phase(text) {
    var p = $("s-now");
    if (p) p.textContent = text;
  }

  async function generate() {
    var sel = current(false);
    if (!sel) return;
    var t = type,
      id = rowId(t, sel.key),
      known = new Map(
        sel.list.map(function (p) {
          return [p.id, p];
        })
      ),
      old = result,
      lang,
      run = null,
      draft = null,
      control = new AbortController(),
      last = null,
      frameDue = 0,
      latest = "";
    job = { control: control };
    lock(true);
    term = "";
    $("s-cols").hidden = true;
    $("s-status").innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="s-now" role="status">Preparing</strong><p class="hint">You can watch each chunk being read in the Crawling panel.</p></div><button type="button" class="btn btn-quiet" id="s-stop">Stop</button></div><div id="s-work"></div>';
    $("s-stop").addEventListener("click", function () {
      control.abort();
    });
    $("s-status").scrollIntoView({ block: "start", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    function build(raw, streaming) {
      var blocks = S.parse(
          raw,
          function (n) {
            return known.has(n);
          },
          streaming
        ),
        out = [],
        prev = "";
      blocks.forEach(function (b) {
        if (b.type === "heading") {
          if (t === "quick" || b.plain.toLowerCase() === prev) return;
          prev = b.plain.toLowerCase();
        }
        out.push(b);
      });
      if (t === "quick") out = out.slice(0, 5);
      return out;
    }
    function live(raw) {
      latest = raw;
      if (frameDue) return;
      frameDue = requestAnimationFrame(function () {
        frameDue = 0;
        if (!job || job.control !== control || job.over) return;
        result = {
          summaryType: t,
          scopeLabel: sel.label,
          language: lang,
          blocks: build(latest, true),
          passages: known2()
        };
        $("s-cols").hidden = false;
        draw(true);
        drawWords(function (b) {
          b.innerHTML = '<p class="hint">Keywords follow when the summary is finished.</p>';
        });
      });
    }
    function known2() {
      var o = {};
      known.forEach(function (p, k) {
        o[k] = p;
      });
      return o;
    }
    try {
      lang = await language();
      var sig = signature(lang),
        opts = options(t),
        notesOpts = options(t, true),
        stitched = TYPES[t].stitched;
      run = SB.events.run({
        documentId: src.doc.id,
        feature: "summary",
        title: "Writing " + (t === "exam" ? "exam notes" : "a " + TYPES[t].label.toLowerCase() + " summary")
      });
      var code = run.code.enter("summary.generate", TYPES[t].label + ", " + sel.label);
      var common = { language: lang, signal: control.signal, run: run },
        parts = await countParts(sel.list, t),
        raw = "",
        count = parts;
      code.at("parts planned", SB.code.count(sel.list.length, "passage"), SB.code.count(parts, "part"));
      if (parts === 1) {
        phase("Writing the summary");
        run.use(S.chunksOf(sel.list));
        last = await ai.streamText(
          Object.assign({}, opts, common, {
            label: "Writing the summary",
            document: S.write(sel.list),
            onText: live
          })
        );
        raw = last.text;
      } else {
        /* Each finished part is saved, so a stop or an error does not lose it. */
        draft = await db.get("results", id + ":draft");
        if (!draft || draft.sig !== sig)
          draft = {
            id: id + ":draft",
            documentId: src.doc.id,
            type: "summary-draft",
            sig: sig,
            next: 0,
            parts: [],
            truncated: false
          };
        while (draft.next < sel.list.length) {
          var o = stitched ? opts : notesOpts,
            room = await ai.documentRoom(o),
            end = take(sel.list, draft.next, room),
            chosen = sel.list.slice(draft.next, end),
            k = draft.parts.length + 1,
            left = 0,
            i = end;
          while (i < sel.list.length) {
            i = take(sel.list, i, room);
            left++;
          }
          count = k + left;
          phase("Reading part " + k + " of " + count);
          run.use(S.chunksOf(chosen), "for part " + k + " of " + count);
          var before = draft.parts.join("\n");
          last = await ai.streamText(
            Object.assign({}, o, common, {
              label: "Reading part " + k + " of " + count,
              prompt: o.prompt + "\n\nThis is part " + k + " of " + count + " of the document.",
              document: S.write(chosen),
              onText: stitched
                ? function (x) {
                    live(before + "\n" + x);
                  }
                : function (x) {
                    var w = $("s-work");
                    if (w) {
                      w.innerHTML =
                        '<div class="sum-notes"><strong>Notes from part ' + k + "</strong><p></p></div>";
                      ui.setAiText(
                        w.querySelector("p"),
                        x.replace(/[\[(【]\s*S[\d\s,;S–-]*[\])】]?/gi, "").replace(/\*\*/g, ""),
                        lang
                      );
                    }
                  }
            })
          );
          draft.parts.push(last.text);
          draft.next = end;
          draft.truncated = draft.truncated || last.truncated;
          draft.provider = last.provider;
          draft.model = last.model;
          await db.putFor(src.doc.id, "results", [draft]);
          code.at(
            "part saved",
            "Part " + k + " of " + count,
            SB.code.count(last.text.length, "character") + " of notes"
          );
          run.progress(k, count, "Part " + k + " of " + count + " is done and saved");
        }
        raw = draft.parts.join("\n");
        if (!last) last = { provider: draft.provider, model: draft.model, truncated: false };
        last.truncated = last.truncated || draft.truncated;
        if (!stitched) {
          var notes = draft.parts,
            limit = await ai.documentRoom(opts),
            rounds = 0;
          /* Very long documents: shorten the notes in groups until they fit in one request. */
          while (ai.estimateTokens(notes.join("\n\n")) > limit) {
            if (++rounds > 5)
              throw new ai.AiError(
                "too-long",
                "This part of the document is too long for one summary. Choose fewer " + unit(2) + "."
              );
            var small = await ai.documentRoom(notesOpts),
              groups = [],
              g = "";
            notes.forEach(function (n) {
              ai.splitText(n, small).forEach(function (piece) {
                if (g && ai.estimateTokens(g + "\n\n" + piece) > small) {
                  groups.push(g);
                  g = "";
                }
                g += (g ? "\n\n" : "") + piece;
              });
            });
            groups.push(g);
            var shorter = [];
            for (var q = 0; q < groups.length; q++) {
              phase("Combining notes, group " + (q + 1) + " of " + groups.length);
              shorter.push(
                (
                  await ai.generateText(
                    Object.assign({}, notesOpts, common, {
                      label: "Combining notes",
                      prompt:
                        NOTES + " Combine notes that say the same, and keep only the most important half.",
                      document: groups[q]
                    })
                  )
                ).text
              );
            }
            notes = shorter;
          }
          phase("Combining " + draft.parts.length + " parts");
          $("s-work").replaceChildren();
          last = await ai.streamText(
            Object.assign({}, opts, common, {
              label: "Combining the parts",
              prompt:
                opts.prompt +
                "\n\nThe document below consists of notes taken from every part of it, in order. Each note ends with its marker.",
              document: notes.join("\n\n"),
              onText: live
            })
          );
          raw = last.text;
        }
      }
      job.over = true;
      code.at("text complete", last.model, SB.code.count(raw.length, "character"));
      var blocks = build(raw),
        used = {};
      if (
        !blocks.some(function (b) {
          return b.type === "point";
        })
      )
        throw new ai.AiError("empty", "The AI did not return a usable summary. Try again.");
      blocks.forEach(function (b) {
        if (b.type === "point" && !b.cites.length) {
          var near = S.closest(b.plain, sel.list);
          if (near) {
            b.cites = [near.id];
            b.parts.push({ cite: near.id, guess: true });
          }
        }
        b.cites.forEach(function (n) {
          var p = known.get(n);
          used[n] = { n: p.n, unit: p.unit, label: p.label, heading: p.heading, text: p.text };
        });
      });
      result = {
        id: id,
        documentId: src.doc.id,
        type: "summary",
        summaryType: t,
        scope: JSON.parse(JSON.stringify(scope)),
        scopeKey: sel.key,
        scopeLabel: sel.label,
        blocks: blocks,
        passages: used,
        language: lang,
        provider: last.provider,
        model: last.model,
        truncated: !!last.truncated,
        partsRead: draft ? draft.parts.length : 1,
        sig: src.doc.words + ":" + src.doc.chunks,
        runId: run.id,
        createdAt: Date.now()
      };
      await db.putFor(src.doc.id, "results", [result]);
      if (draft) await db.remove("results", draft.id);
      code.end(
        "summary saved",
        SB.code.count(blocks.length, "piece") + " of text",
        SB.code.count(Object.keys(used).length, "source passage")
      );
      var points = blocks.filter(function (b) {
        return b.type === "point";
      });
      run.end({
        message:
          "Summary finished: " +
          C.count(points.length, "point") +
          ", " +
          points.filter(function (b) {
            return b.cites.length;
          }).length +
          " with a source",
        counts: { points: points.length }
      });
      $("s-status").replaceChildren();
      $("s-cols").hidden = false;
      draw();
      /* Keywords belong to the part of the document, so all three types share them. */
      words = (await db.get("results", src.doc.id + ":keywords:" + sel.key)) || null;
      if (words && words.sig === sig) drawWords();
      else await findWords(sel, draft ? raw + "\n" + draft.parts.join("\n") : "");
    } catch (e) {
      if (job) job.over = true;
      if (run) run.fail(e);
      if (e.code === "gone") return;
      if (!e.code) console.error(e);
      result = old;
      $("s-cols").hidden = true;
      var saved =
          draft && draft.parts.length
            ? " " +
              (draft.parts.length === 1
                ? "The first part is saved"
                : "The first " + draft.parts.length + " parts are saved") +
              ", so you can continue from there."
            : "",
        st = ai.errorState(e, generate);
      if (e.code === "cancelled") {
        st.kind = "empty";
        st.icon = "pause";
        st.title = "Stopped";
        st.text = "Nothing was replaced.";
      }
      st.text += saved;
      if (saved && st.actions[0] && st.actions[0].onClick) st.actions[0].label = "Continue";
      else if (e.code === "cancelled") st.actions = [{ label: "Start again", onClick: generate }];
      if (old)
        st.actions.push({
          label: "Show the saved summary",
          onClick: function () {
            showSaved().catch(fail);
          }
        });
      ui.state($("s-status"), st);
    } finally {
      if (job && job.control === control) {
        job = null;
        lock(false);
        refreshBar().catch(fail);
        if (job === null && reloadDue) {
          reloadDue = false;
          load();
        }
      }
    }
  }
  function lock(on) {
    $("s-form")
      .querySelectorAll("input, button")
      .forEach(function (i) {
        if (on) {
          i.setAttribute("data-was", i.disabled);
          i.disabled = true;
        } else {
          i.disabled = i.getAttribute("data-was") === "true";
        }
      });
    $("s-saved").inert = on;
  }
  /* Updates the saved list and the button without touching what is on screen. */
  async function refreshBar() {
    var keep = Array.from($("s-status").childNodes),
      hidden = $("s-cols").hidden,
      w = $("w-body").innerHTML,
      had = !!words;
    await showSaved();
    if (keep.length) {
      $("s-status").replaceChildren.apply($("s-status"), keep);
      $("s-cols").hidden = hidden;
    }
    if (!had && !hidden && !words) $("w-body").innerHTML = w;
  }

  /* ================= Keywords ================= */
  async function findWords(sel, digest) {
    var control = job ? job.control : new AbortController(),
      own = !job;
    if (own) {
      job = { control: control };
      lock(true);
    }
    drawWords(function (b) {
      b.innerHTML =
        '<div class="r-wait"><div class="spinner"></div><p role="status">Finding keywords</p></div>';
    });
    var run = SB.events.run({ documentId: src.doc.id, feature: "keywords", title: "Finding keywords" }),
      id = src.doc.id + ":keywords:" + sel.key,
      code = run.code.enter("summary.findWords", sel.label);
    try {
      var lang = await language(),
        found = new Map(),
        asked = [],
        prompt =
          'List the 15 to 22 most important terms a student must know from this document. "term": copy the word or short phrase exactly as it is written in the document, in its original language, without a marker. "definition": one simple sentence, based only on the document. "importance": high, medium or low; use high for a third of the terms at most.';
      var opts = {
          schema: TERMS,
          prompt: prompt,
          maxTokens: 2300,
          language: lang,
          signal: control.signal,
          run: run,
          label: "Finding keywords"
        },
        room = await ai.documentRoom(opts),
        total = sel.list.reduce(function (s, p) {
          return s + S.cost(p);
        }, 0),
        text;
      if (total <= room) {
        text = S.write(sel.list);
        run.use(S.chunksOf(sel.list));
      } else {
        /* Long text: headings and the summary's notes, or passages spread evenly over the text. */
        var heads = Array.from(
            new Set(
              sel.list
                .map(function (p) {
                  return p.heading;
                })
                .filter(Boolean)
            )
          )
            .join("\n")
            .slice(0, 1500),
          left = room - ai.estimateTokens(heads) - 20;
        if (digest && ai.estimateTokens(digest) <= left) text = heads + "\n\n" + digest;
        else {
          var step = total / left,
            pick = [],
            sum = 0,
            next = 0;
          sel.list.forEach(function (p, i) {
            if (i >= next && sum + S.cost(p) <= left) {
              pick.push(p);
              sum += S.cost(p);
              next += step;
            }
          });
          run.use(S.chunksOf(pick), "spread over the text");
          text = heads + "\n\n" + S.write(pick);
        }
      }
      code.at(
        "text chosen",
        SB.code.count(total, "token") + " in the text",
        "About " + SB.code.count(ai.estimateTokens(text), "token") + " to send"
      );
      var add = function (list) {
        list.forEach(function (k) {
          /* Only terms that really occur in the text are kept, with the pages where they occur. */
          var name = k.term.replace(/\s*[\[(]S\d+[\])]\s*/g, "").trim(),
            tries = [name, name.replace(/\s*\([^)]*\)\s*/g, " ").trim(), (/\(([^)]+)\)/.exec(name) || [])[1]],
            key;
          asked.push(name);
          for (var i = 0; i < tries.length; i++) {
            if (!tries[i] || tries[i].length < 2) continue;
            var pages = S.find(tries[i], sel.rows);
            if (pages.length) {
              key = tries[i].toLowerCase().replace(/s$/, "");
              if (!found.has(key))
                found.set(key, {
                  term: tries[i],
                  definition: k.definition.replace(/\s*[\[(]S\d+[^\])]*[\])]/g, ""),
                  importance: k.importance,
                  pages: pages,
                  times: pages.reduce(function (s, p) {
                    return s + p.count;
                  }, 0)
                });
              break;
            }
          }
        });
      };
      add((await ai.generateJSON(Object.assign({ document: text }, opts))).data.keywords);
      if (found.size < 10 && sel.list.length > 4) {
        run.note("Only " + found.size + " terms were confirmed in the text. Asking for more");
        add(
          (
            await ai.generateJSON(
              Object.assign({ document: text }, opts, {
                prompt: prompt + " Do not use these: " + asked.slice(0, 40).join("; ") + "."
              })
            )
          ).data.keywords
        );
      }
      if (!found.size)
        throw new ai.AiError(
          "empty",
          "None of the suggested terms appear in your document, so none are shown. Try again."
        );
      var list = Array.from(found.values())
        .sort(function (a, b) {
          return LEVEL[a.importance][1] - LEVEL[b.importance][1] || b.times - a.times;
        })
        .slice(0, 25);
      words = {
        id: id,
        documentId: src.doc.id,
        type: "keywords",
        scopeKey: sel.key,
        language: lang,
        list: list,
        sig: signature(lang),
        runId: run.id,
        createdAt: Date.now()
      };
      await db.putFor(src.doc.id, "results", [words]);
      code.end(
        "keywords saved",
        SB.code.count(asked.length, "term") + " suggested",
        SB.code.count(list.length, "term") + " found in the text"
      );
      run.end({
        message: C.count(list.length, "keyword") + " confirmed in the text",
        counts: { keywords: list.length }
      });
      drawWords();
    } catch (e) {
      run.fail(e);
      if (e.code === "gone") return;
      if (!e.code) console.error(e);
      drawWords(function (b) {
        ui.callout(
          b,
          e.code === "cancelled" ? "info" : "error",
          e.code === "cancelled" ? "Stopped" : "Keywords could not be found",
          e.message,
          e.detail
        );
        b.insertAdjacentHTML(
          "beforeend",
          '<p class="btn-row"><button type="button" class="btn btn-quiet" data-words>Try again</button></p>'
        );
      });
      if (own) throw null;
    } finally {
      if (own) {
        job = null;
        lock(false);
        if (reloadDue) {
          reloadDue = false;
          load();
        }
      }
    }
  }

  /* ================= Explain simpler ================= */
  async function explain(list) {
    if (job || !result) return;
    var i = list[list.length - 1],
      li = $("s-text").querySelector('[data-i="' + i + '"]'),
      r = result;
    if (!li) return;
    var points = list.map(function (k) {
        return r.blocks[k];
      }),
      ids = Array.from(
        new Set(
          [].concat.apply(
            [],
            points.map(function (b) {
              return b.cites;
            })
          )
        )
      ),
      control = new AbortController();
    job = { control: control };
    lock(true);
    hidePop();
    var old = li.querySelector(".simple");
    if (old) old.remove();
    li.insertAdjacentHTML(
      "beforeend",
      '<div class="simple" id="s-simple"><strong dir="ltr">In simpler words</strong><p role="status">Thinking of simpler words…</p><button type="button" class="icon-btn" aria-label="Stop explaining">' +
        SB.icon("x", 18) +
        "</button></div>"
    );
    var box = $("s-simple");
    box.querySelector("button").addEventListener("click", function () {
      control.abort();
    });
    var run = SB.events.run({
        documentId: src.doc.id,
        feature: "explain",
        title: "Explaining a point in simpler words"
      }),
      near = src.passages.filter(function (p) {
        return ids.indexOf(p.id) >= 0 && r.passages[p.id] && r.passages[p.id].text === p.text;
      });
    var code = run.code.enter("summary.explain", SB.code.count(points.length, "point"));
    run.use(S.chunksOf(near));
    code.at(
      "passages collected",
      SB.code.count(points.length, "point"),
      SB.code.count(near.length, "source passage")
    );
    try {
      var a = await ai.streamText({
        run: run,
        signal: control.signal,
        label: "Explaining in simpler words",
        language: r.language,
        maxTokens: 350,
        system: "Use only facts from the document. Do not add new facts or numbers.",
        prompt:
          "The document holds a point from a student's summary, and the source passages behind it. Explain the point in much simpler words, for someone who meets the topic for the first time: 2 to 4 short sentences, with every difficult word explained. Write only the explanation, without markers.",
        document:
          "Point:\n" +
          points
            .map(function (b) {
              return b.plain;
            })
            .join("\n") +
          "\n\nSource passages:\n" +
          ids
            .map(function (n) {
              return r.passages[n] ? r.passages[n].text : "";
            })
            .join("\n\n"),
        onText: function (t) {
          var p = box.querySelector("p");
          p.removeAttribute("role");
          p.textContent = clean(t);
        }
      });
      r.blocks[i].simple = clean(a.text);
      await db.putFor(src.doc.id, "results", [r]);
      code.end("explanation saved", a.model, SB.code.count(a.text.length, "character"));
      run.end({ message: "Explained in simpler words" });
      job = null;
      if (result === r) {
        draw();
        var b = $("s-text").querySelector('[data-explain="' + i + '"]');
        if (b) b.focus({ preventScroll: true });
      }
    } catch (e) {
      run.fail(e);
      if (!e.code) console.error(e);
      if (e.code === "cancelled") box.remove();
      else if (e.code !== "gone") {
        box.removeAttribute("id");
        box.innerHTML = "";
        ui.callout(box, "error", "This could not be explained", e.message, e.detail);
      }
    } finally {
      job = null;
      lock(false);
      if (reloadDue) {
        reloadDue = false;
        load();
      }
    }
  }
  function clean(t) {
    return t
      .replace(/\s*[\[(【]\s*S[\d\s,;S–-]*[\])】]?/gi, "")
      .replace(/\*\*/g, "")
      .trim();
  }
  /* A button next to selected text, for one or several points. */
  var pop = document.createElement("button");
  pop.type = "button";
  pop.className = "btn sum-pop";
  pop.hidden = true;
  pop.innerHTML = SB.icon("lightbulb", 18) + "Explain simpler";
  document.body.appendChild(pop);
  var chosen = [];
  function hidePop() {
    pop.hidden = true;
  }
  function onSelect() {
    var s = getSelection(),
      box = $("s-text");
    if (
      job ||
      !box ||
      !result ||
      s.isCollapsed ||
      !s.toString().trim() ||
      !box.contains(s.anchorNode) ||
      !box.contains(s.focusNode)
    ) {
      hidePop();
      return;
    }
    var range = s.getRangeAt(0);
    chosen = Array.from(box.querySelectorAll("li[data-i]"))
      .filter(function (li) {
        return range.intersectsNode(li.querySelector("p"));
      })
      .map(function (li) {
        return +li.getAttribute("data-i");
      })
      .slice(0, 6);
    if (!chosen.length) {
      hidePop();
      return;
    }
    var r = range.getBoundingClientRect();
    pop.hidden = false;
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left + scrollX)) + "px";
    pop.style.top = Math.max(scrollY + 70, r.top + scrollY - pop.offsetHeight - 8) + "px";
  }
  var due = 0;
  document.addEventListener("selectionchange", function () {
    clearTimeout(due);
    due = setTimeout(onSelect, 180);
  });
  pop.addEventListener("mousedown", function (e) {
    e.preventDefault();
  });
  pop.addEventListener("click", function () {
    var c = chosen;
    getSelection().removeAllRanges();
    explain(c);
  });

  /* ================= Copy, print, DOCX ================= */
  function cited(b) {
    var l = Array.from(
      new Set(
        b.cites.map(function (n) {
          return result.passages[n].label;
        })
      )
    );
    return l.length ? " (" + l.join(", ") + ")" : "";
  }
  function pagesOf(k) {
    return k.pages[0].unit === "image"
      ? "Image"
      : { page: "Page", slide: "Slide", sheet: "Sheet", section: "Section" }[k.pages[0].unit] +
          (k.pages.length > 1 ? "s " : " ") +
          C.ranges(
            k.pages.map(function (p) {
              return p.n;
            })
          );
  }
  function titleText() {
    return (
      TYPES[result.summaryType].label +
      (result.summaryType === "exam" ? "" : " summary") +
      ": " +
      src.doc.name
    );
  }
  function asText() {
    return (
      titleText() +
      "\n" +
      result.scopeLabel +
      "\n\n" +
      result.blocks
        .map(function (b) {
          return b.type === "heading"
            ? "\n" + b.plain
            : "• " + b.plain + cited(b) + (b.simple ? "\n  In simpler words: " + b.simple : "");
        })
        .join("\n")
        .trim() +
      (words
        ? "\n\nImportant keywords\n" +
          words.list
            .map(function (k) {
              return (
                "• " +
                k.term +
                " (" +
                LEVEL[k.importance][0].toLowerCase() +
                "): " +
                k.definition +
                " " +
                pagesOf(k)
              );
            })
            .join("\n")
        : "") +
      "\n\nWritten by AI from your document. Check the sources.\n"
    );
  }
  async function copy() {
    var t = asText();
    try {
      await navigator.clipboard.writeText(t);
    } catch (e) {
      var a = document.createElement("textarea");
      a.value = t;
      a.className = "sr";
      document.body.appendChild(a);
      a.select();
      var ok = document.execCommand("copy");
      a.remove();
      if (!ok) throw new Error("Chrome did not allow copying. Select the text and press Ctrl+C.");
    }
    ui.toast("Summary copied, with its sources.", "success", 4);
  }
  async function download() {
    var blocks = [
      { type: "title", runs: [{ text: titleText() }] },
      {
        type: "small",
        runs: [{ text: result.scopeLabel + ". Written by AI from your document. Check the sources." }]
      }
    ];
    result.blocks.forEach(function (b) {
      if (b.type === "heading") {
        blocks.push({ type: "heading", level: 1, runs: [{ text: b.plain }] });
        return;
      }
      blocks.push({
        type: "point",
        runs: b.parts
          .filter(function (p) {
            return p.text;
          })
          .map(function (p) {
            return { text: p.text, bold: p.bold };
          })
          .concat(b.cites.length ? [{ text: cited(b), quiet: true }] : [])
      });
      if (b.simple)
        blocks.push({ type: "para", runs: [{ text: "In simpler words: ", bold: true }, { text: b.simple }] });
    });
    if (words)
      blocks.push(
        { type: "heading", level: 1, runs: [{ text: "Important keywords" }] },
        {
          type: "table",
          rows: [["Term", "Definition", "Importance", "Where"]].concat(
            words.list.map(function (k) {
              return [k.term, k.definition, LEVEL[k.importance][0], pagesOf(k)];
            })
          )
        }
      );
    SB.docx.save(
      await SB.docx.build({ blocks: blocks, rtl: result.language === "ur" }),
      src.doc.name.replace(/\.[^.]+$/, "") + " " + TYPES[result.summaryType].label + ".docx"
    );
    ui.toast("Word file created. Look in your downloads.", "success", 5);
  }

  main.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b || b.disabled) return;
    var a = function (n) {
      return b.getAttribute(n);
    };
    if (a("data-cite")) {
      var ps = a("data-cite")
          .split("+")
          .map(function (n) {
            return result.passages[n];
          }),
        p = ps[0];
      S.open(src.doc.id, {
        n: p.n,
        label: p.label,
        text: ps
          .map(function (q) {
            return q.text;
          })
          .join("\n"),
        gone: result.sig && result.sig !== src.doc.words + ":" + src.doc.chunks
      }).catch(fail);
      return;
    }
    if (a("data-page")) {
      var x = a("data-page").split(":"),
        k = words.list[+x[0]],
        g = k.pages.filter(function (q) {
          return q.n === +x[1];
        })[0];
      S.open(src.doc.id, { n: g.n, label: g.label, text: k.term, mode: "term" }).catch(fail);
      return;
    }
    if (a("data-term")) {
      var name = words.list[+a("data-term")].term;
      term = term === name ? "" : name;
      draw(!!job && !result.id);
      drawWords();
      $("w-body")
        .querySelector('[data-term="' + a("data-term") + '"]')
        .focus({ preventScroll: true });
      var m = $("s-text").querySelector("mark");
      if (m) m.scrollIntoView({ block: "nearest", behavior: ui.reducedMotion() ? "auto" : "smooth" });
      return;
    }
    if (job) return;
    if (a("data-explain")) explain([+a("data-explain")]);
    else if (a("data-hide")) {
      delete result.blocks[+a("data-hide")].simple;
      db.putFor(src.doc.id, "results", [result])
        .then(function () {
          draw();
          $("s-text")
            .querySelector('[data-explain="' + a("data-hide") + '"]')
            .focus();
        })
        .catch(fail);
    } else if (a("data-tool"))
      Promise.resolve()
        .then(
          {
            copy: copy,
            printer: function () {
              window.print();
            },
            download: download
          }[a("data-tool")]
        )
        .catch(fail);
    else if (b.hasAttribute("data-words")) {
      var sel = current(false);
      if (sel)
        findWords(sel, "").catch(function () {
          /* already shown */
        });
    } else if (a("data-open"))
      db.get("results", a("data-open"))
        .then(function (r) {
          if (!r) return;
          type = r.summaryType;
          scope = r.scope;
          term = "";
          frame();
          if (scope.kind === "headings")
            scope.heads.forEach(function (i) {
              var c = $("s-heads").querySelector('[value="' + i + '"]');
              if (c) c.checked = true;
            });
          return showSaved();
        })
        .catch(fail);
  });

  /* ================= Changes from outside ================= */
  var reloadDue = false;
  function outside() {
    if (job) {
      reloadDue = true;
      return;
    }
    load();
  }
  document.addEventListener("sb:active-document", function () {
    if (job) {
      job.control.abort();
      ui.toast("Stopped, because you chose another document.", "info");
    }
    outside();
  });
  SB.events.onDocument(async function (id) {
    var active = await SB.documents.getActiveId();
    if (active !== loadedId) {
      outside();
      return;
    }
    if (id !== loadedId) return;
    var d = await db.get("documents", id);
    if (
      !d ||
      !src ||
      d.name !== src.doc.name ||
      d.words !== src.doc.words ||
      d.chunks !== src.doc.chunks ||
      d.status !== src.doc.status
    )
      outside();
  });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  load();

  SB.code.show(thisFile, {
    "summary.generate": generate,
    "summary.findWords": findWords,
    "summary.explain": explain
  });
})(window.StudyBuddy);
