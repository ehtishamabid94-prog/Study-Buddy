/* Planner page. Views by address: #roadmap=ID, #timetable=ID, #new-roadmap, #new-timetable (with =ROADMAP), #change=TIMETABLE.
   Rules and dates are in shared/planner.js, the week and month in shared/calendar.js. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    P = SB.planner,
    K = SB.calendar,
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
  function dir(t) {
    return ' dir="auto"' + (urdu(t) ? ' class="is-urdu"' : "");
  }
  function num(h) {
    return String(Math.round(h * 100) / 100);
  }
  function hrs(h) {
    return num(h) + (h === 1 ? " hour" : " hours");
  }
  function ic(n, s) {
    return SB.icon(n, s || 18);
  }
  main.innerHTML =
    '<header class="set-head fc-head pn-head"><div><h1>Planner</h1><p>A path through your subject, and the hours to walk it.</p></div><nav class="tabs" aria-label="Planner"><a href="#roadmap" id="n-road">Roadmap</a><a href="#timetable" id="n-time">Timetable</a></nav></header><div id="p-view" class="pn-view"></div><article class="pp-sheet pn-print" id="p-print" aria-hidden="true"></article>';
  var view = $("p-view"),
    turn = 0,
    docs = new Map(),
    maps = [],
    tables = [],
    map = null,
    tt = null,
    job = null,
    edit = null,
    back = null,
    mode = "week",
    at = null,
    form = null,
    tick = '<span class="tick" aria-hidden="true">' + ic("check", 16) + "</span>";
  function radios(name, legend, options, value) {
    return (
      '<fieldset class="sum-scope fc-pick"><legend class="field-label">' +
      legend +
      '</legend><div class="tabs">' +
      options
        .map(function (o) {
          return (
            "<label" +
            (o[2] ? ' class="is-off"' : "") +
            '><input type="radio" name="' +
            name +
            '" value="' +
            o[0] +
            '"' +
            (String(o[0]) === String(value) ? " checked" : "") +
            (o[2] ? " disabled" : "") +
            "><span>" +
            esc(o[1]) +
            "</span></label>"
          );
        })
        .join("") +
      "</div></fieldset>"
    );
  }
  function live(ref) {
    return (ref && docs.get(ref.documentId)) || null;
  }

  /* ================= Links to the study pages ================= */
  function links(ref, first) {
    if (!live(ref)) return "";
    var q = "#topic=" + encodeURIComponent(ref.name) + "&pages=" + ref.pages.join(","),
      l = [
        ["summary", "Summary", "file-text"],
        ["flashcards", "Flashcards", "layers"],
        ["tests", "Quiz", "clipboard-check"]
      ];
    if (first)
      l.sort(function (a, b) {
        return (b[0] === first) - (a[0] === first);
      });
    return l
      .map(function (x, i) {
        return (
          '<a class="btn ' +
          (first && !i ? "" : "btn-quiet") +
          ' pn-link" href="' +
          SB.url(x[0]) +
          q +
          '" data-doc="' +
          esc(ref.documentId) +
          '">' +
          ic(x[2]) +
          x[1] +
          "</a>"
        );
      })
      .join("");
  }
  /* The study pages work on the active document, so it is switched first. */
  document.addEventListener("click", function (e) {
    var a = e.target.closest("a[data-doc]");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    SB.documents
      .setActive(a.getAttribute("data-doc"))
      .then(function () {
        location.href = a.href;
      })
      .catch(fail);
  });

  /* ================= Loading and routing ================= */
  async function read() {
    var r = await Promise.all([db.getAll("documents"), db.getAll("roadmaps"), db.getAll("timetables")]);
    docs = new Map(
      r[0]
        .filter(function (d) {
          return d.status === "ready";
        })
        .map(function (d) {
          return [d.id, d];
        })
    );
    maps = r[1].sort(function (a, b) {
      return b.createdAt - a.createdAt;
    });
    tables = r[2].sort(function (a, b) {
      return b.createdAt - a.createdAt;
    });
  }
  async function route() {
    var mine = ++turn,
      h = /^#(new-roadmap|new-timetable|roadmap|timetable|change)(?:=([\w-]+))?/.exec(location.hash) || [],
      k = h[1] || "",
      id = h[2] || "";
    try {
      await read();
      if (mine !== turn) return;
      edit = null;
      back = null;
      if (!k) k = tables.length && !maps.length ? "timetable" : "roadmap";
      var time = /time|change/.test(k);
      $("n-road").toggleAttribute("aria-current", !time);
      $("n-time").toggleAttribute("aria-current", time);
      document.title = (time ? "Timetable" : "Roadmap") + " | Study Buddy";
      map = tt = null;
      if (k === "roadmap") {
        map =
          maps.filter(function (m) {
            return m.id === id;
          })[0] ||
          (id ? null : maps[0]) ||
          null;
        if (map) {
          road();
          return;
        }
        if (id) {
          gone("roadmap");
          return;
        }
        await roadForm(mine);
        return;
      }
      if (k === "new-roadmap") {
        await roadForm(mine);
        return;
      }
      if (k === "timetable") {
        tt =
          tables.filter(function (t) {
            return t.id === id;
          })[0] ||
          (id ? null : tables[0]) ||
          null;
        if (tt) {
          at = null;
          table();
          return;
        }
        if (id) {
          gone("timetable");
          return;
        }
      }
      await timeForm(
        mine,
        k === "change"
          ? tables.filter(function (t) {
              return t.id === id;
            })[0]
          : null,
        k === "new-timetable" ? id : ""
      );
    } catch (e) {
      console.error(e);
      if (mine === turn)
        ui.state(view, {
          kind: "error",
          title: "Your plans could not be read",
          text: e.message,
          actions: [{ label: "Try again", onClick: route }]
        });
    }
  }
  function gone(what) {
    ui.state(view, {
      kind: "error",
      title: "This " + what + " no longer exists",
      text: "It may have been deleted.",
      actions: [
        {
          label: "Back to Planner",
          onClick: function () {
            location.hash = "#" + what;
            route();
          }
        }
      ]
    });
  }
  function picker(list, now, kind) {
    return list.length > 1
      ? '<label class="pn-pick"><span class="sr">Choose a ' +
          kind +
          '</span><select class="input" data-pick="' +
          kind +
          '">' +
          list
            .map(function (x) {
              return (
                '<option value="' +
                x.id +
                '"' +
                (x === now ? " selected" : "") +
                ">" +
                esc(x.title) +
                "</option>"
              );
            })
            .join("") +
          "</select></label>"
      : "";
  }

  /* ================= Roadmap: the questions ================= */
  var ask = { source: "document", topic: "", goal: "", level: "some", deadline: "" };
  async function roadForm(mine) {
    var id = await SB.documents.getActiveId(),
      d = id && docs.get(id),
      keys = await Promise.all([ai.getKey("groq"), ai.getKey("gemini")]);
    if (mine !== turn) return;
    if (!d) ask.source = "topic";
    if (!ask.deadline || ask.deadline <= P.now().day) ask.deadline = P.add(P.now().day, 28);
    var key = keys[0] || keys[1];
    view.innerHTML =
      (maps.length
        ? '<a class="text-link back" href="#roadmap">' + ic("arrow-left") + "Back to your roadmap</a>"
        : "") +
      '<section class="fc-make" aria-labelledby="rm-h"><h2 id="rm-h">Make a roadmap</h2><form id="rm-form" class="sum-form" novalidate>' +
      radios(
        "source",
        "Plan it from",
        [
          ["document", d ? "My document: " + d.name : "My document", !d],
          ["topic", "A topic I type"]
        ],
        ask.source
      ) +
      (d
        ? ""
        : '<p class="hint">No document is active. <a class="text-link" href="' +
          SB.url("library") +
          '">Open Library</a></p>') +
      '<div id="rm-topicbox"><label class="field-label" for="rm-topic">Topic</label><input class="input" id="rm-topic" maxlength="150" autocomplete="off" placeholder="For example, organic chemistry" value="' +
      esc(ask.topic) +
      '"><p class="hint">AI plans the stages from general knowledge. Topics that your documents do not cover are marked.</p></div><div><label class="field-label" for="rm-goal">Your goal</label><input class="input" id="rm-goal" maxlength="250" autocomplete="off" placeholder="For example, pass the final exam with a good grade" value="' +
      esc(ask.goal) +
      '"></div><div class="fc-row">' +
      radios(
        "level",
        "Your level now",
        Object.keys(P.LEVELS).map(function (l) {
          return [l, P.LEVELS[l]];
        }),
        ask.level
      ) +
      '<div><label class="field-label" for="rm-date">Deadline</label><input class="input pn-date" id="rm-date" type="date" min="' +
      P.add(P.now().day, 1) +
      '" max="' +
      P.add(P.now().day, 400) +
      '" value="' +
      ask.deadline +
      '"></div></div><p class="sum-problem" id="rm-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">Make the roadmap</button><p class="hint">' +
      (key
        ? "One AI request. You can change everything afterwards."
        : 'This needs a Groq or Gemini key. <a class="text-link" href="' +
          SB.url("settings") +
          '">Open Settings</a>') +
      '</p></div></form></section><div id="p-status"></div>';
    var f = $("rm-form"),
      show = function () {
        $("rm-topicbox").hidden = ask.source !== "topic";
      };
    show();
    f.addEventListener("input", take);
    f.addEventListener("change", function () {
      take();
      show();
      $("rm-problem").textContent = "";
    });
    if (job) working();
    function take() {
      ask = {
        source: f.querySelector("[name=source]:checked").value,
        topic: $("rm-topic").value.trim(),
        goal: $("rm-goal").value.trim(),
        level: f.querySelector("[name=level]:checked").value,
        deadline: $("rm-date").value
      };
    }
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      take();
      var say = function (t, x) {
        $("rm-problem").textContent = t;
        $(x).focus();
      };
      if (ask.source === "topic" && ask.topic.length < 2) {
        say("Type a topic.", "rm-topic");
        return;
      }
      if (!ask.goal) {
        say("Write your goal in a few words, so the plan fits it.", "rm-goal");
        return;
      }
      if (!ask.deadline || ask.deadline <= P.now().day || P.between(P.now().day, ask.deadline) > 400) {
        say("Choose a deadline between tomorrow and 400 days from now.", "rm-date");
        return;
      }
      var spec = Object.assign({ documentId: d ? d.id : null }, ask);
      work(
        "Drafting your roadmap",
        function (o) {
          return P.draft(spec, o);
        },
        async function (m) {
          if (/^(#(new-roadmap|roadmap)?)?$/.test(location.hash)) {
            location.hash = "#roadmap=" + m.id;
          } else ui.toast("Your roadmap is ready in the Planner.", "success");
        }
      ).catch(fail);
    });
  }

  /* ================= Roadmap: the path ================= */
  function all(m) {
    return [].concat.apply(
      [],
      m.stages.map(function (s) {
        return s.topics;
      })
    );
  }
  function total(l) {
    return l.reduce(function (n, t) {
      return n + t.hours;
    }, 0);
  }
  function save() {
    return db.put("roadmaps", map);
  }
  var scores = new Map();
  async function road(quiet) {
    var mine = turn,
      m = map,
      r = await db.getAll("attempts");
    if (mine !== turn || map !== m) return;
    scores = new Map();
    r.filter(function (a) {
      return a.testId && a.status === "done" && a.result;
    }).forEach(function (a) {
      var o = scores.get(a.testId);
      if (!o || a.submittedAt > o.submittedAt) scores.set(a.testId, a);
    });
    if (
      all(map).some(function (t) {
        return urdu(t.name);
      })
    )
      ui.loadUrduFont();
    draw();
    if (quiet) return;
    if (job) working();
  }
  function draw() {
    var l = all(map),
      done = l.filter(function (t) {
        return t.done;
      }),
      left = l.filter(function (t) {
        return !t.done;
      }),
      days = P.between(P.now().day, map.deadline),
      open = l.filter(function (t) {
        return !live(t.ref);
      }),
      h = total(left);
    view.innerHTML =
      '<div class="pn-bar">' +
      picker(maps, map, "roadmap") +
      '<a class="btn btn-quiet" href="#new-roadmap">' +
      ic("plus") +
      'New roadmap</a></div><section class="rd-top" aria-labelledby="rd-h"><div><h2 id="rd-h"' +
      dir(map.title) +
      ">" +
      esc(map.title) +
      '</h2><p dir="auto">' +
      esc(map.goal) +
      "</p></div><dl><div><dt>Topics done</dt><dd>" +
      done.length +
      "<small> of " +
      l.length +
      "</small></dd></div><div><dt>Study left</dt><dd>" +
      num(h) +
      "<small> h</small></dd></div><div><dt>" +
      (days < 0 ? "Deadline passed" : "Days left") +
      "</dt><dd>" +
      Math.abs(days) +
      '</dd></div></dl><p class="rd-pace">' +
      (!left.length
        ? "Every topic is done."
        : days > 0
          ? "That is about " +
            hrs(Math.ceil((h / days) * 10) / 10) +
            " a day until " +
            esc(K.long(map.deadline)) +
            "."
          : "The deadline was " + esc(K.long(map.deadline)) + ".") +
      '</p><div class="btn-row"><a class="btn btn-ink" href="#new-timetable=' +
      map.id +
      '">' +
      ic("calendar-days") +
      'Make a timetable</a><label class="rd-date">Deadline <input class="input" type="date" data-deadline min="' +
      P.now().day +
      '" max="' +
      P.add(P.now().day, 400) +
      '" value="' +
      map.deadline +
      '"></label></div></section>' +
      '<ol class="rd-line" aria-label="Stages">' +
      map.stages
        .map(function (s, i) {
          var n = s.topics.filter(function (t) {
              return t.done;
            }).length,
            p = s.topics.length ? (n / s.topics.length) * 100 : 0;
          return (
            '<li style="--w:' +
            Math.max(1, total(s.topics)) +
            ";--p:" +
            p +
            '%"' +
            (p === 100 ? ' class="is-done"' : "") +
            '><button type="button" data-goto="' +
            s.id +
            '"><b>' +
            (p === 100 ? ic("check", 22) : i + 1) +
            "</b><span" +
            dir(s.name) +
            ">" +
            esc(s.name) +
            "</span><small>" +
            n +
            " of " +
            s.topics.length +
            "</small></button></li>"
          );
        })
        .join("") +
      '<li class="is-end" aria-hidden="true"><b>' +
      ic("flag", 20) +
      "</b></li></ol>" +
      (open.length
        ? '<div class="rd-note">' +
          ic("triangle-alert", 22) +
          "<p><strong>" +
          open.length +
          " of " +
          C.count(l.length, "topic") +
          (open.length === 1 ? " is" : " are") +
          " not covered by your documents.</strong> " +
          (open.length === 1 ? "It is" : "They are") +
          " marked below. Study Buddy cannot make summaries, flashcards or quizzes for " +
          (open.length === 1 ? "it" : "them") +
          " until you upload material. The check compares words, so a topic under another name may be missed.</p>" +
          '<button type="button" class="btn btn-quiet" data-act="recheck">Check again</button></div>'
        : "") +
      (map.missing && map.missing.length
        ? '<div class="rd-note"><p><strong>' +
          C.count(map.missing.length, "part") +
          " of the document " +
          (map.missing.length === 1 ? "is" : "are") +
          ' not in the roadmap:</strong> <span dir="auto">' +
          esc(
            map.missing
              .slice(0, 5)
              .map(function (x) {
                return x.name;
              })
              .join(", ")
          ) +
          (map.missing.length > 5 ? " and " + (map.missing.length - 5) + " more" : "") +
          '</span></p><button type="button" class="btn btn-quiet" data-act="add-missing">Add at the end</button></div>'
        : "") +
      '<div id="p-status"></div>' +
      '<div class="rd-path">' +
      map.stages.map(stage).join("") +
      '<div class="rd-add"><button type="button" class="btn btn-quiet" data-act="add-stage">' +
      ic("plus") +
      'Add stage</button><button type="button" class="btn btn-quiet" data-act="delete-map">' +
      ic("trash-2") +
      "Delete roadmap</button></div></div>";
    if (edit && $("e-name")) {
      $("e-name").focus();
      $("e-name").select();
    }
  }
  function stage(s, i) {
    var full =
        s.topics.length &&
        s.topics.every(function (t) {
          return t.done;
        }),
      id = ' data-stage="' + s.id + '"';
    return (
      '<section class="rd-stage' +
      (full ? " is-done" : "") +
      '" id="st-' +
      s.id +
      '"' +
      id +
      ' aria-labelledby="sh-' +
      s.id +
      '"><header><b class="rd-n" aria-hidden="true">' +
      (full ? ic("check", 28) : i + 1) +
      "</b>" +
      (edit === s.id
        ? '<form class="rd-edit" data-save="stage"><label class="sr" for="e-name">Name of the stage</label><input class="input" id="e-name" maxlength="80" value="' +
          esc(s.name) +
          '"><label class="sr" for="e-goal">Goal of the stage</label><input class="input" id="e-goal" maxlength="200" value="' +
          esc(s.goal) +
          '" placeholder="Goal of this stage"><button class="btn">Save</button><button type="button" class="btn btn-quiet" data-act="cancel">Cancel</button></form>'
        : '<div><h3 id="sh-' +
          s.id +
          '"' +
          dir(s.name) +
          ">" +
          esc(s.name) +
          '</h3><p dir="auto">' +
          esc(s.goal) +
          '</p></div><span class="rd-h">' +
          hrs(total(s.topics)) +
          '</span><div class="rd-tools">' +
          tool("stage-up", "arrow-up", "Move stage " + s.name + " up", i === 0) +
          tool("stage-down", "arrow-down", "Move stage " + s.name + " down", i === map.stages.length - 1) +
          tool("edit-stage", "pencil", "Edit stage " + s.name) +
          tool("delete-stage", "trash-2", "Delete stage " + s.name) +
          "</div>") +
      '</header><ol class="rd-topics">' +
      s.topics
        .map(function (t, k) {
          return topic(t, s, k, i);
        })
        .join("") +
      "</ol>" +
      (s.topics.length ? "" : '<p class="rd-empty">No topics in this stage yet.</p>') +
      '<div class="rd-more"><button type="button" class="btn btn-quiet" data-act="add-topic">' +
      ic("plus") +
      "Add topic</button></div>" +
      check(s) +
      "</section>"
    );
  }
  function tool(act, icon, label, off) {
    return (
      '<button type="button" class="icon-btn" data-act="' +
      act +
      '" aria-label="' +
      esc(label) +
      '" title="' +
      esc(label) +
      '"' +
      (off ? " disabled" : "") +
      ">" +
      ic(icon, 19) +
      "</button>"
    );
  }
  function topic(t, s, k, i) {
    if (edit === t.id)
      return (
        '<li class="rd-topic is-edit" data-topic="' +
        t.id +
        '"><span></span><form class="rd-edit" data-save="topic"><label class="sr" for="e-name">Topic</label><input class="input" id="e-name" maxlength="120" value="' +
        esc(t.name) +
        '" placeholder="Name of the topic"><label for="e-hours">Hours</label><input class="input rd-hours" id="e-hours" type="number" min="0.25" max="40" step="0.25" value="' +
        t.hours +
        '"><button class="btn">Save</button><button type="button" class="btn btn-quiet" data-act="cancel">Cancel</button></form></li>'
      );
    var d = live(t.ref);
    return (
      '<li class="rd-topic' +
      (t.done ? " is-done" : "") +
      (d ? "" : " is-open") +
      '" data-topic="' +
      t.id +
      '"><label class="rd-stop"><input type="checkbox" data-done' +
      (t.done ? " checked" : "") +
      '><i aria-hidden="true">' +
      ic("check", 16) +
      '</i><span class="sr">Done: ' +
      esc(t.name) +
      '</span></label><div class="rd-body"><h4' +
      dir(t.name) +
      ">" +
      esc(t.name) +
      "</h4><p>" +
      hrs(t.hours) +
      (d
        ? ', <span dir="auto">' +
          esc(d.name) +
          ", " +
          esc(
            t.ref.label.replace(/^./, function (c) {
              return c.toLowerCase();
            })
          ) +
          "</span>"
        : "") +
      "</p>" +
      (d
        ? '<div class="rd-links">' + links(t.ref) + "</div>"
        : '<p class="rd-miss">' +
          ic("triangle-alert") +
          (t.ref ? "Its document was deleted" : "Not in your documents") +
          "</p>") +
      '</div><div class="rd-tools"><button type="button" class="icon-btn rd-grip" data-grip aria-hidden="true" tabindex="-1" title="Drag to move">' +
      ic("grip-vertical", 20) +
      "</button>" +
      tool("topic-up", "arrow-up", "Move " + t.name + " up", !k && !i) +
      tool(
        "topic-down",
        "arrow-down",
        "Move " + t.name + " down",
        k === s.topics.length - 1 && i === map.stages.length - 1
      ) +
      tool("edit-topic", "pencil", "Edit " + t.name) +
      tool("delete-topic", "trash-2", "Delete " + t.name) +
      "</div></li>"
    );
  }
  function check(s) {
    var c = s.checkpoint,
      a = c && scores.get(c.testId),
      some = s.topics.filter(function (t) {
        return live(t.ref);
      }).length,
      p = a && a.result.percent,
      ok = a && p >= 70;
    return (
      '<div class="rd-check' +
      (ok ? " is-passed" : "") +
      '"><span class="rd-flag" aria-hidden="true">' +
      ic("flag", 20) +
      "</span><div><strong>Checkpoint quiz</strong><p>" +
      (a
        ? "Last result " + p + "%. " + (ok ? "Passed." : "70% is needed to pass.")
        : c
          ? "8 questions are ready."
          : some
            ? "8 questions about the topics of this stage" +
              (some < s.topics.length
                ? ". It can only ask about " +
                  some +
                  " of the " +
                  s.topics.length +
                  " topics, because the others are not in your documents."
                : ".")
            : "Not possible yet, because no topic of this stage is in your documents.") +
      '</p></div><div class="btn-row">' +
      (c
        ? '<button type="button" class="btn" data-act="take">' +
          (a ? "Take it again" : "Start the quiz") +
          '</button><button type="button" class="btn btn-quiet" data-act="check">New questions</button>'
        : '<button type="button" class="btn" data-act="check"' +
          (some ? "" : " disabled") +
          ">Make the quiz</button>") +
      "</div></div>"
    );
  }
  function where(id) {
    for (var s of map.stages) {
      var k = s.topics.findIndex(function (t) {
        return t.id === id;
      });
      if (k >= 0) return { s: s, k: k, t: s.topics[k], i: map.stages.indexOf(s) };
    }
    return null;
  }
  async function put(focus) {
    await save();
    var y = scrollY;
    draw();
    scrollTo({ top: y, behavior: "instant" });
    var f = focus && view.querySelector(focus);
    if (f) f.focus({ preventScroll: true });
  }
  async function act(k, el) {
    var li = el.closest("[data-topic]"),
      box = el.closest("[data-stage]"),
      x = li && where(li.getAttribute("data-topic")),
      s =
        box &&
        map.stages.filter(function (y) {
          return y.id === box.getAttribute("data-stage");
        })[0],
      i = map.stages.indexOf(s),
      f = function (a) {
        return x
          ? '[data-topic="' + x.t.id + '"] [data-act="' + a + '"]'
          : '[data-stage="' + s.id + '"] [data-act="' + a + '"]';
      };
    if (k === "topic-up" || k === "topic-down") {
      var up = k === "topic-up";
      x.s.topics.splice(x.k, 1);
      if (up) {
        if (x.k) x.s.topics.splice(x.k - 1, 0, x.t);
        else map.stages[x.i - 1].topics.push(x.t);
      } else if (x.k < x.s.topics.length) x.s.topics.splice(x.k + 1, 0, x.t);
      else map.stages[x.i + 1].topics.unshift(x.t);
      await put(f(k));
    }
    if (k === "stage-up" || k === "stage-down") {
      map.stages.splice(i, 1);
      map.stages.splice(k === "stage-up" ? i - 1 : i + 1, 0, s);
      await put(f(k));
    }
    if (k === "edit-topic") {
      edit = x.t.id;
      draw();
    }
    if (k === "edit-stage") {
      edit = s.id;
      draw();
    }
    if (k === "cancel") {
      var id = edit;
      edit = null;
      var n = x && !x.t.name;
      if (n) x.s.topics.splice(x.k, 1);
      await put(
        x
          ? '[data-topic="' + id + '"] [data-act="edit-topic"]'
          : '[data-stage="' + id + '"] [data-act="edit-stage"]'
      );
    }
    if (k === "add-topic") {
      await clear();
      var t = P.topic({});
      s.topics.push(t);
      edit = t.id;
      draw();
    }
    if (k === "add-stage") {
      await clear();
      var g = P.stage({});
      map.stages.push(g);
      edit = g.id;
      await put();
      $("e-name").select();
    }
    if (
      k === "delete-topic" &&
      (await ui.ask({
        title: "Delete this topic?",
        text: ['"' + x.t.name + '" is removed from the roadmap. Your documents and study material stay.'],
        buttons: [{ label: "Delete topic", value: 1, danger: true }]
      }))
    ) {
      x.s.topics.splice(x.k, 1);
      await put();
    }
    if (
      k === "delete-stage" &&
      (await ui.ask({
        title: "Delete this stage?",
        text: [
          '"' + s.name + '" and its ' + C.count(s.topics.length, "topic") + " are removed from the roadmap."
        ],
        buttons: [{ label: "Delete stage", value: 1, danger: true }]
      }))
    ) {
      map.stages.splice(i, 1);
      await put();
    }
    if (
      k === "delete-map" &&
      (await ui.ask({
        title: "Delete this roadmap?",
        text: ['"' + map.title + '" is deleted from this browser. A timetable made from it stays.'],
        buttons: [{ label: "Delete roadmap", value: 1, danger: true }]
      }))
    ) {
      await db.remove("roadmaps", map.id);
      go("#roadmap");
    }
    if (k === "add-missing") {
      var e = P.stage({ name: "More from the document", goal: "Parts that were not in the first draft." });
      map.missing.forEach(function (y) {
        e.topics.push(P.topic({ name: y.name, hours: y.hours, ref: y.ref }));
      });
      map.missing = [];
      map.stages.push(e);
      await put();
      $("st-" + e.id).scrollIntoView();
    }
    if (k === "recheck") {
      var find = await P.finder(),
        n0 = 0;
      for (var y of all(map))
        if (!live(y.ref)) {
          y.ref = await find(y.name, y.keywords);
          if (y.ref) n0++;
        }
      await put();
      ui.toast(
        n0
          ? C.count(n0, "topic") + (n0 === 1 ? " is" : " are") + " covered now."
          : "No new match in your documents.",
        n0 ? "success" : "info"
      );
    }
    if (k === "check") {
      var m = map;
      await work(
        "Writing the checkpoint quiz",
        function (o) {
          return P.checkpoint(m, s, o);
        },
        async function (test) {
          var old = s.checkpoint;
          s.checkpoint = { testId: test.id };
          await db.put("roadmaps", m);
          if (old && !scores.has(old.testId)) await db.remove("tests", old.testId);
          if (map === m) {
            await road(true);
            $("st-" + s.id)
              .querySelector(".rd-check")
              .scrollIntoView({ block: "center" });
          }
          ui.toast(
            "The checkpoint quiz is ready with " + C.count(test.questions.length, "question") + ".",
            "success"
          );
        }
      );
    }
    if (k === "take") {
      var q = await db.get("tests", s.checkpoint.testId);
      if (!q) {
        s.checkpoint = null;
        await put();
        ui.toast("These questions were deleted. Make the quiz again.", "warn");
        return;
      }
      var a = await Q.start(q);
      location.href = SB.url("tests") + "#take=" + a.id;
    }
  }
  /* A new topic without a name is dropped when something else is edited. */
  async function clear() {
    edit = null;
    map.stages.forEach(function (s) {
      s.topics = s.topics.filter(function (t) {
        return t.name;
      });
    });
  }
  async function saved(f) {
    var name = $("e-name").value.replace(/\s+/g, " ").trim();
    if (!name) {
      $("e-name").focus();
      return;
    }
    var id = edit;
    if (f.getAttribute("data-save") === "stage") {
      var s = map.stages.filter(function (x) {
        return x.id === id;
      })[0];
      s.name = name;
      s.goal = $("e-goal").value.trim();
      edit = null;
      await put('[data-stage="' + id + '"] [data-act="edit-stage"]');
      return;
    }
    var x = where(id),
      h = parseFloat($("e-hours").value);
    if (!(h >= 0.25 && h <= 40)) {
      $("e-hours").focus();
      ui.toast("Hours must be between 0.25 and 40.", "warn");
      return;
    }
    var fresh = name !== x.t.name;
    x.t.name = name;
    x.t.hours = Math.round(h * 4) / 4;
    edit = null;
    if (fresh && (!live(x.t.ref) || map.source === "topic")) {
      x.t.keywords = [];
      x.t.ref = await (await P.finder())(name, []);
    }
    await put('[data-topic="' + id + '"] [data-act="edit-topic"]');
  }
  /* Dragging a topic by its handle, also into another stage */
  view.addEventListener("pointerdown", function (e) {
    var grip = e.target.closest("[data-grip]");
    if (!grip || e.button) return;
    e.preventDefault();
    var li = grip.closest("[data-topic]"),
      box = li.getBoundingClientRect(),
      ghost = li.cloneNode(true),
      mark = document.createElement("li"),
      y = e.clientY,
      raf = 0;
    mark.className = "rd-mark";
    ghost.className += " rd-ghost";
    ghost.style.width = box.width + "px";
    ghost.style.left = box.left + "px";
    document.body.appendChild(ghost);
    li.classList.add("is-lifted");
    document.body.classList.add("is-dragging");
    grip.setPointerCapture(e.pointerId);
    function follow() {
      ghost.style.top = y - (e.clientY - box.top) + "px";
      var list = null,
        best = 1e9;
      view.querySelectorAll(".rd-topics").forEach(function (l) {
        var r = l.getBoundingClientRect(),
          d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        if (d < best) {
          best = d;
          list = l;
        }
      });
      if (!list) return;
      var next =
        Array.from(list.children).filter(function (c) {
          if (c === mark || c === li) return false;
          var r = c.getBoundingClientRect();
          return y < r.top + r.height / 2;
        })[0] || null;
      list.insertBefore(mark, next);
    }
    function tickle() {
      var d = y < 130 ? (y - 130) / 6 : y > innerHeight - 90 ? (y - innerHeight + 90) / 6 : 0;
      if (d) {
        scrollBy({ top: d, behavior: "instant" });
        follow();
      }
      raf = requestAnimationFrame(tickle);
    }
    function move(ev) {
      y = ev.clientY;
      follow();
    }
    function end(drop) {
      cancelAnimationFrame(raf);
      grip.removeEventListener("pointermove", move);
      removeEventListener("keydown", key, true);
      ghost.remove();
      li.classList.remove("is-lifted");
      document.body.classList.remove("is-dragging");
      var list = mark.parentNode,
        to = list && list.closest("[data-stage]").getAttribute("data-stage"),
        n = list
          ? Array.from(list.children)
              .filter(function (c) {
                return c !== li;
              })
              .indexOf(mark)
          : -1;
      mark.remove();
      if (!drop || !to) return;
      var x = where(li.getAttribute("data-topic"));
      x.s.topics.splice(x.k, 1);
      map.stages
        .filter(function (s) {
          return s.id === to;
        })[0]
        .topics.splice(n, 0, x.t);
      put().catch(fail);
    }
    function key(ev) {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        end(false);
      }
    }
    grip.addEventListener("pointermove", move);
    grip.addEventListener(
      "pointerup",
      function () {
        end(true);
      },
      { once: true }
    );
    grip.addEventListener(
      "pointercancel",
      function () {
        end(false);
      },
      { once: true }
    );
    addEventListener("keydown", key, true);
    follow();
    tickle();
  });

  /* ================= Timetable: the questions ================= */
  var TIMES = [
      ["m", "Morning", "08:00 to 12:00", [480, 720]],
      ["a", "Afternoon", "13:00 to 17:00", [780, 1020]],
      ["e", "Evening", "18:00 to 22:00", [1080, 1320]],
      ["c", "My own times", "You choose", null]
    ],
    RHYTHM = { 25: 5, 50: 10, 90: 15 };
  function fresh() {
    return {
      source: "",
      id: null,
      topics: [],
      exam: P.add(P.now().day, 28),
      days: [0, 1, 2, 3, 4],
      perDay: 120,
      times: ["e"],
      from: "16:00",
      to: "19:00",
      len: 50,
      buffer: "auto",
      title: ""
    };
  }
  function others(id) {
    return [].concat.apply(
      [],
      tables
        .filter(function (t) {
          return t.id !== id;
        })
        .map(function (t) {
          return t.sessions
            .filter(function (s) {
              return s.status !== "missed";
            })
            .map(function (s) {
              return Object.assign({}, s, { other: true, plan: t.title });
            });
        })
    );
  }
  async function timeForm(mine, change, road) {
    var active = await SB.documents.getActiveId(),
      d = active && docs.get(active);
    if (mine !== turn) return;
    if (!form || change || form.id) form = fresh();
    if (road) form.source = "r:" + road;
    if (change) {
      var st = change.settings,
        w = st.windows,
        known = TIMES.filter(function (x) {
          return (
            x[3] &&
            w.some(function (y) {
              return y[0] === x[3][0] && y[1] === x[3][1];
            })
          );
        });
      form = Object.assign(fresh(), {
        id: change.id,
        source: "t",
        title: change.title,
        exam: st.exam,
        days: st.days.slice(),
        perDay: st.perDay,
        len: st.len,
        buffer: st.buffer,
        times:
          known.length === w.length
            ? known.map(function (x) {
                return x[0];
              })
            : ["c"],
        from: P.clock(w[0][0]),
        to: P.clock(Math.min(1439, w[w.length - 1][1])),
        topics: change.topics.map(function (t) {
          return Object.assign({ on: true }, t);
        })
      });
    }
    var from = change
      ? []
      : maps
          .map(function (m) {
            return ["r:" + m.id, "Roadmap: " + m.title];
          })
          .concat(d ? [["d:" + d.id, "Document: " + d.name]] : [], [["t", "Topics I type"]]);
    if (
      !change &&
      !from.some(function (x) {
        return x[0] === form.source;
      })
    ) {
      form.source = from[0][0];
      form.topics = [];
    }
    if (!change && (road || !form.topics.length || form.loaded !== form.source)) await topics();
    if (mine !== turn) return;
    view.innerHTML =
      (tables.length || change
        ? '<a class="text-link back" href="#timetable' +
          (change ? "=" + change.id : "") +
          '">' +
          ic("arrow-left") +
          "Back to your timetable</a>"
        : "") +
      '<section class="fc-make" aria-labelledby="f-h"><h2 id="f-h">' +
      (change ? "Change the timetable" : "Make a timetable") +
      "</h2>" +
      (change
        ? '<p class="hint">Done and missed sessions stay. Everything that is still planned is arranged again.</p>'
        : "") +
      '<form id="f-form" class="sum-form" novalidate>' +
      (change
        ? ""
        : '<div><label class="field-label" for="f-source">What to cover</label><select class="input" id="f-source">' +
          from
            .map(function (x) {
              return (
                '<option value="' +
                x[0] +
                '"' +
                (x[0] === form.source ? " selected" : "") +
                ">" +
                esc(x[1]) +
                "</option>"
              );
            })
            .join("") +
          "</select></div>") +
      '<div id="f-topics"></div>' +
      '<div class="fc-row"><div><label class="field-label" for="f-exam">Exam or target date</label><input class="input pn-date" id="f-exam" type="date" min="' +
      P.add(P.now().day, 1) +
      '" max="' +
      P.add(P.now().day, 400) +
      '" value="' +
      form.exam +
      '"></div><div><label class="field-label" for="f-per">Hours per day, at most</label><select class="input pn-date" id="f-per">' +
      Array.from({ length: 24 }, function (_, i) {
        return (i + 1) * 30;
      })
        .map(function (x) {
          return (
            '<option value="' +
            x +
            '"' +
            (x === form.perDay ? " selected" : "") +
            ">" +
            P.hours(x) +
            "</option>"
          );
        })
        .join("") +
      '</select></div></div><fieldset class="sum-scope pn-days"><legend class="field-label">Free days</legend><div class="tabs">' +
      K.NAMES.map(function (n, i) {
        return (
          '<label><input type="checkbox" name="day" value="' +
          i +
          '"' +
          (form.days.indexOf(i) >= 0 ? " checked" : "") +
          ' aria-label="' +
          n +
          '"><span aria-hidden="true">' +
          n.slice(0, 3) +
          "</span></label>"
        );
      }).join("") +
      "</div></fieldset>" +
      '<fieldset class="lang-grid pn-times"><legend class="field-label">Preferred times</legend>' +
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
      '</fieldset><div class="pn-own" id="f-own"><label for="f-from">From</label><input class="input" type="time" id="f-from" value="' +
      form.from +
      '"><label for="f-to">to</label><input class="input" type="time" id="f-to" value="' +
      form.to +
      '"></div><div class="fc-row">' +
      radios(
        "len",
        "Session and break",
        [
          [25, "25 min, then 5"],
          [50, "50 min, then 10"],
          [90, "90 min, then 15"]
        ],
        form.len
      ) +
      '<div><label class="field-label" for="f-buffer">Buffer before the date</label><select class="input pn-date" id="f-buffer">' +
      [
        ["auto", "Automatic"],
        [0, "None"],
        [1, "1 free day"],
        [2, "2 free days"],
        [3, "3 free days"],
        [5, "5 free days"]
      ]
        .map(function (x) {
          return (
            '<option value="' +
            x[0] +
            '"' +
            (String(x[0]) === String(form.buffer) ? " selected" : "") +
            ">" +
            x[1] +
            "</option>"
          );
        })
        .join("") +
      '</select></div></div><p class="sum-problem" id="f-problem" role="alert"></p><div class="sum-go"><button type="submit" class="btn">' +
      (change ? "Arrange again" : "Make the timetable") +
      '</button><p class="hint" id="f-plan"></p></div></form></section><div id="p-status"></div>';
    var f = $("f-form");
    rows();
    shape();
    f.addEventListener("change", function (e) {
      var id = e.target.id;
      if (e.target.closest("#f-topics")) {
        rowRead(e.target);
      } else {
        grab();
        if (id === "f-source") {
          form.topics = [];
          topics()
            .then(function () {
              if ($("f-topics")) {
                rows();
                sums();
              }
            })
            .catch(fail);
        }
      }
      shape();
      $("f-problem").textContent = "";
      $("p-status").replaceChildren();
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      grab();
      if ($("f-new") && $("f-new").value.trim())
        addTopic()
          .then(function () {
            plan();
          })
          .catch(fail);
      else plan();
    });
    f.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.id === "f-new") {
        e.preventDefault();
        addTopic().catch(fail);
      }
    });
  }
  async function topics() {
    var k = form.source,
      l = [];
    form.loaded = k;
    if (k[0] === "r") {
      var m = maps.filter(function (x) {
        return x.id === k.slice(2);
      })[0];
      if (!m) return;
      form.title = m.title;
      if (m.deadline > P.now().day) form.exam = m.deadline;
      m.stages.forEach(function (s) {
        s.topics.forEach(function (t) {
          if (!t.done)
            l.push({
              on: true,
              id: t.id,
              name: t.name,
              minutes: Math.round(t.hours * 60),
              ref: live(t.ref) ? t.ref : null,
              stage: s.id,
              stageName: s.name,
              score: null
            });
        });
      });
    }
    if (k[0] === "d") {
      var g = await P.documentTopics(k.slice(2));
      if (!g || form.source !== k) return;
      form.title = g.m.doc.name.replace(/\.[^.]+$/, "");
      l = g.topics.map(function (t) {
        return {
          on: true,
          id: crypto.randomUUID(),
          name: t.name,
          minutes: t.minutes,
          ref: t.ref,
          stage: null,
          score: t.score
        };
      });
    }
    if (k === "t") form.title = "";
    form.topics = l;
    if ($("f-exam")) $("f-exam").value = form.exam;
  }
  function rows() {
    var typed = form.source === "t",
      l = form.topics,
      box = $("f-topics");
    box.innerHTML =
      '<p class="field-label" id="f-th">Topics and study time</p>' +
      (l.length
        ? '<ul class="pn-rows" aria-labelledby="f-th">' +
          l
            .map(function (t, i) {
              return (
                '<li data-row="' +
                i +
                '"><label><input type="checkbox" data-on' +
                (t.on ? " checked" : "") +
                "><span" +
                dir(t.name) +
                ">" +
                esc(t.name) +
                "</span></label><small>" +
                (t.ref
                  ? t.score === null || t.score === undefined
                    ? ""
                    : "Mastery " + t.score + "%"
                  : "Not in your documents") +
                '</small><span class="pn-min"><input class="input" type="number" data-min min="0.25" max="40" step="0.25" value="' +
                num(t.minutes / 60) +
                '" aria-label="Hours for ' +
                esc(t.name) +
                '"> h</span></li>'
              );
            })
            .join("") +
          "</ul>"
        : typed
          ? ""
          : '<p class="hint">Every topic of this roadmap is done.</p>') +
      (typed
        ? '<div class="qz-add"><label class="sr" for="f-new">Add a topic</label><input class="input" id="f-new" maxlength="120" autocomplete="off" placeholder="Type a topic"><button type="button" class="btn btn-quiet" data-act="new-topic">Add</button></div>'
        : "") +
      (l.length
        ? '<p class="hint">' +
          (form.source[0] === "d"
            ? "Estimated from the length of the text: 100 words a minute plus 20 minutes, half for strong topics and a quarter more for weak ones. "
            : "") +
          "Change the hours if you need more or less.</p>"
        : "");
  }
  function rowRead(el) {
    var li = el.closest("[data-row]");
    if (!li) return;
    var t = form.topics[+li.getAttribute("data-row")];
    if (el.hasAttribute("data-on")) t.on = el.checked;
    else {
      var h = parseFloat(el.value);
      if (!(h >= 0.25)) h = 0.25;
      h = Math.min(40, Math.round(h * 4) / 4);
      t.minutes = h * 60;
      el.value = num(h);
    }
  }
  async function addTopic() {
    var n = $("f-new"),
      v = n.value.replace(/\s+/g, " ").trim();
    if (!v) return;
    n.value = "";
    if (
      !form.topics.some(function (t) {
        return t.name.toLowerCase() === v.toLowerCase();
      })
    )
      form.topics.push({
        on: true,
        id: crypto.randomUUID(),
        name: v,
        minutes: 120,
        ref: await (await P.finder())(v, []),
        stage: null,
        score: null
      });
    rows();
    sums();
    $("f-new").focus();
  }
  function grab() {
    var f = $("f-form"),
      on = function (n) {
        return Array.from(f.querySelectorAll("[name=" + n + "]:checked"), function (x) {
          return x.value;
        });
      };
    if ($("f-source")) form.source = $("f-source").value;
    form.exam = $("f-exam").value;
    form.perDay = +$("f-per").value;
    form.days = on("day").map(Number);
    form.times = on("time");
    form.from = $("f-from").value;
    form.to = $("f-to").value;
    form.len = +on("len")[0];
    form.buffer = $("f-buffer").value === "auto" ? "auto" : +$("f-buffer").value;
  }
  function shape() {
    $("f-own").hidden = form.times.indexOf("c") < 0;
    sums();
  }
  function chosen() {
    return form.topics.filter(function (t) {
      return t.on;
    });
  }
  function sums() {
    var l = chosen();
    if ($("f-plan"))
      $("f-plan").textContent = l.length
        ? C.count(l.length, "topic") +
          ", " +
          hrs(
            l.reduce(function (n, t) {
              return n + t.minutes;
            }, 0) / 60
          ) +
          " of study, plus revision. The times are worked out in code, not by AI."
        : "";
  }
  function settings() {
    var w = form.times.map(function (k) {
      var x = TIMES.filter(function (y) {
        return y[0] === k;
      })[0];
      return x[3] || [P.minutes(form.from), P.minutes(form.to)];
    });
    return {
      exam: form.exam,
      days: form.days.slice().sort(),
      perDay: form.perDay,
      windows: w,
      len: form.len,
      rest: RHYTHM[form.len],
      buffer: form.buffer
    };
  }
  function plan(anyway) {
    var say = function (t, id) {
        $("f-problem").textContent = t;
        if (id && $(id)) $(id).focus();
      },
      l = chosen(),
      now = P.now();
    $("p-status").replaceChildren();
    if (!l.length) {
      say(form.source === "t" ? "Add at least one topic." : "Choose at least one topic.", "f-new");
      return;
    }
    if (!form.exam || form.exam <= now.day || P.between(now.day, form.exam) > 400) {
      say("Choose a date between tomorrow and 400 days from now.", "f-exam");
      return;
    }
    if (!form.days.length) {
      say("Choose at least one free day.");
      return;
    }
    if (!form.times.length) {
      say("Choose at least one time of day.");
      return;
    }
    if (
      form.times.indexOf("c") >= 0 &&
      (!form.from || !form.to || P.minutes(form.to) - P.minutes(form.from) < 30)
    ) {
      say("Your own times need an end that is at least 30 minutes after the start.", "f-from");
      return;
    }
    var set = settings(),
      old =
        form.id &&
        tables.filter(function (t) {
          return t.id === form.id;
        })[0],
      busy = others(form.id),
      clean = l.map(function (t) {
        var x = Object.assign({}, t);
        delete x.on;
        return x;
      }),
      run = SB.events.run({
        documentId: null,
        feature: "planner",
        title: "Working out a timetable",
        quiet: true
      }),
      r,
      basis = clean,
      opts = { now: now, fixed: busy, trace: run.code };
    try {
      if (old) {
        r = P.rebuild(Object.assign({}, old, { settings: set, topics: clean }), busy, now, run.code);
        basis = r.topics;
        opts.fixed = r.fixed;
      } else r = P.schedule(clean, set, opts);
      run.note(
        "Needs " +
          P.hours(r.need) +
          ", has " +
          P.hours(r.have) +
          " in " +
          C.count(r.days.study.length, "free day")
      );
      run.end({
        message: r.fits ? C.count(r.sessions.length, "session") + " planned" : P.hours(r.missing) + " missing"
      });
    } catch (e) {
      run.fail(e);
      throw e;
    }
    opts.trace = null; /* the run is over; ideas for more time are worked out without it */
    if (!r.fits && !anyway) {
      short(r, basis, set, opts);
      return;
    }
    if (!r.sessions.length && !old) {
      say("There is no free time before this date, so nothing can be planned.");
      return;
    }
    var row = {
      id: old ? old.id : crypto.randomUUID(),
      title:
        form.title ||
        clean
          .slice(0, 2)
          .map(function (t) {
            return t.name;
          })
          .join(", ") + (clean.length > 2 ? " and more" : ""),
      roadmapId: old ? old.roadmapId : form.source[0] === "r" ? form.source.slice(2) : null,
      createdAt: old ? old.createdAt : Date.now(),
      settings: set,
      topics: clean,
      sessions: old ? r.all : r.sessions,
      note: r.fits
        ? r.how.rev < 2
          ? "There was room for one revision of each topic, not two."
          : ""
        : "This plan is not complete. " + leftOut(r)
    };
    db.put("timetables", row)
      .then(function () {
        form = null;
        go("#timetable=" + row.id);
        ui.toast(C.count(r.sessions.length, "session") + " planned.", "success");
      })
      .catch(fail);
  }
  function leftOut(r) {
    var l = r.left.map(function (x) {
        return x.name + " (" + P.hours(x.min) + (x.min < x.all ? " of " + P.hours(x.all) : "") + ")";
      }),
      t = l.length
        ? "No time was left for: " +
          l.slice(0, 8).join(", ") +
          (l.length > 8 ? " and " + (l.length - 8) + " more" : "") +
          "."
        : "";
    if (r.revise && r.revise.length)
      t +=
        " Without revision: " +
        r.revise.slice(0, 6).join(", ") +
        (r.revise.length > 6 ? " and " + (r.revise.length - 6) + " more" : "") +
        ".";
    return t.trim() || "Some checkpoints did not fit.";
  }
  /* Not enough time: the numbers, and ideas that were tried with the same scheduler */
  function short(r, basis, set, opts) {
    var ideas = P.ideas(basis, set, opts),
      n = r.days.study.length,
      b = r.days.buffer.length,
      box = $("p-status");
    box.innerHTML =
      '<section class="pn-short" aria-labelledby="sh-h"><h2 id="sh-h" tabindex="-1">The time is not enough</h2><dl><div><dt>You need</dt><dd>' +
      P.hours(r.need) +
      "</dd></div><div><dt>You have</dt><dd>" +
      P.hours(r.have) +
      "</dd></div><div><dt>Missing</dt><dd>" +
      P.hours(Math.max(r.missing, (Math.round(r.need / 6) - Math.round(r.have / 6)) * 6)) +
      "</dd></div></dl><p>" +
      (n
        ? "You have " +
          C.count(n, "free day") +
          " to study before " +
          esc(K.long(set.exam)) +
          (b ? ", after keeping " + C.count(b, "day") + " as a buffer" : "") +
          ". The need includes one revision of " +
          P.REVISE +
          " minutes for each topic" +
          (basis.some(function (t) {
            return t.stage;
          })
            ? " and a checkpoint of " + P.CHECK + " minutes for each stage"
            : "") +
          "." +
          (r.need <= r.have
            ? " The total would fit, but breaks and the order of study and revision leave gaps that are too short."
            : r.missing > r.need - r.have + 5
              ? " A little more is missing than the difference, because some free gaps are too short for a session."
              : "")
        : "There is no free day before this date.") +
      "</p>" +
      (ideas.length
        ? "<h3>What would make it fit</h3><ul>" +
          ideas
            .map(function (x, i) {
              return (
                '<li><span dir="auto">' +
                esc(x.text) +
                '</span><button type="button" class="btn btn-ink" data-idea="' +
                i +
                '">Use this</button></li>'
              );
            })
            .join("") +
          "</ul>"
        : "<p>No single change makes it fit. Combine fewer topics with more hours or a later date.</p>") +
      (r.sessions.length
        ? '<p><button type="button" class="btn btn-quiet" data-act="anyway">Plan what fits anyway</button></p>'
        : "") +
      "</section>";
    $("sh-h").focus({ preventScroll: true });
    box.scrollIntoView({ block: "start", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    box.querySelectorAll("[data-idea]").forEach(function (el) {
      el.addEventListener("click", function () {
        var x = ideas[+el.getAttribute("data-idea")],
          s = x.settings || {};
        if (x.cut)
          form.topics.forEach(function (t) {
            if (x.cut.indexOf(t.id) >= 0) t.on = false;
          });
        if (x.factor) {
          var done = form.id
              ? tables.filter(function (t) {
                  return t.id === form.id;
                })[0].sessions
              : [],
            less = new Map(
              P.shrink(basis, x.factor).map(function (t) {
                return [t.id, t.minutes];
              })
            );
          form.topics.forEach(function (t) {
            if (less.has(t.id))
              t.minutes =
                less.get(t.id) +
                done
                  .filter(function (y) {
                    return y.topicId === t.id && y.kind === "learn" && y.status === "done";
                  })
                  .reduce(function (n2, y) {
                    return n2 + y.len;
                  }, 0);
          });
        }
        if (s.perDay) form.perDay = s.perDay;
        if (s.days) form.days = s.days;
        if (s.exam) form.exam = s.exam;
        if (s.buffer !== undefined) form.buffer = s.buffer;
        if (s.windows) {
          form.times = ["c"];
          form.from = "08:00";
          form.to = "22:00";
        }
        plan();
      });
    });
  }

  /* ================= Timetable: week and month ================= */
  function monday(d) {
    return P.add(d, -P.weekday(d));
  }
  function name(s) {
    var t =
        s.topicId &&
        tt.topics.filter(function (x) {
          return x.id === s.topicId;
        })[0],
      g =
        s.stage &&
        tt.topics.filter(function (x) {
          return x.stage === s.stage;
        })[0];
    return t ? t.name : s.kind === "check" ? (g && g.stageName) || "Stage" : "Everything so far";
  }
  function table() {
    var now = P.now(),
      l = tt.sessions,
      plan = l.filter(function (s) {
        return s.status === "planned";
      }),
      done = l.filter(function (s) {
        return s.status === "done";
      }),
      over = plan.filter(function (s) {
        return P.over(s, now);
      }),
      next = plan
        .filter(function (s) {
          return !P.over(s, now);
        })
        .sort(P.order)[0],
      missed = l.filter(function (s) {
        return s.status === "missed" && !s.next && s.date >= P.add(now.day, -60);
      }),
      days = P.between(now.day, tt.settings.exam),
      sum = function (x) {
        return x.reduce(function (n, s) {
          return n + s.len;
        }, 0);
      };
    if (!at) {
      var first = plan.slice().sort(P.order)[0];
      at =
        next &&
        next.date > P.add(monday(now.day), 6) &&
        !l.some(function (s) {
          return s.date <= now.day;
        })
          ? next.date
          : now.day;
      if (!first && l.length) at = l[l.length - 1].date;
    }
    if (
      tt.topics.some(function (t) {
        return urdu(t.name);
      })
    )
      ui.loadUrduFont();
    var kinds = Array.from(
      new Set(
        l.map(function (s) {
          return s.kind;
        })
      )
    );
    view.innerHTML =
      '<div class="pn-bar">' +
      picker(tables, tt, "timetable") +
      '<a class="btn btn-quiet" href="#new-timetable">' +
      ic("plus") +
      'New timetable</a></div><section class="tt-top" aria-labelledby="tt-h"><div class="tt-next"><h2 id="tt-h"' +
      dir(tt.title) +
      ">" +
      esc(tt.title) +
      "</h2>" +
      (next
        ? '<p>Next: <strong dir="auto">' +
          esc(name(next)) +
          "</strong>, " +
          P.KINDS[next.kind].toLowerCase() +
          ", " +
          (next.date === now.day
            ? "today"
            : next.date === P.add(now.day, 1)
              ? "tomorrow"
              : esc(K.long(next.date))) +
          " at " +
          P.clock(next.start) +
          '</p><button type="button" class="btn btn-ink" data-open="' +
          next.id +
          '">Open this session</button>'
        : "<p>" +
          (over.length || missed.length ? "No session is planned ahead." : "Every session is done.") +
          "</p>") +
      "</div><dl><div><dt>Done</dt><dd>" +
      P.hours(sum(done)).replace(/ hours?/, "") +
      "<small> h</small></dd></div><div><dt>Planned</dt><dd>" +
      P.hours(sum(plan)).replace(/ hours?/, "") +
      "<small> h</small></dd></div><div><dt>" +
      (days < 0 ? "Days since the date" : "Days left") +
      "</dt><dd>" +
      Math.abs(days) +
      "</dd></div></dl></section>" +
      (tt.note
        ? '<div class="rd-note">' + ic("info", 22) + '<p dir="auto">' + esc(tt.note) + "</p></div>"
        : "") +
      (over.length
        ? '<div class="rd-note is-ask">' +
          ic("clock", 22) +
          "<p><strong>" +
          C.count(over.length, "session") +
          (over.length === 1 ? " is" : " are") +
          " over and not marked.</strong> Did you do " +
          (over.length === 1 ? "it" : "them") +
          '?</p><div class="btn-row"><button type="button" class="btn btn-quiet" data-act="all-done">All done</button><button type="button" class="btn btn-quiet" data-act="all-missed">All missed, find new times</button></div></div>'
        : "") +
      (missed.length
        ? '<div class="rd-note is-ask">' +
          ic("triangle-alert", 22) +
          "<p><strong>" +
          C.count(missed.length, "missed session") +
          '</strong> without a new time.</p><div class="btn-row"><button type="button" class="btn" data-act="again">Reschedule</button></div></div>'
        : "") +
      '<div id="p-status"></div>' +
      '<div class="tt-bar"><div class="tt-nav">' +
      tool("before", "chevron-left", "Back") +
      tool("after", "chevron-right", "Forward") +
      '<button type="button" class="btn btn-quiet" data-act="today">Today</button><h3 id="tt-label" aria-live="polite"></h3></div><div class="tabs" role="group" aria-label="View"><button type="button" data-mode="week" aria-pressed="' +
      (mode === "week") +
      '">Week</button><button type="button" data-mode="month" aria-pressed="' +
      (mode === "month") +
      '">Month</button></div></div><div id="tt-cal"></div><ul class="tt-key">' +
      kinds
        .map(function (k) {
          return '<li><i class="is-' + k + '"></i>' + P.KINDS[k] + "</li>";
        })
        .join("") +
      '<li><i class="is-done"></i>Done</li><li><i class="is-missed"></i>Missed</li></ul><p class="hint">Drag a session to move it. On a phone, hold it for a moment first. You can also open it and type a new time.</p><div class="btn-row tt-acts"><button type="button" class="btn btn-quiet" data-act="undo"' +
      (back ? "" : " disabled") +
      ">" +
      ic("undo-2") +
      'Undo</button><button type="button" class="btn btn-quiet" data-act="ics">' +
      ic("download") +
      'Calendar file (.ics)</button><button type="button" class="btn btn-quiet" data-act="print">' +
      ic("printer") +
      'Print</button><a class="btn btn-quiet" href="#change=' +
      tt.id +
      '">' +
      ic("settings") +
      'Change or rearrange</a><button type="button" class="btn btn-quiet" data-act="delete-table">' +
      ic("trash-2") +
      "Delete</button></div>";
    calendar();
  }
  var drawn = 0;
  function calendar() {
    var el = $("tt-cal");
    if (!el || !tt) return;
    drawn = el.clientWidth;
    var b = P.days(tt.settings, P.now()).buffer,
      w = mode === "week",
      start = w ? monday(at) : at.slice(0, 8) + "01",
      o = {
        start: start,
        sessions: tt.sessions,
        busy: others(tt.id),
        exam: tt.settings.exam,
        buffer: b.filter(function (d) {
          return !tt.sessions.some(function (s) {
            return s.date === d && s.status === "planned";
          });
        }),
        days: tt.settings.days,
        windows: tt.settings.windows,
        name: name,
        on: {
          open: open,
          move: move,
          week: function (d) {
            at = d;
            mode = "week";
            table();
            $("tt-label").scrollIntoView({ block: "nearest" });
          }
        }
      };
    $("tt-label").textContent = w
      ? K.short(start) + " to " + K.short(P.add(start, 6))
      : P.date(start).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    if (w) K.week(el, o);
    else K.month(el, o);
  }
  new ResizeObserver(function () {
    var el = $("tt-cal");
    if (el && tt && Math.abs(el.clientWidth - drawn) > 2 && !document.body.classList.contains("is-dragging"))
      calendar();
  }).observe(view);
  function keep() {
    back = JSON.stringify(tt.sessions);
  }
  async function store() {
    tt.sessions.sort(P.order);
    await db.put("timetables", tt);
    var i = tables.findIndex(function (t) {
      return t.id === tt.id;
    });
    tables[i] = tt;
    var y = scrollY;
    table();
    scrollTo({ top: y, behavior: "instant" });
  }
  function find(id) {
    return tt.sessions.filter(function (s) {
      return s.id === id;
    })[0];
  }
  async function move(id, d, start) {
    var s = find(id),
      r = P.place(tt, s, d, start, others(tt.id));
    if (r.reason) {
      ui.toast("Not moved. " + r.reason, "warn");
      return false;
    }
    keep();
    s.date = r.date;
    s.start = r.start;
    s.moves = (s.moves || 0) + 1;
    await store();
    ui.toast(
      name(s) +
        " is now on " +
        K.long(s.date) +
        " at " +
        P.clock(s.start) +
        "." +
        (r.note ? " " + r.note : ""),
      r.note && !/nearest/.test(r.note) ? "warn" : "success"
    );
    var b = view.querySelector('.cal-s[data-id="' + id + '"]');
    if (b) b.focus({ preventScroll: true });
    return true;
  }
  /* When all study sessions of a topic are done, the topic is done in the roadmap too. */
  async function reached(ids) {
    if (!tt.roadmapId) return;
    var m = await db.get("roadmaps", tt.roadmapId);
    if (!m) return;
    var n = [];
    all(m).forEach(function (t) {
      if (t.done || ids.indexOf(t.id) < 0) return;
      var l = tt.sessions.filter(function (s) {
          return s.topicId === t.id && s.kind === "learn";
        }),
        min = l
          .filter(function (s) {
            return s.status === "done";
          })
          .reduce(function (x, s) {
            return x + s.len;
          }, 0),
        want = tt.topics.filter(function (x) {
          return x.id === t.id;
        })[0];
      if (want && min >= want.minutes) {
        t.done = true;
        n.push(t.name);
      }
    });
    if (n.length) {
      await db.put("roadmaps", m);
      ui.toast(
        n.join(", ") + (n.length === 1 ? " is" : " are") + " now marked done in your roadmap.",
        "success"
      );
    }
  }
  async function mark(list, status) {
    keep();
    list.forEach(function (s) {
      s.status = status;
    });
    await store();
    if (status === "done")
      await reached(
        list.map(function (s) {
          return s.topicId;
        })
      );
  }
  async function again(ids) {
    keep();
    var r = P.reschedule(tt, ids, others(tt.id));
    await store();
    var t = r.rebuilt
      ? "The days ahead were too full to fit " +
        C.count(r.count, "missed session") +
        " in, so the rest of the plan was arranged again. Undo brings the old one back."
      : r.lost
        ? P.hours(r.lost) +
          " of missed study did not fit before " +
          K.long(tt.settings.exam) +
          '. Use "Change or rearrange" to add time or cut topics.'
        : C.count(r.count, "session") + (r.count === 1 ? " has" : " have") + " a new time.";
    if (r.buffer) t += " " + (r.buffer === 1 ? "One uses a buffer day." : r.buffer + " use buffer days.");
    if (r.moved) t += " " + C.count(r.moved, "later session") + " moved too, to stay after the study.";
    if (r.early)
      t +=
        " In " +
        (r.early === 1 ? "one case" : r.early + " cases") +
        " a revision or quiz now comes before the study is finished, because the days are full.";
    ui.toast(t, r.lost ? "warn" : "success", 10);
  }

  /* One session: details, links, marks and a new time without dragging */
  function open(id) {
    var s = find(id);
    if (!s) return;
    var t =
        s.topicId &&
        tt.topics.filter(function (x) {
          return x.id === s.topicId;
        })[0],
      d = document.createElement("dialog"),
      over = P.over(s),
      n = name(s),
      lk = t ? links(t.ref, s.kind === "learn" ? "summary" : "flashcards") : "",
      said =
        s.status === "done"
          ? "Done."
          : s.status === "missed"
            ? s.next
              ? "Missed. It has a new time."
              : "Missed."
            : over
              ? "It is over and not marked yet."
              : "";
    if (s.kind === "check")
      lk =
        tt.roadmapId &&
        maps.some(function (m) {
          return m.id === tt.roadmapId;
        })
          ? '<a class="btn pn-link" href="#roadmap=' +
            tt.roadmapId +
            "&stage=" +
            s.stage +
            '">Open the checkpoint quiz</a>'
          : "";
    if (s.kind === "final") {
      var c = tt.topics.filter(function (x) {
        return live(x.ref);
      })[0];
      lk = c
        ? '<a class="btn pn-link" href="' +
          SB.url("tests") +
          '" data-doc="' +
          esc(c.ref.documentId) +
          '">Make a practice test</a>'
        : "";
    }
    d.className = "dialog pn-dialog";
    d.setAttribute("aria-labelledby", "d-h");
    d.innerHTML =
      '<p class="pn-kind is-' +
      s.kind +
      '">' +
      P.KINDS[s.kind] +
      '</p><h2 id="d-h"' +
      dir(n) +
      ">" +
      esc(n) +
      "</h2><p>" +
      K.long(s.date) +
      ", " +
      P.clock(s.start) +
      " to " +
      P.clock(s.start + s.len) +
      ", " +
      s.len +
      " minutes. " +
      said +
      '</p><div class="btn-row pn-links">' +
      (lk ||
        '<p class="rd-miss">' +
          ic("triangle-alert") +
          (t
            ? "This topic is not in your documents, so there is no summary, flashcards or quiz."
            : "The roadmap or document of this session was deleted.") +
          "</p>") +
      "</div>" +
      (s.status === "planned"
        ? '<form class="pn-move" method="dialog"><label for="d-date">Date</label><input class="input" id="d-date" type="date" min="' +
          P.now().day +
          '" max="' +
          P.add(tt.settings.exam, -1) +
          '" value="' +
          s.date +
          '"><label for="d-time">Start</label><input class="input" id="d-time" type="time" value="' +
          P.clock(s.start) +
          '"><button class="btn btn-quiet" type="submit">Move</button><p class="sum-problem" id="d-problem" role="alert"></p></form>'
        : "") +
      '<div class="btn-row"><button type="button" class="btn btn-quiet" data-d="close">Close</button>' +
      (s.status === "planned"
        ? '<button type="button" class="btn btn-quiet" data-d="missed">Missed</button><button type="button" class="btn" data-d="done">Done</button>'
        : s.next
          ? ""
          : (s.status === "missed"
              ? '<button type="button" class="btn" data-d="again">Find a new time</button>'
              : "") +
            '<button type="button" class="btn btn-quiet" data-d="planned">Not ' +
            s.status +
            " after all</button>") +
      "</div>";
    document.body.appendChild(d);
    d.showModal();
    d.addEventListener("close", function () {
      d.remove();
      var b = view.querySelector('.cal-s[data-id="' + id + '"]');
      if (b) b.focus({ preventScroll: true });
    });
    d.addEventListener("submit", function (e) {
      e.preventDefault();
      var k = d.querySelector("#d-date").value,
        h = d.querySelector("#d-time").value;
      if (!k || !h) return;
      var r = P.place(tt, s, k, P.minutes(h), others(tt.id));
      if (r.reason) {
        d.querySelector("#d-problem").textContent = r.reason;
        return;
      }
      d.close();
      move(id, k, P.minutes(h)).catch(fail);
    });
    d.addEventListener("click", function (e) {
      if (e.target === d) d.close();
      if (e.target.closest('a[href^="#"]')) {
        d.close();
        return;
      }
      var b = e.target.closest("[data-d]"),
        k = b && b.getAttribute("data-d");
      if (!k) return;
      d.close();
      if (k === "done") mark([s], "done").catch(fail);
      if (k === "planned") {
        if (P.clash(s, s.date, s.start, tt.sessions.concat(others(tt.id))))
          ui.toast("Another session is at that time now.", "warn");
        else mark([s], "planned").catch(fail);
      }
      if (k === "again") again([id]).catch(fail);
      if (k === "missed")
        mark([s], "missed")
          .then(async function () {
            if (
              await ui.ask({
                title: "Find a new time?",
                text: ["Study Buddy puts it in the first free time that fits, after today's other sessions."],
                buttons: [{ label: "Find a new time", value: 1, main: true }]
              })
            )
              await again([id]);
          })
          .catch(fail);
    });
  }

  /* ================= Calendar file and print ================= */
  function about(s) {
    var t =
        s.topicId &&
        tt.topics.filter(function (x) {
          return x.id === s.topicId;
        })[0],
      r = t && live(t.ref);
    return {
      title: P.KINDS[s.kind] + ": " + name(s),
      text:
        (r
          ? "Material: " + r.name + ", " + t.ref.label + ". "
          : t
            ? "This topic is not in your documents. "
            : "") +
        (s.kind === "revise"
          ? "Go through your flashcards, then answer a short quiz."
          : s.kind === "learn"
            ? "Read the summary, then make flashcards."
            : "Answer the questions without your notes.")
    };
  }
  function ics() {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([P.ics(tt, about)], { type: "text/calendar;charset=utf-8" }));
    a.download =
      (tt.title
        .replace(/[^\p{L}\p{N} _.-]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60) || "Study") + " timetable.ics";
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
    }, 4000);
    ui.toast("Calendar file saved. Open it with your calendar app to import the sessions.", "success");
  }
  function paper() {
    var l = tt.sessions
        .filter(function (s) {
          return s.status !== "missed";
        })
        .sort(P.order),
      weeks = new Map();
    l.forEach(function (s) {
      var k = monday(s.date);
      if (!weeks.has(k)) weeks.set(k, []);
      weeks.get(k).push(s);
    });
    $("p-print").innerHTML =
      "<h2" +
      dir(tt.title) +
      ">" +
      esc(tt.title) +
      "</h2><p>Target date: " +
      K.long(tt.settings.exam) +
      ". " +
      C.count(l.length, "session") +
      ", " +
      P.hours(
        l.reduce(function (n, s) {
          return n + s.len;
        }, 0)
      ) +
      ".</p>" +
      Array.from(weeks, function (w) {
        var last = "";
        return (
          "<table><caption>Week of " +
          K.short(w[0]) +
          '</caption><thead><tr><th scope="col">Day</th><th scope="col">Time</th><th scope="col">Session</th><th scope="col">Done</th></tr></thead><tbody>' +
          w[1]
            .map(function (s) {
              var d = P.date(s.date).toLocaleDateString("en-GB", {
                  weekday: "short",
                  day: "numeric",
                  month: "short"
                }),
                same = d === last;
              last = d;
              return (
                "<tr><td>" +
                (same ? "" : d) +
                "</td><td>" +
                P.clock(s.start) +
                " to " +
                P.clock(s.start + s.len) +
                '</td><td dir="auto"><strong>' +
                esc(name(s)) +
                "</strong>, " +
                P.KINDS[s.kind].toLowerCase() +
                '</td><td><span class="pn-box">' +
                (s.status === "done" ? ic("check", 14) : "") +
                "</span></td></tr>"
              );
            })
            .join("") +
          "</tbody></table>"
        );
      }).join("");
    var old = document.title;
    document.title = tt.title + " timetable";
    addEventListener(
      "afterprint",
      function () {
        document.title = old;
      },
      { once: true }
    );
    window.print();
  }

  /* ================= AI work, one job at a time ================= */
  function working() {
    var b = $("p-status");
    if (!b || !job) return;
    b.innerHTML =
      '<div class="sum-now"><div class="spinner"></div><div><strong id="p-now" role="status">' +
      esc(job.text) +
      '</strong></div><button type="button" class="btn btn-quiet" id="p-stop">Stop</button></div>';
    $("p-stop").addEventListener("click", function () {
      if (job) job.control.abort();
    });
    if ($("rm-form")) $("rm-form").inert = true;
    view.querySelectorAll('[data-act="check"]').forEach(function (x) {
      x.disabled = true;
    });
  }
  async function work(text, run, then) {
    if (job) return;
    job = { control: new AbortController(), text: text };
    working();
    if ($("p-status")) $("p-status").scrollIntoView({ block: "center" });
    var error = null,
      r;
    try {
      r = await run({
        signal: job.control.signal,
        onStep: function (t) {
          if (!job) return;
          job.text = t;
          if ($("p-now")) $("p-now").textContent = t;
        }
      });
    } catch (e) {
      error = e;
      if (!e.code) console.error(e);
    }
    job = null;
    if ($("rm-form")) $("rm-form").inert = false;
    var b = $("p-status");
    if (!error) {
      if (b) b.replaceChildren();
      await then(r);
      return;
    }
    if (map) {
      draw();
      b = $("p-status");
    }
    if (!b) {
      if (error.code !== "cancelled") ui.toast(error.message, "error");
      return;
    }
    var st = ai.errorState(error, function () {
      work(text, run, then).catch(fail);
    });
    if (error.code === "cancelled") {
      st.kind = "empty";
      st.icon = "pause";
      st.title = "Stopped";
      st.text = "Nothing was changed.";
    }
    ui.state(b, st);
  }

  /* ================= Around it ================= */
  function go(h) {
    if (location.hash === h) route();
    else location.hash = h;
  }
  view.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"),
      k = b && b.getAttribute("data-act"),
      g = e.target.closest("[data-goto]"),
      m = e.target.closest("[data-mode]"),
      o = e.target.closest("[data-open]");
    if (g) {
      var s = $("st-" + g.getAttribute("data-goto"));
      s.scrollIntoView({ behavior: ui.reducedMotion() ? "auto" : "smooth" });
    }
    if (m) {
      mode = m.getAttribute("data-mode");
      view.querySelectorAll("[data-mode]").forEach(function (x) {
        x.setAttribute("aria-pressed", String(x === m));
      });
      calendar();
    }
    if (o) open(o.getAttribute("data-open"));
    if (!k) return;
    if (k === "new-topic") {
      addTopic().catch(fail);
      return;
    }
    if (k === "anyway") {
      plan(true);
      return;
    }
    if (map) {
      act(k, b).catch(fail);
      return;
    }
    if (!tt) return;
    if (k === "before" || k === "after") {
      var n = k === "after" ? 1 : -1;
      if (mode === "week") at = P.add(at, 7 * n);
      else {
        var d = P.date(at.slice(0, 8) + "01");
        d.setMonth(d.getMonth() + n);
        at = P.key(d);
      }
      calendar();
    }
    if (k === "today") {
      at = P.now().day;
      calendar();
    }
    if (k === "ics") ics();
    if (k === "print") paper();
    if (k === "undo" && back) {
      tt.sessions = JSON.parse(back);
      back = null;
      store().catch(fail);
    }
    var late = tt.sessions.filter(function (x) {
      return x.status === "planned" && P.over(x);
    });
    if (k === "all-done") mark(late, "done").catch(fail);
    if (k === "all-missed")
      again(
        late.map(function (x) {
          return x.id;
        })
      ).catch(fail);
    if (k === "again")
      again(
        tt.sessions
          .filter(function (x) {
            return x.status === "missed" && !x.next;
          })
          .map(function (x) {
            return x.id;
          })
      ).catch(fail);
    if (k === "delete-table")
      ui.ask({
        title: "Delete this timetable?",
        text: [
          '"' +
            tt.title +
            '" and its ' +
            C.count(tt.sessions.length, "session") +
            " are deleted from this browser. Sessions you imported into a calendar app stay there."
        ],
        buttons: [{ label: "Delete timetable", value: 1, danger: true }]
      })
        .then(async function (y) {
          if (y) {
            await db.remove("timetables", tt.id);
            go("#timetable");
          }
        })
        .catch(fail);
  });
  view.addEventListener("change", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-pick")) go("#" + t.getAttribute("data-pick") + "=" + t.value);
    if (!map) return;
    if (t.hasAttribute("data-done")) {
      var x = where(t.closest("[data-topic]").getAttribute("data-topic"));
      x.t.done = t.checked;
      put('[data-topic="' + x.t.id + '"] [data-done]').catch(fail);
    }
    if (t.hasAttribute("data-deadline") && t.value) {
      map.deadline = t.value;
      put("[data-deadline]").catch(fail);
    }
  });
  view.addEventListener("submit", function (e) {
    if (e.target.hasAttribute("data-save")) {
      e.preventDefault();
      saved(e.target).catch(fail);
    }
  });
  view.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && edit && e.target.closest(".rd-edit")) act("cancel", e.target).catch(fail);
  });
  addEventListener("hashchange", function () {
    route().then(function () {
      var s = /&stage=([\w-]+)/.exec(location.hash);
      if (s)
        setTimeout(function () {
          if ($("st-" + s[1]))
            $("st-" + s[1])
              .querySelector(".rd-check")
              .scrollIntoView({ block: "center" });
        }, 80);
    });
    if (!/&stage/.test(location.hash)) scrollTo(0, 0);
  });
  addEventListener("beforeunload", function (e) {
    if (job) e.preventDefault();
  });
  document.addEventListener("sb:active-document", function () {
    if ($("rm-form") || ($("f-form") && !form.id)) {
      if (!job) route();
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || job || edit || document.querySelector("dialog[open]") || !(map || tt)) return;
    var a = at,
      u = back,
      was = JSON.stringify(tt && tt.sessions);
    route().then(function () {
      if (tt && was === JSON.stringify(tt.sessions)) {
        at = a;
        back = u;
        table();
      }
    });
  });
  ui.state(view, { kind: "loading", title: "Loading your plans" });
  route();
})(window.StudyBuddy);
