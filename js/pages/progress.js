/* Progress page: mastery, trend, streak, gaps, and #session=ID for a revision session.
   Scores come from shared/mastery.js, sessions from shared/revise.js, adaptive quizzes from shared/adaptive.js. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    M = SB.mastery,
    A = SB.adaptive,
    R = SB.revise,
    K = SB.cards,
    Q = SB.quiz,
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
  function tag(t) {
    return ' dir="auto"' + (urdu(t) ? ' class="is-urdu"' : "");
  }
  function date(t) {
    return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  function pct(x) {
    return x === null ? "Not enough data yet" : x + "%";
  }
  main.innerHTML = '<div id="p-view"></div>';
  var view = $("p-view"),
    turn = 0,
    job = null,
    m = null,
    s = null,
    tips = null,
    next = null,
    data = null,
    count = 10,
    order = "weak",
    sources = [];

  /* ================= Overview ================= */
  async function home() {
    var mine = ++turn;
    s = null;
    document.title = "Progress | Study Buddy";
    if (!$("p-body"))
      view.innerHTML =
        '<header class="set-head fc-head"><div><h1>Progress</h1><p id="p-doc">What you know, and what to study next.</p></div></header><div id="p-body"><div class="sum-now"><div class="spinner"></div><strong role="status">Reading your answers</strong></div></div>';
    var id = await SB.documents.getActiveId(),
      doc = id && (await db.get("documents", id)),
      all = await Promise.all([db.getAll("attempts"), db.getAll("reviews")]);
    if (mine !== turn) return;
    if (!doc || doc.status !== "ready") {
      var any = (await db.getAll("documents")).some(function (x) {
        return x.status === "ready";
      });
      if (mine !== turn) return;
      m = null;
      $("p-doc").textContent = "What you know, and what to study next.";
      ui.state($("p-body"), {
        kind: "empty",
        icon: "file-text",
        title: any ? "Choose a document" : "No document yet",
        text: any
          ? "Pick the active document in the bar at the top. Progress is shown for one document at a time."
          : "Upload your notes first. Your progress is measured topic by topic.",
        actions: [{ label: "Open Library", href: SB.url("library") }]
      });
      return;
    }
    var got = await Promise.all([
      M.load(id),
      db.getAllBy("sessions", "documentId", id),
      K.dueToday(id),
      R.insights(id),
      ai.getKey("groq"),
      ai.getKey("gemini")
    ]);
    if (mine !== turn || !got[0]) return;
    m = got[0];
    tips = got[3];
    data = {
      sessions: got[1].sort(function (a, b) {
        return b.createdAt - a.createdAt;
      }),
      due: got[2].review,
      key: got[4] || got[5],
      streak: M.streak(
        all[0]
          .filter(function (a) {
            return a.submittedAt;
          })
          .map(function (a) {
            return a.submittedAt;
          })
          .concat(
            all[1].map(function (r) {
              return r.at;
            })
          )
      )
    };
    next = M.next(m, data);
    $("p-doc").innerHTML = "For <strong>" + esc(doc.name) + "</strong>, the active document.";
    if (
      m.evidence.some(function (x) {
        return urdu(x.topic);
      }) ||
      m.topics.some(function (t) {
        return urdu(t.name);
      })
    )
      ui.loadUrduFont();
    draw();
  }
  function draw() {
    sources = [];
    var st = data.streak,
      box = $("p-body");
    box.innerHTML =
      '<div class="pg-top"><section class="pg-next" aria-labelledby="p-next"><p class="pg-lead">Your best next step</p><h2 id="p-next"' +
      tag(next.title) +
      ">" +
      esc(next.title) +
      "</h2><p" +
      tag(next.why) +
      ">" +
      esc(next.why) +
      '</p><button type="button" class="btn btn-ink" data-act="next">Study this next' +
      SB.icon("arrow-right", 20) +
      '</button></section><section class="pg-streak" aria-labelledby="p-streak"><h2 id="p-streak"><strong>' +
      st.days +
      "</strong> " +
      (st.days === 1 ? "day" : "days") +
      " in a row</h2><p>" +
      (st.today
        ? "You studied today."
        : st.days
          ? "Answer something today to keep it."
          : "Answer a question or a flashcard to start a streak.") +
      (st.best > st.days ? " Your best is " + st.best + " days." : "") +
      '</p><ol class="pg-days" aria-label="The last 28 days">' +
      st.last
        .map(function (d) {
          var t = date(d.at) + ": " + (d.n ? "studied" : "nothing");
          return (
            '<li class="' +
            (d.n ? "is-on" : "") +
            '" title="' +
            t +
            '"><span class="sr">' +
            t +
            "</span></li>"
          );
        })
        .join("") +
      '</ol><p class="hint">The last 28 days, all documents</p></section></div><div id="p-status"></div>' +
      '<section class="pg-sec" aria-labelledby="p-mh"><div class="pg-secth"><h2 id="p-mh">Mastery by topic</h2>' +
      (m.overall === null
        ? ""
        : "<p>Average <strong>" +
          m.overall +
          "%</strong>, from " +
          m.judged.length +
          " of " +
          C.count(m.topics.length, "topic") +
          "</p>") +
      '</div><div class="tabs pg-order" role="group" aria-label="Order">' +
      [
        ["weak", "Weakest first"],
        ["doc", "Order of the document"]
      ]
        .map(function (o) {
          return (
            '<button type="button" data-order="' +
            o[0] +
            '" aria-pressed="' +
            (order === o[0]) +
            '">' +
            o[1] +
            "</button>"
          );
        })
        .join("") +
      '</div><div id="p-topics"></div></section>' +
      '<section class="pg-sec" aria-labelledby="p-gh"><h2 id="p-gh">Learning gaps</h2><div id="p-gaps"></div></section><section class="pg-sec" aria-labelledby="p-th"><h2 id="p-th">Score trend</h2><div id="p-trend"></div></section>' +
      '<section class="pg-sec pg-quiz" id="adaptive" aria-labelledby="p-ah"><div><h2 id="p-ah">Adaptive quiz</h2><p>It gets harder after a right answer and easier after a wrong one, and asks mostly about your weak topics.</p></div><div><fieldset class="sum-scope"><legend class="field-label">Number of questions</legend><div class="tabs">' +
      [5, 10, 15]
        .map(function (n) {
          return (
            '<label><input type="radio" name="p-count" value="' +
            n +
            '"' +
            (n === count ? " checked" : "") +
            "><span>" +
            n +
            "</span></label>"
          );
        })
        .join("") +
      '</div></fieldset><button type="button" class="btn" data-act="adaptive">Start adaptive quiz</button></div></section>' +
      (data.sessions.length
        ? '<section class="pg-sec" aria-labelledby="p-sh"><h2 id="p-sh">Revision sessions</h2><ul class="pg-sessions">' +
          data.sessions
            .slice(0, 30)
            .map(function (x) {
              return (
                "<li><div><h3" +
                tag(x.topic) +
                '><a href="#session=' +
                x.id +
                '">' +
                esc(x.topic) +
                "</a></h3><p>" +
                date(x.createdAt) +
                "</p></div><span>" +
                (x.status === "done"
                  ? pct(x.before.score) +
                    " before, " +
                    (x.after.score === null
                      ? "not enough data after"
                      : "<strong>" + x.after.score + "%</strong> after")
                  : "Not finished") +
                '</span><button type="button" class="icon-btn" data-act="drop" data-id="' +
                x.id +
                '" title="Delete" aria-label="Delete the session about ' +
                esc(x.topic) +
                '">' +
                SB.icon("trash-2", 20) +
                "</button></li>"
              );
            })
            .join("") +
          "</ul></section>"
        : "") +
      '<section class="pg-sec pg-how" aria-labelledby="p-hh"><h2 id="p-hh">How the mastery score works</h2>' +
      how() +
      "</section>";
    topics();
    gaps();
    trend();
    if (job) working();
  }
  function topics() {
    var l = m.topics.slice();
    if (order === "weak")
      l.sort(function (a, b) {
        return (
          (a.score === null ? 1000 - a.answers : a.score) - (b.score === null ? 1000 - b.answers : b.score) ||
          a.order - b.order
        );
      });
    var many = l.length > 14,
      b;
    $("p-topics").innerHTML =
      '<ul class="pg-topics">' +
      l
        .map(function (t, i) {
          b = M.band(t.score);
          return (
            '<li class="is-' +
            b +
            '"' +
            (many && i > 11 ? " hidden" : "") +
            "><h3" +
            tag(t.name) +
            ">" +
            esc(t.name) +
            '</h3><span class="pg-bar" aria-hidden="true">' +
            (t.score === null ? "" : '<i style="width:' + t.score + '%"></i>') +
            '</span><span class="pg-val">' +
            (t.score === null ? M.BANDS.none : "<strong>" + t.score + "%</strong> " + M.BANDS[b]) +
            '</span><span class="pg-n">' +
            (t.score === null
              ? t.old
                ? "No longer in the document"
                : t.answers
                  ? C.count(t.answers, "answer") + ", " + t.missing + " more needed"
                  : "No answers"
              : C.count(t.answers, "answer")) +
            "</span>" +
            (t.old || !t.list.length
              ? "<span></span>"
              : '<button type="button" class="btn btn-quiet" data-act="practise" data-topic="' +
                esc(t.name) +
                '">Practise<span class="sr"> ' +
                esc(t.name) +
                "</span></button>") +
            "</li>"
          );
        })
        .join("") +
      "</ul>" +
      (many
        ? '<button type="button" class="btn btn-quiet" data-act="more">Show all ' +
          l.length +
          " topics</button>"
        : "");
  }
  function src(x) {
    if (!x) return "";
    sources.push(x);
    return (
      '<button type="button" class="src-link" data-src="' +
      (sources.length - 1) +
      '"><span class="sr">Source: </span>' +
      esc(x.label) +
      "</button>"
    );
  }
  function mistake(w) {
    var t = R.tell(w);
    return (
      "<li><p" +
      tag(t.question) +
      "><strong>" +
      esc(t.question.replace(/_{3,}/g, "____")) +
      "</strong></p><p>" +
      (t.given === null
        ? esc(t.note)
        : 'Your answer: <span dir="auto" class="pg-wrong">' + esc(t.given) + "</span>") +
      (w.times > 1 && w.kind === "question" ? ", wrong " + w.times + " times" : "") +
      '</p><p>Right answer: <span dir="auto">' +
      esc(t.right) +
      "</span></p><p>" +
      date(w.at) +
      " " +
      src(t.source) +
      "</p></li>"
    );
  }
  function gaps() {
    var box = $("p-gaps");
    if (!m.gaps.length) {
      var few = m.topics.filter(function (t) {
        return !t.enough && !t.old;
      }).length;
      ui.state(box, {
        kind: m.judged.length ? "success" : "empty",
        icon: "trending-up",
        title: m.judged.length ? "No gaps found" : "Not enough data yet",
        text: m.judged.length
          ? "No judged topic is below " +
            M.WEAK +
            "%, and no mistake repeats." +
            (few ? " " + C.count(few, "topic") + " cannot be judged yet." : "")
          : "A topic is judged after " +
            M.ANSWERS +
            " different answers, at least " +
            M.QUESTIONS +
            " of them quiz or test questions."
      });
      return;
    }
    var ask = m.gaps.filter(function (t) {
      return R.telling(t).length && !R.current(tips.get(t.name), t);
    }).length;
    box.innerHTML =
      (ask
        ? '<div class="pg-ask"><p>AI can compare your wrong answers and look for the misunderstanding behind them.</p>' +
          (data.key
            ? '<button type="button" class="btn btn-quiet" data-act="explain">Find the likely misunderstanding</button>'
            : '<p>This needs a Groq or Gemini key. <a class="text-link" href="' +
              SB.url("settings") +
              '">Open Settings</a></p>') +
          "</div>"
        : "") +
      '<ul class="pg-gaps">' +
      m.gaps
        .map(function (t) {
          var weak = t.enough && t.score < M.WEAK,
            tip = tips.get(t.name),
            fresh = R.current(tip, t),
            rep = t.repeated.length,
            shown = t.wrong.slice().sort(function (a, b) {
              return b.times - a.times || b.at - a.at;
            }),
            why = [];
          if (weak) why.push("Weak topic: " + t.score + "% after " + C.count(t.answers, "answer") + ".");
          else if (!t.enough) why.push("There is not enough data yet for a mastery score.");
          t.repeated.forEach(function (r) {
            why.push(
              r.kind === "passage"
                ? "Repeated mistake: " +
                    r.list.length +
                    " different questions about the same passage went wrong."
                : r.kind === "card"
                  ? "Repeated mistake: you forgot the same flashcard " + r.list[0].times + " times."
                  : "Repeated mistake: you got the same question wrong " + r.list[0].times + " times."
            );
          });
          return (
            '<li><div class="pg-gaph"><h3' +
            tag(t.name) +
            ">" +
            esc(t.name) +
            "</h3><strong>" +
            pct(t.score) +
            '</strong></div><ul class="pg-why">' +
            why
              .slice(0, 4)
              .map(function (w) {
                return "<li>" + esc(w) + "</li>";
              })
              .join("") +
            "</ul>" +
            (tip && tip.text
              ? '<div class="pg-tip"><strong>Likely misunderstanding</strong><p' +
                tag(tip.text) +
                ">" +
                esc(tip.text) +
                '</p><p class="hint">AI wrote this from ' +
                C.count(tip.because.length, "wrong answer") +
                " of yours" +
                (fresh ? "" : ", before your latest answers") +
                ". It can be wrong.</p></div>"
              : tip && fresh && R.telling(t).length
                ? '<p class="hint">AI compared your wrong answers and found no single misunderstanding.</p>'
                : "") +
            (shown.length
              ? "<details><summary>" +
                (shown.length === 1 ? "The answer" : "The " + shown.length + " answers") +
                ' behind this</summary><ul class="pg-ev">' +
                shown.slice(0, 8).map(mistake).join("") +
                "</ul></details>"
              : '<p class="hint">You have since answered better on the questions you got wrong. The score follows as you practise.</p>') +
            '<button type="button" class="btn" data-act="revise" data-topic="' +
            esc(t.name) +
            '">Start revision session<span class="sr">: ' +
            esc(t.name) +
            "</span></button></li>"
          );
        })
        .join("") +
      "</ul>";
  }
  function how() {
    var t = m.judged.slice().sort(function (a, b) {
        return b.answers - a.answers;
      })[0],
      f = function (n) {
        return (Math.round(n * 10) / 10).toFixed(1);
      };
    return (
      '<p>The score is worked out by a fixed formula in your browser. AI has no part in it.</p><p class="pg-formula">Mastery = points for you ÷ (points for you + points against you)</p><ul><li><strong>Right answers give points for you:</strong> 1 for an easy question, 1.5 for a medium one, 2 for a hard one.</li><li><strong>Wrong answers give points against you,</strong> the other way round: 2 for an easy question, 1.5 for a medium one, 1 for a hard one. A partly right answer is shared between both sides.</li><li><strong>Recent answers count more.</strong> An answer loses half its weight after ' +
      M.HALF +
      " newer answers in the same topic.</li><li><strong>Flashcards count less,</strong> 0.4 of a question, because you grade yourself. Good and Easy are right, Hard is half right, Again is wrong.</li><li><strong>A question you have seen before counts half,</strong> because you may remember it.</li><li><strong>Every topic starts in the middle,</strong> with half a point on each side, so a few lucky answers do not give 100%.</li><li><strong>Too little data gives no score.</strong> A topic needs " +
      M.ANSWERS +
      " different answers, at least " +
      M.QUESTIONS +
      " of them quiz or test questions. Questions left open because the time ran out are ignored.</li></ul>" +
      (t
        ? '<p>Your own example, <strong dir="auto">' +
          esc(t.name) +
          "</strong>: " +
          f(t.plus) +
          " points for you and " +
          f(t.minus) +
          " against you. " +
          f(t.plus) +
          " ÷ " +
          f(t.plus + t.minus) +
          " = <strong>" +
          t.score +
          "%</strong>.</p>"
        : "") +
      "<p>Below " +
      M.WEAK +
      "% is weak, from " +
      M.STRONG +
      "% is strong. The score does not drop by itself when you do not study. The flashcard schedule takes care of forgetting.</p>"
    );
  }

  /* ================= Trend: one line, the result of each quiz and test ================= */
  function trend() {
    var box = $("p-trend"),
      l = m.attempts
        .filter(function (a) {
          return a.status === "done" && a.result && a.result.max;
        })
        .sort(function (a, b) {
          return a.submittedAt - b.submittedAt;
        })
        .slice(-20);
    if (l.length < 2) {
      ui.state(box, {
        kind: "empty",
        icon: "trending-up",
        title: l.length ? "One result so far" : "No results yet",
        text: "The trend starts with your second finished quiz or test."
      });
      return;
    }
    var kind = function (a) {
      return a.adaptive ? "Adaptive quiz" : a.sessionId ? "Revision" : a.kind === "test" ? "Test" : "Quiz";
    };
    box.innerHTML =
      '<div class="pg-chart"><div class="pg-plot"></div><div class="pg-hint" hidden></div></div><p class="hint">Each point is one finished quiz or test' +
      (m.attempts.length > 20 && l.length === 20 ? ", the latest 20" : "") +
      '. Adaptive quizzes stay difficult on purpose, so their results are often lower.</p><details class="pg-table"><summary>Show as a table</summary><div><table><thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Result</th></tr></thead><tbody>' +
      l
        .map(function (a) {
          return (
            "<tr><td>" +
            date(a.submittedAt) +
            "</td><td>" +
            kind(a) +
            '</td><td><a class="text-link" href="' +
            SB.url("tests") +
            "#result=" +
            a.id +
            '">' +
            a.result.percent +
            "%</a></td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div></details>";
    var plot = box.querySelector(".pg-plot"),
      tip = box.querySelector(".pg-hint"),
      wide = 0;
    function paint() {
      var w = plot.clientWidth;
      if (!w || w === wide) return;
      wide = w;
      var h = 250,
        L = 46,
        Rr = 26,
        T = 36,
        B = 34,
        x = function (i) {
          return L + ((w - L - Rr) * i) / (l.length - 1);
        },
        y = function (v) {
          return T + (h - T - B) * (1 - v / 100);
        },
        last = l[l.length - 1];
      plot.innerHTML =
        '<svg width="' +
        w +
        '" height="' +
        h +
        '" viewBox="0 0 ' +
        w +
        " " +
        h +
        '" role="group" aria-label="Results over time, from ' +
        l[0].result.percent +
        "% to " +
        last.result.percent +
        '%">' +
        [0, 50, 100]
          .map(function (v) {
            return (
              '<line class="pg-grid" x1="' +
              L +
              '" x2="' +
              (w - Rr) +
              '" y1="' +
              y(v) +
              '" y2="' +
              y(v) +
              '"/><text x="' +
              (L - 10) +
              '" y="' +
              (y(v) + 5) +
              '" text-anchor="end">' +
              v +
              "%</text>"
            );
          })
          .join("") +
        '<text x="' +
        L +
        '" y="' +
        (h - 8) +
        '">' +
        date(l[0].submittedAt) +
        '</text><text x="' +
        (w - Rr) +
        '" y="' +
        (h - 8) +
        '" text-anchor="end">' +
        date(last.submittedAt) +
        '</text><line class="pg-cross" y1="' +
        T +
        '" y2="' +
        (h - B) +
        '" visibility="hidden"/><polyline class="pg-line" points="' +
        l
          .map(function (a, i) {
            return x(i) + "," + y(a.result.percent);
          })
          .join(" ") +
        '"/>' +
        l
          .map(function (a, i) {
            return (
              '<a href="' +
              SB.url("tests") +
              "#result=" +
              a.id +
              '" data-i="' +
              i +
              '" aria-label="' +
              kind(a) +
              ", " +
              date(a.submittedAt) +
              ", " +
              a.result.percent +
              '%"><circle class="pg-dot" cx="' +
              x(i) +
              '" cy="' +
              y(a.result.percent) +
              '" r="5"/></a>'
            );
          })
          .join("") +
        '<text class="pg-last" x="' +
        Math.min(x(l.length - 1), w - 30) +
        '" y="' +
        (y(last.result.percent) - 13) +
        '" text-anchor="middle">' +
        last.result.percent +
        "%</text></svg>";
      var svg = plot.firstChild,
        cross = svg.querySelector(".pg-cross"),
        on = -1,
        show = function (i) {
          if (i === on) return;
          on = i;
          svg.querySelectorAll("[data-i]").forEach(function (d, k) {
            d.classList.toggle("is-on", k === i);
          });
          tip.hidden = i < 0;
          cross.setAttribute("visibility", i < 0 ? "hidden" : "visible");
          if (i < 0) return;
          cross.setAttribute("x1", x(i));
          cross.setAttribute("x2", x(i));
          tip.innerHTML =
            "<strong>" +
            l[i].result.percent +
            "%</strong><span>" +
            kind(l[i]) +
            ", " +
            date(l[i].submittedAt) +
            "</span>";
          tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, x(i) - tip.offsetWidth / 2)) + "px";
          tip.style.top =
            (y(l[i].result.percent) < 100
              ? y(l[i].result.percent) + 16
              : y(l[i].result.percent) - tip.offsetHeight - 14) + "px";
        },
        near = function (e) {
          var r = svg.getBoundingClientRect();
          return Math.max(
            0,
            Math.min(l.length - 1, Math.round(((e.clientX - r.left - L) / (w - L - Rr)) * (l.length - 1)))
          );
        };
      svg.addEventListener("pointermove", function (e) {
        show(near(e));
      });
      svg.addEventListener("pointerleave", function () {
        show(-1);
      });
      svg.addEventListener("click", function (e) {
        if (!e.target.closest("a")) location.href = SB.url("tests") + "#result=" + l[near(e)].id;
      });
      svg.addEventListener("focusin", function (e) {
        var d = e.target.closest("[data-i]");
        if (d) show(+d.getAttribute("data-i"));
      });
      svg.addEventListener("focusout", function () {
        show(-1);
      });
    }
    paint();
    new ResizeObserver(paint).observe(plot);
  }

  /* ================= AI work: one job at a time ================= */
  function working() {
    var b = $("p-status") || $("s-status");
    if (!b || !job) return;
    b.innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="p-now" role="status">' +
      esc(job.text) +
      '</strong></div><button type="button" class="btn btn-quiet" id="p-stop">Stop</button></div>';
    $("p-stop").addEventListener("click", function () {
      if (job) job.control.abort();
    });
    view
      .querySelectorAll(
        '[data-act="revise"],[data-act="practise"],[data-act="adaptive"],[data-act="explain"],[data-act="next"],[data-act="write"]'
      )
      .forEach(function (x) {
        x.disabled = true;
      });
  }
  async function work(text, act, then) {
    if (job) return;
    job = { control: new AbortController(), text: text };
    working();
    var b = $("p-status") || $("s-status");
    if (b) b.scrollIntoView({ block: "center", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    var error = null,
      r;
    try {
      r = await act({
        signal: job.control.signal,
        onStep: function (t, n) {
          if (!job) return;
          job.text = t + (text === "adaptive" && n ? ", " + n + " ready" : "");
          if ($("p-now")) $("p-now").textContent = job.text;
        }
      });
    } catch (e) {
      error = e;
      if (!e.code) console.error(e);
    }
    job = null;
    b = $("p-status") || $("s-status");
    if (!error) {
      if (b) b.replaceChildren();
      await then(r);
      return;
    }
    if (!b) {
      if (error.code !== "cancelled") ui.toast(error.message, "error");
      return;
    }
    view.querySelectorAll("[data-act]:disabled").forEach(function (x) {
      x.disabled = false;
    });
    var st = ai.errorState(error, function () {
      work(text, act, then).catch(fail);
    });
    if (error.code === "cancelled") {
      st.kind = "empty";
      st.icon = "pause";
      st.title = "Stopped";
      st.text = "Nothing was changed.";
    }
    ui.state(b, st);
  }
  function revise(topic) {
    var id = m.doc.id;
    return work(
      "Preparing your revision session",
      function (o) {
        return R.create(id, topic, o);
      },
      async function (x) {
        if (x.problem)
          ui.toast(
            "The lesson is ready, but the questions are not. You can write them in the last step.",
            "warn",
            8
          );
        if (location.hash && !/^#adaptive/.test(location.hash)) {
          ui.toast("Your revision session is ready on the Progress page.", "success");
          return;
        }
        location.hash = "#session=" + x.id;
      }
    );
  }
  function adaptive(topic) {
    var id = m.doc.id,
      n = count;
    return work(
      "Preparing your adaptive quiz",
      function (o) {
        return A.start(Object.assign({ documentId: id, count: n, topic: topic || null }, o));
      },
      async function (a) {
        location.href = SB.url("tests") + "#take=" + a.id;
      }
    );
  }

  /* ================= Revision session ================= */
  var STEPS = ["Explanation", "Worked example", "Flashcards", "New questions", "Result"],
    cards = [],
    at = 0,
    flipped = false,
    since = 0,
    busy = false;
  async function session(id, move) {
    var mine = ++turn,
      x = await db.get("sessions", id);
    if (mine !== turn) return;
    if (!x) {
      ui.state(view, {
        kind: "error",
        title: "This session no longer exists",
        text: "It may have been deleted, together with its document.",
        actions: [{ label: "Back to Progress", href: "#" }]
      });
      return;
    }
    var a = await R.settle(x),
      c = await Promise.all(
        x.cardIds.map(function (i) {
          return db.get("cards", i);
        })
      );
    if (mine !== turn) return;
    s = x;
    s.attempt = a;
    cards = c.filter(Boolean);
    at = cards.findIndex(function (k) {
      return !s.rated[k.id];
    });
    if (at < 0) at = cards.length;
    flipped = false;
    if (s.language === "ur") ui.loadUrduFont();
    document.title = "Revision: " + s.topic + " | Study Buddy";
    lesson(move);
    if (!move) scrollTo(0, 0);
  }
  function lesson(focus) {
    sources = [];
    var i = s.step,
      done = s.status === "done";
    view.innerHTML =
      '<a class="text-link back" href="#">' +
      SB.icon("arrow-left", 18) +
      'Progress</a><header class="rv-head"><div><h1' +
      tag(s.topic) +
      ">" +
      esc(s.topic) +
      "</h1><p>Revision session, " +
      date(s.createdAt) +
      '</p></div><p class="rv-before"><span>Mastery before</span><strong>' +
      pct(s.before.score) +
      '</strong></p></header><nav aria-label="Steps of this session"><ol class="rv-steps">' +
      STEPS.map(function (t, k) {
        var off = k === 4 && !done;
        return (
          '<li><button type="button" data-step="' +
          k +
          '"' +
          (k === i ? ' aria-current="step"' : "") +
          (off ? " disabled" : "") +
          "><b>" +
          (k + 1) +
          "</b><span>" +
          t +
          "</span></button></li>"
        );
      }).join("") +
      '</ol></nav><section class="rv-body" aria-labelledby="s-h">' +
      [explain, example, flash, questions, outcome][i]() +
      '</section><div id="s-status"></div>';
    if (focus && $("s-h")) {
      $("s-h").focus({ preventScroll: true });
      if (view.querySelector(".rv-steps").getBoundingClientRect().top < 0) scrollTo(0, 0);
    }
    if (job) working();
  }
  function h(t) {
    return '<h2 id="s-h" tabindex="-1">' + t + "</h2>";
  }
  function forth(t) {
    return (
      '<div class="btn-row rv-go"><button type="button" class="btn" data-step="' +
      (s.step + 1) +
      '">' +
      t +
      SB.icon("arrow-right", 18) +
      "</button></div>"
    );
  }
  function explain() {
    return (
      h("Explanation") +
      (s.insight
        ? '<div class="pg-tip"><strong>Likely misunderstanding</strong><p' +
          tag(s.insight.text) +
          ">" +
          esc(s.insight.text) +
          '</p><details><summary>Your answers behind this</summary><ul class="pg-ev">' +
          s.insight.because
            .map(function (b) {
              return (
                "<li><p" +
                tag(b.question) +
                "><strong>" +
                esc(b.question) +
                '</strong></p><p>Your answer: <span dir="auto" class="pg-wrong">' +
                esc(b.given) +
                '</span></p><p>Right answer: <span dir="auto">' +
                esc(b.right) +
                "</span></p></li>"
              );
            })
            .join("") +
          '</ul></details><p class="hint">AI wrote this from your wrong answers. It can be wrong.</p></div>'
        : "") +
      '<div class="rv-text">' +
      s.explanation
        .map(function (p) {
          return "<p" + tag(p.text) + ">" + esc(p.text) + " " + src(p.source) + "</p>";
        })
        .join("") +
      "</div>" +
      forth("See an example")
    );
  }
  function example() {
    var e = s.example;
    return (
      h("Worked example") +
      (e
        ? '<div class="rv-text"><p class="rv-problem' +
          (urdu(e.problem) ? " is-urdu" : "") +
          '" dir="auto">' +
          esc(e.problem) +
          '</p><ol class="rv-work">' +
          e.steps
            .map(function (x) {
              return "<li" + tag(x) + ">" + esc(x) + "</li>";
            })
            .join("") +
          '</ol><p class="rv-answer" dir="auto"><strong>Answer:</strong> ' +
          esc(e.answer) +
          '</p><p class="hint">AI wrote this example from ' +
          src(e.source) +
          "</p></div>"
        : "<p>No example could be tied to a passage of your document, so none is shown.</p>") +
      forth("Practise with flashcards")
    );
  }
  function flash() {
    var c = cards[at];
    if (!cards.length)
      return (
        h("Flashcards") +
        "<p>" +
        (s.cardIds.length
          ? "The flashcards of this session were deleted."
          : "You already have flashcards for these facts, so no new ones were made.") +
        "</p>" +
        forth("Go to the questions")
      );
    if (!c)
      return (
        h("Flashcards") +
        "<p>You went through " +
        C.count(cards.length, "flashcard") +
        '. They are in your deck "Revision cards" and will come back when they are due.</p>' +
        forth("Go to the questions")
      );
    if (!since) since = Date.now();
    return (
      h("Flashcards") +
      '<p class="hint">Card ' +
      (at + 1) +
      " of " +
      cards.length +
      '. Say the answer to yourself, then check.</p><div class="rv-card"><p' +
      tag(c.front) +
      ">" +
      esc(c.front) +
      "</p>" +
      (flipped
        ? '<div class="rv-back"><p' + tag(c.back) + ">" + esc(c.back) + "</p>" + src(c.source) + "</div>"
        : "") +
      '</div><div class="btn-row rv-go">' +
      (flipped
        ? '<span class="rv-ask">How well did you know it?</span>' +
          K.RATINGS.map(function (r) {
            return (
              '<button type="button" class="btn btn-quiet" data-rate="' + r.id + '">' + r.name + "</button>"
            );
          }).join("")
        : '<button type="button" class="btn" data-act="flip">Show answer</button><button type="button" class="btn btn-quiet" data-step="3">Skip the cards</button>') +
      "</div>"
    );
  }
  function questions() {
    var a = s.attempt;
    if (!s.testId)
      return (
        h("New questions") +
        '<p>The questions for this session have not been written yet.</p><div class="btn-row rv-go"><button type="button" class="btn" data-act="write">Write 5 new questions</button></div>'
      );
    if (s.status === "done")
      return h("New questions") + "<p>You answered these questions.</p>" + forth("See your result");
    return (
      h("New questions") +
      '<p>These questions are about the same topic, but you have not seen them before. You get feedback after each one, and your mastery is updated at the end.</p><div class="btn-row rv-go"><button type="button" class="btn" data-act="take">' +
      (a ? "Continue the questions" : "Start the questions") +
      "</button></div>"
    );
  }
  function outcome() {
    var b = s.before,
      f = s.after,
      d = b.score !== null && f.score !== null ? f.score - b.score : null,
      r = s.attempt && s.attempt.result,
      col = function (t, x, cls) {
        return (
          '<div class="' +
          cls +
          '"><span>' +
          t +
          "</span><strong" +
          (x.score === null ? ' class="is-none"' : "") +
          ">" +
          pct(x.score) +
          '</strong><span class="rv-bar" aria-hidden="true"><i style="width:' +
          (x.score || 0) +
          '%"></i></span></div>'
        );
      };
    return (
      h(
        d === null
          ? f.score === null
            ? "This topic still needs more answers"
            : "This topic now has a score"
          : d > 0
            ? "Your mastery went up by " + C.count(d, "point")
            : d < 0
              ? "Your mastery went down by " + C.count(-d, "point")
              : "Your mastery stayed the same"
      ) +
      '<div class="rv-two">' +
      col("Before", b, "") +
      col("After", f, "is-after") +
      "</div><p>" +
      (r ? "You got " + r.points + " of " + C.count(r.max, "mark") + " in the new questions. " : "") +
      (f.score === null
        ? C.count(f.missing, "more answer") +
          (f.missing === 1 ? " is" : " are") +
          " needed before this topic can be judged."
        : f.score < M.WEAK
          ? "The topic is still weak. Read the explanation again, or do another session with new questions."
          : f.score < M.STRONG
            ? "You are getting there. A few more right answers make it strong."
            : "This topic is strong now.") +
      (d !== null && d < 0
        ? " The new questions showed that the topic is less secure than the score said."
        : "") +
      '</p><div class="btn-row rv-go">' +
      (s.attempt
        ? '<a class="btn btn-quiet" href="' +
          SB.url("tests") +
          "#result=" +
          s.attemptId +
          '">See your answers</a>'
        : "") +
      '<a class="btn" href="#">Back to Progress</a></div>'
    );
  }
  async function step(n) {
    if (n === s.step) return;
    s.step = n;
    since = 0;
    flipped = false;
    await store();
    lesson(true);
  }
  function store() {
    var x = Object.assign({}, s);
    delete x.attempt;
    return R.save(x);
  }
  async function rate(n) {
    if (busy) return;
    busy = true;
    try {
      var c = cards[at];
      await K.answer(c, n, Date.now() - since);
      s.rated[c.id] = n;
      await store();
      at++;
      while (cards[at] && s.rated[cards[at].id]) at++;
      flipped = false;
      since = 0;
      lesson();
      var b = view.querySelector(".rv-go .btn");
      if (b) b.focus({ preventScroll: true });
    } finally {
      busy = false;
    }
  }
  async function take() {
    if (!s.attempt) {
      var t = await db.get("tests", s.testId);
      if (!t) {
        s.testId = null;
        await store();
        lesson();
        return;
      }
      var a = await Q.start(t, { sessionId: s.id });
      s.attemptId = a.id;
      await store();
    }
    location.href = SB.url("tests") + "#take=" + s.attemptId;
  }

  /* ================= Around it ================= */
  function route() {
    var x = /^#session=([\w-]+)$/.exec(location.hash);
    if (x) session(x[1]).catch(oops);
    else
      home()
        .then(function () {
          if (location.hash === "#adaptive" && $("adaptive")) $("adaptive").scrollIntoView();
        })
        .catch(oops);
  }
  function oops(e) {
    console.error(e);
    ui.state(view, {
      kind: "error",
      title: "Your progress could not be read",
      text: e.message,
      actions: [
        {
          label: "Try again",
          onClick: function () {
            view.replaceChildren();
            route();
          }
        }
      ]
    });
  }
  view.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"),
      o = e.target.closest("[data-order]"),
      x = e.target.closest("[data-src]"),
      st = e.target.closest("[data-step]"),
      r = e.target.closest("[data-rate]"),
      k = b && b.getAttribute("data-act"),
      t = b && b.getAttribute("data-topic");
    if (x) {
      var p = sources[+x.getAttribute("data-src")];
      S.open(s ? s.documentId : m.doc.id, { n: p.n, label: p.label, text: p.text, mode: "cite" }).catch(fail);
    }
    if (o) {
      order = o.getAttribute("data-order");
      view.querySelectorAll("[data-order]").forEach(function (y) {
        y.setAttribute("aria-pressed", String(y === o));
      });
      topics();
      if (job) working();
    }
    if (st && s) step(+st.getAttribute("data-step")).catch(fail);
    if (r) rate(+r.getAttribute("data-rate")).catch(fail);
    if (k === "next") {
      if (next.kind === "session") location.hash = "#session=" + next.session.id;
      else if (next.kind === "cards") location.href = SB.url("flashcards") + "#study=due";
      else (next.kind === "revise" ? revise(next.topic) : adaptive(next.topic)).catch(fail);
    }
    if (k === "revise") revise(t).catch(fail);
    if (k === "practise") adaptive(t).catch(fail);
    if (k === "adaptive") adaptive(null).catch(fail);
    if (k === "more") {
      view.querySelectorAll(".pg-topics [hidden]").forEach(function (y) {
        y.hidden = false;
      });
      b.remove();
    }
    if (k === "explain")
      work(
        "Comparing your wrong answers",
        function (y) {
          return R.explain(m, y);
        },
        async function () {
          if (!s) await home();
          if ($("p-gh")) $("p-gh").scrollIntoView();
        }
      ).catch(fail);
    if (k === "flip") {
      flipped = true;
      lesson();
      var f = view.querySelector("[data-rate]");
      if (f) f.focus({ preventScroll: true });
    }
    if (k === "take") take().catch(fail);
    if (k === "write") {
      var me = s;
      work(
        "Writing 5 new questions",
        function (y) {
          return R.questions(me, y);
        },
        async function () {
          if (s === me) lesson(true);
        }
      ).catch(fail);
    }
    if (k === "drop")
      ui.ask({
        title: "Delete this session?",
        text: [
          "The explanation and example are deleted. Your answers and flashcards stay, so your mastery does not change."
        ],
        buttons: [{ label: "Delete", value: 1, danger: true }]
      })
        .then(async function (y) {
          if (!y) return;
          await db.remove("sessions", b.getAttribute("data-id"));
          await home();
        })
        .catch(fail);
  });
  view.addEventListener("change", function (e) {
    if (e.target.name === "p-count") count = +e.target.value;
  });
  addEventListener("hashchange", route);
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  document.addEventListener("sb:active-document", function () {
    if (!s) home().catch(oops);
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && !job) {
      if (!s) home().catch(oops);
      else if (s.attempt || s.step === 3) session(s.id, true).catch(oops);
    }
  });
  SB.events.onDocument(function (id) {
    if (s && s.documentId === id)
      db.get("documents", id)
        .then(function (d) {
          if (!d && s) session(s.id);
        })
        .catch(fail);
    else if (!s && m && m.doc.id === id && !job)
      db.get("documents", id)
        .then(function (d) {
          if (!d) home();
        })
        .catch(fail);
  });
  route();
})(window.StudyBuddy);
