/* Tests page. Views by address: the list, #take=ATTEMPT, #result=ATTEMPT, #paper=TEST. The work is in shared/quiz.js. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    Q = SB.quiz,
    M = SB.mastery,
    A = SB.adaptive,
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
  function u(t) {
    return urdu(t) ? " is-urdu" : "";
  }
  function date(t) {
    return new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  }
  function clock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000)),
      h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60);
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0");
  }
  function spent(ms) {
    return C.time(Math.max(1, Math.round(ms / 1000)) * 1000);
  }
  function size(x) {
    return x.adaptive && x.status === "running" ? x.adaptive.count : x.questions.length;
  }
  function home_(x) {
    return x.sessionId ? SB.url("progress") + "#session=" + x.sessionId : "#";
  }
  function marks(n) {
    return C.count(n, "mark");
  }
  main.innerHTML = '<div id="t-view"></div>';
  var view = $("t-view"),
    turn = 0,
    job = null,
    making = null,
    filling = null,
    a = null,
    release = null,
    form = {
      kind: "quiz",
      source: "all",
      topics: [],
      count: 10,
      level: "mixed",
      types: ["mcq", "tf", "blank"],
      minutes: 0
    },
    filter = "all";
  var tick = '<span class="tick" aria-hidden="true">' + SB.icon("check", 16) + "</span>";

  /* ================= List and setup ================= */
  function radios(name, legend, options, value) {
    return (
      '<fieldset class="sum-scope fc-pick"><legend class="field-label">' +
      legend +
      '</legend><div class="tabs">' +
      options
        .map(function (o) {
          return (
            '<label><input type="radio" name="' +
            name +
            '" value="' +
            o[0] +
            '"' +
            (String(o[0]) === String(value) ? " checked" : "") +
            "><span>" +
            o[1] +
            "</span></label>"
          );
        })
        .join("") +
      "</div></fieldset>"
    );
  }
  async function home() {
    var mine = ++turn;
    document.title = "Tests | Study Buddy";
    view.innerHTML =
      '<header class="set-head fc-head"><div><h1>Tests</h1><p>Practise with feedback, or see where you stand. <a class="text-link" href="' +
      SB.url("progress") +
      '#adaptive">Or let an adaptive quiz choose for you</a></p></div></header><div id="t-open"></div><section class="fc-make" aria-labelledby="t-new"><h2 id="t-new">Make a quiz or test</h2><div id="t-body"></div></section><section class="qz-list" id="t-list"></section>';
    await Promise.all([lists(mine), setup(mine)]);
  }
  async function lists(mine) {
    var r = await Promise.all([db.getAll("tests"), db.getAll("attempts"), db.getAll("documents")]);
    if (mine !== turn || !$("t-list")) return;
    var names = new Map(
        r[2].map(function (d) {
          return [d.id, d.name];
        })
      ),
      run = r[1]
        .filter(function (x) {
          return x.status === "running";
        })
        .sort(function (x, y) {
          return y.startedAt - x.startedAt;
        }),
      tests = r[0]
        .filter(function (t) {
          return t.spec.purpose !== "revision" && t.spec.purpose !== "checkpoint";
        })
        .sort(function (x, y) {
          return y.createdAt - x.createdAt;
        }),
      old = r[1]
        .filter(function (x) {
          return x.status !== "running";
        })
        .sort(function (x, y) {
          return y.submittedAt - x.submittedAt;
        });
    $("t-open").innerHTML = run
      .map(function (x) {
        var n = x.questions.filter(function (q) {
          return Q.given(x, q) !== null;
        }).length;
        return (
          '<div class="qz-open"><div><strong dir="auto">' +
          esc(x.name) +
          "</strong><p>" +
          (x.kind === "test" ? "Test" : "Quiz") +
          " in progress, " +
          n +
          " of " +
          size(x) +
          " answered" +
          (x.adaptive ? ", adaptive" : "") +
          (x.limit ? ", " + clock(x.left) + " left" : "") +
          '</p></div><a class="btn btn-ink" href="' +
          (x.sessionId ? home_(x) : "#take=" + x.id) +
          '">Continue<span class="sr">: ' +
          esc(x.name) +
          '</span></a><button type="button" class="btn btn-quiet" data-act="quit" data-id="' +
          x.id +
          '">Delete<span class="sr">: ' +
          esc(x.name) +
          "</span></button></div>"
        );
      })
      .join("");
    $("t-list").innerHTML =
      (tests.length
        ? '<h2>Saved quizzes and tests</h2><ul class="docs">' +
          tests
            .map(function (t) {
              var best = old.filter(function (x) {
                return x.testId === t.id && x.status === "done";
              })[0];
              return (
                '<li class="qz-row"><div><h3 dir="auto">' +
                esc(t.name) +
                "</h3><p>" +
                (t.kind === "test" ? "Test" : "Quiz") +
                ", " +
                C.count(t.questions.length, "question") +
                ", " +
                Q.LEVELS[t.spec.level][0].toLowerCase() +
                (t.spec.minutes && t.kind === "test" ? ", " + t.spec.minutes + " minutes" : "") +
                ", " +
                date(t.createdAt) +
                '</p></div><span class="qz-last">' +
                (best ? "Last result " + best.result.percent + "%" : "Not taken yet") +
                '</span><div class="btn-row"><button type="button" class="btn" data-act="start" data-id="' +
                t.id +
                '">' +
                (best ? "Take again" : "Start") +
                '<span class="sr">: ' +
                esc(t.name) +
                '</span></button><a class="btn btn-quiet" href="#paper=' +
                t.id +
                '">Print<span class="sr">: ' +
                esc(t.name) +
                '</span></a><button type="button" class="icon-btn" data-act="drop" data-id="' +
                t.id +
                '" title="Delete" aria-label="Delete ' +
                esc(t.name) +
                '">' +
                SB.icon("trash-2", 20) +
                "</button></div></li>"
              );
            })
            .join("") +
          "</ul>"
        : "") +
      (old.length
        ? '<h2>Results</h2><ul class="docs">' +
          old
            .slice(0, 40)
            .map(function (x) {
              return (
                '<li class="qz-row"><div><h3 dir="auto"><a href="#result=' +
                x.id +
                '">' +
                esc(x.name) +
                "</a></h3><p>" +
                (x.kind === "test" ? "Test" : "Quiz") +
                ", " +
                date(x.submittedAt) +
                ", " +
                spent(x.used) +
                (names.has(x.documentId) ? "" : ", document deleted") +
                '</p></div><strong class="qz-score">' +
                (x.result.max ? x.result.percent + "%" : "") +
                "</strong><span>" +
                (x.status === "grading"
                  ? C.count(x.result.waiting, "answer") + " not graded yet"
                  : x.result.points + " of " + marks(x.result.max)) +
                "</span></li>"
              );
            })
            .join("") +
          "</ul>"
        : "");
  }
  async function setup(mine) {
    var id = await SB.documents.getActiveId(),
      d = id && (await db.get("documents", id));
    if (mine !== turn || !$("t-body")) return;
    var body = $("t-body");
    if (!d || d.status !== "ready") {
      var any = (await db.getAll("documents")).some(function (x) {
        return x.status === "ready";
      });
      if (mine !== turn) return;
      ui.state(body, {
        kind: "empty",
        icon: "file-text",
        title: any ? "Choose a document" : "No document yet",
        text: any
          ? "Pick the active document in the bar at the top."
          : "Upload your notes first. Questions are made only from what they say.",
        actions: [{ label: "Open Library", href: SB.url("library") }]
      });
      return;
    }
    var got = await Promise.all([
      db.getAllBy("pages", "documentId", id),
      ai.getKey("groq"),
      ai.getKey("gemini")
    ]);
    if (mine !== turn || !$("t-body")) return;
    var heads = Array.from(
      new Set(
        SB.rag
          .outline(
            got[0].sort(function (x, y) {
              return x.n - y.n;
            })
          )
          .map(function (h) {
            return h.text;
          })
      )
    ).slice(0, 300);
    if (form.documentId !== id) {
      if (!form.keep) form.topics = [];
      form.documentId = id;
    }
    form.keep = false;
    body.innerHTML =
      '<form id="t-form" class="sum-form" novalidate><p class="hint">From <strong>' +
      esc(d.name) +
      '</strong>, the active document.</p><fieldset class="lang-grid qz-kinds"><legend class="field-label">What do you want?</legend>' +
      [
        [
          "quiz",
          "message-circle-question",
          "Quiz",
          "Short practice. You see the answer after each question."
        ],
        ["test", "clipboard-check", "Test", "Like an exam, with a timer. Results come at the end."]
      ]
        .map(function (k) {
          return (
            '<label class="choice"><input type="radio" name="kind" value="' +
            k[0] +
            '"' +
            (form.kind === k[0] ? " checked" : "") +
            '><span class="choice-body sum-type">' +
            SB.icon(k[1], 26) +
            "<span><strong>" +
            k[2] +
            "</strong><small>" +
            k[3] +
            "</small></span></span>" +
            tick +
            "</label>"
          );
        })
        .join("") +
      "</fieldset>" +
      radios(
        "source",
        "Questions about",
        [
          ["all", "Whole document"],
          ["topics", "Chosen topics"]
        ],
        form.source
      ) +
      '<div id="t-topicbox" class="fc-topic"><label class="field-label" for="t-topic">Add a topic</label><div class="qz-add"><input class="input" id="t-topic" list="t-heads" maxlength="120" autocomplete="off" placeholder="Type a topic' +
      (heads.length ? " or pick a heading" : "") +
      '" aria-describedby="t-problem"><button type="button" class="btn btn-quiet" data-act="add-topic">Add</button></div><datalist id="t-heads">' +
      heads
        .map(function (h) {
          return '<option value="' + esc(h) + '"></option>';
        })
        .join("") +
      '</datalist><ul class="qz-topics" id="t-topics" aria-label="Chosen topics"></ul></div>' +
      '<div class="fc-row">' +
      radios(
        "count",
        "Number of questions",
        [
          [5, "5"],
          [10, "10"],
          [15, "15"],
          [20, "20"],
          [30, "30"]
        ],
        form.count
      ) +
      radios(
        "level",
        "Difficulty",
        Object.keys(Q.LEVELS).map(function (l) {
          return [l, Q.LEVELS[l][0]];
        }),
        form.level
      ) +
      '</div><div id="t-timebox"><label class="field-label" for="t-minutes">Time limit</label><select class="input" id="t-minutes"></select></div>' +
      '<fieldset class="lang-grid qz-kinds"><legend class="field-label">Types of question</legend>' +
      [
        ["mcq", "list-checks", "One of four options"],
        ["tf", "check-check", "Is the statement right?"],
        ["blank", "text-cursor-input", "The missing word in a sentence"],
        ["short", "pencil", "Your own words, graded by AI"]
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
            Q.TYPES[t[0]] +
            "</strong><small>" +
            t[2] +
            "</small></span></span>" +
            tick +
            "</label>"
          );
        })
        .join("") +
      '</fieldset><p class="sum-problem" id="t-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">' +
      SB.icon("clipboard-check", 20) +
      '<span id="t-go"></span></button><p class="hint" id="t-plan"></p></div></form><div id="t-status"></div>';
    var hasKey = got[1] || got[2],
      f = $("t-form");
    times();
    topics();
    after();
    if (making) working();
    f.addEventListener("change", function (e) {
      var had = form.kind,
        n = form.count;
      read();
      if (had !== form.kind || (n !== form.count && form.kind === "test")) times(true);
      if (e.target.id !== "t-topic") $("t-problem").textContent = "";
      after();
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (making) return;
      read();
      if (form.source === "topics" && $("t-topic").value.trim()) addTopic();
      make().catch(function (x) {
        making = null;
        f.inert = false;
        fail(x);
      });
    });
    $("t-topic").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        addTopic();
      }
    });
    function after() {
      $("t-topicbox").hidden = form.source !== "topics";
      $("t-timebox").hidden = form.kind !== "test";
      $("t-go").textContent = form.kind === "test" ? "Make the test" : "Make the quiz";
      var p = $("t-plan"),
        n = Math.ceil(form.count / 7) * 2;
      if (!hasKey)
        p.innerHTML =
          'This needs a Groq or Gemini key. <a class="text-link" href="' +
          SB.url("settings") +
          '">Open Settings</a>';
      else
        p.textContent =
          "About " +
          n +
          " to " +
          (n + 4) +
          " AI requests: one to write and one to check each group of questions." +
          (form.types.indexOf("short") >= 0 ? " Short answers need more for grading." : "");
    }
  }
  /* A test gets a sensible limit: a minute and a half for each question. */
  function times(reset) {
    var s = $("t-minutes"),
      list = [0, 5, 10, 15, 20, 30, 45, 60, 90],
      fit =
        list.filter(function (m) {
          return m >= form.count * 1.5;
        })[0] || 90;
    if (reset || (form.kind === "test" && !form.touched)) form.minutes = fit;
    s.replaceChildren();
    list.forEach(function (m) {
      s.add(new Option(m ? m + " minutes" : "No limit", m));
    });
    s.value = form.minutes;
  }
  function read() {
    var f = $("t-form"),
      v = function (n) {
        return f.querySelector("[name=" + n + "]:checked").value;
      };
    form.kind = v("kind");
    form.source = v("source");
    form.count = +v("count");
    form.level = v("level");
    form.types = Array.from(f.querySelectorAll("[name=types]:checked"), function (i) {
      return i.value;
    });
    if (form.minutes !== +$("t-minutes").value) form.touched = true;
    form.minutes = +$("t-minutes").value;
  }
  function addTopic() {
    var i = $("t-topic"),
      t = i.value.replace(/\s+/g, " ").trim();
    if (!t) return;
    if (form.topics.length > 7) {
      $("t-problem").textContent = "Eight topics at most.";
      return;
    }
    if (
      !form.topics.some(function (x) {
        return x.toLowerCase() === t.toLowerCase();
      })
    )
      form.topics.push(t);
    i.value = "";
    $("t-problem").textContent = "";
    topics();
    i.focus();
  }
  function topics() {
    $("t-topics").innerHTML = form.topics
      .map(function (t, i) {
        return (
          '<li><span dir="auto">' +
          esc(t) +
          '</span><button type="button" class="icon-btn" data-act="cut-topic" data-id="' +
          i +
          '" aria-label="Remove topic ' +
          esc(t) +
          '">' +
          SB.icon("x", 18) +
          "</button></li>"
        );
      })
      .join("");
  }

  function working() {
    $("t-form").inert = true;
    $("t-status").innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="t-now" role="status">' +
      esc(making.text) +
      '</strong><progress max="' +
      making.count +
      '" value="' +
      making.done +
      '" aria-label="Questions ready"></progress></div><button type="button" class="btn btn-quiet" id="t-stop">Stop</button></div>';
    $("t-stop").addEventListener("click", function () {
      if (making) making.control.abort();
    });
  }
  async function make() {
    var spec = {
        documentId: form.documentId,
        kind: form.kind,
        source: form.source,
        topics: form.source === "topics" ? form.topics.slice() : [],
        count: form.count,
        level: form.level,
        types: form.types.slice(),
        minutes: form.kind === "test" ? form.minutes : 0
      },
      control = new AbortController();
    $("t-problem").textContent = "";
    if (!spec.types.length) {
      $("t-problem").textContent = "Choose at least one type of question.";
      return;
    }
    if (spec.source === "topics" && !spec.topics.length) {
      $("t-problem").textContent = "Add at least one topic.";
      $("t-topic").focus();
      return;
    }
    making = { control: control, count: spec.count, done: 0, text: "Preparing" };
    working();
    $("t-status").scrollIntoView({ block: "nearest" });
    try {
      var r = await Q.make(spec, {
          signal: control.signal,
          onStep: function (t, n) {
            making.text = t + (n ? ". " + n + " of " + spec.count + " ready" : "");
            if ($("t-now")) $("t-now").textContent = making.text;
          },
          onQuestions: function (l) {
            making.done = l.length;
            var p = view.querySelector("#t-status progress");
            if (p) p.value = l.length;
          }
        }),
        t = r.test,
        e = r.error,
        say = [];
      making = null;
      if (!$("t-status")) {
        ui.toast("Your " + spec.kind + " is ready on the Tests page.", "success");
        return;
      }
      if (t.questions.length < spec.count)
        say.push(
          e
            ? e.code === "cancelled"
              ? "You stopped it early."
              : e.message
            : "You asked for " + spec.count + ". There was not enough different material for more."
        );
      if (t.dropped.length)
        say.push(
          C.count(t.dropped.length, "question") +
            (t.dropped.length === 1 ? " was" : " were") +
            " dropped by the checks."
        );
      if (t.unchecked)
        say.push(
          "For " +
            C.count(t.unchecked, "question") +
            " the second check did not work, so only the rules were applied."
        );
      ui.state($("t-status"), {
        kind: e && e.code !== "cancelled" ? "error" : "success",
        title: C.count(t.questions.length, "question") + " ready",
        text: say.join(" "),
        actions: [
          {
            label: "Start now",
            onClick: function () {
              start(t.id).catch(fail);
            }
          }
        ]
      });
      if (t.dropped.length)
        $("t-status").insertAdjacentHTML(
          "beforeend",
          '<details class="qz-dropped"><summary>Dropped questions and why</summary><ul>' +
            t.dropped
              .map(function (x) {
                return (
                  '<li dir="auto"><strong>' +
                  esc(x.text) +
                  "</strong> Dropped because " +
                  esc(x.why) +
                  ".</li>"
                );
              })
              .join("") +
            "</ul></details>"
        );
    } catch (e) {
      making = null;
      if (e.code === "gone") return;
      if (!e.code) console.error(e);
      if (!$("t-status")) return;
      if (e.code === "request" && !e.provider && /topic|document/i.test(e.message)) {
        $("t-status").replaceChildren();
        $("t-problem").textContent = e.message;
      } else {
        var st = ai.errorState(e, make);
        if (e.code === "cancelled") {
          st.kind = "empty";
          st.icon = "pause";
          st.title = "Stopped";
          st.text = "No questions were saved.";
        }
        ui.state($("t-status"), st);
      }
    } finally {
      making = null;
      if ($("t-form")) $("t-form").inert = false;
      lists(turn).catch(fail);
    }
  }
  async function start(id) {
    var t = await db.get("tests", id);
    if (!t) {
      ui.toast("This test was deleted.", "warn");
      return;
    }
    var x = await Q.start(t);
    location.hash = "#take=" + x.id;
  }

  /* ================= Taking it ================= */
  var timer = 0,
    last = 0,
    saving = 0,
    saved = 0,
    since = 0;
  /* Time only counts while the page is open. A gap of more than 90 seconds means the computer slept. */
  function beat() {
    if (!a || a.status !== "running") return;
    var now = Date.now(),
      d = Math.max(0, now - last);
    last = now;
    if (d > 90000) d = 0;
    a.used += d;
    var q = a.questions[a.at],
      x = (a.answers[q.id] = a.answers[q.id] || { value: null, ms: 0, marked: false, changes: 0, at: null });
    if (!a.shown[q.id]) x.ms += d;
    if (a.limit) {
      var had = a.left;
      a.left = Math.max(0, a.left - d);
      var el = $("k-time");
      if (el) {
        el.textContent = clock(a.left);
        el.parentNode.classList.toggle("is-low", a.left <= 60000);
      }
      [
        [300000, "5 minutes left"],
        [60000, "1 minute left"]
      ].forEach(function (w) {
        if (had > w[0] && a.left <= w[0] && $("k-said")) {
          $("k-said").textContent = w[1];
          ui.toast(w[1] + ".", "warn", 5);
        }
      });
      if (!a.left) {
        finish(true).catch(fail);
        return;
      }
    } else if ($("k-time")) $("k-time").textContent = clock(a.used);
    note(q.id, x.value);
    if (now - saved > 4000) keep();
  }
  /* The database is saved every few seconds. This small note is written at once, so a refresh loses no time and no letter. */
  function note(id, value) {
    try {
      sessionStorage.setItem(
        "sb:attempt",
        JSON.stringify({ id: a.id, used: a.used, left: a.left, q: id, value: value })
      );
    } catch (e) {
      /* only the last seconds depend on it */
    }
  }
  function recall(x) {
    var n = null;
    try {
      n = JSON.parse(sessionStorage.getItem("sb:attempt"));
    } catch (e) {
      return;
    }
    if (!n || n.id !== x.id || !(n.used > x.used)) return;
    x.used = n.used;
    x.left = n.left;
    var y = x.answers[n.q];
    if (y && !x.shown[n.q]) y.value = n.value;
  }
  function keep() {
    if (!a || a.status !== "running") return Promise.resolve();
    clearTimeout(saving);
    saved = Date.now();
    return Q.save(a).catch(function (e) {
      if (e.code !== "gone") ui.toast("Your answers could not be saved. " + e.message, "error");
    });
  }
  function soon() {
    clearTimeout(saving);
    saving = setTimeout(keep, 200);
  }
  function halt() {
    if (filling) {
      filling.control.abort();
      filling = null;
    }
    if (release) {
      release();
      release = null;
    }
    clearInterval(timer);
    timer = 0;
    document.body.classList.remove("is-testing");
  }
  /* One tab at a time owns an attempt, so two tabs cannot overwrite each other. */
  function claim(id, mine, steal) {
    return new Promise(function (ok) {
      var mineNow = false,
        tries = 0,
        ask = function () {
          navigator.locks
            .request("sb:attempt:" + id, steal ? { steal: true } : { ifAvailable: true }, function (l) {
              if (mine !== turn) {
                ok(false);
                return;
              }
              if (!l) {
                if (tries++ < 4) {
                  setTimeout(ask, 150);
                  return;
                }
                ok(false);
                busy(id);
                return;
              }
              mineNow = true;
              ok(true);
              return new Promise(function (r) {
                release = r;
              });
            })
            .catch(function () {
              if (mineNow && a && a.id === id) {
                release = null;
                a = null;
                halt();
                turn++;
                busy(id);
              }
            });
        };
      ask();
    });
  }
  function busy(id) {
    ui.state(view, {
      kind: "empty",
      icon: "clipboard-check",
      title: "This is open in another tab",
      text: "Your answers are saved there. You can go on in that tab or continue here.",
      actions: [
        {
          label: "Continue here",
          onClick: function () {
            var mine = ++turn;
            claim(id, mine, true)
              .then(function (ok) {
                if (ok) {
                  halt();
                  return take(id);
                }
              })
              .catch(fail);
          }
        }
      ]
    });
  }
  async function take(id) {
    var mine = ++turn,
      x = await db.get("attempts", id);
    if (mine !== turn) return;
    if (!x) {
      missing("This quiz or test no longer exists");
      return;
    }
    if (x.status !== "running") {
      location.replace("#result=" + id);
      return;
    }
    if (!(await claim(id, mine))) return;
    x = await db.get("attempts", id);
    if (mine !== turn) return;
    if (!x || x.status !== "running") {
      halt();
      route();
      return;
    }
    recall(x);
    a = x;
    last = Date.now();
    saved = last;
    document.title = a.name + " | Study Buddy";
    document.body.classList.add("is-testing");
    if (
      a.questions.some(function (q) {
        return urdu(q.text);
      })
    )
      ui.loadUrduFont();
    view.innerHTML =
      '<div class="qz' +
      (a.kind === "test" ? " is-test" : "") +
      '"><header class="qz-top"><div><h1 dir="auto">' +
      esc(a.name) +
      '</h1><p id="k-count"></p></div><div class="qz-clock"' +
      (a.kind === "quiz" ? " hidden" : "") +
      "><span>" +
      (a.limit ? "Time left" : "Time used") +
      '</span><strong id="k-time" role="timer">' +
      clock(a.limit ? a.left : a.used) +
      '</strong></div><a class="btn btn-ink" href="' +
      home_(a) +
      '">Pause</a></header><p class="sr" role="status" id="k-said"></p><div class="qz-main"><section class="qz-card" id="k-card" aria-label="Question"></section>' +
      (a.kind === "test"
        ? '<nav class="qz-map" aria-labelledby="k-maph"><h2 id="k-maph">Questions</h2><ol id="k-map"></ol><ul class="qz-key"><li><i class="is-done"></i>Answered</li><li><i class="is-marked"></i>Marked</li><li><i></i>Open</li></ul><button type="button" class="btn" data-act="submit">Submit test</button></nav>'
        : "") +
      "</div></div>";
    question();
    clearInterval(timer);
    timer = setInterval(beat, 250);
    scrollTo(0, 0);
  }
  function question(focus) {
    var q = a.questions[a.at],
      n = size(a),
      x = a.answers[q.id] || {},
      done = a.kind === "quiz" && a.shown[q.id],
      g = a.grades[q.id],
      v = x.value === undefined ? null : x.value,
      off = done || job ? " disabled" : "",
      h = "",
      at = a.at;
    var parts = q.type === "blank" ? q.text.split(Q.GAP) : null,
      title = parts
        ? ""
        : '<h2 id="k-q" tabindex="-1" dir="auto" class="' + u(q.text).trim() + '">' + esc(q.text) + "</h2>";
    if (q.type === "mcq" || q.type === "tf")
      h =
        title +
        '<div class="qz-opts" role="radiogroup" aria-labelledby="k-q">' +
        (q.type === "mcq" ? q.options : ["True", "False"])
          .map(function (o, i) {
            var val = q.type === "mcq" ? i : i === 0,
              on = v === val,
              cls = done ? (val === q.answer ? " is-right" : on ? " is-wrong" : "") : "";
            return (
              '<label class="qz-opt' +
              cls +
              '"><input type="radio" name="k-a" value="' +
              i +
              '"' +
              (on ? " checked" : "") +
              off +
              '><b aria-hidden="true">' +
              (q.type === "mcq" ? "ABCD"[i] : "TF"[i]) +
              '</b><span dir="auto" class="' +
              u(o).trim() +
              '">' +
              esc(o) +
              (cls
                ? '<span class="sr">' +
                  (cls === " is-right" ? ", the right answer" : ", your answer, wrong") +
                  "</span>"
                : "") +
              "</span></label>"
            );
          })
          .join("") +
        "</div>";
    if (parts)
      h =
        '<h2 id="k-q" tabindex="-1" class="sr">Fill in the blank</h2><p class="qz-blank' +
        u(q.text) +
        '" dir="auto"><span>' +
        esc(parts[0]) +
        '</span><input class="input' +
        (done ? (g.points ? " is-right" : " is-wrong") : "") +
        '" id="k-text" maxlength="100" autocomplete="off" autocapitalize="off" spellcheck="false" dir="auto" aria-label="Missing words"' +
        off +
        "><span>" +
        esc(parts[1]) +
        "</span></p>";
    if (q.type === "short")
      h =
        title +
        '<label class="field-label" for="k-text">Your answer (' +
        marks(q.points) +
        ')</label><textarea class="input qz-long" id="k-text" rows="6" maxlength="1500" dir="auto"' +
        off +
        "></textarea>";
    $("k-card").innerHTML =
      '<div class="qz-meta"><span>' +
      Q.TYPES[q.type] +
      "</span><span>Question " +
      (at + 1) +
      " of " +
      n +
      "</span></div>" +
      (a.adaptive ? level(q) : "") +
      h +
      (done ? feedback(q) : "") +
      '<div class="btn-row qz-go">' +
      (a.kind === "test"
        ? '<button type="button" class="btn btn-quiet" data-act="prev"' +
          (at ? "" : " disabled") +
          ">" +
          SB.icon("arrow-left", 18) +
          'Back</button><button type="button" class="btn btn-quiet" data-act="mark" aria-pressed="' +
          !!x.marked +
          '">' +
          SB.icon("tag", 18) +
          (x.marked ? "Marked for review" : "Mark for review") +
          "</button>" +
          (at < n - 1
            ? '<button type="button" class="btn" data-act="next">Next' +
              SB.icon("arrow-right", 18) +
              "</button>"
            : '<button type="button" class="btn" data-act="submit">Submit test</button>')
        : done
          ? '<button type="button" class="btn" data-act="next">' +
            (at < n - 1 ? "Next question" : "See your result") +
            "</button>"
          : '<button type="button" class="btn" data-act="check"' +
            (job ? " disabled" : "") +
            ">" +
            (job ? "Grading" : "Check answer") +
            '</button><button type="button" class="btn btn-quiet" data-act="skip"' +
            (job ? " disabled" : "") +
            ">I do not know</button>") +
      '</div><p class="sum-problem" id="k-problem" role="alert"></p>';
    if ($("k-text") && v !== null) $("k-text").value = v;
    head();
    if (focus && $("k-q")) $("k-q").focus({ preventScroll: true });
    if (focus === "text" && $("k-text")) $("k-text").focus();
  }
  function head() {
    var n = size(a),
      done = a.questions.filter(function (q) {
        return Q.given(a, q) !== null;
      }).length;
    $("k-count").textContent =
      a.kind === "test" ? done + " of " + n + " answered" : "Question " + (a.at + 1) + " of " + n;
    var m = $("k-map");
    if (!m) return;
    m.innerHTML = a.questions
      .map(function (q, i) {
        var x = a.answers[q.id] || {},
          on = Q.given(a, q) !== null;
        return (
          '<li><button type="button" data-go="' +
          i +
          '" class="' +
          (on ? "is-done" : "") +
          (x.marked ? " is-marked" : "") +
          '"' +
          (i === a.at ? ' aria-current="true"' : "") +
          ' aria-label="Question ' +
          (i + 1) +
          ", " +
          (on ? "answered" : "open") +
          (x.marked ? ", marked for review" : "") +
          '">' +
          (i + 1) +
          "</button></li>"
        );
      })
      .join("");
  }
  function put(value) {
    var q = a.questions[a.at],
      x = (a.answers[q.id] = a.answers[q.id] || { value: null, ms: 0, marked: false, changes: 0, at: null });
    if (x.value !== null && x.value !== "" && x.value !== value && (q.type === "mcq" || q.type === "tf"))
      x.changes++;
    x.value = value;
    x.at = Date.now();
    beat();
    soon();
    head();
    if ($("k-problem")) $("k-problem").textContent = "";
  }
  function go(i) {
    if (i < 0 || i >= a.questions.length || i === a.at) return;
    beat();
    a.at = i;
    keep();
    question(true);
    if ($("k-card").getBoundingClientRect().top < 0) $("k-card").scrollIntoView({ block: "start" });
  }
  function src(q) {
    return q.source
      ? '<button type="button" class="src-link" data-src="' +
          q.id +
          '"><span class="sr">Source: </span>' +
          esc(q.source.label) +
          "</button>"
      : "";
  }
  function right(q) {
    return q.type === "mcq"
      ? q.options[q.answer]
      : q.type === "tf"
        ? q.answer
          ? "True"
          : "False"
        : q.answer;
  }
  /* Points of the rubric, with what was found in the answer */
  function rubric(q, g) {
    return q.rubric.length
      ? '<ul class="qz-rubric">' +
          q.rubric
            .map(function (r, i) {
              var m = g && g.met ? g.met[i] : null;
              return (
                '<li class="' +
                (m === null ? "" : m ? "is-met" : "is-missed") +
                '" dir="auto">' +
                (m === null ? "" : SB.icon(m ? "check" : "x", 18)) +
                "<span>" +
                (m === null ? "" : '<span class="sr">' + (m ? "Found: " : "Missing: ") + "</span>") +
                esc(r) +
                "</span></li>"
              );
            })
            .join("") +
          "</ul>"
      : "";
  }
  function feedback(q) {
    var g = a.grades[q.id],
      full = g && g.points >= g.max;
    if (!g)
      return (
        '<div class="qz-back is-wait"><strong>Not graded yet</strong><p>Your answer is saved. You can grade it on the result page.</p><p dir="auto"><b>Model answer:</b> ' +
        esc(right(q)) +
        "</p>" +
        src(q) +
        "</div>"
      );
    return (
      '<div class="qz-back ' +
      (full ? "is-right" : g.points ? "is-part" : "is-wrong") +
      '"><strong>' +
      (full
        ? "Correct"
        : g.points
          ? "Partly correct: " + g.points + " of " + marks(g.max)
          : Q.given(a, q) === null
            ? "Not answered"
            : "Not correct") +
      "</strong>" +
      (g.reason && g.reason !== "Not answered."
        ? '<p dir="auto" class="' + u(g.reason).trim() + '">' + esc(g.reason) + "</p>"
        : "") +
      (q.type === "short" ? rubric(q, g) : "") +
      (full && q.type !== "short"
        ? ""
        : '<p dir="auto"><b>' +
          (q.type === "short" ? "Model answer:" : "Right answer:") +
          "</b> " +
          esc(right(q)) +
          "</p>") +
      '<p dir="auto" class="' +
      u(q.explanation).trim() +
      '">' +
      esc(q.explanation) +
      "</p>" +
      src(q) +
      "</div>"
    );
  }
  async function check(skip) {
    var q = a.questions[a.at],
      x = a;
    if (job || a.shown[q.id]) return;
    if (skip) put(null);
    else if (Q.given(a, q) === null) {
      $("k-problem").textContent = 'Answer first, or press "I do not know".';
      return;
    }
    beat();
    var g = Q.gradeByCode(q, Q.given(a, q));
    if (g) a.grades[q.id] = g;
    else {
      job = { control: new AbortController() };
      question();
      $("k-said").textContent = "Grading your answer";
      try {
        await Q.gradeShort(a, [q.id], { signal: job.control.signal });
      } catch (e) {
        if (e.code === "gone") return;
        if (!e.code) console.error(e);
        ui.toast(e.message + " Your answer is saved.", "error", 8);
      } finally {
        job = null;
      }
      if (a !== x || !$("k-card")) return;
    }
    a.shown[q.id] = true;
    await keep();
    question();
    if (a.adaptive) stock();
    var b = view.querySelector(".qz-back");
    if (b) $("k-said").textContent = b.querySelector("strong").textContent;
    var n = view.querySelector('[data-act="next"]');
    if (n) {
      n.focus({ preventScroll: true });
      n.parentNode.scrollIntoView({ block: "nearest" });
    }
  }
  /* ---- Adaptive quiz: the next question depends on the last answer ---- */
  function level(q) {
    var p = a.adaptive.path.filter(function (x) {
      return x.id === q.id;
    })[0];
    return (
      '<p class="qz-level"><strong>' +
      Q.LEVELS[q.level][0] +
      '</strong><span class="qz-steps" aria-hidden="true">' +
      A.LEVELS.map(function (l) {
        return "<i" + (A.LEVELS.indexOf(l) <= A.LEVELS.indexOf(q.level) ? ' class="is-on"' : "") + "></i>";
      }).join("") +
      '</span><span dir="auto">' +
      esc((p ? p.why : "") + ". Topic: " + q.topic) +
      "</span></p>"
    );
  }
  /* Writes more questions in the background when the pool runs low for what may come next. */
  function stock() {
    var x = a,
      want = filling ? null : A.want(x);
    if (!want) return filling;
    var control = new AbortController(),
      mine = (filling = { control: control, error: null });
    mine.done = A.fill(x, want, { signal: control.signal })
      .then(function (r) {
        if (r.error) mine.error = r.error;
        return a === x ? keep() : null;
      })
      .catch(function (e) {
        mine.error = e;
        if (!e.code) console.error(e);
      })
      .then(function () {
        if (filling === mine) filling = null;
      });
    return mine;
  }
  async function more() {
    var x = a,
      b = view.querySelector('[data-act="next"]'),
      q,
      f;
    if (b) b.disabled = true;
    for (var n = 0; !(q = A.pick(x, true)) && n < 2; n++) {
      f = stock() || filling;
      if (!f) break;
      if (b) b.textContent = "Writing the next question";
      $("k-said").textContent = "Writing the next question";
      await f.done;
      if (a !== x) return;
      if (f.error) break;
    }
    q = q || A.pick(x);
    if (!q) {
      if (f && f.error && f.error.code === "gone") return;
      ui.toast(
        (f && f.error ? f.error.message + " " : "No new question passed the checks. ") +
          "The quiz ends here with " +
          C.count(x.questions.length, "question") +
          ".",
        "warn",
        10
      );
      await finish(false);
      return;
    }
    beat();
    x.at = x.questions.length - 1;
    await keep();
    if (a !== x) return;
    question(true);
    if ($("k-card").getBoundingClientRect().top < 0) $("k-card").scrollIntoView({ block: "start" });
    stock();
  }
  async function submit() {
    beat();
    if (!a || a.status !== "running") return;
    var open = a.questions.filter(function (q) {
        return Q.given(a, q) === null;
      }).length,
      flag = a.questions.filter(function (q) {
        return (a.answers[q.id] || {}).marked;
      }).length,
      x = a;
    var ok = await ui.ask({
      title: "Submit this test?",
      text: [
        open
          ? C.count(open, "question") + (open === 1 ? " is" : " are") + " still open."
          : "You answered every question.",
        flag ? C.count(flag, "question") + (flag === 1 ? " is" : " are") + " marked for review." : "",
        "You cannot change your answers after this."
      ].filter(Boolean),
      buttons: [{ label: "Submit test", value: 1, main: true }]
    });
    if (ok && a === x && a.status === "running") await finish(false);
  }
  async function finish(timeUp) {
    var x = a;
    if (!x || x.status !== "running") return;
    clearInterval(timer);
    clearTimeout(saving);
    document.querySelectorAll("dialog[open]").forEach(function (d) {
      d.close();
    });
    await Q.submit(x, timeUp);
    halt();
    a = null;
    if (timeUp) ui.toast("Time is up. Your answers were submitted.", "warn", 10);
    if (x.sessionId) location.replace(home_(x));
    else location.replace("#result=" + x.id);
  }

  /* ================= Results ================= */
  async function result(id, quiet) {
    var mine = ++turn,
      x = await db.get("attempts", id);
    if (mine !== turn) return;
    if (!x) {
      missing("This result no longer exists");
      return;
    }
    if (x.status === "running") {
      location.replace("#take=" + id);
      return;
    }
    a = x;
    filter = quiet ? filter : "all";
    document.title = "Result: " + a.name + " | Study Buddy";
    if (
      a.questions.some(function (q) {
        return urdu(q.text);
      })
    )
      ui.loadUrduFont();
    sheet();
    if (!quiet) scrollTo(0, 0);
    changed(a).catch(fail);
    if (a.status === "grading" && !quiet) grade().catch(fail);
  }
  function bars(list, name) {
    return (
      '<ul class="qz-bars">' +
      list
        .map(function (t) {
          var p = t.max ? Math.round((t.points / t.max) * 100) : 0;
          return (
            '<li><span dir="auto">' +
            esc(name ? name(t.name) : t.name) +
            '</span><span class="qz-bar" aria-hidden="true"><i style="width:' +
            p +
            '%"></i></span><span>' +
            p +
            "%, " +
            t.points +
            " of " +
            marks(t.max) +
            "</span></li>"
          );
        })
        .join("") +
      "</ul>"
    );
  }
  function sheet() {
    var r = a.result,
      t = r.topics.slice().sort(function (p, q) {
        return p.points / p.max - q.points / q.max;
      });
    view.innerHTML =
      '<a class="text-link back" href="#">' +
      SB.icon("arrow-left", 18) +
      'All tests</a><header class="qz-res"><div class="qz-big"><strong>' +
      (r.max ? r.percent + "%" : "...") +
      "</strong><span>" +
      r.points +
      " of " +
      marks(r.max) +
      (r.waiting ? " so far" : "") +
      '</span></div><div><h1 dir="auto">' +
      esc(a.name) +
      "</h1><p>" +
      (a.kind === "test" ? "Test" : "Quiz") +
      ", " +
      date(a.submittedAt) +
      "</p><dl><div><dt>Time</dt><dd>" +
      spent(a.used) +
      (a.limit ? "<small>of " + Math.round(a.limit / 60000) + " min</small>" : "") +
      "</dd></div><div><dt>Correct</dt><dd>" +
      r.right +
      "</dd></div><div><dt>Partly</dt><dd>" +
      r.partly +
      "</dd></div><div><dt>Wrong</dt><dd>" +
      r.wrong +
      "</dd></div><div><dt>Not answered</dt><dd>" +
      r.skipped +
      "</dd></div></dl>" +
      (a.timeUp ? "<p>The time ran out, so the test was submitted by itself.</p>" : "") +
      '</div></header><div id="r-wait"></div><div class="btn-row qz-acts">' +
      (a.adaptive
        ? '<a class="btn" href="' + SB.url("progress") + '#adaptive">New adaptive quiz</a>'
        : '<button type="button" class="btn" data-act="start" data-id="' +
          a.testId +
          '">Take again</button>') +
      '<a class="btn btn-quiet" href="' +
      SB.url("progress") +
      '">See your progress</a><button type="button" class="btn btn-quiet" data-act="drop-result" data-id="' +
      a.id +
      '">' +
      SB.icon("trash-2", 18) +
      'Delete result</button></div><section class="qz-change" id="r-change"></section><section class="qz-break"><div><h2>By topic</h2>' +
      (t.length ? bars(t) : "<p>Nothing is graded yet.</p>") +
      "</div><div><h2>By type and difficulty</h2>" +
      bars(r.types, function (k) {
        return Q.TYPES[k];
      }) +
      bars(r.levels, function (k) {
        return Q.LEVELS[k][0];
      }) +
      '</div></section><section class="qz-all"><div class="qz-allh"><h2>Every question</h2><div class="tabs" role="group" aria-label="Show">' +
      [
        ["all", "All"],
        ["miss", "Not fully correct"],
        ["marked", "Marked"]
      ]
        .map(function (f) {
          return (
            '<button type="button" data-filter="' +
            f[0] +
            '" aria-pressed="' +
            (filter === f[0]) +
            '">' +
            f[1] +
            "</button>"
          );
        })
        .join("") +
      '</div></div><ol id="r-list"></ol></section>';
    answers();
    waiting();
  }
  function answers() {
    var some = a.questions
      .map(function (q, i) {
        return [q, i];
      })
      .filter(function (p) {
        var g = a.grades[p[0].id],
          x = a.answers[p[0].id] || {};
        return filter === "all" || (filter === "miss" ? !g || g.points < g.max : x.marked);
      });
    $("r-list").innerHTML = some.length
      ? some
          .map(function (p) {
            var q = p[0],
              g = a.grades[q.id],
              x = a.answers[q.id] || {},
              v = Q.given(a, q),
              full = g && g.points >= g.max,
              mine =
                v === null
                  ? "Not answered"
                  : q.type === "mcq"
                    ? q.options[v]
                    : q.type === "tf"
                      ? v
                        ? "True"
                        : "False"
                      : String(v),
              can = (q.type === "short" || q.type === "blank") && v !== null;
            return (
              '<li class="qz-ans ' +
              (!g ? "is-wait" : full ? "is-right" : g.points ? "is-part" : "is-wrong") +
              '" data-q="' +
              q.id +
              '"><div class="qz-num"><b>' +
              (p[1] + 1) +
              "</b><span>" +
              (g ? g.points + " of " + g.max : "Not graded") +
              '</span></div><div><h3 dir="auto" class="' +
              u(q.text).trim() +
              '">' +
              esc(q.text) +
              '</h3><p class="qz-info">' +
              [
                Q.TYPES[q.type],
                q.topic,
                Q.LEVELS[q.level] ? Q.LEVELS[q.level][0] : "",
                x.ms ? spent(x.ms) : "",
                x.marked ? "marked for review" : ""
              ]
                .filter(Boolean)
                .map(esc)
                .join(", ") +
              '</p><dl><div><dt>Your answer</dt><dd dir="auto" class="' +
              u(mine).trim() +
              '">' +
              esc(mine) +
              "</dd></div>" +
              (full && q.type !== "short"
                ? ""
                : "<div><dt>" +
                  (q.type === "short" ? "Model answer" : "Right answer") +
                  '</dt><dd dir="auto" class="' +
                  u(right(q)).trim() +
                  '">' +
                  esc(right(q)) +
                  "</dd></div>") +
              "</dl>" +
              (q.type === "short" ? rubric(q, g) : "") +
              (g && g.reason && g.reason !== "Not answered."
                ? '<p dir="auto" class="' +
                  u(g.reason).trim() +
                  '"><b>' +
                  (g.by === "you" ? "Reason of the first grade: " : "Why this grade: ") +
                  "</b>" +
                  esc(g.reason) +
                  "</p>"
                : "") +
              '<p dir="auto" class="' +
              u(q.explanation).trim() +
              '"><b>Explanation: </b>' +
              esc(q.explanation) +
              "</p>" +
              src(q) +
              (can && a.status !== "running"
                ? '<div class="qz-fix"><span id="fx-' +
                  q.id +
                  '">' +
                  (g && g.by === "you"
                    ? "You set this grade" + (g.was ? ". Before: " + g.was.points + " of " + g.was.max : "")
                    : g
                      ? "Do you disagree? Set the grade:"
                      : "Set the grade yourself:") +
                  '</span><div class="tabs" role="group" aria-labelledby="fx-' +
                  q.id +
                  '">' +
                  Array.from({ length: q.points + 1 }, function (_, n) {
                    return (
                      '<button type="button" data-points="' +
                      n +
                      '" aria-pressed="' +
                      !!(g && g.points === n) +
                      '">' +
                      n +
                      "</button>"
                    );
                  }).join("") +
                  "</div>" +
                  (g && g.by === "you" && g.was
                    ? '<button type="button" class="btn btn-quiet" data-act="uncorrect">Undo</button>'
                    : "") +
                  "</div>"
                : "") +
              "</div></li>"
            );
          })
          .join("")
      : '<li class="hint">No question here.</li>';
  }
  /* What this attempt did to the mastery of its topics */
  async function changed(x) {
    var l = await M.change(x),
      box = $("r-change");
    if (a !== x || !box) return;
    if (!l.length) {
      box.replaceChildren();
      return;
    }
    box.innerHTML =
      "<h2>Your mastery after this</h2><ul>" +
      l
        .map(function (t) {
          var d = t.before !== null && t.after !== null ? t.after - t.before : null;
          return (
            '<li><span dir="auto">' +
            esc(t.name) +
            "</span><span>" +
            (t.after === null
              ? "Not enough data yet, " + C.count(t.missing, "more answer") + " needed"
              : t.before === null
                ? "<strong>" + t.after + "%</strong>, first score"
                : t.before + "% before, <strong>" + t.after + "%</strong> after" + (d ? "" : ", no change")) +
            "</span></li>"
          );
        })
        .join("") +
      "</ul>";
  }
  function waiting(error) {
    var box = $("r-wait");
    if (!box) return;
    if (job) {
      box.innerHTML =
        '<div class="sum-now"><div class="spinner"></div><div><strong role="status">Grading ' +
        C.count(a.result.waiting, "short answer") +
        '</strong><p class="hint">The score is complete after this.</p></div><button type="button" class="btn btn-quiet" id="r-stop">Stop</button></div>';
      $("r-stop").addEventListener("click", function () {
        if (job) job.control.abort();
      });
      return;
    }
    if (!a.result.waiting) {
      box.replaceChildren();
      return;
    }
    var st =
      error && error.code !== "cancelled"
        ? ai.errorState(error, function () {
            grade().catch(fail);
          })
        : {
            kind: "empty",
            icon: "pencil",
            title: C.count(a.result.waiting, "short answer") + " not graded yet",
            text: "",
            actions: [
              {
                label: "Grade now",
                onClick: function () {
                  grade().catch(fail);
                }
              }
            ]
          };
    st.text =
      (st.text ? st.text + " " : "") +
      "The score leaves these answers out until they are graded. You can also grade them yourself below.";
    ui.state(box, st);
  }
  async function grade() {
    var x = a;
    if (job || !x) return;
    job = { control: new AbortController() };
    waiting();
    var error = null;
    try {
      await Q.gradeShort(
        x,
        x.questions
          .filter(function (q) {
            return !x.grades[q.id];
          })
          .map(function (q) {
            return q.id;
          }),
        { signal: job.control.signal }
      );
    } catch (e) {
      error = e;
      if (!e.code) console.error(e);
    } finally {
      job = null;
    }
    if (error && error.code === "gone") return;
    await settle(x);
    if (a === x && $("r-list")) {
      sheet();
      waiting(error);
      changed(x).catch(fail);
    }
  }
  async function settle(x) {
    x.status = Q.tally(x).waiting ? "grading" : "done";
    await Q.save(x);
  }

  /* ================= Paper ================= */
  async function paper(id) {
    var mine = ++turn,
      t = await db.get("tests", id);
    if (mine !== turn) return;
    if (!t) {
      missing("This test no longer exists");
      return;
    }
    document.title = t.name;
    if (
      t.questions.some(function (q) {
        return urdu(q.text);
      })
    )
      ui.loadUrduFont();
    var total = t.questions.reduce(function (s, q) {
      return s + q.points;
    }, 0);
    var top = function (key) {
      return (
        '<div class="pp-top"><h2 dir="auto" class="' +
        u(t.name).trim() +
        '">' +
        esc(t.name) +
        (key ? ": answer key" : "") +
        "</h2><p>" +
        C.count(t.questions.length, "question") +
        ", " +
        marks(total) +
        (t.kind === "test" && t.spec.minutes ? ", " + t.spec.minutes + " minutes" : "") +
        "</p>" +
        (key
          ? ""
          : '<p class="pp-name"><span>Name</span><i></i><span>Date</span><i></i><span>Marks</span><i class="is-short"></i></p>') +
        "</div>"
      );
    };
    view.innerHTML =
      '<div class="no-print"><a class="text-link back" href="#">' +
      SB.icon("arrow-left", 18) +
      'All tests</a><header class="fc-deckhead"><h1>Print</h1><p>The answer key is a separate document, so you can hand out the paper alone.</p><div class="btn-row"><button type="button" class="btn" data-print="paper">' +
      SB.icon("printer", 18) +
      'Print test paper</button><button type="button" class="btn btn-quiet" data-print="key">' +
      SB.icon("printer", 18) +
      'Print answer key</button></div></header></div><article class="pp-sheet" id="p-paper">' +
      top(false) +
      '<ol class="pp-list">' +
      t.questions
        .map(function (q) {
          return (
            '<li><p dir="auto" class="' +
            u(q.text).trim() +
            '">' +
            esc(q.type === "tf" ? "True or false: " : "") +
            esc(q.text).replace(Q.GAP, '<span class="pp-gap"></span>') +
            " <small>(" +
            marks(q.points) +
            ")</small></p>" +
            (q.type === "mcq"
              ? '<ol class="pp-opts" type="A">' +
                q.options
                  .map(function (o) {
                    return '<li dir="auto" class="' + u(o).trim() + '">' + esc(o) + "</li>";
                  })
                  .join("") +
                "</ol>"
              : q.type === "tf"
                ? '<p class="pp-tf"><span></span>True<span></span>False</p>'
                : q.type === "short"
                  ? '<div class="pp-lines">' + "<i></i>".repeat(q.points + 3) + "</div>"
                  : "") +
            "</li>"
          );
        })
        .join("") +
      '</ol></article><article class="pp-sheet" id="p-key">' +
      top(true) +
      '<ol class="pp-list">' +
      t.questions
        .map(function (q) {
          return (
            '<li><p dir="auto" class="' +
            u(right(q)).trim() +
            '"><strong>' +
            (q.type === "mcq" ? "ABCD"[q.answer] + ". " : "") +
            esc(right(q)) +
            "</strong>" +
            (q.accept.length ? " (also: " + esc(q.accept.join(", ")) + ")" : "") +
            " <small>(" +
            marks(q.points) +
            ")</small></p>" +
            (q.rubric.length
              ? "<ul>" +
                q.rubric
                  .map(function (x) {
                    return '<li dir="auto">' + esc(x) + " (1 mark)</li>";
                  })
                  .join("") +
                "</ul>"
              : "") +
            '<p dir="auto" class="pp-why' +
            u(q.explanation) +
            '">' +
            esc(q.explanation) +
            " Source: " +
            esc(q.source.label) +
            ".</p></li>"
          );
        })
        .join("") +
      "</ol></article>";
    scrollTo(0, 0);
  }
  function print(which) {
    document.body.setAttribute("data-print", which);
    var old = document.title;
    document.title = old + (which === "key" ? " answer key" : "");
    var done = function () {
      document.body.removeAttribute("data-print");
      document.title = old;
      removeEventListener("afterprint", done);
    };
    addEventListener("afterprint", done);
    window.print();
  }

  /* ================= Around it ================= */
  function missing(t) {
    a = null;
    ui.state(view, {
      kind: "error",
      title: t,
      text: "It may have been deleted, together with its document.",
      actions: [{ label: "All tests", href: "#" }]
    });
  }
  /* Sent by the Planner: a topic for the form */
  function asked() {
    var t = /^#topic=([^&]*)/.exec(location.hash);
    if (!t) return false;
    try {
      form.topics = [SB.ui.fromHash(t[1]).trim().slice(0, 120)].filter(Boolean);
    } catch (e) {
      return false;
    }
    form.kind = "quiz";
    form.source = form.topics.length ? "topics" : "all";
    form.keep = true;
    return true;
  }
  function route() {
    asked();
    var m = /^#(take|result|paper)=([\w-]+)$/.exec(location.hash);
    if (a && a.status === "running") {
      beat();
      keep();
    }
    if (job && job.control && !(m && m[1] === "result" && a && a.id === m[2]) && a) job.control.abort();
    halt();
    a = null;
    if (m)
      ({ take: take, result: result, paper: paper })[m[1]](m[2]).catch(function (e) {
        console.error(e);
        ui.state(view, {
          kind: "error",
          title: "This page could not be opened",
          text: e.message,
          actions: [{ label: "Try again", onClick: route }]
        });
      });
    else home().catch(fail);
  }
  view.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"),
      g = e.target.closest("[data-go]"),
      s = e.target.closest("[data-src]"),
      f = e.target.closest("[data-filter]"),
      p = e.target.closest("[data-points]"),
      r = e.target.closest("[data-print]"),
      k = b && b.getAttribute("data-act"),
      id = b && b.getAttribute("data-id");
    if (g) go(+g.getAttribute("data-go"));
    if (r) print(r.getAttribute("data-print"));
    if (s && a) {
      var q = a.questions.filter(function (x) {
        return x.id === s.getAttribute("data-src");
      })[0];
      S.open(a.documentId, { n: q.source.n, label: q.source.label, text: q.source.text, mode: "cite" }).catch(
        fail
      );
    }
    if (f) {
      filter = f.getAttribute("data-filter");
      view.querySelectorAll("[data-filter]").forEach(function (x) {
        x.setAttribute("aria-pressed", String(x === f));
      });
      answers();
    }
    if (p || k === "uncorrect") {
      if (job) {
        ui.toast("Wait until the grading is finished.", "info");
        return;
      }
      var li = e.target.closest("[data-q]"),
        qq = a.questions.filter(function (x) {
          return x.id === li.getAttribute("data-q");
        })[0],
        y = scrollY;
      if (p) Q.correct(a, qq, +p.getAttribute("data-points"));
      else Q.uncorrect(a, qq);
      settle(a)
        .then(function () {
          sheet();
          changed(a).catch(fail);
          scrollTo(0, y);
          var x = view.querySelector('[data-q="' + qq.id + '"] [data-points][aria-pressed="true"]');
          if (x) x.focus({ preventScroll: true });
        })
        .catch(fail);
    }
    if (!b) return;
    if (k === "add-topic") addTopic();
    if (k === "cut-topic") {
      form.topics.splice(+id, 1);
      topics();
      $("t-topic").focus();
    }
    if (k === "start") start(id).catch(fail);
    if (k === "prev") go(a.at - 1);
    if (k === "check") check().catch(fail);
    if (k === "skip") check(true).catch(fail);
    if (k === "submit") submit().catch(fail);
    if (k === "next") {
      if (a.at < a.questions.length - 1) go(a.at + 1);
      else if (a.adaptive && A.left(a) > 0) more().catch(fail);
      else if (a.kind === "quiz") finish(false).catch(fail);
    }
    if (k === "mark") {
      var x = (a.answers[a.questions[a.at].id] = a.answers[a.questions[a.at].id] || {
        value: null,
        ms: 0,
        marked: false,
        changes: 0,
        at: null
      });
      x.marked = !x.marked;
      keep();
      b.setAttribute("aria-pressed", String(x.marked));
      b.lastChild.textContent = x.marked ? "Marked for review" : "Mark for review";
      head();
    }
    if (/^(quit|drop|drop-result)$/.test(k)) remove(k, id).catch(fail);
  });
  async function remove(k, id) {
    var t = k === "drop";
    if (
      !(await ui.ask({
        title: t ? "Delete this test?" : k === "quit" ? "Delete this attempt?" : "Delete this result?",
        text: [
          t
            ? "The questions are deleted. Your results stay, because each one has its own copy."
            : "Your answers are deleted from this browser."
        ],
        buttons: [{ label: "Delete", value: 1, danger: true }]
      }))
    )
      return;
    await db.remove(t ? "tests" : "attempts", id);
    if (k === "drop-result") location.hash = "#";
    else await lists(turn);
  }
  view.addEventListener("change", function (e) {
    if (a && e.target.name === "k-a") {
      var q = a.questions[a.at];
      put(q.type === "mcq" ? +e.target.value : e.target.value === "0");
    }
  });
  view.addEventListener("input", function (e) {
    if (a && a.status === "running" && e.target.id === "k-text") {
      put(e.target.value);
      e.target.classList.toggle("is-urdu", urdu(e.target.value));
    }
  });
  /* A to D or 1 to 4 choose an option, Enter checks a quiz answer. */
  document.addEventListener("keydown", function (e) {
    if (
      !a ||
      a.status !== "running" ||
      job ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target.closest("dialog, .crawl")
    )
      return;
    if (e.key === "Enter" && e.target.id === "k-text" && e.target.tagName === "INPUT") {
      e.preventDefault();
      if (a.kind === "quiz") check().catch(fail);
      else go(a.at + 1);
      return;
    }
    if (e.target.closest("textarea, input:not([type=radio]), select")) return;
    var q = a.questions[a.at],
      i =
        q.type === "mcq"
          ? "abcd".indexOf(e.key.toLowerCase()) >= 0
            ? "abcd".indexOf(e.key.toLowerCase())
            : "1234".indexOf(e.key)
          : q.type === "tf"
            ? "tf".indexOf(e.key.toLowerCase())
            : -1,
      r = view.querySelectorAll('[name="k-a"]')[i];
    if (e.key.length === 1 && r && !r.disabled) {
      r.checked = true;
      r.focus();
      r.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  addEventListener("pagehide", function () {
    if (a && a.status === "running") {
      beat();
      if (a) keep();
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (a && a.status === "running") {
      beat();
      if (a) keep();
    }
  });
  addEventListener("hashchange", route);
  addEventListener("beforeunload", function (e) {
    if (job || making) e.preventDefault();
  });
  document.addEventListener("sb:active-document", function () {
    if (!location.hash.match(/=/)) home().catch(fail);
  });
  SB.events.onDocument(function (id) {
    if (a && a.documentId === id)
      db.get("documents", id)
        .then(function (d) {
          if (!d && a && a.documentId === id) {
            halt();
            missing("This quiz or test was deleted");
          }
        })
        .catch(fail);
    else if (!a && !making && $("t-list")) lists(turn).catch(fail);
  });
  route();
})(window.StudyBuddy);
