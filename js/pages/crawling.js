/* Crawling page: the history of every crawl, with its report and replay, and of AI activity. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    C = SB.crawl,
    esc = ui.escape,
    main = document.getElementById("main"),
    mode = "crawls",
    opened = null,
    seen = "",
    known = "";
  main.innerHTML =
    '<div id="h-list"><header class="set-head"><h1>Crawling</h1><p>Every time Study Buddy went through one of your documents, what it found and what it skipped. It only reads files you upload, never the internet.</p></header>' +
    '<div class="tabs h-tabs" role="group" aria-label="Show"><button type="button" data-mode="crawls" aria-pressed="true">Document crawls</button><button type="button" data-mode="runs" aria-pressed="false">AI activity</button></div><div id="h-body"></div></div><div id="h-report" hidden></div>';
  function $(id) {
    return document.getElementById(id);
  }
  function date(t) {
    return new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  }
  var STATUS = {
      ready: ["Finished", "ok"],
      queued: ["Waiting to start", "busy"],
      processing: ["Crawling now", "busy"],
      waiting: ["Needs attention", "warn"],
      failed: ["Failed", "bad"]
    },
    RUN = {
      done: ["Finished", "ok"],
      running: ["Running", "busy"],
      failed: ["Failed", "bad"],
      cancelled: ["Cancelled", "warn"]
    };
  function total(o) {
    return Object.keys(o || {}).reduce(function (s, k) {
      return s + o[k];
    }, 0);
  }

  async function draw() {
    var body = $("h-body");
    try {
      var docs = (await db.getAll("documents")).sort(function (a, b) {
          return b.createdAt - a.createdAt;
        }),
        names = new Map(
          docs.map(function (d) {
            return [d.id, d.name];
          })
        ),
        html,
        sig;
      if (mode === "crawls") {
        if (!docs.length) {
          seen = "";
          ui.state(body, {
            kind: "empty",
            icon: "scan-text",
            title: "No crawls yet",
            text: "Upload a document. Its crawl appears here, with a report you can open and replay.",
            actions: [{ label: "Open Library", href: SB.url("library") }]
          });
          return;
        }
        html = docs
          .map(function (d) {
            var s = STATUS[d.status] || STATUS.ready,
              busy = s[1] === "busy",
              facts = [
                date(d.createdAt),
                d.pages ? C.count(d.pages, d.unit === "image" ? "picture" : d.unit || "page") : "",
                d.words ? C.count(d.words, "word") : "",
                d.chunks ? C.count(d.chunks, "chunk") : "",
                d.embedded ? C.count(d.embedded, "embedding") : "",
                total(d.spent) ? C.time(total(d.spent)) : ""
              ]
                .filter(Boolean)
                .join(", ");
            return (
              '<li class="hist" data-id="' +
              esc(d.id) +
              '"><div><h2>' +
              esc(d.name) +
              "</h2><p>" +
              esc(facts) +
              "</p>" +
              (d.error
                ? "<p>" + esc(d.error.message) + "</p>"
                : d.unread
                  ? "<p>" + C.count(d.unread, "picture") + " not read</p>"
                  : "") +
              '</div><span class="doc-status is-' +
              s[1] +
              '">' +
              s[0] +
              '</span><div class="btn-row">' +
              (busy
                ? '<button type="button" class="btn" data-go="watch">Watch live<span class="sr">: ' +
                  esc(d.name) +
                  "</span></button>"
                : '<a class="btn" href="#crawl=' +
                  encodeURIComponent(d.id) +
                  '">Open report<span class="sr">: ' +
                  esc(d.name) +
                  '</span></a><button type="button" class="btn btn-quiet" data-go="replay">' +
                  SB.icon("rotate-ccw", 18) +
                  'Replay<span class="sr">: ' +
                  esc(d.name) +
                  "</span></button>") +
              "</div></li>"
            );
          })
          .join("");
      } else {
        var runs = (await db.getAll("runs")).sort(function (a, b) {
          return b.startedAt - a.startedAt;
        });
        if (!runs.length) {
          seen = "";
          ui.state(body, {
            kind: "empty",
            icon: "bot",
            title: "No AI activity yet",
            text: "When a feature writes something from your documents, it is listed here with the chunks it used."
          });
          return;
        }
        html = runs
          .map(function (r) {
            /* A run that never ended was cut off, for example because the page was closed. */
            var s =
              r.status === "running" && Date.now() - r.startedAt > 600000
                ? ["Not finished", "warn"]
                : RUN[r.status];
            return (
              '<li class="hist" data-id="' +
              esc(r.documentId) +
              '" data-run="' +
              esc(r.id) +
              '"><div><h2>' +
              esc(r.title) +
              "</h2><p>" +
              esc(
                [
                  names.get(r.documentId),
                  date(r.startedAt),
                  r.counts.chunksUsed ? C.count(r.counts.chunksUsed, "chunk") + " used" : "",
                  r.endedAt ? C.time(r.endedAt - r.startedAt) : ""
                ]
                  .filter(Boolean)
                  .join(", ")
              ) +
              "</p>" +
              (r.status === "failed" ? "<p>" + esc(r.message) + "</p>" : "") +
              '</div><span class="doc-status is-' +
              s[1] +
              '">' +
              s[0] +
              '</span><div class="btn-row"><button type="button" class="btn btn-quiet" data-go="replay">' +
              SB.icon("rotate-ccw", 18) +
              'Replay<span class="sr">: ' +
              esc(r.title) +
              "</span></button></div></li>"
            );
          })
          .join("");
      }
      sig = mode + html;
      if (sig === seen) return;
      seen = sig;
      /* Keep the keyboard position when the list changes. */
      var at = document.activeElement,
        li = at && at.closest && at.closest(".hist"),
        id = li && (li.getAttribute("data-run") || li.getAttribute("data-id"));
      body.innerHTML = '<ul class="docs">' + html + "</ul>";
      if (id) {
        var again = body.querySelector('[data-run="' + id + '"] .btn, [data-id="' + id + '"] .btn');
        if (again) again.focus({ preventScroll: true });
      }
    } catch (e) {
      console.error(e);
      seen = "";
      ui.state(body, {
        kind: "error",
        title: "The history could not be loaded",
        text: e.message,
        actions: [{ label: "Try again", onClick: draw }]
      });
    }
  }
  async function route() {
    var m = /^#crawl=([^&]+)/.exec(location.hash),
      id = m ? SB.ui.fromHash(m[1]) : null,
      view = $("h-report");
    $("h-list").hidden = !!id;
    view.hidden = !id;
    opened = id;
    if (!id) {
      document.title = "Crawling | Study Buddy";
      view.replaceChildren();
      draw();
      return;
    }
    ui.state(view, { kind: "loading", title: "Preparing the report" });
    var back = '<a class="text-link back" href="#">' + SB.icon("arrow-left", 18) + "All crawls</a>";
    try {
      var body = document.createElement("div"),
        r = await SB.panel.renderReport(body, id, 2);
      if (opened !== id) return;
      if (!r) {
        ui.state(view, {
          kind: "error",
          title: "This crawl is no longer saved",
          text: "Its document may have been deleted.",
          actions: [{ label: "All crawls", href: "#" }]
        });
        return;
      }
      view.innerHTML =
        back +
        '<header class="reader-head"><div></div><div><h1>' +
        esc(r.doc.name) +
        "</h1><p>Crawled on " +
        esc(date(r.startedAt)) +
        ", " +
        STATUS[r.doc.status || "ready"][0].toLowerCase() +
        ".</p></div></header>";
      view.appendChild(body);
      known = [r.doc.status, r.doc.unread, r.doc.choice].join();
      document.title = "Crawl of " + r.doc.name + " | Study Buddy";
    } catch (e) {
      console.error(e);
      ui.state(view, {
        kind: "error",
        title: "The report could not be loaded",
        text: e.message,
        actions: [
          { label: "Try again", onClick: route },
          { label: "All crawls", href: "#" }
        ]
      });
    }
  }
  main.addEventListener("click", function (e) {
    var m = e.target.closest("[data-mode]"),
      g = e.target.closest("[data-go]"),
      r = e.target.closest("[data-replay]");
    if (m) {
      mode = m.getAttribute("data-mode");
      main.querySelectorAll("[data-mode]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(b === m));
      });
      draw();
    }
    if (g) {
      var li = g.closest(".hist"),
        id = li.getAttribute("data-id"),
        run = li.getAttribute("data-run");
      if (g.getAttribute("data-go") === "watch") SB.panel.open({ documentId: id });
      else SB.panel.replay(id, run);
    }
    if (r) SB.panel.replay(r.getAttribute("data-replay"));
  });
  var timer = 0;
  SB.events.onDocument(function () {
    clearTimeout(timer);
    timer = setTimeout(async function () {
      if (!opened) {
        draw();
        return;
      }
      /* An open report follows its document when pictures are read or skipped. */
      var d = await db.get("documents", opened).catch(function () {
          return null;
        }),
        now = d ? [d.status, d.unread, d.choice].join() : "";
      if (d && known && now !== known && !/^(queued|processing)$/.test(d.status)) route();
      if (d) known = known && /^(queued|processing)$/.test(d.status) ? "busy" : now;
    }, 150);
  });
  addEventListener("hashchange", function () {
    route();
    scrollTo(0, 0);
  });
  route();
})(window.StudyBuddy);
