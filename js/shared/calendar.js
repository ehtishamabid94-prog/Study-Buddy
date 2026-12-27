/* Study Buddy calendar: draws a week or a month of sessions and lets them be dragged. It never changes data itself.

   SB.calendar.week(el, o)   o: { start: Monday, sessions, busy, exam, buffer: [days], days: free weekdays, windows, name(s), on: { open(id), move(id, date, start or null) } }
   SB.calendar.month(el, o)  o.start: first day of the month
   In a narrow place the week is a list by day. Dragging works there too: a session goes to the nearest free time of the new day. */
(function (SB) {
  "use strict";
  var K = (SB.calendar = {}),
    P = SB.planner,
    esc = SB.ui.escape,
    NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    PX = 1.5;
  K.NAMES = NAMES;
  function short(k) {
    return P.date(k).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  K.short = short;
  K.long = function (k) {
    return P.date(k).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });
  };
  function state(s, now) {
    return s.status === "done" ? "done" : s.status === "missed" ? "missed" : P.over(s, now) ? "over" : "";
  }
  var SAY = { done: "done", missed: "missed", over: "over, not marked yet", "": "" };
  function button(s, o, now, style, size) {
    var st = state(s, now),
      n = o.name(s);
    return (
      '<button type="button" class="cal-s is-' +
      s.kind +
      (st ? " is-" + st : "") +
      (size || "") +
      '" data-id="' +
      s.id +
      '"' +
      (style ? ' style="' + style + '"' : "") +
      ' aria-label="' +
      esc(
        P.KINDS[s.kind] +
          ": " +
          n +
          ", " +
          K.long(s.date) +
          ", " +
          P.clock(s.start) +
          " to " +
          P.clock(s.start + s.len) +
          (st ? ", " + SAY[st] : "")
      ) +
      '">' +
      (st === "done" ? SB.icon("check", 16) : st === "missed" ? SB.icon("x", 16) : "") +
      "<b>" +
      P.clock(s.start) +
      '</b><span dir="auto">' +
      esc(n) +
      "</span></button>"
    );
  }
  function dayClass(d, o, now) {
    return (
      (d === now.day ? " is-today" : "") +
      (d < now.day ? " is-past" : "") +
      (d === o.exam ? " is-exam" : "") +
      (o.buffer.indexOf(d) >= 0 ? " is-buffer" : "") +
      (o.days.indexOf(P.weekday(d)) < 0 ? " is-off" : "")
    );
  }
  function tag(d, o) {
    return d === o.exam
      ? '<em class="cal-tag">Target date</em>'
      : o.buffer.indexOf(d) >= 0
        ? '<em class="cal-tag">Buffer</em>'
        : "";
  }

  K.week = function (el, o) {
    var now = P.now(),
      days = [0, 1, 2, 3, 4, 5, 6].map(function (i) {
        return P.add(o.start, i);
      }),
      mine = o.sessions
        .filter(function (s) {
          return days.indexOf(s.date) >= 0;
        })
        .sort(P.order),
      busy = o.busy.filter(function (s) {
        return days.indexOf(s.date) >= 0;
      }),
      all = mine.concat(busy);
    if (el.clientWidth < 720) {
      list(el, o, days, mine, busy, now);
      return;
    }
    var from = Math.min.apply(
        null,
        o.windows
          .map(function (w) {
            return w[0];
          })
          .concat(
            all.map(function (s) {
              return s.start;
            })
          )
      ),
      to = Math.max.apply(
        null,
        o.windows
          .map(function (w) {
            return w[1];
          })
          .concat(
            all.map(function (s) {
              return s.start + s.len;
            })
          )
      );
    from = Math.floor(from / 60) * 60;
    to = Math.min(1440, Math.ceil(to / 60) * 60);
    PX = to - from <= 300 ? 1.8 : to - from <= 540 ? 1.5 : 1.25;
    var hours = [];
    for (var h = from; h <= to; h += 60) hours.push(h);
    var y = function (m) {
      return (m - from) * PX;
    };
    el.innerHTML =
      '<div class="cal-week" style="--h:' +
      y(to) +
      "px;--hour:" +
      60 * PX +
      'px"><div class="cal-hours" aria-hidden="true">' +
      hours
        .slice(0, -1)
        .map(function (x) {
          return '<span style="top:' + y(x) + 'px">' + P.clock(x) + "</span>";
        })
        .join("") +
      "</div>" +
      days
        .map(function (d, i) {
          var own = mine.filter(function (s) {
              return s.date === d;
            }),
            live = own.filter(function (s) {
              return s.status !== "missed";
            }),
            free = o.days.indexOf(i) >= 0 && d < o.exam ? o.windows : [];
          return (
            '<section class="cal-day' +
            dayClass(d, o, now) +
            '" data-day="' +
            d +
            '" aria-label="' +
            K.long(d) +
            '"><h3><span>' +
            NAMES[i].slice(0, 3) +
            "</span><strong>" +
            P.date(d).getDate() +
            "</strong>" +
            tag(d, o) +
            '</h3><div class="cal-col">' +
            free
              .map(function (w) {
                return (
                  '<i class="cal-free" style="top:' + y(w[0]) + "px;height:" + (w[1] - w[0]) * PX + 'px"></i>'
                );
              })
              .join("") +
            (d === now.day && now.min > from && now.min < to
              ? '<i class="cal-now" style="top:' + y(now.min) + 'px"></i>'
              : "") +
            live
              .map(function (s, k) {
                var n = live[k + 1],
                  gap = n ? n.start - s.start - s.len : 0;
                return gap >= 5 && gap <= 30
                  ? '<span class="cal-break" style="top:' +
                      y(s.start + s.len) +
                      "px;height:" +
                      gap * PX +
                      'px">' +
                      (gap >= 10 ? gap + " min break" : "") +
                      "</span>"
                  : "";
              })
              .join("") +
            busy
              .filter(function (s) {
                return s.date === d;
              })
              .map(function (s) {
                return (
                  '<span class="cal-busy" style="top:' +
                  y(s.start) +
                  "px;height:" +
                  s.len * PX +
                  'px" title="' +
                  esc(s.plan) +
                  '">Other plan</span>'
                );
              })
              .join("") +
            own
              .map(function (s) {
                var under =
                  s.status === "missed" &&
                  live.some(function (l) {
                    return l.start < s.start + s.len && s.start < l.start + l.len;
                  });
                return button(
                  s,
                  o,
                  now,
                  "top:" + y(s.start) + "px;height:" + (s.len * PX - 2) + "px",
                  (s.len < 40 ? " is-small" : "") + (under ? " is-under" : "")
                );
              })
              .join("") +
            "</div></section>"
          );
        })
        .join("") +
      "</div>";
    drag(el, o, { from: from, to: to });
  };
  function list(el, o, days, mine, busy, now) {
    el.innerHTML =
      '<div class="cal-list">' +
      days
        .map(function (d, i) {
          var own = mine
              .filter(function (s) {
                return s.date === d;
              })
              .concat(
                busy.filter(function (s) {
                  return s.date === d;
                })
              )
              .sort(P.order),
            prev = null;
          return (
            '<section class="cal-day' +
            dayClass(d, o, now) +
            '" data-day="' +
            d +
            '" aria-label="' +
            K.long(d) +
            '"><h3><span>' +
            NAMES[i] +
            "</span><strong>" +
            short(d) +
            "</strong>" +
            tag(d, o) +
            "</h3>" +
            (own.length
              ? own
                  .map(function (s) {
                    var gap = prev && s.status !== "missed" ? s.start - prev.start - prev.len : 0,
                      b = gap >= 5 && gap <= 30 ? '<span class="cal-break">' + gap + " min break</span>" : "";
                    if (s.status !== "missed") prev = s;
                    return (
                      b +
                      (s.plan
                        ? '<span class="cal-busy">' +
                          P.clock(s.start) +
                          " Other plan: " +
                          esc(s.plan) +
                          "</span>"
                        : button(s, o, now))
                    );
                  })
                  .join("")
              : '<p class="cal-none">' + (d === o.exam ? "Good luck." : "Nothing planned") + "</p>") +
            "</section>"
          );
        })
        .join("") +
      "</div>";
    drag(el, o, null);
  }
  K.month = function (el, o) {
    var now = P.now(),
      first = P.date(o.start),
      at = P.add(o.start, -P.weekday(o.start)),
      last = P.key(new Date(first.getFullYear(), first.getMonth() + 1, 0)),
      days = [];
    do {
      for (var i = 0; i < 7; i++) {
        days.push(at);
        at = P.add(at, 1);
      }
    } while (at <= last);
    var small = el.clientWidth < 720;
    el.innerHTML =
      '<div class="cal-month' +
      (small ? " is-tight" : "") +
      '"><div class="cal-names" aria-hidden="true">' +
      NAMES.map(function (n) {
        return "<span>" + n.slice(0, small ? 1 : 3) + "</span>";
      }).join("") +
      '</div><div class="cal-cells">' +
      days
        .map(function (d) {
          var own = o.sessions
              .filter(function (s) {
                return s.date === d;
              })
              .sort(P.order),
            out = d < o.start || d > last,
            live = own.filter(function (s) {
              return s.status !== "missed";
            }),
            min = live.reduce(function (n, s) {
              return n + s.len;
            }, 0);
          return (
            '<section class="cal-cell' +
            (out ? " is-out" : "") +
            dayClass(d, o, now) +
            '" data-day="' +
            d +
            '" aria-label="' +
            K.long(d) +
            '"><button type="button" class="cal-num" data-week="' +
            d +
            '" aria-label="' +
            K.long(d) +
            (min ? ", " + P.hours(min) + " planned" : "") +
            ". Open this week" +
            '">' +
            P.date(d).getDate() +
            "</button>" +
            (small
              ? (min
                  ? '<span class="cal-dots" aria-hidden="true">' +
                    own
                      .slice(0, 4)
                      .map(function (s) {
                        return '<i class="is-' + s.kind + " is-" + (state(s, now) || "plan") + '"></i>';
                      })
                      .join("") +
                    "</span>"
                  : "") + (d === o.exam ? '<span class="cal-flag" aria-hidden="true"></span>' : "")
              : tag(d, o) +
                own
                  .slice(0, 4)
                  .map(function (s) {
                    return button(s, o, now, "", " is-chip");
                  })
                  .join("") +
                (own.length > 4
                  ? '<button type="button" class="cal-more" data-week="' +
                    d +
                    '">' +
                    (own.length - 4) +
                    " more</button>"
                  : "")) +
            "</section>"
          );
        })
        .join("") +
      "</div></div>";
    drag(el, o, null);
  };

  /* ================= Dragging: mouse at once, touch after holding a moment, so scrolling still works ================= */
  function drag(el, o, grid) {
    el.onpointerdown = function (e) {
      var b = e.target.closest(".cal-s");
      if (!b || e.button || b.classList.contains("is-done") || b.classList.contains("is-missed")) return;
      var box = b.getBoundingClientRect(),
        id = b.getAttribute("data-id"),
        s = o.sessions.filter(function (x) {
          return x.id === id;
        })[0],
        sx = e.clientX,
        sy = e.clientY,
        x = sx,
        y = sy,
        on = false,
        ghost = null,
        spot = null,
        day = null,
        start = null,
        hold = 0,
        raf = 0;
      function begin() {
        on = true;
        clearTimeout(hold);
        ghost = b.cloneNode(true);
        ghost.removeAttribute("style");
        ghost.className += " cal-ghost";
        ghost.style.width = box.width + "px";
        ghost.style.height = box.height + "px";
        document.body.appendChild(ghost);
        b.classList.add("is-lifted");
        document.body.classList.add("is-dragging");
        follow();
        scroll();
      }
      function follow() {
        ghost.style.transform = "translate(" + (x - (sx - box.left)) + "px," + (y - (sy - box.top)) + "px)";
        var under = document.elementFromPoint(
            Math.max(1, Math.min(innerWidth - 2, x)),
            Math.max(1, Math.min(innerHeight - 2, y))
          ),
          cell = under && under.closest("[data-day]");
        if (cell && !el.contains(cell)) cell = null;
        if (day !== cell) {
          if (day) day.classList.remove("is-target");
          if (cell) cell.classList.add("is-target");
          day = cell;
        }
        start = null;
        if (spot) {
          spot.remove();
          spot = null;
        }
        if (cell && grid) {
          var col = cell.querySelector(".cal-col"),
            t = grid.from + (y - (sy - box.top) - col.getBoundingClientRect().top) / PX;
          start = Math.max(grid.from, Math.min(grid.to - s.len, Math.round(t / 15) * 15));
          spot = document.createElement("i");
          spot.className = "cal-spot";
          spot.style.top = (start - grid.from) * PX + "px";
          spot.style.height = s.len * PX + "px";
          spot.textContent = P.clock(start);
          col.appendChild(spot);
        }
      }
      function scroll() {
        if (!on) return;
        var m = 70,
          d = y < m + 64 ? (y - m - 64) / 6 : y > innerHeight - m ? (y - innerHeight + m) / 6 : 0;
        if (d) {
          scrollBy({ top: d, behavior: "instant" });
          follow();
        }
        raf = requestAnimationFrame(scroll);
      }
      function move(ev) {
        if (ev.pointerId !== e.pointerId) return;
        x = ev.clientX;
        y = ev.clientY;
        var far = Math.hypot(x - sx, y - sy);
        if (!on && far > 6) {
          if (e.pointerType === "mouse") begin();
          else end();
        }
        if (on) {
          ev.preventDefault();
          follow();
        }
      }
      function still(ev) {
        if (on) ev.preventDefault();
      }
      function end() {
        clearTimeout(hold);
        cancelAnimationFrame(raf);
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", end);
        removeEventListener("keydown", key, true);
        el.removeEventListener("touchmove", still);
        if (day) day.classList.remove("is-target");
        if (spot) spot.remove();
        if (ghost) ghost.remove();
        b.classList.remove("is-lifted");
        document.body.classList.remove("is-dragging");
        on = false;
      }
      function up() {
        var was = on,
          d = day && day.getAttribute("data-day"),
          t = start;
        end();
        if (!was) return;
        el.dataset.dragged = "1";
        setTimeout(function () {
          delete el.dataset.dragged;
        }, 0);
        if (d && (d !== s.date || (t !== null && t !== s.start))) o.on.move(id, d, t);
      }
      function key(ev) {
        if (ev.key === "Escape" && on) {
          ev.preventDefault();
          ev.stopPropagation();
          end();
        }
      }
      if (e.pointerType !== "mouse") hold = setTimeout(begin, 320);
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", end);
      addEventListener("keydown", key, true);
      el.addEventListener("touchmove", still, { passive: false });
    };
    el.onclick = function (e) {
      if (el.dataset.dragged) return;
      var b = e.target.closest(".cal-s"),
        w = e.target.closest("[data-week]");
      if (b) o.on.open(b.getAttribute("data-id"));
      else if (w) o.on.week(w.getAttribute("data-week"));
    };
    el.oncontextmenu = function (e) {
      if (document.body.classList.contains("is-dragging")) e.preventDefault();
    };
  }
})((window.StudyBuddy = window.StudyBuddy || {}));
