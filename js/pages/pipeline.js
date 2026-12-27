/* Pipeline page: the animated diagram (shared/pipescene.js) with its controls.
   Demo uses the sample below. My document uses the saved pages, chunks, embeddings, crawl events and one saved question. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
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

  /* ================= What each stage is ================= */
  var ABOUT = {
    document: [
      "Everything starts with your file. Study Buddy opens it in your browser and does not change it.",
      "A PDF, a Word file, slides or a photo of your notes.",
      "The AI has never seen your notes. If something is missing in the file, no later step can add it."
    ],
    extract: [
      "The file is read page by page, and the words are taken out. Pages that are only pictures are read by Gemini.",
      "A PDF page looks like text to you, but inside it is a list of letters with positions. This step turns them back into sentences.",
      "A computer can only search text. A wrong word here would stay wrong until the answer."
    ],
    clean: [
      "Lines that repeat on every page, such as page numbers and headers, are removed. Broken lines are joined again.",
      '"Biology notes, page 7" stands on every page. It says nothing about biology, so it goes.',
      'Without this step, a search for "biology" would find every page instead of the right one.'
    ],
    chunk: [
      "The text is cut into pieces of about 500 tokens, called chunks. Cuts are made at headings and at the end of sentences.",
      "Like cutting a long book into index cards, where each card is about one thing.",
      "The AI cannot read a whole book for every question. Small pieces let it read only the ones that matter."
    ],
    embed: [
      "Every chunk is turned into a long list of numbers, called an embedding. The numbers stand for the meaning of the text.",
      '"Car" and "automobile" share no letters, but their lists of numbers are almost the same.',
      "Numbers can be compared. This is how the search finds a passage that uses other words than you did."
    ],
    store: [
      "The lists of numbers are saved in this browser. You can picture each chunk as a dot in space: similar chunks are close together.",
      "Dots about plants form one group, dots about blood another.",
      "This step is done once for each document. After that, every question can be answered from it quickly."
    ],
    question: [
      "You ask something in your own words.",
      '"How do they make it?"',
      "From here on, everything happens again for every question. The document is not prepared a second time."
    ],
    understand: [
      "The AI works out what you want: the kind of question, the topic and the language.",
      '"Hello" needs no search. "What is osmosis?" does.',
      "It decides whether your notes are needed at all, and in which language to answer."
    ],
    rewrite: [
      "The question is rewritten so that it is clear on its own. Other words for it are added.",
      'After a talk about honey, "How do they make it?" becomes "How do bees make honey?"',
      'The search does not know what "it" means. A clear question finds better chunks.'
    ],
    retrieve: [
      "The question gets its own list of numbers and enters the same space. The chunks closest to it are taken out. A keyword search runs at the same time.",
      "Like standing in a library and picking up the books nearest to your topic.",
      "The answer can only be as good as the chunks found here."
    ],
    rerank: [
      "The AI reads each found chunk again and scores how much it helps. The best ones move up, and the rest are removed.",
      "A page that only mentions honey drops. A page that explains how it is made rises.",
      "The first search is fast but rough. This second look is slower and more careful."
    ],
    context: [
      "The chosen chunks are numbered and put on one sheet, up to a limit of tokens.",
      "Like the one page of notes you may take into an exam.",
      "The AI may use only this sheet. That is what keeps the answer tied to your notes."
    ],
    llm: [
      "The language model reads the question and the sheet, and writes the answer word by word.",
      "It picks the next word again and again, with the sheet in view.",
      "If the sheet does not hold the answer, the AI is told to say so instead of guessing."
    ],
    answer: [
      "Every number in the answer is checked. It must point to a chunk that was on the sheet.",
      "[1] leads to the exact page your answer comes from.",
      "You can check the answer yourself. A sentence without a source deserves doubt."
    ]
  };

  /* ================= The sample: written for this page. Its text, numbers and positions are made up. ================= */
  function sample() {
    var c = [
        [
          "Page 1",
          "Worker bees collect nectar from flowers with a long tongue and carry it in a honey stomach.",
          [-0.55, 0.3, 0.2]
        ],
        [
          "Page 1",
          "Back in the hive, bees pass the nectar from mouth to mouth. An enzyme breaks its sugar into simple sugars.",
          [-0.4, 0.55, -0.1]
        ],
        [
          "Page 2",
          "Fresh nectar is mostly water. Bees fan their wings over the comb until most of the water is gone.",
          [-0.25, 0.4, 0.25]
        ],
        [
          "Page 2",
          "When the honey is thick, bees close each cell with a cap of wax. It then keeps for years.",
          [-0.5, 0.62, 0.35]
        ],
        [
          "Page 3",
          "A colony has one queen, who lays the eggs. The workers are all female.",
          [0.55, -0.3, 0.4]
        ],
        ["Page 3", "Drones are male bees. They do not collect food.", [0.7, -0.15, 0.2]],
        ["Page 4", "Bees dance to show others where flowers are.", [0.1, -0.6, -0.5]],
        ["Page 4", "Beekeepers use smoke to keep bees calm.", [0.4, 0.2, -0.7]],
        ["Page 5", "Pollen is the protein food of young bees.", [-0.05, -0.15, 0.6]],
        ["Page 5", "In winter the colony lives on stored honey.", [-0.1, 0.15, -0.35]],
        ["Page 6", "Wasps hunt insects and make no honey.", [0.65, 0.5, -0.1]],
        ["Page 6", "Many crops need bees for pollination.", [0.2, -0.7, 0.3]]
      ],
      nums = [
        [0.021, -0.043, 0.012, 0.038, -0.009],
        [0.026, -0.039, 0.017, 0.031, -0.014],
        [0.018, -0.047, 0.008, 0.042, -0.004]
      ];
    return {
      sample: true,
      name: "How bees make honey",
      unit: "page",
      count: 6,
      lines: [{ t: "Nature notes, page 1", junk: true }].concat(
        [
          "How bees make honey",
          "Worker bees collect nectar",
          "from flowers with a long",
          "tongue and carry it in a",
          "honey stomach back to",
          "the hive."
        ].map(function (t) {
          return { t: t };
        }),
        [{ t: "Sample school, 2026", junk: true }]
      ),
      removed: 12,
      chunks: c.map(function (x, i) {
        return { n: i + 1, label: x[0], text: x[1], pos: x[2], nums: nums[i] || nums[0] };
      }),
      totalChunks: 12,
      dims: 768,
      top: 0.047,
      embedded: true,
      answered: true,
      question: "How do they make it?",
      intent: "steps",
      topic: "making honey",
      language: "English",
      rewritten: "How do bees make honey from nectar?",
      variations: ["nectar to honey steps", "honey ripening in the hive"],
      query: { pos: [-0.4, 0.46, 0.15] },
      found: [3, 0, 2, 9, 1, 10, 8],
      foundTotal: 7,
      lit: 5,
      order: rows(
        [
          [1, 5, 1, true, 10],
          [2, 3, 2, true, 9],
          [3, 1, 3, true, 8],
          [0, 2, 4, true, 7],
          [9, 4, 5, false, 2],
          [10, 6, 6, false, 1],
          [8, 7, 7, false, 0]
        ].map(function (r) {
          return { i: r[0], from: r[1], to: r[2], kept: r[3], score: r[4] + "/10" };
        })
      ),
      context: { sources: [1, 2, 3, 0], used: 1180, budget: 2200 },
      model: "Sample model",
      answer:
        "Bees pass nectar from mouth to mouth, and an enzyme breaks its sugar down [1]. Then they fan their wings until most of the water is gone [2]. At the end they close the cells with wax [3].",
      notes: {}
    };
  }
  /* Adds the place of each row before (a) and after (b), without the ones that are not shown. */
  function rows(list) {
    list
      .slice()
      .sort(function (x, y) {
        return x.from - y.from;
      })
      .forEach(function (r, i) {
        r.a = i;
      });
    list
      .slice()
      .sort(function (x, y) {
        return x.to - y.to;
      })
      .forEach(function (r, i) {
        r.b = i;
      });
    return list;
  }

  /* ================= The real document ================= */
  /* 768 numbers cannot be drawn. The three directions in which the chunks differ most are kept (principal components). */
  function squeeze(list) {
    var n = list.length,
      d = list[0].length,
      mean = new Float64Array(d),
      axes = [],
      i,
      j,
      k;
    list.forEach(function (v) {
      for (j = 0; j < d; j++) mean[j] += v[j] / n;
    });
    var X = list.map(function (v) {
      var o = new Float64Array(d);
      for (var q = 0; q < d; q++) o[q] = v[q] - mean[q];
      return o;
    });
    for (k = 0; k < 3; k++) {
      var a = new Float64Array(d);
      for (j = 0; j < d; j++) a[j] = Math.sin(j * (k + 1) + 1);
      for (var it = 0; it < 14; it++) {
        var b = new Float64Array(d);
        X.forEach(function (x) {
          var s = 0;
          for (var q = 0; q < d; q++) s += x[q] * a[q];
          for (q = 0; q < d; q++) b[q] += s * x[q];
        });
        axes.forEach(function (o) {
          var s = 0;
          for (var q = 0; q < d; q++) s += o[q] * b[q];
          for (q = 0; q < d; q++) b[q] -= s * o[q];
        });
        var len =
          Math.sqrt(
            b.reduce(function (s, v) {
              return s + v * v;
            }, 0)
          ) || 1;
        for (j = 0; j < d; j++) a[j] = b[j] / len;
      }
      axes.push(a);
    }
    var put = function (v) {
        return axes.map(function (a) {
          var s = 0;
          for (var q = 0; q < d; q++) s += (v[q] - mean[q]) * a[q];
          return s;
        });
      },
      all = list.map(put),
      max = [0, 1, 2].map(function (q) {
        return all.reduce(function (m, p) {
          return Math.max(m, Math.abs(p[q]));
        }, 1e-9);
      });
    return function (v) {
      return put(v).map(function (x, q) {
        return Math.max(-1.15, Math.min(1.15, (x / max[q]) * 0.92));
      });
    };
  }
  function pieces(t, w) {
    var out = [],
      cur = "";
    t.replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .some(function (x) {
        if (cur && (cur + " " + x).length > w) {
          out.push(cur);
          cur = x;
        } else cur += (cur ? " " : "") + x;
        return out.length > 7;
      });
    if (cur) out.push(cur);
    return out;
  }
  async function real(d, trace) {
    var all = (await db.getAllBy("chunks", "documentId", d.id)).sort(function (a, b) {
        return a.index - b.index;
      }),
      vec = new Map(
        (await db.getAllBy("embeddings", "documentId", d.id)).map(function (e) {
          return [e.chunkId, e];
        })
      ),
      page = (await db.getAllBy("pages", "documentId", d.id))
        .sort(function (a, b) {
          return a.n - b.n;
        })
        .filter(function (r) {
          return (r.text || "").trim();
        })[0],
      ev = await SB.events.list(d.id, d.runId);
    var end = ev
        .filter(function (e) {
          return e.stage === "clean" && e.type === "end";
        })
        .pop(),
      gone = [];
    ev.forEach(function (e) {
      if (e.stage === "clean" && e.type === "progress" && e.sample && e.sample.removed)
        e.sample.removed.forEach(function (t) {
          if (gone.length < 2 && gone.indexOf(t) < 0) gone.push(t);
        });
    });
    var body = pieces(page ? page.text : all[0] ? all[0].text : "", 30),
      out = function (n) {
        var o =
          trace &&
          trace.stages.filter(function (s) {
            return s.id === n;
          })[0];
        return (o && o.output) || {};
      },
      stage = function (n) {
        return (
          (trace &&
            trace.stages.filter(function (s) {
              return s.id === n;
            })[0]) ||
          {}
        );
      };
    var cand = out("retrieve").candidates || [],
      need = [],
      seen = new Set(),
      add = function (c) {
        if (c && !seen.has(c.id)) {
          seen.add(c.id);
          need.push(c);
        }
      },
      byId = new Map(
        all.map(function (c) {
          return [c.id, c];
        })
      );
    all.slice(0, 4).forEach(add);
    cand.forEach(function (c) {
      add(byId.get(c.chunkId));
    });
    var step = Math.max(1, all.length / 200);
    for (var i = 0; i < all.length && need.length < 240; i += step) add(all[Math.floor(i)]);
    var has = need.filter(function (c) {
        return vec.has(c.id);
      }),
      embedded =
        has.length > 0 &&
        need.slice(0, 1).every(function (c) {
          return vec.has(c.id);
        }),
      put =
        embedded && has.length > 3
          ? squeeze(
              has.map(function (c) {
                return vec.get(c.id).vector;
              })
            )
          : null,
      index = new Map(
        need.map(function (c, k) {
          return [c.id, k];
        })
      );
    var chunks = need.map(function (c, k) {
      var v = vec.get(c.id);
      return {
        n: c.index + 1,
        label: SB.rag.place(c),
        text: c.text
          .slice(c.overlap || 0)
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 170),
        nums: v ? Array.from(v.vector.slice(0, 5)) : [],
        pos:
          put && v
            ? put(v.vector)
            : [Math.sin(k * 2.4) * 0.6, Math.cos(k * 1.7) * 0.5, Math.sin(k * 1.1) * 0.6]
      };
    });
    var D = {
      sample: false,
      name: d.name,
      unit: d.unit === "image" ? "picture" : d.unit || "page",
      count: d.pages || 1,
      lines: (gone[0] ? [{ t: gone[0], junk: true }] : []).concat(
        body.slice(0, gone.length ? 6 : 8).map(function (t) {
          return { t: t };
        }),
        gone[1] ? [{ t: gone[1], junk: true }] : []
      ),
      removed: end ? end.counts.removedLines || 0 : 0,
      chunks: chunks,
      totalChunks: all.length,
      dims: has[0] ? vec.get(has[0].id).vector.length : 0,
      embedded: embedded,
      embeddedCount: d.embedded || 0,
      few: embedded && !put,
      answered: false,
      notes: {},
      words: d.words,
      vision:
        d.unread === undefined
          ? 0
          : ev.filter(function (e) {
              return e.stage === "vision" && e.type === "progress" && !(e.counts || {}).failed;
            }).length
    };
    D.top = chunks.slice(0, 3).reduce(function (m, c) {
      return c.nums.reduce(function (x, v) {
        return Math.max(x, Math.abs(v));
      }, m);
    }, 1e-6);
    if (!trace) return D;
    var ix = function (id) {
        return index.get(id);
      },
      u = out("understand"),
      w = out("rewrite"),
      k = out("rerank"),
      x = out("context"),
      kept = k.kept || [],
      old = new Map(
        cand.map(function (c, j) {
          return [c.chunkId, j];
        })
      ),
      order = (k.order || []).filter(function (o) {
        return ix(o.chunkId) !== undefined;
      }),
      some = order.filter(function (o) {
        return kept.indexOf(o.chunkId) >= 0;
      });
    some = some.concat(
      order
        .filter(function (o) {
          return kept.indexOf(o.chunkId) < 0;
        })
        .slice(0, Math.max(0, 7 - some.length))
    );
    Object.assign(D, {
      answered: true,
      question: trace.question,
      intent: u.intent || "unknown",
      topic: u.topic || "",
      language: { en: "English", ur: "Urdu", "roman-ur": "Roman Urdu" }[u.language] || "unknown",
      rewritten: w.question || trace.question,
      variations: w.variations || [],
      found: cand
        .map(function (c) {
          return ix(c.chunkId);
        })
        .filter(function (v) {
          return v !== undefined;
        }),
      foundTotal: cand.length,
      order: rows(
        some.map(function (o) {
          return {
            i: ix(o.chunkId),
            from: old.get(o.chunkId) + 1,
            to: order.indexOf(o) + 1,
            kept: kept.indexOf(o.chunkId) >= 0,
            score: o.relevance === null ? o.combined.toFixed(2) : o.relevance + "/10"
          };
        })
      ),
      context: {
        sources: (x.sources || [])
          .map(function (s) {
            return ix(s.chunkId);
          })
          .filter(function (v) {
            return v !== undefined;
          }),
        used: x.tokens || 0,
        budget: x.budget || 1
      },
      model: stage("answer").model || "AI model",
      answer: out("verify").text || "",
      notFound: !!out("answer").notFound,
      asked: trace.at
    });
    D.lit = Math.min(8, D.found.length);
    ["understand", "rewrite", "retrieve", "rerank"].forEach(function (n) {
      var s = stage(n);
      if (s.status === "fallback" || (n === "retrieve" && s.note)) D.notes[n] = s.note;
    });
    var q = trace.queryVector,
      same = q && has[0] && q.model === vec.get(has[0].id).model && q.values.length === D.dims;
    if (put && same) D.query = { pos: put(q.values) };
    else if (embedded && D.found.length) {
      var sum = 0,
        at = [0, 0, 0];
      D.found.slice(0, 5).forEach(function (f, j) {
        var s = cand[j] && cand[j].semantic ? cand[j].semantic.score : 0.1;
        sum += s;
        chunks[f].pos.forEach(function (v, a) {
          at[a] += v * s;
        });
      });
      D.query = {
        pos: at.map(function (v) {
          return v / (sum || 1);
        }),
        guess: true
      };
    }
    return D;
  }

  /* One line with the real numbers of this document or question. */
  function fact(id) {
    var D = data,
      c = D.chunks,
      n = D.notes[id] ? " " + D.notes[id] : "";
    if (
      !D.answered &&
      scene.stages.filter(function (s) {
        return s.id === id;
      })[0].index > 5
    )
      return "This stage needs a question.";
    return {
      document: function () {
        return (
          '"' +
          D.name +
          '" has ' +
          C.count(D.count, D.unit) +
          (D.words ? " and " + C.count(D.words, "word") : "") +
          "."
        );
      },
      extract: function () {
        return D.sample
          ? "The text of 6 pages is read."
          : "The text of " +
              C.count(D.count, D.unit) +
              " was read" +
              (D.vision ? ", " + D.vision + " of them as pictures by Gemini" : "") +
              ".";
      },
      clean: function () {
        return D.removed
          ? C.count(D.removed, "repeated line") +
              " removed" +
              (D.lines[0].junk ? ', such as "' + D.lines[0].t + '"' : "") +
              "."
          : "No repeated headers or footers were found, so nothing was removed.";
      },
      chunk: function () {
        return (
          C.count(D.totalChunks, "chunk") +
          " made. The first " +
          (Math.min(4, c.length) === 1 ? "one is" : Math.min(4, c.length) + " are") +
          " shown."
        );
      },
      embed: function () {
        return D.embedded
          ? "Each chunk became " + C.num(D.dims) + " numbers. You see the first 5 of them."
          : "This document has no embeddings. They need a Gemini key.";
      },
      store: function () {
        return D.embedded
          ? D.sample
            ? "12 dots, one for each chunk."
            : C.count(c.length, "dot") +
              (c.length < D.totalChunks
                ? " stand for " + C.num(D.totalChunks) + " chunks"
                : ", one for each chunk") +
              ". " +
              (D.few
                ? "There are too few chunks for a real map, so their places are only for show."
                : "The " + D.dims + " numbers are squeezed into 3, so distances are only approximate.")
          : "Nothing to show without embeddings. The keyword index is used.";
      },
      question: function () {
        return '"' + D.question + '"';
      },
      understand: function () {
        return "Intent " + D.intent + ", topic " + (D.topic || "none") + ", language " + D.language + "." + n;
      },
      rewrite: function () {
        return (
          '"' +
          D.rewritten +
          '"' +
          (D.variations.length ? " and " + C.count(D.variations.length, "other wording") : "") +
          "." +
          n
        );
      },
      retrieve: function () {
        return (
          C.count(D.foundTotal, "chunk") +
          " found. " +
          (D.embedded
            ? "The first " +
              D.lit +
              " light up." +
              (D.query && D.query.guess
                ? " The place of the question is estimated from its closest chunks, because this answer was saved before its own numbers were kept."
                : D.sample
                  ? ""
                  : " Keywords count too, so the closest dot is not always first.")
            : "By keywords only.") +
          n
        );
      },
      rerank: function () {
        var up = D.order
          .filter(function (o) {
            return o.kept && o.to < o.from;
          })
          .sort(function (a, b) {
            return b.from - b.to - (a.from - a.to);
          })[0];
        return (
          C.count(
            D.order.filter(function (o) {
              return o.kept;
            }).length,
            "chunk"
          ) +
          " kept" +
          (up ? ". " + c[up.i].label + " moved from place " + up.from + " to " + up.to : "") +
          "." +
          n
        );
      },
      context: function () {
        return (
          C.count(D.context.sources.length, "source") +
          ", " +
          C.num(D.context.used) +
          " of " +
          C.num(D.context.budget) +
          " tokens."
        );
      },
      llm: function () {
        return D.sample
          ? "The answer appears word by word."
          : D.model + " wrote " + C.count(SB.rag.words(D.answer), "word") + ".";
      },
      answer: function () {
        var k = new Set(D.answer.match(/\[\d+\]/g) || []).size;
        return D.notFound
          ? "The documents did not contain the answer, and the AI said so."
          : k
            ? C.count(k, "source") + " cited. The lines lead back to the chunks."
            : "This answer names no source.";
      }
    }[id]();
  }

  /* ================= The page ================= */
  main.innerHTML =
    '<header class="pl-head"><div><h1>From document to answer</h1><p>Watch what happens to your notes, and then to your question.</p></div><div class="pl-pick"><div class="tabs" role="group" aria-label="What to show"><button type="button" data-mode="demo">Demo</button><button type="button" data-mode="real">My document</button></div><select id="v-q" aria-label="Saved question" hidden></select></div></header><div id="v-note"></div>' +
    '<div class="pl-main" id="v-main"><div><div class="pl-view" id="v-view"><canvas id="v-canvas" role="img"></canvas><button type="button" class="btn btn-quiet" data-do="whole" aria-pressed="false"></button><button type="button" class="pl-start" data-do="play">' +
    SB.icon("play", 28) +
    'Play</button></div></div><aside class="pl-side" id="v-side" aria-label="About this stage" hidden></aside></div>' +
    '<div class="pl-cap"><strong id="v-name"></strong><p id="v-fact" aria-live="polite" dir="auto"></p></div><div class="pl-ctrl" role="group" aria-label="Playback"><div class="btn-row"><button type="button" class="icon-btn" data-do="restart" title="Restart" aria-label="Restart">' +
    SB.icon("rotate-ccw", 22) +
    '</button><button type="button" class="icon-btn" data-do="prev" title="Previous stage" aria-label="Previous stage">' +
    SB.icon("skip-back", 22) +
    '</button><button type="button" class="icon-btn is-play" data-do="play" id="v-play"></button><button type="button" class="icon-btn" data-do="next" title="Next stage" aria-label="Next stage">' +
    SB.icon("skip-forward", 22) +
    '</button></div><div class="pl-time"><input type="range" id="v-time" min="0" value="0" aria-label="Timeline"><div class="pl-marks" id="v-marks" aria-hidden="true"></div></div><output id="v-clock"></output><select class="input" id="v-speed" aria-label="Speed"><option value="0.5">Half speed</option><option value="1" selected>Normal speed</option><option value="1.5">1.5 times</option><option value="2">Double speed</option></select></div><nav class="pl-lanes" id="v-lanes" aria-label="Stages"></nav>';
  var canvas = $("v-canvas"),
    g = canvas.getContext("2d"),
    scene = null,
    data = null,
    mode = ui.pref("pipe-mode") === "real" ? "real" : "demo",
    t = 0,
    playing = false,
    begun = false,
    whole = false,
    side = false,
    speed = 1,
    cam = null,
    raf = 0,
    last = 0,
    now = -1,
    size = { w: 0, h: 0, r: 1 },
    colors = {},
    still = ui.reducedMotion(),
    wait = 0,
    hidden = false,
    turn = 0,
    question = null;

  function paint() {
    var s = getComputedStyle(document.documentElement),
      v = function (n) {
        return s.getPropertyValue(n).trim();
      };
    colors = {
      bg: v("--bg"),
      card: v("--card"),
      card2: v("--card-2"),
      card3: v("--card-3"),
      text: v("--text"),
      muted: v("--muted"),
      field: v("--field"),
      ink: v("--ink"),
      paper: v("--paper"),
      coral: v("--coral"),
      marigold: v("--marigold"),
      mint: v("--mint"),
      sky: v("--sky"),
      pink: v("--pink"),
      sky2: v("--sky-fg"),
      mint2: v("--mint-fg")
    };
  }
  function tall() {
    return size.w < 660;
  }
  function goal() {
    var all = !tall() && (whole || (!begun && t === 0)),
      f = all
        ? { x: scene.box.w / 2, y: scene.box.h / 2, w: scene.box.w + 50, h: scene.box.h + 40 }
        : scene.focus(t);
    return { x: f.x, y: f.y, k: Math.min(size.w / f.w, size.h / f.h) };
  }
  function draw() {
    scene.draw(g, t, cam, {
      width: size.w,
      height: size.h,
      ratio: size.r,
      colors: colors,
      poster: !begun && t === 0 && !tall()
    });
  }
  /* Runs only while something moves. */
  function frame(time) {
    raf = 0;
    if (!scene || !size.w) return;
    var dt = Math.min(0.05, (time - last) / 1000 || 0);
    last = time;
    if (playing && !still) {
      t = Math.min(scene.total, t + dt * speed);
      if (t >= scene.total) {
        playing = false;
        buttons();
      }
    }
    var to = goal(),
      move = false;
    if (!cam || still) cam = to;
    else {
      var e = 1 - Math.exp(-dt * 5.5 * Math.max(1, speed));
      cam = {
        x: cam.x + (to.x - cam.x) * e,
        y: cam.y + (to.y - cam.y) * e,
        k: cam.k * Math.pow(to.k / cam.k, e)
      };
      move = Math.abs(to.x - cam.x) + Math.abs(to.y - cam.y) > 0.3 || Math.abs(to.k / cam.k - 1) > 0.001;
      if (!move) cam = to;
    }
    draw();
    sync();
    if ((playing && !still) || move) go();
  }
  function go() {
    if (!raf && !document.hidden) {
      if (!playing || performance.now() - last > 200) last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function resize() {
    var r = canvas.getBoundingClientRect();
    if (!r.width) return;
    size = { w: r.width, h: r.height, r: Math.min(2, devicePixelRatio || 1) };
    canvas.width = Math.round(size.w * size.r);
    canvas.height = Math.round(size.h * size.r);
    if (!scene) return;
    scene.layout(tall() ? "tall" : "wide");
    cam = null;
    go();
  }

  function clock(v) {
    return Math.floor(v / 60) + ":" + String(Math.floor(v % 60)).padStart(2, "0");
  }
  /* Text, slider and buttons follow the time. */
  function sync() {
    var i = scene.at(t),
      s = scene.stages[i],
      r = $("v-time");
    if (document.activeElement !== r || playing) r.value = still ? i : t.toFixed(2);
    r.setAttribute("aria-valuetext", "Stage " + (i + 1) + " of " + count() + ", " + s.label);
    $("v-clock").textContent = still ? i + 1 + " of " + count() : clock(t) + " / " + clock(scene.total);
    if (i === now) return;
    now = i;
    $("v-name").textContent = i + 1 + ". " + s.label;
    $("v-fact").textContent = fact(s.id);
    canvas.setAttribute(
      "aria-label",
      "Diagram of the pipeline. Now at stage " + (i + 1) + ", " + s.label + ". " + fact(s.id)
    );
    $("v-lanes")
      .querySelectorAll("button")
      .forEach(function (b, k) {
        if (k === i) b.setAttribute("aria-current", "step");
        else b.removeAttribute("aria-current");
        b.classList.toggle("is-past", k < i && begun);
      });
    buttons();
    if (side) about();
  }
  function count() {
    return scene.stages.filter(function (s) {
      return s.on;
    }).length;
  }
  function buttons() {
    var end = scene && t >= scene.total - 0.01 && !playing,
      p = $("v-play");
    p.innerHTML = SB.icon(playing ? "pause" : end && !still ? "rotate-ccw" : "play", 24);
    p.setAttribute("aria-label", playing ? "Pause" : end && !still ? "Play again" : "Play");
    p.title = p.getAttribute("aria-label");
    main.querySelector(".pl-start").hidden = begun;
    var i = scene ? scene.at(t) : 0;
    main.querySelector('[data-do="next"]').disabled = !scene || i >= count() - 1;
    main.querySelector('[data-do="prev"]').disabled = !scene || i === 0;
    var w = main.querySelector('[data-do="whole"]');
    w.innerHTML = SB.icon(whole ? "scan" : "maximize", 18) + (whole ? "Follow the action" : "Whole diagram");
    w.setAttribute("aria-pressed", String(whole));
  }
  function lanes() {
    var b = function (s) {
      return (
        '<li><button type="button" data-stage="' +
        s.index +
        '"' +
        (s.on ? "" : " disabled") +
        ">" +
        (s.index + 1) +
        ". " +
        s.label +
        "</button></li>"
      );
    };
    $("v-lanes").innerHTML =
      '<ol aria-label="Preparing the document">' +
      scene.stages.slice(0, 6).map(b).join("") +
      '</ol><ol aria-label="Answering a question">' +
      scene.stages.slice(6).map(b).join("") +
      "</ol>";
    $("v-marks").innerHTML = still
      ? ""
      : scene.stages
          .filter(function (s) {
            return s.on && s.index;
          })
          .map(function (s) {
            return (
              '<i style="left:' +
              ((s.start / scene.total) * 100).toFixed(2) +
              '%"' +
              (s.index === 6 ? ' class="is-lane"' : "") +
              "></i>"
            );
          })
          .join("");
  }
  function range() {
    var r = $("v-time");
    r.max = still ? count() - 1 : scene.total.toFixed(2);
    r.step = still ? 1 : 0.01;
    r.value = still ? scene.at(t) : t;
  }

  function play(on) {
    if (!scene) return;
    if (on && t >= scene.total - 0.01) t = 0;
    if (on) begun = true;
    playing = on;
    last = performance.now();
    clearInterval(wait);
    if (on && still) {
      t = scene.still(scene.at(t));
      wait = setInterval(function () {
        if (document.hidden) return;
        var i = scene.at(t);
        if (i >= count() - 1) {
          play(false);
          return;
        }
        t = scene.still(i + 1);
        go();
      }, 6000 / speed);
    }
    now = -1;
    buttons();
    go();
  }
  /* Jumps to a stage. While paused, the clearest moment of the stage is shown. */
  function jump(i, open) {
    begun = true;
    t = playing && !still ? scene.stages[i].start : scene.still(i);
    if (open) side = true;
    now = -1;
    sync();
    if (side) about();
    go();
  }
  function about() {
    var i = scene.at(t),
      s = scene.stages[i],
      a = ABOUT[s.id],
      box = $("v-side");
    $("v-main").classList.toggle("has-side", side);
    box.hidden = !side;
    if (!side) return;
    box.classList.toggle("is-two", i > 5);
    box.innerHTML =
      '<div class="side-top"><h2>' +
      (i + 1) +
      ". " +
      s.label +
      '</h2><button type="button" class="icon-btn" data-do="shut" aria-label="Close explanation">' +
      SB.icon("x", 22) +
      "</button></div><p>" +
      a[0] +
      '</p><h3>Example</h3><p class="pl-eg">' +
      a[1] +
      "</p><h3>Why it matters</h3><p>" +
      a[2] +
      "</p><h3>" +
      (data.sample ? "In this sample" : "In your document") +
      '</h3><p dir="auto">' +
      esc(fact(s.id)) +
      "</p>" +
      (!data.sample && i > 5 && question
        ? '<p style="margin-top:14px"><a class="btn btn-quiet" href="' +
          SB.url("rag-dashboard") +
          "#trace=" +
          esc(question) +
          '">' +
          SB.icon("database-zap", 18) +
          "See the full data</a></p>"
        : "");
    box.scrollTop = 0;
  }
  function note() {
    var n = $("v-note");
    if (data && data.sample) {
      n.innerHTML =
        '<div class="pl-note">' +
        SB.icon("info", 20) +
        "<span>This is a sample. Its text, numbers and question were written for this page, and no AI is used.</span></div>";
      return;
    }
    n.innerHTML =
      data && !data.answered
        ? '<div class="pl-note">' +
          SB.icon("info", 20) +
          '<span>No saved question about this document yet, so only the first lane can play.</span><a class="btn" href="' +
          SB.url("rag-dashboard") +
          '">Ask a question</a></div>'
        : "";
  }

  /* ================= Loading ================= */
  function usable(x, id) {
    return (
      x.status === "done" &&
      x.documents.length === 1 &&
      x.documents[0].id === id &&
      x.stages.some(function (s) {
        return (
          s.id === "retrieve" &&
          s.output &&
          s.output.candidates &&
          s.output.candidates.length &&
          !s.output.candidates[0].gone
        );
      })
    );
  }
  async function load(keep) {
    var mine = ++turn,
      sel = $("v-q");
    main.querySelectorAll("[data-mode]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-mode") === mode));
    });
    play(false);
    if (!keep) question = null;
    try {
      var D;
      if (mode === "demo") {
        sel.hidden = true;
        D = sample();
      } else {
        var id = await SB.documents.getActiveId(),
          d = id && (await db.get("documents", id));
        if (mine !== turn) return;
        if (!d || d.status !== "ready") {
          scene = data = null;
          sel.hidden = true;
          $("v-view").hidden = true;
          side = false;
          $("v-side").hidden = true;
          note();
          var any = (await db.getAll("documents")).some(function (x) {
            return x.status === "ready";
          });
          if (mine !== turn) return;
          shell(true);
          ui.state($("v-note"), {
            kind: "empty",
            icon: "workflow",
            title: any ? "Choose a document" : "No document yet",
            text: any
              ? "Pick the active document in the bar at the top, or watch the demo."
              : "Upload your notes in the Library first, or watch the demo.",
            actions: (any ? [] : [{ label: "Open Library", href: SB.url("library") }]).concat({
              label: "Watch the demo",
              onClick: function () {
                pick("demo");
              }
            })
          });
          return;
        }
        var list = (await db.getAll("traces"))
            .filter(function (x) {
              return usable(x, id);
            })
            .sort(function (a, b) {
              return b.at - a.at;
            }),
          tr =
            list.filter(function (x) {
              return x.id === question;
            })[0] || list[0];
        question = tr ? tr.id : null;
        if (mine !== turn) return;
        sel.replaceChildren();
        list.forEach(function (x) {
          sel.add(new Option(x.question.length > 70 ? x.question.slice(0, 68) + "…" : x.question, x.id));
        });
        sel.hidden = !list.length;
        if (tr) sel.value = tr.id;
        D = await real(d, tr);
        if (mine !== turn) return;
      }
      shell(false);
      data = D;
      scene = SB.pipeScene(D);
      t = 0;
      begun = false;
      now = -1;
      cam = null;
      $("v-view").hidden = false;
      lanes();
      range();
      note();
      resize();
      if (still) {
        begun = true;
        t = scene.still(0);
      }
      buttons();
      sync();
      about();
      go();
    } catch (e) {
      console.error(e);
      if (mine === turn) {
        shell(true);
        ui.state($("v-note"), {
          kind: "error",
          title: "The diagram could not be prepared",
          text: e.message,
          actions: [
            {
              label: "Try again",
              onClick: function () {
                load(true);
              }
            },
            {
              label: "Watch the demo",
              onClick: function () {
                pick("demo");
              }
            }
          ]
        });
      }
    }
  }
  function shell(off) {
    ["v-main", "v-lanes"].forEach(function (i) {
      $(i).hidden = off;
    });
    $("v-main").style.display = off ? "none" : "";
    main.querySelector(".pl-cap").hidden = off;
    main.querySelector(".pl-ctrl").hidden = off;
    $("v-lanes").style.display = off ? "none" : "";
    main.querySelector(".pl-ctrl").style.display = off ? "none" : "";
  }
  function pick(m) {
    mode = m;
    ui.pref("pipe-mode", m);
    load();
  }

  /* ================= Events ================= */
  main.addEventListener("click", function (e) {
    var m = e.target.closest("[data-mode]"),
      s = e.target.closest("[data-stage]"),
      d = e.target.closest("[data-do]"),
      k = d && d.getAttribute("data-do");
    if (m) {
      pick(m.getAttribute("data-mode"));
      return;
    }
    if (!scene) return;
    if (s) {
      play(false);
      jump(+s.getAttribute("data-stage"), true);
    }
    if (!d) return;
    var i = scene.at(t);
    if (k === "play") play(!playing);
    if (k === "restart") {
      t = still ? scene.still(0) : 0;
      begun = true;
      now = -1;
      go();
      if (!playing) play(true);
    }
    if (k === "next") jump(Math.min(count() - 1, i + 1));
    if (k === "prev") jump(Math.max(0, i - 1));
    if (k === "whole") {
      whole = !whole;
      begun = true;
      buttons();
      go();
    }
    if (k === "shut") {
      side = false;
      about();
      main.querySelector("#v-lanes [aria-current]").focus();
    }
  });
  function point(e) {
    var r = canvas.getBoundingClientRect();
    return cam
      ? scene.hit(
          (e.clientX - r.left - size.w / 2) / cam.k + cam.x,
          (e.clientY - r.top - size.h / 2) / cam.k + cam.y
        )
      : -1;
  }
  canvas.addEventListener("click", function (e) {
    if (!scene) return;
    var i = point(e);
    if (i < 0) return;
    if (!scene.stages[i].on) {
      ui.toast("This stage needs a saved question.", "info");
      return;
    }
    play(false);
    jump(i, true);
  });
  canvas.addEventListener("pointermove", function (e) {
    if (scene) canvas.style.cursor = point(e) >= 0 ? "pointer" : "default";
  });
  var held = false,
    bar = $("v-time");
  bar.addEventListener("input", function () {
    if (!scene) return;
    begun = true;
    t = still ? scene.still(+bar.value) : Math.min(scene.total, +bar.value);
    now = -1;
    go();
  });
  bar.addEventListener("pointerdown", function () {
    held = playing;
    if (playing) play(false);
  });
  bar.addEventListener("pointerup", function () {
    if (held) {
      held = false;
      play(true);
    }
  });
  bar.addEventListener("keydown", function (e) {
    var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!d || still || !scene) return;
    e.preventDefault();
    begun = true;
    t = Math.max(0, Math.min(scene.total, t + d));
    bar.value = t;
    now = -1;
    go();
  });
  $("v-speed").addEventListener("change", function () {
    speed = +this.value;
    if (playing && still) play(true);
  });
  $("v-q").addEventListener("change", function () {
    question = this.value;
    load(true);
  });
  /* A hidden tab stops the film; it goes on from the same place when you come back. */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      hidden = playing;
      if (playing) {
        playing = false;
        buttons();
      }
      cancelAnimationFrame(raf);
      raf = 0;
    } else if (hidden) {
      hidden = false;
      play(true);
    } else go();
  });
  ui.onMotionChange(function (e) {
    still = e.matches;
    play(false);
    if (!scene) return;
    begun = begun || still;
    if (still) t = scene.still(scene.at(t));
    range();
    lanes();
    now = -1;
    go();
  });
  new ResizeObserver(resize).observe(canvas);
  new MutationObserver(function () {
    paint();
    go();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (document.fonts) {
    ['500 16px "Figtree Variable"', '750 16px "Bricolage Grotesque Variable"'].forEach(function (f) {
      document.fonts.load(f).then(
        function () {
          if (scene) {
            scene.fresh();
            go();
          }
        },
        function () {
          /* the fallback font is used */
        }
      );
    });
  }
  document.addEventListener("sb:active-document", function () {
    if (mode === "real") load();
  });
  SB.events.onDocument(async function (id) {
    if (mode === "real" && !(await SB.documents.getActiveId()) !== !data) load();
  });
  /* For tests and curious students: StudyBuddy.pipeline.state() */
  SB.pipeline = {
    state: function () {
      return {
        t: t,
        playing: playing,
        still: still,
        begun: begun,
        whole: whole,
        cam: cam,
        total: scene && scene.total,
        stage: scene && scene.at(t),
        frame: raf
      };
    },
    data: function () {
      return data;
    },
    scene: function () {
      return scene;
    }
  };
  paint();
  buttons();
  load();
})(window.StudyBuddy);
