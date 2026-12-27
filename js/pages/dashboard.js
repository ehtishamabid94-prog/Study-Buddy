/* Dashboard: today's plan, cards due, next date, mastery and recent documents. Every number comes from your saved data. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    A = SB.agent,
    M = SB.mastery,
    P = SB.planner,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main"),
    turn = 0;
  main.innerHTML = '<div id="d-view"></div>';
  var view = document.getElementById("d-view");
  function $(id) {
    return document.getElementById(id);
  }
  function dir(t) {
    return ' dir="auto"' + (/[\u0600-\u06ff]/.test(t) ? ' class="is-urdu"' : "");
  }
  function ago(t) {
    var d = P.between(P.key(new Date(t)), P.now().day);
    return d <= 0
      ? "today"
      : d === 1
        ? "yesterday"
        : d < 30
          ? d + " days ago"
          : "on " +
            new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  async function draw() {
    var mine = ++turn,
      f,
      state;
    try {
      f = await A.facts();
      state = await db.getMeta("agent-state");
    } catch (e) {
      console.error(e);
      if (mine === turn)
        ui.state(view, {
          kind: "error",
          title: "Your data could not be read",
          text: e.message,
          actions: [{ label: "Try again", onClick: draw }]
        });
      return;
    }
    if (mine !== turn) return;
    var docs = Array.from(f.docs.values()).sort(function (a, b) {
        return Math.max(b.openedAt || 0, b.createdAt) - Math.max(a.openedAt || 0, a.createdAt);
      }),
      h = new Date().getHours(),
      hello = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    if (!docs.length) {
      view.innerHTML = '<header class="db-hello"><h1>' + hello + '</h1></header><div id="d-empty"></div>';
      ui.state($("d-empty"), {
        kind: "empty",
        icon: "file-text",
        title: "Start with your first document",
        text: "Upload your notes or a PDF. Your plan, cards, mastery and dates appear here as soon as there is real data.",
        actions: [{ label: "Open Library", href: SB.url("library") }]
      });
      return;
    }
    var wait = f.changes.filter(function (c) {
        return c.status === "proposed";
      }).length,
      dates = A.dates(f),
      next = dates[0],
      times = f.attempts
        .filter(function (a) {
          return a.submittedAt;
        })
        .map(function (a) {
          return a.submittedAt;
        })
        .concat(
          f.reviews.map(function (r) {
            return r.at;
          })
        ),
      streak = M.streak(times),
      more = [];
    /* Mastery for the subjects first, then for other recent documents */
    var list = f.subjects
      .filter(function (s) {
        return s.m;
      })
      .map(function (s) {
        return { name: s.name, m: s.m };
      });
    for (var d of docs) {
      if (list.length > 3) break;
      if (
        f.subjects.some(function (s) {
          return s.documentId === d.id;
        })
      )
        continue;
      if (
        !f.attempts.concat(f.reviews).some(function (x) {
          return x.documentId === d.id;
        })
      )
        continue;
      /* nothing measured yet, so its text is not loaded */ var m = await M.load(d.id);
      if (m && m.evidence.length) list.push({ name: d.name.replace(/\.[^.]+$/, ""), m: m });
    }
    if (mine !== turn) return;
    if (
      list.concat(docs).some(function (x) {
        return /[\u0600-\u06ff]/.test(x.name);
      })
    )
      ui.loadUrduFont();
    view.innerHTML =
      '<header class="db-hello"><h1>' +
      hello +
      "</h1><p>" +
      new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) +
      (streak.days
        ? ". " + C.count(streak.days, "day") + " in a row" + (streak.today ? "" : ", study today to keep it")
        : "") +
      "</p></header>" +
      '<section class="td" id="d-today" aria-label="Today\'s plan"></section>' +
      (wait
        ? '<a class="db-agent" href="' +
          SB.url("agent") +
          '">' +
          SB.icon("bot", 24) +
          "<span><strong>" +
          C.count(wait, "suggestion") +
          "</strong> from your agent " +
          (wait === 1 ? "waits" : "wait") +
          " for you</span>" +
          SB.icon("arrow-right", 20) +
          "</a>"
        : f.profile
          ? ""
          : '<a class="db-agent" href="' +
            SB.url("agent") +
            '">' +
            SB.icon("bot", 24) +
            "<span><strong>Set up your agent</strong> with your subjects and dates, and it plans your days</span>" +
            SB.icon("arrow-right", 20) +
            "</a>") +
      '<div class="db-two"><section class="db-due" aria-labelledby="d-dh"><h2 id="d-dh">Cards due</h2><p class="db-big">' +
      f.due.review +
      "</p><p>" +
      (f.due.review ? "to review today" : "Nothing to review today") +
      (f.due.fresh ? ", and " + C.count(f.due.fresh, "new card") + " to learn" : "") +
      ".</p>" +
      (f.due.total
        ? '<a class="btn btn-ink" href="' + SB.url("flashcards") + '#study=due">Study now</a>'
        : '<a class="btn btn-ink" href="' + SB.url("flashcards") + '">Open Flashcards</a>') +
      '</section><section class="db-date" aria-labelledby="d-eh"><h2 id="d-eh">Next exam</h2>' +
      (next
        ? '<p class="db-big">' +
          next.left +
          "<small>" +
          (next.left === 1 ? " day" : " days") +
          "</small></p><p><strong" +
          dir(next.name) +
          ">" +
          esc(next.name) +
          "</strong>, " +
          P.date(next.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) +
          ".</p>" +
          (dates.length > 1
            ? "<p>Then " +
              dates
                .slice(1, 3)
                .map(function (x) {
                  return '<span dir="auto">' + esc(x.name) + "</span>, " + A.day(x.date);
                })
                .join("; ") +
              ".</p>"
            : "") +
          '<a class="btn btn-ink" href="' +
          SB.url("planner") +
          '#timetable">Open Planner</a>'
        : '<p>No date is set. Add one in the AI Agent or the Planner.</p><a class="btn btn-ink" href="' +
          SB.url("planner") +
          '#new-timetable">Set a date</a>') +
      "</section></div>" +
      '<div class="db-two is-wide"><section aria-labelledby="d-mh"><h2 id="d-mh">Mastery</h2>' +
      (list.length
        ? '<ul class="db-mastery">' +
          list
            .slice(0, 5)
            .map(function (x) {
              var o = x.m.overall,
                n = x.m.topics.filter(function (t) {
                  return !t.old;
                }).length,
                g = x.m.gaps[0];
              return (
                "<li><h3" +
                dir(x.name) +
                ">" +
                esc(x.name) +
                "</h3>" +
                (o === null ? "<strong>Not enough data yet</strong>" : "<strong>" + o + "%</strong>") +
                '<span class="pg-bar" aria-hidden="true">' +
                (o === null ? "" : '<i style="width:' + o + '%"></i>') +
                "</span><p>" +
                x.m.judged.length +
                " of " +
                C.count(n, "topic") +
                " judged" +
                (g ? '. Weakest: <span dir="auto">' + esc(g.name) + "</span>" : "") +
                "</p></li>"
              );
            })
            .join("") +
          '</ul><a class="text-link" href="' +
          SB.url("progress") +
          '">See your progress</a>'
        : '<p>There are no answers yet. <a class="text-link" href="' +
          SB.url("tests") +
          '">Take a quiz</a> to see how well you know your topics.</p>') +
      "</section>" +
      '<section aria-labelledby="d-rh"><h2 id="d-rh">Recent documents</h2><ul class="db-docs">' +
      docs
        .slice(0, 5)
        .map(function (x) {
          return (
            '<li><button type="button" data-doc="' +
            x.id +
            '">' +
            SB.icon("file-text", 22) +
            "<span><strong" +
            dir(x.name) +
            ">" +
            esc(x.name) +
            "</strong><small>Added " +
            ago(x.createdAt) +
            (f.dueBy.get(x.id) ? ", " + C.count(f.dueBy.get(x.id), "card") + " due" : "") +
            "</small></span>" +
            (x.id === f.active ? "<em>Active</em>" : "") +
            "</button></li>"
          );
        })
        .join("") +
      '</ul><a class="text-link" href="' +
      SB.url("library") +
      '">All documents</a></section></div>';
    SB.todayView.draw($("d-today"), f, draw);
  }
  view.addEventListener("click", function (e) {
    var b = e.target.closest("[data-doc]");
    if (b)
      SB.documents
        .setActive(b.getAttribute("data-doc"))
        .then(function () {
          location.href = SB.url("summary");
        })
        .catch(function (x) {
          ui.toast(x.message, "error");
        });
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) draw();
  });
  document.addEventListener("sb:active-document", draw);
  SB.events.onDocument(function () {
    clearTimeout(draw.t);
    draw.t = setTimeout(draw, 400);
  });
  ui.state(view, { kind: "loading", title: "Reading your data" });
  draw();
})(window.StudyBuddy);
