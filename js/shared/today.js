/* Study Buddy "Today's plan": the same list on the Dashboard and the AI Agent page. The list itself comes from agent.today(). */
(function (SB) {
  "use strict";
  var A = SB.agent,
    ui = SB.ui,
    db = SB.db,
    esc = ui.escape,
    V = (SB.todayView = {});
  function urdu(t) {
    return /[\u0600-\u06ff]/.test(t || "");
  }
  function dir(t) {
    return ' dir="auto"' + (urdu(t) ? ' class="is-urdu"' : "");
  }
  /* again: called after something was marked done */
  V.draw = function (el, f, again) {
    var t = A.today(f),
      l = t.actions,
      p = f.profile,
      sum = l.reduce(function (n, x) {
        return n + x.minutes;
      }, 0);
    if (
      l.some(function (x) {
        return urdu(x.title);
      })
    )
      ui.loadUrduFont();
    el.innerHTML =
      '<div class="td-head"><h2>Today\'s plan</h2><p>' +
      (t.free
        ? "You set no study time for today. Enjoy the break."
        : (l.length
            ? "About " + A.mins(sum) + (t.minutes !== null ? " of your " + A.mins(t.minutes) : "")
            : "") +
          (t.did
            ? (l.length ? ". " : "") + "You have done " + A.mins(t.did) + " already."
            : l.length
              ? "."
              : "")) +
      "</p></div>" +
      (l.length
        ? '<ol class="td-list">' +
          l
            .map(function (x, i) {
              return (
                '<li><span class="td-min"><strong>' +
                x.minutes +
                "</strong> min</span><div><h3" +
                dir(x.title) +
                ">" +
                esc(x.title) +
                "</h3><p" +
                dir(x.why) +
                ">" +
                esc(x.why) +
                '</p></div><div class="btn-row"><button type="button" class="btn btn-ink" data-td="' +
                i +
                '">' +
                x.verb +
                '<span class="sr">: ' +
                esc(x.title) +
                "</span></button>" +
                (x.session
                  ? '<button type="button" class="btn td-done" data-td-done="' +
                    i +
                    '">Done<span class="sr">: ' +
                    esc(x.title) +
                    "</span></button>"
                  : "") +
                "</div></li>"
              );
            })
            .join("") +
          "</ol>"
        : t.free
          ? ""
          : '<p class="td-none">' +
            (t.did
              ? "Everything for today is done. Well done."
              : f.docs.size
                ? "Nothing is planned or due today."
                : "Upload your first document, then there is something to plan.") +
            "</p>" +
            (f.docs.size ? "" : '<a class="btn btn-ink" href="' + SB.url("library") + '">Open Library</a>'));
    el.onclick = async function (e) {
      var b = e.target.closest("[data-td]"),
        d = e.target.closest("[data-td-done]");
      try {
        if (d) {
          var y = l[+d.getAttribute("data-td-done")];
          d.disabled = true;
          await A.done(y.table, y.session);
          ui.toast("Done: " + y.title + ".", "success");
          again();
          return;
        }
        if (!b) return;
        var x = l[+b.getAttribute("data-td")];
        b.disabled = true;
        if (x.link.doc) await SB.documents.setActive(x.link.doc);
        if (x.test) {
          var q = await db.get("tests", x.test);
          if (!q) {
            again();
            return;
          }
          var a = await SB.quiz.start(q);
          location.href = SB.url("tests") + "#take=" + a.id;
          return;
        }
        location.href = SB.url(x.link.page) + x.link.hash;
      } catch (err) {
        console.error(err);
        ui.toast("That did not work. " + err.message, "error");
        if (b) b.disabled = false;
      }
    };
    return t;
  };
})(window.StudyBuddy);
