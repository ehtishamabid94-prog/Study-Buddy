/* AI Agent page: setup, today's plan, talking to it, its suggestions, and its steps live. The work is in shared/agent.js. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    A = SB.agent,
    P = SB.planner,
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
  function dir(t) {
    return ' dir="auto"' + (urdu(t) ? ' class="is-urdu"' : "");
  }
  function ic(n, s) {
    return SB.icon(n, s || 18);
  }
  function ago(t) {
    var m = Math.round((Date.now() - t) / 60000);
    return m < 1
      ? "just now"
      : m < 60
        ? C.count(m, "minute") + " ago"
        : m < 1440
          ? C.count(Math.round(m / 60), "hour") + " ago"
          : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  main.innerHTML = '<div id="a-view" data-agent-page></div>';
  var view = $("a-view"),
    f = null,
    job = null,
    busy = new Map(),
    turn = 0,
    editing = null,
    show = 6,
    live = null,
    DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    TIMES = [
      ["m", "Morning", "08:00 to 12:00", [480, 720]],
      ["a", "Afternoon", "13:00 to 17:00", [780, 1020]],
      ["e", "Evening", "18:00 to 22:00", [1080, 1320]]
    ],
    tick = '<span class="tick" aria-hidden="true">' + ic("check", 16) + "</span>",
    form = null;
  var HONEST =
    "The agent works only while Study Buddy is open in your browser. When you open the website, it checks what has changed since last time. While the website is closed, it does nothing and sends no reminders.";

  async function load() {
    var mine = ++turn;
    try {
      f = await A.facts();
    } catch (e) {
      console.error(e);
      ui.state(view, {
        kind: "error",
        title: "Your data could not be read",
        text: e.message,
        actions: [{ label: "Try again", onClick: load }]
      });
      return;
    }
    if (mine !== turn) return;
    if (!f.profile || location.hash === "#setup") setup();
    else await draw();
  }

  /* ================= Setup ================= */
  function setup() {
    var p = f.profile,
      docs = Array.from(f.docs.values());
    document.title = "Set up your agent | Study Buddy";
    if (!form)
      form = p
        ? {
            goals: p.goals,
            subjects: p.subjects.map(function (s) {
              return Object.assign({}, s);
            }),
            week: p.week.slice(),
            times: p.times.slice(),
            len: p.len,
            style: p.style
          }
        : {
            goals: "",
            subjects: f.subjects.length
              ? f.subjects.map(function (s) {
                  return {
                    id: crypto.randomUUID(),
                    name: s.name,
                    documentId: s.documentId,
                    exam: s.exam && s.exam > f.now.day ? s.exam : ""
                  };
                })
              : [{ id: crypto.randomUUID(), name: "", documentId: "", exam: "" }],
            week: [120, 120, 120, 120, 120, 0, 0],
            times: ["e"],
            len: 50,
            style: "mix"
          };
    view.innerHTML =
      '<header class="set-head fc-head ag-head"><div><h1>' +
      (p ? "Your setup" : "Meet your learning agent") +
      "</h1><p>" +
      (p
        ? "The agent plans with what stands here."
        : "Tell it five things. Then it reads your data, makes a plan and keeps it up to date.") +
      "</p></div></header>" +
      (p
        ? '<a class="text-link back" href="#">' + ic("arrow-left") + "Back to the agent</a>"
        : '<p class="ag-honest">' + ic("info", 22) + "<span>" + HONEST + "</span></p>") +
      '<form id="a-form" class="fc-make sum-form ag-form" novalidate><div><label class="field-label" for="a-goals">What do you want to reach?</label><textarea class="input" id="a-goals" rows="2" maxlength="400" placeholder="For example, pass biology with a good grade">' +
      esc(form.goals) +
      '</textarea></div><fieldset class="ag-subs"><legend class="field-label">Your subjects and their dates</legend><div id="a-subs"></div><button type="button" class="btn btn-quiet" data-act="add-sub">' +
      ic("plus") +
      'Add subject</button><p class="hint">Choose the document that holds the material. A subject without a date gets no timetable.</p></fieldset>' +
      '<fieldset class="ag-week"><legend class="field-label">Free time for study</legend><div>' +
      DAYS.map(function (d, i) {
        return (
          "<label><span>" +
          d +
          '</span><select class="input" data-day="' +
          i +
          '">' +
          times(form.week[i]) +
          "</select></label>"
        );
      }).join("") +
      '</div></fieldset><fieldset class="lang-grid ag-three"><legend class="field-label">Best time of day</legend>' +
      TIMES.map(function (x) {
        return (
          '<label class="choice"><input type="checkbox" name="time" value="' +
          x[0] +
          '"' +
          (form.times.indexOf(x[0]) >= 0 ? " checked" : "") +
          '><span class="choice-body"><strong>' +
          x[1] +
          "</strong><small>" +
          x[2] +
          "</small></span>" +
          tick +
          "</label>"
        );
      }).join("") +
      "</fieldset>" +
      '<fieldset class="lang-grid ag-four"><legend class="field-label">How do you like to study?</legend>' +
      Object.keys(A.STYLES)
        .map(function (k) {
          return (
            '<label class="choice"><input type="radio" name="style" value="' +
            k +
            '"' +
            (form.style === k ? " checked" : "") +
            '><span class="choice-body"><strong>' +
            A.STYLES[k] +
            "</strong></span>" +
            tick +
            "</label>"
          );
        })
        .join("") +
      '</fieldset><fieldset class="sum-scope fc-pick"><legend class="field-label">Length of a session</legend><div class="tabs">' +
      [
        [25, "Short, 25 minutes"],
        [50, "Medium, 50 minutes"],
        [90, "Long, 90 minutes"]
      ]
        .map(function (x) {
          return (
            '<label><input type="radio" name="len" value="' +
            x[0] +
            '"' +
            (form.len === x[0] ? " checked" : "") +
            "><span>" +
            x[1] +
            "</span></label>"
          );
        })
        .join("") +
      '</div></fieldset><p class="sum-problem" id="a-problem" role="alert"></p><div class="sum-go"><button class="btn">' +
      (p ? "Save" : "Start the agent") +
      '</button><p class="hint">You can change this at any time. Nothing is added to your plan until you accept it.</p></div></form>';
    subs();
    scrollTo({ top: 0, behavior: "instant" });
    function times(v) {
      var l = [0, 15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
      if (l.indexOf(v) < 0) l.push(v);
      return l
        .sort(function (a, b) {
          return a - b;
        })
        .map(function (m) {
          return (
            '<option value="' +
            m +
            '"' +
            (m === v ? " selected" : "") +
            ">" +
            (m ? A.mins(m) : "Not free") +
            "</option>"
          );
        })
        .join("");
    }
    function subs() {
      $("a-subs").innerHTML = form.subjects
        .map(function (s, i) {
          return (
            '<div class="ag-sub" data-sub="' +
            i +
            '"><label><span>Subject</span><input class="input" data-f="name" maxlength="80" autocomplete="off" value="' +
            esc(s.name) +
            '" placeholder="Biology"></label><label><span>Document</span><select class="input" data-f="documentId"><option value="">No document yet</option>' +
            docs
              .map(function (d) {
                return (
                  '<option value="' +
                  d.id +
                  '"' +
                  (d.id === s.documentId ? " selected" : "") +
                  ">" +
                  esc(d.name) +
                  "</option>"
                );
              })
              .join("") +
            '</select></label><label><span>Exam or deadline</span><input class="input" type="date" data-f="exam" min="' +
            P.add(f.now.day, 1) +
            '" max="' +
            P.add(f.now.day, 400) +
            '" value="' +
            (s.exam || "") +
            '"></label>' +
            (form.subjects.length > 1
              ? '<button type="button" class="icon-btn" data-act="cut-sub" aria-label="Remove subject ' +
                (i + 1) +
                '" title="Remove">' +
                ic("x", 20) +
                "</button>"
              : "") +
            "</div>"
          );
        })
        .join("");
    }
    function grab() {
      form.goals = $("a-goals").value.trim();
      view.querySelectorAll("[data-sub]").forEach(function (r) {
        var s = form.subjects[+r.getAttribute("data-sub")];
        r.querySelectorAll("[data-f]").forEach(function (x) {
          s[x.getAttribute("data-f")] = x.value.trim();
        });
      });
      view.querySelectorAll("[data-day]").forEach(function (x) {
        form.week[+x.getAttribute("data-day")] = +x.value;
      });
      form.times = Array.from(view.querySelectorAll("[name=time]:checked"), function (x) {
        return x.value;
      });
      form.style = view.querySelector("[name=style]:checked").value;
      form.len = +view.querySelector("[name=len]:checked").value;
    }
    $("a-form").addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"),
        k = b && b.getAttribute("data-act");
      if (k === "add-sub") {
        grab();
        if (form.subjects.length > 7) return;
        form.subjects.push({ id: crypto.randomUUID(), name: "", documentId: "", exam: "" });
        subs();
        view.querySelector(".ag-sub:last-child input").focus();
      }
      if (k === "cut-sub") {
        grab();
        form.subjects.splice(+b.closest("[data-sub]").getAttribute("data-sub"), 1);
        subs();
      }
    });
    $("a-form").addEventListener("change", function (e) {
      $("a-problem").textContent = "";
      if (e.target.getAttribute("data-f") === "documentId" && e.target.value) {
        var n = e.target.closest("[data-sub]").querySelector("[data-f=name]");
        if (!n.value.trim()) n.value = f.docs.get(e.target.value).name.replace(/\.[^.]+$/, "");
      }
    });
    $("a-form").addEventListener("submit", function (e) {
      e.preventDefault();
      grab();
      var bad = function (t, x) {
          $("a-problem").textContent = t;
          if (x) x.focus();
        },
        at = function (i, n) {
          return view.querySelector('[data-sub="' + i + '"] [data-f=' + n + "]");
        };
      if (form.goals.length < 3) {
        bad("Write what you want to reach, in a few words.", $("a-goals"));
        return;
      }
      for (var i = 0; i < form.subjects.length; i++) {
        var s = form.subjects[i];
        if (!s.name) {
          bad("Give each subject a name.", at(i, "name"));
          return;
        }
        if (
          s.exam &&
          (s.exam <= f.now.day || P.between(f.now.day, s.exam) > 400) &&
          !(
            p &&
            p.subjects.some(function (o) {
              return o.id === s.id && o.exam === s.exam;
            })
          )
        ) {
          bad("The date of " + s.name + " must be between tomorrow and 400 days from now.", at(i, "exam"));
          return;
        }
        if (
          s.documentId &&
          form.subjects.some(function (o, k) {
            return k < i && o.documentId === s.documentId;
          })
        ) {
          bad("Two subjects use the same document.", at(i, "documentId"));
          return;
        }
      }
      if (!form.week.some(Boolean)) {
        bad("Choose at least one free day.", view.querySelector("[data-day]"));
        return;
      }
      if (!form.times.length) {
        bad("Choose at least one time of day.");
        return;
      }
      var row = Object.assign({ auto: false, limits: {}, createdAt: Date.now() }, p, {
        goals: form.goals,
        subjects: form.subjects.map(function (s) {
          return { id: s.id, name: s.name, documentId: s.documentId || null, exam: s.exam || null };
        }),
        week: form.week,
        times: form.times,
        windows: TIMES.filter(function (x) {
          return form.times.indexOf(x[0]) >= 0;
        }).map(function (x) {
          return x[3];
        }),
        len: form.len,
        rest: { 25: 5, 50: 10, 90: 15 }[form.len],
        style: form.style
      });
      A.saveProfile(row)
        .then(function () {
          form = null;
          if (location.hash) {
            history.replaceState(null, "", location.pathname);
          }
          return load();
        })
        .then(function () {
          return go({ trigger: p ? "profile" : "first" });
        })
        .catch(fail);
    });
  }

  /* ================= The page ================= */
  async function draw() {
    var p = f.profile,
      r = await Promise.all([
        db.getAll("cycles"),
        db.getAll("talks"),
        db.getMeta("agent-state"),
        ai.getKey("groq"),
        ai.getKey("gemini")
      ]);
    document.title = "AI Agent | Study Buddy";
    var cycles = r[0].sort(function (a, b) {
        return b.at - a.at;
      }),
      talks = r[1]
        .sort(function (a, b) {
          return a.at - b.at;
        })
        .slice(-8),
      key = r[3] || r[4],
      open = f.changes
        .filter(function (c) {
          return c.status === "proposed";
        })
        .sort(function (a, b) {
          return a.at - b.at;
        }),
      past = f.changes.filter(function (c) {
        return /^(applied|undone|dismissed)$/.test(c.status);
      }),
      typed = $("a-say") ? $("a-say").value : "",
      focus = document.activeElement && document.activeElement.id === "a-say";
    if (
      f.changes.some(function (c) {
        return urdu(c.title + c.why);
      }) ||
      talks.some(function (t) {
        return urdu(t.text);
      })
    )
      ui.loadUrduFont();
    view.innerHTML =
      '<header class="ag-top"><div><h1>AI Agent</h1><p id="a-when">' +
      (r[2] && r[2].lastAt ? "Last check " + ago(r[2].lastAt) + "." : "Not checked yet.") +
      '</p></div><button type="button" class="btn btn-quiet" data-act="check">' +
      ic("refresh-cw") +
      'Check now</button></header><p class="ag-honest">' +
      ic("info", 22) +
      "<span>" +
      HONEST +
      "</span></p>" +
      (key
        ? ""
        : '<div class="rd-note">' +
          ic("key-round", 22) +
          '<p><strong>No API key.</strong> The agent uses fixed rules now: plans, missed sessions and your time today. For talking, quizzes, flashcards and revision sessions it needs a Groq or Gemini key.</p><a class="btn btn-quiet" href="' +
          SB.url("settings") +
          '">Open Settings</a></div>') +
      '<div class="ag-grid"><div class="ag-main"><section class="td" id="a-today" aria-label="Today\'s plan"></section>' +
      '<section class="ag-talk" aria-labelledby="a-th"><h2 id="a-th">Talk to it</h2><ol class="ag-log" id="a-log" aria-live="polite" tabindex="0" aria-label="Messages">' +
      talks.map(talk).join("") +
      '</ol><form id="a-talk"><label class="sr" for="a-say">Message to the agent</label><textarea class="input" id="a-say" rows="2" maxlength="500" dir="auto" placeholder="I only have 30 minutes today">' +
      esc(typed) +
      '</textarea><button class="btn">Send</button></form><div class="ag-chips">' +
      ["I only have 30 minutes today", "What should I do first?", "I have 3 hours today"]
        .map(function (t) {
          return '<button type="button" class="btn btn-quiet" data-say="' + t + '">' + t + "</button>";
        })
        .join("") +
      "</div></section>" +
      '<section aria-labelledby="a-ch"><h2 id="a-ch">Suggestions</h2>' +
      (open.length
        ? '<div class="ag-cards" id="a-open">' + open.map(card).join("") + "</div>"
        : '<p class="ag-none">' +
          (job
            ? "The agent is looking at your data."
            : "Nothing waits for you. New suggestions appear after a test, a missed session, a new day or a change to your setup.") +
          "</p>") +
      "</section>" +
      (past.length
        ? '<section aria-labelledby="a-ph"><h2 id="a-ph">What it did</h2><ul class="ag-past">' +
          past.slice(0, show).map(old).join("") +
          "</ul>" +
          (past.length > show
            ? '<button type="button" class="btn btn-quiet" data-act="more">Show more</button>'
            : "") +
          "</section>"
        : "") +
      "</div>" +
      '<div class="ag-side"><section class="ag-steps" aria-labelledby="a-sh"><div class="ag-sh"><h2 id="a-sh">' +
      (job ? "Working now" : "Its last steps") +
      '</h2><button type="button" class="btn btn-quiet" id="a-stop" data-act="stop"' +
      (job ? "" : " hidden") +
      '>Stop</button></div><div id="a-steps">' +
      steps(live || cycles[0]) +
      "</div></section>" +
      '<section class="ag-set" aria-labelledby="a-uh"><h2 id="a-uh">Your setup</h2><dl><div><dt>Goal</dt><dd dir="auto">' +
      esc(p.goals) +
      "</dd></div>" +
      f.subjects
        .map(function (s) {
          return (
            '<div><dt dir="auto">' +
            esc(s.name) +
            "</dt><dd>" +
            (s.exam ? A.day(s.exam) + (s.exam < f.now.day ? ", passed" : "") : "No date") +
            (s.doc ? "" : ", no document") +
            "</dd></div>"
          );
        })
        .join("") +
      "<div><dt>Free time</dt><dd>" +
      P.hours(
        p.week.reduce(function (n, x) {
          return n + x;
        }, 0)
      ) +
      " a week</dd></div><div><dt>Style</dt><dd>" +
      A.STYLES[p.style] +
      '</dd></div></dl><a class="btn btn-quiet" href="#setup">Change setup</a><label class="switch ag-auto"><input type="checkbox" role="switch" id="a-auto"' +
      (p.auto ? " checked" : "") +
      '><span class="switch-track" aria-hidden="true"></span><span><strong>Apply automatically</strong><small>Suggestions are applied without asking. You can still undo them. Sessions you did not mark are always asked about.</small></span></label><p class="hint">The agent has no tool to delete your documents, results or decks.</p></section></div></div>';
    SB.todayView.draw($("a-today"), f, load);
    var s = $("a-say");
    if (focus) s.focus({ preventScroll: true });
    $("a-log").scrollTop = 1e6;
    lock();
    SB.agentWatch.badge().catch(function () {});
    wire();
  }
  function talk(t) {
    return (
      '<li class="is-' +
      t.role +
      '"><span class="sr">' +
      (t.role === "you" ? "You: " : "Agent: ") +
      "</span><p" +
      dir(t.text) +
      ">" +
      esc(t.text) +
      "</p>" +
      (t.tail ? "<small>" + esc(t.tail) + "</small>" : "") +
      "</li>"
    );
  }
  var ICON = { read: "file-search", find: "scan", decide: "brain", act: "zap", check: "check-check" },
    WORD = { read: "Read", find: "Found", decide: "Decided", act: "Acted", check: "Checked" };
  function steps(c) {
    if (!c) return '<p class="hint">No steps yet.</p>';
    return (
      '<p class="ag-why">' +
      (job
        ? "Started"
        : new Date(c.at).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })) +
      ", because " +
      esc(A.say(c.trigger)) +
      (c.mode === "rules" ? ". Fixed rules, no AI" : "") +
      '.</p><ol class="ag-trail" tabindex="0" aria-label="Steps">' +
      c.steps
        .map(function (s) {
          return (
            '<li class="is-' +
            s.kind +
            '"><i aria-hidden="true">' +
            ic(ICON[s.kind], 17) +
            "</i><div><strong>" +
            (s.tool && s.kind === "read"
              ? A.TOOLS[s.tool]
              : WORD[s.kind] + (s.tool ? ": " + A.TOOLS[s.tool].toLowerCase() : "")) +
            '</strong><p dir="auto">' +
            esc(s.text) +
            "</p>" +
            (s.detail
              ? '<details><summary>Show the data</summary><pre dir="auto">' +
                esc(s.detail) +
                "</pre></details>"
              : "") +
            "</div></li>"
          );
        })
        .join("") +
      (job
        ? '<li class="is-now"><i aria-hidden="true"><span class="spinner"></span></i><div><strong role="status">' +
          esc(job.text || "Thinking") +
          "</strong></div></li>"
        : "") +
      "</ol>"
    );
  }
  function lines(c) {
    var few = c.lines.slice(0, 5),
      rest = c.lines.slice(5, 60),
      li = function (l) {
        return (
          "<li><span" +
          dir(l.label) +
          ">" +
          esc(l.label) +
          "</span><span>" +
          (l.from ? '<del dir="auto">' + esc(l.from) + "</del> " : "") +
          (l.to ? '<ins dir="auto">' + esc(l.to) + "</ins>" : "<ins>removed from the plan</ins>") +
          "</span></li>"
        );
      };
    return (
      '<ul class="ag-lines">' +
      few.map(li).join("") +
      "</ul>" +
      (rest.length
        ? "<details><summary>" +
          C.count(rest.length, "more change") +
          '</summary><ul class="ag-lines">' +
          rest.map(li).join("") +
          "</ul></details>"
        : "")
    );
  }
  function body(c) {
    return (
      "<h4>What changes</h4>" +
      lines(c) +
      "<h4>Why</h4><p" +
      dir(c.why) +
      ">" +
      esc(c.why) +
      (c.by === "ai" ? "" : ' <span class="hint">(fixed rule)</span>') +
      '</p><h4>The data behind it</h4><ul class="ag-data">' +
      c.evidence
        .map(function (e) {
          return "<li" + dir(e) + ">" + esc(e) + "</li>";
        })
        .join("") +
      "</ul>" +
      (c.ideas && c.ideas.length
        ? '<h4>What would make it fit</h4><ul class="ag-data">' +
          c.ideas
            .map(function (i) {
              return '<li dir="auto">' + esc(i) + "</li>";
            })
            .join("") +
          "</ul>"
        : "")
    );
  }
  function card(c) {
    var w = busy.get(c.id);
    return (
      '<article class="ag-card" data-c="' +
      c.id +
      '" aria-labelledby="c-' +
      c.id +
      '"><header><span>' +
      A.TOOLS[c.tool] +
      '</span><h3 id="c-' +
      c.id +
      '"' +
      dir(c.title) +
      ">" +
      esc(c.title) +
      "</h3></header>" +
      (c.ask
        ? '<p class="ag-q"><strong>Did you do these sessions?</strong> They are over, but not marked. I assume nothing: press Edit if you did some of them.</p>'
        : "") +
      body(c) +
      '<p class="hint">Later: ' +
      esc(c.check) +
      "</p>" +
      (editing === c.id
        ? edit(c)
        : w
          ? '<div class="sum-now"><div class="spinner"></div><div><strong role="status" data-now>' +
            esc(w.text) +
            '</strong></div><button type="button" class="btn btn-quiet" data-act="halt">Stop</button></div>'
          : '<div class="btn-row"><button type="button" class="btn" data-act="accept">Accept<span class="sr">: ' +
            esc(c.title) +
            '</span></button><button type="button" class="btn btn-quiet" data-act="edit">Edit<span class="sr">: ' +
            esc(c.title) +
            '</span></button><button type="button" class="btn btn-quiet" data-act="dismiss">Dismiss<span class="sr">: ' +
            esc(c.title) +
            "</span></button></div>") +
      '<p class="sum-problem" role="alert"></p></article>'
    );
  }
  function edit(c) {
    var a = c.args,
      opt = function (l, v) {
        return l
          .map(function (x) {
            return (
              '<option value="' +
              esc(x[0]) +
              '"' +
              (String(x[0]) === String(v) ? " selected" : "") +
              ">" +
              esc(x[1]) +
              "</option>"
            );
          })
          .join("");
      },
      sel = function (n, label, l, v) {
        return (
          "<label><span>" +
          label +
          '</span><select class="input" name="' +
          n +
          '">' +
          opt(l, v) +
          "</select></label>"
        );
      },
      nums = function (l, w) {
        return l.map(function (x) {
          return [x, x + " " + w];
        });
      },
      h = "",
      mins = function (l) {
        return l.map(function (x) {
          return [x, A.mins(x)];
        });
      };
    if (/^create_/.test(c.tool)) {
      h += sel(
        "topic",
        "Topic",
        A.topicNames(f, a.subject).map(function (t) {
          return [t, t];
        }),
        a.topic
      );
      if (c.tool === "create_quiz")
        h +=
          sel("count", "Questions", nums(uniq([5, 8, 10, 15], a.count), ""), a.count) +
          sel(
            "level",
            "Difficulty",
            [
              ["easy", "Easy"],
              ["medium", "Medium"],
              ["hard", "Hard"],
              ["mixed", "Mixed"]
            ],
            a.level
          );
      if (c.tool === "create_flashcards")
        h += sel("count", "Cards", nums(uniq([5, 8, 10, 15], a.count), ""), a.count);
    }
    if (
      a.change === "today" ||
      a.change === "topic_time" ||
      (c.tool === "update_setup" && a.change === "week")
    )
      h += sel(
        "minutes",
        a.change === "topic_time" ? "Extra time" : "Time",
        mins(
          uniq(
            a.change === "topic_time"
              ? [15, 30, 60, 90, 120, 180]
              : [0, 15, 30, 45, 60, 90, 120, 180, 240, 300],
            a.minutes
          )
        ),
        a.minutes
      );
    if (a.change === "exam")
      h +=
        '<label><span>Date</span><input class="input" type="date" name="date" min="' +
        P.add(f.now.day, 1) +
        '" value="' +
        a.date +
        '"></label>';
    if (a.change === "goals")
      h +=
        '<label class="is-wide"><span>Goal</span><textarea class="input" name="text" rows="2" maxlength="400">' +
        esc(a.text) +
        "</textarea></label>";
    if (a.change === "style")
      h += sel(
        "style",
        "Study style",
        Object.keys(A.STYLES).map(function (k) {
          return [k, A.STYLES[k]];
        }),
        a.style
      );
    if (a.change === "plan") {
      h += sel(
        "perDay",
        "At most per day",
        [["", "As in my setup"]].concat(mins(uniq([30, 60, 90, 120, 150, 180, 240, 300], a.perDay))),
        a.perDay || ""
      );
      var s = f.subjects[a.subject - 1],
        all = Array.from(new Set((c.topics || []).concat(a.skip || [])));
      if (s && all.length > 1)
        h +=
          '<fieldset class="is-wide"><legend>Topics in the plan</legend><div class="ag-ticks">' +
          all
            .map(function (t) {
              return (
                '<label><input type="checkbox" name="keep" value="' +
                esc(t) +
                '"' +
                ((a.skip || []).indexOf(t) < 0 ? " checked" : "") +
                '><span dir="auto">' +
                esc(t) +
                "</span></label>"
              );
            })
            .join("") +
          "</div></fieldset>";
    }
    if (a.change === "reschedule")
      h +=
        '<fieldset class="is-wide"><legend>Which sessions did you miss? The others are marked as done.</legend><div class="ag-ticks">' +
        (c.pool || [])
          .map(function (x) {
            return (
              '<label><input type="checkbox" name="missed" value="' +
              x.id +
              '"' +
              (x.missed ? " checked" : "") +
              (x.sure ? " disabled" : "") +
              '><span dir="auto">' +
              esc(x.text) +
              "</span></label>"
            );
          })
          .join("") +
        "</div></fieldset>";
    return (
      '<form class="ag-edit" data-edit>' +
      h +
      '<div class="btn-row is-wide"><button class="btn">Update suggestion</button><button type="button" class="btn btn-quiet" data-act="cancel">Cancel</button></div></form>'
    );
  }
  function uniq(l, v) {
    return l.indexOf(v) < 0 && v !== undefined && v !== ""
      ? l.concat(v).sort(function (a, b) {
          return a - b;
        })
      : l;
  }
  function old(c) {
    var m = c.made || {},
      link =
        c.status !== "applied"
          ? ""
          : m.testId
            ? '<button type="button" class="btn btn-quiet" data-act="quiz">Take the quiz</button>'
            : m.deckId
              ? '<a class="btn btn-quiet" href="' +
                SB.url("flashcards") +
                "#study=" +
                m.deckId +
                '">Study the cards</a>'
              : m.sessionId
                ? '<a class="btn btn-quiet" href="' +
                  SB.url("progress") +
                  "#session=" +
                  m.sessionId +
                  '">Open the session</a>'
                : c.tables && c.tables.length
                  ? '<a class="btn btn-quiet" href="' +
                    SB.url("planner") +
                    "#timetable=" +
                    c.tables[0].id +
                    '">Open the timetable</a>'
                  : "",
      o = c.outcome && c.outcome.text;
    return (
      '<li data-c="' +
      c.id +
      '" class="is-' +
      c.status +
      '"><div><h3' +
      dir(c.title) +
      ">" +
      esc(c.title) +
      "</h3><p>" +
      (c.status === "applied"
        ? (c.auto ? "Applied by itself " : "Accepted ") + ago(c.appliedAt)
        : c.status === "undone"
          ? "Undone"
          : "Dismissed") +
      "." +
      (c.note ? " " + esc(c.note) : "") +
      "</p>" +
      (o
        ? '<p class="ag-out' +
          (c.outcome.good === false ? " is-bad" : c.outcome.good ? " is-good" : "") +
          '">' +
          ic("check-check") +
          "<span>Checked later: " +
          esc(o) +
          "</span></p>"
        : "") +
      "<details><summary>What, why and data</summary>" +
      body(c) +
      '</details></div><div class="btn-row">' +
      link +
      (c.status === "applied"
        ? '<button type="button" class="btn btn-quiet" data-act="undo">Undo<span class="sr">: ' +
          esc(c.title) +
          "</span></button>"
        : "") +
      '</div><p class="sum-problem" role="alert"></p></li>'
    );
  }

  /* ================= Actions ================= */
  function lock() {
    view.querySelectorAll('[data-act="check"], #a-talk .btn, [data-say]').forEach(function (b) {
      b.disabled = !!job;
    });
  }
  function trail() {
    if (!$("a-steps")) return;
    $("a-steps").innerHTML = steps(live);
    $("a-sh").textContent = job ? "Working now" : "Its last steps";
    $("a-stop").hidden = !job;
    var t = view.querySelector(".ag-trail");
    if (job && t) t.scrollTop = t.scrollHeight;
  }
  async function go(opts) {
    if (job) return;
    job = { control: new AbortController(), text: "Reading your data" };
    live = { at: Date.now(), trigger: opts.message ? "message" : opts.trigger, steps: [] };
    trail();
    lock();
    var error = null,
      none = view.querySelector(".ag-none");
    if (none) none.textContent = "The agent is looking at your data.";
    try {
      await A.cycle(
        Object.assign(
          {
            signal: job.control.signal,
            onStep: function (c, s) {
              live = c;
              job.text =
                s.kind === "read" ? "Reading" : s.kind === "act" ? "Working out the changes" : "Thinking";
              trail();
            }
          },
          opts
        )
      );
    } catch (e) {
      error = e;
      if (!e.code) console.error(e);
    }
    job = null;
    var last = live;
    live = null;
    f = await A.facts();
    if (location.hash === "#setup") return;
    if (error) live = last;
    await draw();
    live = null;
    if (error && error.code !== "cancelled") ui.toast("The agent had to stop. " + error.message, "error", 8);
  }
  function wire() {
    $("a-talk").addEventListener("submit", function (e) {
      e.preventDefault();
      var t = $("a-say").value.replace(/\s+/g, " ").trim();
      if (t) say(t);
      else $("a-say").focus();
    });
    $("a-say").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $("a-talk").requestSubmit();
      }
    });
    $("a-auto").addEventListener("change", function (e) {
      var on = e.target.checked;
      A.setAuto(on)
        .then(function () {
          f.profile.auto = on;
          ui.toast(
            on
              ? "From now on, new suggestions are applied without asking. The ones below still wait."
              : "Every change waits for you again.",
            "success"
          );
        })
        .catch(fail);
    });
    view.querySelectorAll("[data-edit]").forEach(function (x) {
      x.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = x.closest("[data-c]").getAttribute("data-c"),
          d = new FormData(x),
          a = {};
        d.forEach(function (v, k) {
          if (!/^(keep|missed)$/.test(k))
            a[k] = /^(count|minutes|perDay)$/.test(k) ? (v === "" ? null : +v) : v;
        });
        if (x.querySelector("[name=keep]")) {
          a.skip = Array.from(x.querySelectorAll("[name=keep]:not(:checked)"), function (y) {
            return y.value;
          });
          if (a.skip.length === x.querySelectorAll("[name=keep]").length) {
            problem(id, "Keep at least one topic.");
            return;
          }
        }
        if (x.querySelector("[name=missed]"))
          a.missed = Array.from(x.querySelectorAll("[name=missed]:checked"), function (y) {
            return y.value;
          });
        A.edit(id, a)
          .then(function () {
            editing = null;
            return load();
          })
          .then(function () {
            var c = view.querySelector('[data-c="' + id + '"] [data-act="accept"]');
            if (c) c.focus();
          })
          .catch(function (er) {
            if (!er.rejected) console.error(er);
            problem(id, er.message);
          });
      });
    });
  }
  function problem(id, t) {
    var p = view.querySelector('[data-c="' + id + '"] .sum-problem');
    if (p) p.textContent = t;
  }
  async function say(t) {
    if (job) return;
    await db.put("talks", { id: crypto.randomUUID(), at: Date.now(), role: "you", text: t, changes: [] });
    $("a-say").value = "";
    $("a-log").insertAdjacentHTML("beforeend", talk({ role: "you", text: t }));
    $("a-log").scrollTop = 1e6;
    await go({ message: t });
  }
  async function accept(id) {
    var c = f.changes.filter(function (x) {
      return x.id === id;
    })[0];
    if (!c || busy.has(id)) return;
    var control = new AbortController(),
      w = { control: control, text: /^create_/.test(c.tool) ? "Starting" : "Applying" };
    busy.set(id, w);
    await draw();
    var ok = null;
    try {
      ok = await A.accept(id, {
        signal: control.signal,
        onStep: function (t) {
          w.text = t;
          var n = view.querySelector('[data-c="' + id + '"] [data-now]');
          if (n) n.textContent = t;
        }
      });
    } catch (e) {
      busy.delete(id);
      await load();
      if (!e.code && !e.rejected) console.error(e);
      problem(
        id,
        e.code === "cancelled"
          ? "Stopped. Nothing was changed."
          : e.message + (e.code === "no-key" ? " Add one in Settings." : "")
      );
      return;
    }
    busy.delete(id);
    await load();
    ui.toast("Done: " + ok.title + "." + (ok.note ? " " + ok.note : ""), "success");
    if (ok.tool === "update_setup") await go({ trigger: "profile" });
  }
  async function undo(id) {
    var risk = await A.undoRisk(id),
      c = f.changes.filter(function (x) {
        return x.id === id;
      })[0];
    if (
      risk.length &&
      !(await ui.ask({
        title: "Undo this change?",
        text: [
          'The timetable "' +
            risk[0] +
            '" has changed since then. Undo brings back the version from before "' +
            c.title +
            '", so later moves are lost too. Sessions you have done stay done.'
        ],
        buttons: [{ label: "Undo", value: 1, main: true }]
      }))
    )
      return;
    var r = await A.undo(id);
    await load();
    ui.toast(r.text, r.kept ? "warn" : "success", r.kept ? 9 : 4);
  }
  view.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"),
      q = e.target.closest("[data-say]"),
      k = b && b.getAttribute("data-act"),
      box = b && b.closest("[data-c]"),
      id = box && box.getAttribute("data-c");
    if (q) {
      say(q.getAttribute("data-say")).catch(fail);
      return;
    }
    if (!k) return;
    if (k === "check") go({ trigger: "manual" }).catch(fail);
    if (k === "stop" && job) job.control.abort();
    if (k === "halt" && busy.has(id)) busy.get(id).control.abort();
    if (k === "accept") accept(id).catch(fail);
    if (k === "dismiss") A.dismiss(id).then(load).catch(fail);
    if (k === "undo") {
      b.disabled = true;
      undo(id)
        .catch(fail)
        .then(function () {
          b.disabled = false;
        });
    }
    if (k === "more") {
      show += 12;
      draw().catch(fail);
    }
    if (k === "edit") {
      editing = id;
      draw()
        .then(function () {
          var x = view.querySelector("[data-edit] select, [data-edit] input, [data-edit] textarea");
          if (x) x.focus();
        })
        .catch(fail);
    }
    if (k === "cancel") {
      editing = null;
      draw().catch(fail);
    }
    if (k === "quiz") {
      var c = f.changes.filter(function (x) {
        return x.id === id;
      })[0];
      db.get("tests", c.made.testId)
        .then(async function (t) {
          if (!t) {
            problem(id, "This quiz was deleted.");
            return;
          }
          var a = await SB.quiz.start(t);
          location.href = SB.url("tests") + "#take=" + a.id;
        })
        .catch(fail);
    }
  });
  addEventListener("hashchange", function () {
    form = null;
    load();
  });
  addEventListener("beforeunload", function (e) {
    if (busy.size) e.preventDefault();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && !job && !busy.size && !editing && f && f.profile && location.hash !== "#setup")
      load();
  });
  /* The watcher may finish a check while this page is open. */
  setInterval(async function () {
    if (job || busy.size || editing || document.hidden || !f || !f.profile || location.hash === "#setup")
      return;
    var s = await db.getMeta("agent-state");
    if (s && s.lastCycle !== load.seen) {
      if (load.seen !== undefined) await load();
      load.seen = s.lastCycle;
    }
  }, 3000);
  ui.state(view, { kind: "loading", title: "Reading your data" });
  load()
    .then(async function () {
      /* On opening: look at once if something changed, without waiting for the watcher. */
      if (!f || !f.profile || location.hash === "#setup") return;
      var s = await db.getMeta("agent-state"),
        g = await SB.agentWatch.signature(),
        w = SB.agentWatch.changed(s && s.signature, g);
      if (w.length && !job) await go({ trigger: w });
    })
    .catch(fail);
})(window.StudyBuddy);
