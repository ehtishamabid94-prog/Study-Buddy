/* Study Buddy agent watch: runs on every app page while the website is open.
   It only compares a short signature of your data. When something changed, such as a new test result, a missed
   session or a new day, it loads the agent and lets it look once. Nothing runs while the website is closed. */
(function (SB) {
  "use strict";
  var W = (SB.agentWatch = {}),
    db = SB.db,
    root = document.documentElement.getAttribute("data-root") || "",
    FIRST = 5000,
    EVERY = 45000,
    PAUSE = 2 * 60000,
    loading = null;
  W.NEEDS = ["source", "cards", "quiz", "mastery", "planner", "adaptive", "revise", "agent"];
  function key(d) {
    return (
      d.getFullYear() +
      "-" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0")
    );
  }
  /* What the agent reacts to. Its own proposals are not part of it. */
  W.signature = async function () {
    var r = await Promise.all([
        db.getMeta("agent-profile"),
        db.getAll("attempts"),
        db.getAll("timetables"),
        db.getAll("documents")
      ]),
      now = new Date(),
      day = key(now),
      min = now.getHours() * 60 + now.getMinutes(),
      done = r[1].filter(function (a) {
        return a.status === "done";
      }),
      last = done.reduce(function (n, a) {
        return Math.max(n, a.submittedAt || 0);
      }, 0),
      missed = 0,
      over = 0;
    r[2].forEach(function (t) {
      t.sessions.forEach(function (s) {
        if (s.status === "missed" && !s.next) missed++;
        if (s.status === "planned" && (s.date < day || (s.date === day && s.start + s.len <= min))) over++;
      });
    });
    return r[0]
      ? {
          profile: r[0].updatedAt,
          day: day,
          tests: done.length + ":" + last,
          missed: missed,
          over: over,
          plans: r[2]
            .map(function (t) {
              return t.id.slice(0, 6) + t.settings.exam;
            })
            .sort()
            .join(),
          docs: r[3].filter(function (d) {
            return d.status === "ready";
          }).length
        }
      : null;
  };
  W.changed = function (a, b) {
    if (!a || !b) return ["first"];
    return Object.keys(b).filter(function (k) {
      return a[k] !== b[k] && !((k === "missed" || k === "over") && b[k] < a[k]);
    });
  };
  W.load = function () {
    return (loading =
      loading ||
      W.NEEDS.reduce(function (p, n) {
        return p.then(function () {
          if (SB[{ agent: "agent" }[n] || n]) return;
          return new Promise(function (ok, no) {
            var s = document.createElement("script");
            s.src = root + "js/shared/" + n + ".js";
            s.onload = ok;
            s.onerror = function () {
              s.remove();
              loading = null;
              no(new Error("The agent could not be loaded."));
            };
            document.head.appendChild(s);
          });
        });
      }, Promise.resolve()));
  };
  /* A small number at "AI Agent" in the menu: suggestions that wait for you */
  W.badge = async function () {
    var n = (await db.getAll("changes")).filter(function (c) {
      return c.status === "proposed";
    }).length;
    document
      .querySelectorAll('.side-link[href$="agent.html"], .menu-link[href$="agent.html"]')
      .forEach(function (a) {
        var b = a.querySelector(".ag-badge");
        if (!n) {
          if (b) b.remove();
          return;
        }
        if (!b) {
          b = document.createElement("b");
          b.className = "ag-badge";
          a.appendChild(b);
        }
        b.innerHTML = n + '<span class="sr"> ' + (n === 1 ? "suggestion" : "suggestions") + "</span>";
      });
    return n;
  };
  async function look() {
    if (
      document.hidden ||
      document.body.classList.contains("is-testing") ||
      document.querySelector("dialog[open]")
    )
      return;
    var state = await db.getMeta("agent-state"),
      sig = await W.signature();
    if (!sig) return;
    var what = W.changed(state && state.signature, sig);
    if (!what.length) return;
    if (state && state.lastAt && Date.now() - state.lastAt < PAUSE && Date.now() >= state.lastAt) return;
    await W.load();
    var r = await SB.agent.cycle({ trigger: what });
    await W.badge();
    if (r && r.fresh.length && !document.querySelector("[data-agent-page]"))
      SB.ui.toast(
        "Your agent has " +
          (r.fresh.length === 1 ? "a new suggestion" : r.fresh.length + " new suggestions") +
          (r.applied ? " and made " + r.applied + (r.applied === 1 ? " change" : " changes") : "") +
          ". Open the AI Agent page to see why.",
        "info",
        9
      );
  }
  function safe() {
    look().catch(function (e) {
      if (e && e.code !== "cancelled") console.error("The agent could not check: " + e.message);
    });
  }
  W.badge().catch(function () {});
  setTimeout(safe, FIRST);
  setInterval(safe, EVERY);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) setTimeout(safe, 1500);
  });
})(window.StudyBuddy);
