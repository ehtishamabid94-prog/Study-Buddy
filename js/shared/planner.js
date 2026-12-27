/* Study Buddy planner: roadmaps, coverage, the scheduler and the calendar file. No page code.
   AI only drafts a roadmap. Every date and time is worked out here in code.

   roadmap   { id, title, source: "document" | "topic", documentId, goal, level, deadline: "2027-01-31", createdAt, model, missing: [{ name, ref }],
               stages: [{ id, name, goal, topics: [{ id, name, hours, done, keywords, ref }], checkpoint: { testId } or null }] }
     ref     { documentId, name: topic in that document, label, pages: [n] } or null when no document covers the topic
   timetable { id, title, roadmapId, createdAt, settings, topics: [{ id, name, minutes, ref, stage, score }], sessions, exam, note }
     settings { exam, days: [0 to 6, Monday is 0], perDay, windows: [[from, to]], len, rest, buffer: "auto" or days,
                week: [7 minutes] and limits: { date: minutes } if the AI Agent set different time for some days }   all times in minutes
     session  { id, topicId, kind: "learn" | "revise" | "check" | "final", stage, date, start, len, status: "planned" | "done" | "missed", moves, again } */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var P = (SB.planner = {}),
    db = SB.db,
    ai = SB.ai,
    S = SB.source,
    M = SB.mastery,
    rag = SB.rag,
    C = SB.crawl;
  P.REVISE = 25;
  P.CHECK = 30;
  P.LEAST = 20;
  P.KINDS = { learn: "Study", revise: "Revision", check: "Checkpoint quiz", final: "Practice test" };
  P.LEVELS = { new: "New to it", some: "Know the basics", good: "Confident" };

  /* ================= Dates: plain local days, so summer time can never move a session ================= */
  P.key = function (d) {
    return (
      d.getFullYear() +
      "-" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0")
    );
  };
  P.date = function (k) {
    var p = k.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  };
  P.add = function (k, n) {
    var d = P.date(k);
    d.setDate(d.getDate() + n);
    return P.key(d);
  };
  P.between = function (a, b) {
    return Math.round((P.date(b) - P.date(a)) / 864e5);
  };
  P.weekday = function (k) {
    return (P.date(k).getDay() + 6) % 7;
  };
  P.clock = function (m) {
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  };
  P.minutes = function (t) {
    var p = t.split(":").map(Number);
    return p[0] * 60 + p[1];
  };
  P.hours = function (m) {
    var h = Math.round(m / 6) / 10;
    return h + (h === 1 ? " hour" : " hours");
  };
  P.now = function () {
    var d = new Date();
    return { day: P.key(d), min: d.getHours() * 60 + d.getMinutes() };
  };
  P.over = function (s, now) {
    now = now || P.now();
    return s.date < now.day || (s.date === now.day && s.start + s.len <= now.min);
  };

  /* ================= Free space in a day ================= */
  /* The study time one day may hold. limits: a single day, such as "only 30 minutes today". */
  P.cap = function (set, d, most) {
    return set.limits && set.limits[d] !== undefined
      ? set.limits[d]
      : Math.min(most === undefined ? set.perDay : most, set.week ? set.week[P.weekday(d)] : Infinity);
  };
  function open(set, d) {
    return set.limits && set.limits[d] !== undefined
      ? set.limits[d] > 0
      : set.days.indexOf(P.weekday(d)) >= 0;
  }
  /* fixed: sessions that stay. other: of another timetable. shared: its time counts for the same daily limit. */
  function Space(set, now, fixed) {
    var by = new Map(),
      windows = join(set.windows);
    function on(d) {
      if (!by.has(d)) by.set(d, []);
      return by.get(d);
    }
    (fixed || []).forEach(function (s) {
      on(s.date).push({ start: s.start, end: s.start + s.len, mine: !s.other, sum: !s.other || !!s.shared });
    });
    function used(d) {
      return on(d).reduce(function (n, x) {
        return n + (x.sum ? x.end - x.start : 0);
      }, 0);
    }
    /* Every third session of a day is followed by a break twice as long. */
    function blocks(d) {
      var n = 0;
      return on(d)
        .slice()
        .sort(function (a, b) {
          return a.start - b.start;
        })
        .map(function (x) {
          n += x.mine ? 1 : 0;
          return [x.start - set.rest, x.end + set.rest * (x.mine && n % 3 === 0 ? 2 : 1)];
        });
    }
    return {
      used: used,
      add: function (s) {
        on(s.date).push({ start: s.start, end: s.start + s.len, mine: true, sum: true });
      },
      take: function (d, want, least, cap) {
        var room = Math.min(want, P.cap(set, d, cap) - used(d));
        if (room < least) return null;
        var bl = blocks(d);
        for (var w of windows) {
          var t = w[0];
          if (d === now.day) t = Math.max(t, Math.ceil((now.min + 5) / 15) * 15);
          else if (d < now.day) return null;
          for (var i = 0; i <= bl.length; i++) {
            var stop = Math.min(w[1], i < bl.length ? bl[i][0] : Infinity),
              len = Math.min(room, stop - t);
            if (len >= least) return { date: d, start: t, len: len };
            if (i < bl.length) t = Math.max(t, bl[i][1]);
            if (t >= w[1]) break;
          }
        }
        return null;
      }
    };
  }
  function join(list) {
    var out = [];
    list
      .slice()
      .sort(function (a, b) {
        return a[0] - b[0];
      })
      .forEach(function (w) {
        var l = out[out.length - 1];
        if (l && w[0] <= l[1]) l[1] = Math.max(l[1], w[1]);
        else out.push([w[0], w[1]]);
      });
    return out;
  }

  /* Free days from today up to the day before the exam. The last ones are the buffer and stay empty. */
  P.days = function (set, now) {
    var all = [],
      n = Math.min(400, P.between(now.day, set.exam));
    for (var i = 0; i < n; i++) {
      var d = P.add(now.day, i);
      if (open(set, d)) all.push(d);
    }
    var probe = Space(set, now, []);
    if (all[0] === now.day && !probe.take(now.day, set.len, P.LEAST)) all.shift();
    var keep =
      set.buffer === "auto"
        ? all.length < 3
          ? 0
          : Math.max(1, Math.min(5, Math.round(all.length * 0.12)))
        : Math.min(+set.buffer, Math.max(0, all.length - 1));
    return { study: all.slice(0, all.length - keep), buffer: all.slice(all.length - keep), all: all };
  };

  /* ================= The scheduler =================
     Day by day: first revision that is due, then a checkpoint, then new study, always inside the free hours.
     Several plans are tried, from the most comfortable one to the tightest one. The first that holds everything wins. */
  function fill(topics, set, now, fixed, how, days) {
    var space = Space(set, now, fixed),
      out = [],
      last = days[days.length - 1],
      stages = [],
      wait = [],
      left = topics.map(function (t) {
        return { t: t, min: t.minutes, day: t.minutes > 0 ? null : P.add(now.day, -1) };
      }),
      final = how.final && days.length > 1;
    topics.forEach(function (t) {
      if (t.stage && stages.indexOf(t.stage) < 0) stages.push(t.stage);
    });
    var checks = stages.filter(function (s) {
      return !topics.some(function (t) {
        return t.stage === s && t.checked;
      });
    });
    function learned(x, d) {
      x.day = d;
      for (var i = x.t.revised || 0; i < how.rev; i++) {
        var due = P.add(d, i ? 10 : 3);
        wait.push({ x: x, due: due > last ? last : due, min: d });
      }
    }
    left.forEach(function (x) {
      if (!x.min) learned(x, x.day);
    });
    function put(slot, kind, topicId, stage) {
      var s = {
        id: crypto.randomUUID(),
        topicId: topicId,
        kind: kind,
        stage: stage || null,
        date: slot.date,
        start: slot.start,
        len: slot.len,
        status: "planned",
        moves: 0
      };
      out.push(s);
      space.add(s);
      return s;
    }
    days.forEach(function (d) {
      for (;;) {
        wait.sort(function (a, b) {
          return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
        });
        var ok = function (w) {
            return d > w.min || (how.same && d === w.min);
          },
          next = left.filter(function (x) {
            return x.min > 0;
          })[0],
          w = wait.filter(function (w) {
            return ok(w) && (w.due <= d || (how.eager && !next));
          })[0],
          slot;
        if (w) {
          slot = space.take(d, P.REVISE, P.REVISE, how.cap);
          if (slot) {
            put(slot, "revise", w.x.t.id, w.x.t.stage);
            wait.splice(wait.indexOf(w), 1);
            wait.forEach(function (o) {
              if (o.x === w.x && o.min < d) o.min = d;
            });
            continue;
          }
        }
        var c = checks.filter(function (s) {
          return left.every(function (x) {
            return x.t.stage !== s || x.min <= 0;
          });
        })[0];
        if (c) {
          slot = space.take(d, P.CHECK, P.CHECK, how.cap);
          if (slot) {
            put(slot, "check", null, c);
            checks.splice(checks.indexOf(c), 1);
            continue;
          }
        }
        if (next) {
          var want = Math.min(set.len, next.min),
            rest = next.min - want;
          if (rest && rest < P.LEAST && next.min - P.LEAST >= P.LEAST) want = next.min - P.LEAST;
          slot = space.take(d, want, Math.min(want, P.LEAST), how.cap);
          if (!slot) break;
          rest = next.min - slot.len;
          if (rest && rest < P.LEAST && slot.len - (P.LEAST - rest) >= P.LEAST) slot.len -= P.LEAST - rest;
          else if (rest && rest < P.LEAST && !how.same) break;
          put(slot, "learn", next.t.id, next.t.stage);
          next.min -= slot.len;
          if (next.min <= 0) learned(next, d);
          continue;
        }
        if (final && !wait.length && !checks.length && (d === last || how.eager)) {
          slot = space.take(d, Math.min(60, set.len), P.LEAST, how.cap);
          if (slot) {
            put(slot, "final", null);
            final = false;
          }
        }
        break;
      }
    });
    var open =
      left
        .filter(function (x) {
          return x.min > 0;
        })
        .reduce(function (n, x) {
          return n + x.min + P.REVISE * Math.max(0, 1 - (x.t.revised || 0));
        }, 0) +
      wait.filter(function (w, i) {
        return (
          how.rev === 1 ||
          wait.findIndex(function (o) {
            return o.x === w.x;
          }) === i
        );
      }).length *
        P.REVISE +
      checks.length * P.CHECK;
    return {
      sessions: out,
      open: open,
      whole: !open && !wait.length && !final,
      left: left
        .filter(function (x) {
          return x.min > 0;
        })
        .map(function (x) {
          return { id: x.t.id, name: x.t.name, min: x.min, all: x.t.minutes };
        }),
      revise: wait.map(function (w) {
        return w.x.t.name;
      }),
      checks: checks.length
    };
  }
  function demand(topics, rev, final) {
    var st = new Set(
      topics
        .filter(function (t) {
          return (
            t.stage &&
            !topics.some(function (o) {
              return o.stage === t.stage && o.checked;
            })
          );
        })
        .map(function (t) {
          return t.stage;
        })
    );
    return (
      topics.reduce(function (n, t) {
        return n + t.minutes + P.REVISE * Math.max(0, rev - (t.revised || 0));
      }, 0) +
      st.size * P.CHECK +
      (final ? 60 : 0)
    );
  }
  /* Study time that really fits into the days, counted by placing sessions */
  P.capacity = function (set, now, fixed, days) {
    var sp = Space(set, now, fixed),
      n = 0;
    days.forEach(function (d) {
      for (var s; (s = sp.take(d, set.len, P.LEAST));) {
        s.kind = "x";
        sp.add(s);
        n += s.len;
      }
    });
    return n;
  };

  /* fixed: sessions that cannot move, such as those of another timetable ({ other: true }).
     Resolves to { sessions, fits, need, have, missing, days, how, left } */
  P.schedule = function (topics, set, opts) {
    var code = ((opts && opts.trace) || SB.code.none).enter(
      "planner.schedule",
      SB.code.count(topics.length, "topic")
    );
    var now = (opts && opts.now) || P.now(),
      fixed = (opts && opts.fixed) || [],
      days = P.days(set, now),
      n = days.study.length,
      need = demand(topics, 1, false),
      have = P.capacity(set, now, fixed, days.study),
      base = { need: need, have: have, days: days, missing: 0 };
    code.at(
      "time counted",
      "Needs " + P.hours(need),
      "Has " + P.hours(have) + " on " + SB.code.count(n, "free day")
    );
    if (!n)
      return Object.assign(base, {
        sessions: [],
        fits: false,
        missing: need,
        how: null,
        left: topics.map(function (t) {
          return { id: t.id, name: t.name, min: t.minutes, all: t.minutes };
        })
      });
    var pace = Math.min(
      set.perDay,
      Math.max(set.len + P.REVISE, Math.ceil((demand(topics, 2, true) * 1.25) / n / 15) * 15)
    );
    var tries = [
        { rev: 2, final: 1, cap: pace },
        { rev: 2, final: 1, cap: set.perDay },
        { rev: 2, final: 1, eager: 1, cap: set.perDay },
        { rev: 1, final: 1, cap: set.perDay },
        { rev: 1, final: 1, eager: 1, cap: set.perDay },
        { rev: 1, eager: 1, cap: set.perDay },
        { rev: 1, eager: 1, same: 1, cap: set.perDay }
      ],
      r;
    for (var how of tries) {
      r = fill(topics, set, now, fixed, how, days.study);
      code.at(
        "way of planning tried",
        (how.rev || 0) + " revisions of each topic",
        r.whole ? "Everything fits" : "Not everything fits"
      );
      if (r.whole)
        return Object.assign(base, {
          have: Math.max(have, need),
          sessions: r.sessions,
          fits: true,
          how: how,
          left: []
        });
    }
    return Object.assign(base, {
      sessions: r.sessions,
      fits: false,
      how: tries[tries.length - 1],
      left: r.left,
      revise: r.revise,
      missing: Math.max(r.open, need - have)
    });
  };

  /* What would make it fit. Each idea is tried with the real scheduler before it is offered. */
  P.ideas = function (topics, set, opts) {
    var out = [],
      works = function (t, s) {
        return P.schedule(t, s, opts).fits;
      },
      change = function (x) {
        var s = Object.assign({}, set, x);
        if (set.week)
          s.week = set.week.map(function (m, k) {
            return s.days.indexOf(k) < 0 ? 0 : x.perDay ? Math.max(m, x.perDay) : m || s.perDay;
          });
        return s;
      },
      i,
      s;
    for (i = set.perDay + 30; i <= 720; i += 30) {
      s = change({ perDay: i });
      if (works(topics, s)) {
        out.push({
          id: "perDay",
          text: "Study " + P.hours(i) + " a day instead of " + P.hours(set.perDay) + ".",
          settings: { perDay: i }
        });
        break;
      }
    }
    var names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      days = set.days.slice(),
      extra = [];
    for (i of [5, 6, 4, 3, 2, 1, 0]) {
      if (days.indexOf(i) >= 0) continue;
      days = days.concat(i);
      extra.push(names[i]);
      if (works(topics, change({ days: days }))) {
        out.push({
          id: "days",
          text: "Also study on " + extra.join(" and ") + ".",
          settings: { days: days.sort() }
        });
        break;
      }
    }
    if (!out.length) {
      s = change({ windows: [[480, 1320]] });
      for (i = set.perDay; i <= 720; i += 30) {
        s.perDay = i;
        if (works(topics, s)) {
          out.push({
            id: "windows",
            text: "Allow any time from 08:00 to 22:00, with " + P.hours(i) + " a day.",
            settings: { windows: s.windows, perDay: i }
          });
          break;
        }
      }
    }
    /* Cut: strong topics first, then topics without material, then the last ones in the order. */
    var rank = topics
        .map(function (t, k) {
          return {
            t: t,
            v:
              (t.score !== null && t.score !== undefined && t.score >= M.STRONG ? 0 : !t.ref ? 1000 : 2000) -
              k
          };
        })
        .sort(function (a, b) {
          return a.v - b.v;
        }),
      cut = [];
    if (topics.length > 1) {
      for (i = 0; i < rank.length - 1; i++) {
        cut.push(rank[i].t);
        if (
          works(
            topics.filter(function (t) {
              return cut.indexOf(t) < 0;
            }),
            set
          )
        )
          break;
      }
      var done = works(
        topics.filter(function (t) {
          return cut.indexOf(t) < 0;
        }),
        set
      );
      if (done) {
        cut.slice().forEach(function (t) {
          var less = cut.filter(function (x) {
            return x !== t;
          });
          if (
            less.length &&
            works(
              topics.filter(function (x) {
                return less.indexOf(x) < 0;
              }),
              set
            )
          )
            cut = less;
        });
        out.push({
          id: "cut",
          text:
            "Leave out " +
            (cut.length > 4
              ? cut.length + " topics, from " + cut[0].name + " to " + cut[cut.length - 1].name
              : cut
                  .map(function (t) {
                    return t.name;
                  })
                  .join(", ")) +
            ". That saves " +
            P.hours(
              cut.reduce(function (n, t) {
                return n + t.minutes;
              }, 0)
            ) +
            " of study.",
          cut: cut.map(function (t) {
            return t.id;
          })
        });
      }
    }
    for (i = 90; i >= 30; i -= 10) {
      var less = shrink(topics, i / 100);
      if (works(less, set)) {
        out.push({
          id: "shrink",
          text:
            "Give every topic " + i + "% of its time. That saves " + P.hours(sum(topics) - sum(less)) + ".",
          factor: i / 100
        });
        break;
      }
    }
    if (P.days(set, (opts && opts.now) || P.now()).buffer.length && works(topics, change({ buffer: 0 })))
      out.push({
        id: "buffer",
        text: "Give up the buffer days before the date. A missed session is then hard to make up.",
        settings: { buffer: 0 }
      });
    for (i = 1; i <= 120; i += i < 14 ? 1 : 7)
      if (works(topics, change({ exam: P.add(set.exam, i) }))) {
        out.push({
          id: "exam",
          text: "If the date can move, " + C.count(i, "more day") + " would be enough.",
          settings: { exam: P.add(set.exam, i) }
        });
        break;
      }
    return out;
  };
  function sum(l) {
    return l.reduce(function (n, t) {
      return n + t.minutes;
    }, 0);
  }
  function shrink(topics, f) {
    return topics.map(function (t) {
      return Object.assign({}, t, {
        minutes: Math.min(t.minutes, Math.max(15, Math.round((t.minutes * f) / 15) * 15))
      });
    });
  }
  P.shrink = shrink;

  /* ================= Moving and rescheduling ================= */
  P.clash = function (s, date, start, list) {
    return (
      list.filter(function (o) {
        return (
          o.id !== s.id &&
          o.status !== "missed" &&
          o.date === date &&
          start < o.start + o.len &&
          o.start < start + s.len
        );
      })[0] || null
    );
  };
  /* Where a dragged session may land. start null: keep its time if that is free, else the nearest free time of the day.
     Returns { date, start, note } or { reason } */
  P.place = function (t, s, date, start, others, now) {
    now = now || P.now();
    var all = t.sessions.concat(others || []),
      want = start === null ? s.start : start,
      first = date === now.day ? Math.ceil((now.min + 1) / 5) * 5 : 0;
    want = Math.max(0, Math.min(1440 - s.len, want));
    if (date < now.day) return { reason: "That day is over." };
    if (date >= t.settings.exam) return { reason: "That is on or after your target date." };
    var ok = function (m) {
        return m >= first && m + s.len <= 1440 && !P.clash(s, date, m, all);
      },
      at = null,
      reach = start === null ? 1440 : 60;
    for (var i = 0; i <= reach && at === null; i += 5) {
      if (ok(want + i)) at = want + i;
      else if (ok(want - i)) at = want - i;
    }
    if (at === null)
      return {
        reason:
          date === now.day && want < first ? "That time is over." : "There is another session at that time."
      };
    var free =
        t.settings.days.indexOf(P.weekday(date)) >= 0 &&
        join(t.settings.windows).some(function (w) {
          return at >= w[0] && at + s.len <= w[1];
        }),
      study =
        s.kind === "revise" &&
        t.sessions.some(function (o) {
          return (
            o.kind === "learn" &&
            o.topicId === s.topicId &&
            o.status === "planned" &&
            (o.date > date || (o.date === date && o.start > at))
          );
        });
    return {
      date: date,
      start: at,
      note: study
        ? "This revision now comes before you have finished studying the topic."
        : !free
          ? "This is outside the free hours you gave."
          : at !== want
            ? "Moved to " + P.clock(at) + ", the nearest free time."
            : ""
    };
  };
  /* Finds a new time for missed sessions. Planned ones stay, except a revision or quiz that must come after the missed study.
     If that order cannot be kept, everything that is still planned is arranged again, when it fits. */
  P.reschedule = function (t, ids, others, now) {
    now = now || P.now();
    var set = t.settings,
      days = P.days(set, now),
      list = t.sessions
        .filter(function (s) {
          return ids.indexOf(s.id) >= 0;
        })
        .sort(order),
      lost = 0,
      moved = 0,
      late = 0;
    list.forEach(function (s) {
      s.status = "missed";
    });
    var rank = { learn: 0, check: 1, revise: 2, final: 3 };
    list.sort(function (a, b) {
      return rank[a.kind] - rank[b.kind] || order(a, b);
    });
    var fixed = function (not) {
      return t.sessions
        .filter(function (s) {
          return s.status !== "missed" && s !== not;
        })
        .concat(
          (others || [])
            .filter(function (s) {
              return s.status !== "missed";
            })
            .map(function (s) {
              return Object.assign({}, s, { other: true });
            })
        );
    };
    function find(len, least, after) {
      var sp = Space(set, now, fixed());
      for (var part of [days.study, days.buffer])
        for (var d of part) {
          if (after && d <= after) continue;
          var x = sp.take(d, len, least);
          if (x) {
            if (part === days.buffer) late++;
            return x;
          }
        }
      return null;
    }
    list.forEach(function (s) {
      var after = s.kind === "learn" ? null : lastStudy(s),
        left = s.len,
        first = true;
      while (left > 0) {
        var x =
          find(left, left, after) ||
          (s.kind === "learn" && left > P.LEAST ? find(left, P.LEAST, after) : null);
        if (!x) {
          lost += left;
          break;
        }
        t.sessions.push({
          id: crypto.randomUUID(),
          topicId: s.topicId,
          kind: s.kind,
          stage: s.stage,
          date: x.date,
          start: x.start,
          len: x.len,
          status: "planned",
          moves: 0,
          again: s.id
        });
        left -= x.len;
        if (first) {
          s.next = true;
          first = false;
        }
      }
    });
    /* Revision and quizzes that would now come too early */
    t.sessions
      .filter(function (s) {
        return s.status === "planned" && s.kind !== "learn" && s.kind !== "final";
      })
      .sort(order)
      .forEach(function (s) {
        var after = lastStudy(s);
        if (!after || s.date > after) return;
        var keep = [s.date, s.start];
        s.status = "missed";
        var x = find(s.len, s.len, after);
        s.status = "planned";
        if (x) {
          s.date = x.date;
          s.start = x.start;
          s.moves++;
          moved++;
        } else {
          s.date = keep[0];
          s.start = keep[1];
        }
      });
    function lastStudy(s) {
      return (
        t.sessions
          .filter(function (o) {
            return (
              o.kind === "learn" &&
              o.status === "planned" &&
              (s.kind === "revise"
                ? o.topicId === s.topicId
                : s.kind === "check"
                  ? o.stage === s.stage
                  : false)
            );
          })
          .map(function (o) {
            return o.date;
          })
          .sort()
          .pop() || null
      );
    }
    var early = function () {
        return t.sessions.filter(function (s) {
          if (s.status !== "planned" || s.kind === "learn" || s.kind === "final") return false;
          var after = lastStudy(s);
          return after && s.date <= after;
        }).length;
      },
      wrong = early();
    if (wrong || lost) {
      var r = P.rebuild(t, others, now);
      if (r.fits) {
        t.sessions = r.all;
        list.forEach(function (s) {
          s.next = true;
        });
        return { count: list.length, lost: 0, moved: 0, buffer: 0, early: 0, rebuilt: true };
      }
    }
    t.sessions.sort(order);
    return { count: list.length, lost: lost, moved: moved, buffer: late, early: wrong, rebuilt: false };
  };
  function order(a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start;
  }
  P.order = order;
  /* What is still to do, as topics for a completely new plan. Done sessions stay as they are. */
  P.rest = function (t) {
    return t.topics
      .map(function (x) {
        var mine = t.sessions.filter(function (s) {
            return s.topicId === x.id && s.status === "done";
          }),
          done = mine
            .filter(function (s) {
              return s.kind === "learn";
            })
            .reduce(function (n, s) {
              return n + s.len;
            }, 0);
        return Object.assign({}, x, {
          minutes: Math.max(0, x.minutes - done),
          revised: mine.filter(function (s) {
            return s.kind === "revise";
          }).length,
          checked:
            !!x.stage &&
            t.sessions.some(function (s) {
              return s.kind === "check" && s.stage === x.stage && s.status === "done";
            })
        });
      })
      .filter(function (x) {
        return x.minutes > 0 || !x.revised;
      });
  };
  P.rebuild = function (t, others, now, trace) {
    now = now || P.now();
    var keep = t.sessions.filter(function (s) {
        return s.status !== "planned";
      }),
      fixed = keep
        .filter(function (s) {
          return s.status === "done";
        })
        .concat(
          (others || [])
            .filter(function (s) {
              return s.status !== "missed";
            })
            .map(function (s) {
              return Object.assign({}, s, { other: true });
            })
        ),
      rest = P.rest(t),
      r = P.schedule(rest, t.settings, { now: now, fixed: fixed, trace: trace });
    r.topics = rest;
    r.fixed = fixed;
    r.all = keep.concat(r.sessions).sort(order);
    return r;
  };

  /* ================= Calendar file (RFC 5545) ================= */
  P.ics = function (t, about) {
    var e = function (x) {
        return String(x)
          .replace(/\\/g, "\\\\")
          .replace(/\r?\n/g, "\\n")
          .replace(/([,;])/g, "\\$1");
      },
      two = function (n) {
        return String(n).padStart(2, "0");
      },
      enc = new TextEncoder();
    var utc = function (d) {
        return (
          d.getUTCFullYear() +
          two(d.getUTCMonth() + 1) +
          two(d.getUTCDate()) +
          "T" +
          two(d.getUTCHours()) +
          two(d.getUTCMinutes()) +
          two(d.getUTCSeconds()) +
          "Z"
        );
      },
      at = function (k, m) {
        var d = P.date(k);
        d.setHours(Math.floor(m / 60), m % 60);
        return utc(d);
      };
    /* Lines are at most 75 bytes long and never cut a letter in half. */
    var fold = function (l) {
        var out = "",
          n = 0;
        Array.from(l).forEach(function (c) {
          var b = enc.encode(c).length;
          if (n + b > 74) {
            out += "\r\n ";
            n = 1;
          }
          out += c;
          n += b;
        });
        return out;
      },
      stamp = utc(new Date()),
      L = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Study Buddy//Planner//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:" + e(t.title)
      ];
    t.sessions
      .filter(function (s) {
        return s.status !== "missed";
      })
      .sort(order)
      .forEach(function (s) {
        L.push(
          "BEGIN:VEVENT",
          "UID:" + s.id + "@study-buddy",
          "DTSTAMP:" + stamp,
          "DTSTART:" + at(s.date, s.start),
          "DTEND:" + at(s.date, s.start + s.len),
          "SEQUENCE:" + (s.moves || 0),
          "SUMMARY:" + e(about(s).title),
          "DESCRIPTION:" + e(about(s).text),
          "CATEGORIES:" + e(P.KINDS[s.kind]),
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          "DESCRIPTION:" + e(about(s).title),
          "TRIGGER:-PT10M",
          "END:VALARM",
          "END:VEVENT"
        );
      });
    var x = t.settings.exam;
    L.push(
      "BEGIN:VEVENT",
      "UID:" + t.id + "-date@study-buddy",
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + x.replace(/-/g, ""),
      "DTEND;VALUE=DATE:" + P.add(x, 1).replace(/-/g, ""),
      "SUMMARY:" + e("Target date: " + t.title),
      "END:VEVENT",
      "END:VCALENDAR"
    );
    return L.map(fold).join("\r\n") + "\r\n";
  };

  /* ================= Topics and what covers them ================= */
  /* Reading and working through text: 100 words a minute plus 20 minutes. Strong topics need half, weak ones a quarter more. */
  P.estimate = function (words, score) {
    var m = 20 + words / 100;
    if (score !== null && score !== undefined) m *= score >= M.STRONG ? 0.5 : score < M.WEAK ? 1.25 : 1;
    return Math.max(30, Math.min(480, Math.round(m / 15) * 15));
  };
  function pages(list) {
    return Array.from(
      new Set(
        list.map(function (p) {
          return p.n;
        })
      )
    ).slice(0, 20);
  }
  function refOf(src, t) {
    var n = pages(t.list);
    return {
      documentId: src.doc.id,
      name: t.name,
      label: t.list[0].label + (n.length > 1 ? " and " + (n.length - 1) + " more" : ""),
      pages: n
    };
  }
  P.documentTopics = async function (documentId) {
    var m = await M.load(documentId);
    if (!m) return null;
    return {
      m: m,
      topics: m.topics
        .filter(function (t) {
          return t.list.length;
        })
        .map(function (t) {
          var words = t.list.reduce(function (n, p) {
            return n + rag.words(p.text);
          }, 0);
          return {
            name: t.name,
            words: words,
            score: t.score,
            minutes: P.estimate(words, t.score),
            ref: refOf(m.src, t),
            list: t.list
          };
        })
    };
  };
  var LOOSE =
    /^(introduction|intro|basic|basics|overview|advanced|fundamental|fundamentals|concept|concepts|practice|review|understanding|key|main|general|topic|topics|part|using|working)$/;
  /* Looks a topic up in every document by its words. All words of a short name, or most of a long one, must stand in one passage. */
  P.finder = async function () {
    var docs = (await db.getAll("documents")).filter(function (d) {
        return d.status === "ready";
      }),
      ids = docs.map(function (d) {
        return d.id;
      }),
      open = new Map();
    async function load(id) {
      if (!open.has(id)) {
        var s = await S.load(id);
        M.map(s);
        open.set(id, s);
      }
      return open.get(id);
    }
    return async function (name, keywords) {
      if (!ids.length) return null;
      var clean = function (x) {
          var all = Array.from(new Set(rag.terms(x))),
            l = all.filter(function (t) {
              return !LOOSE.test(t);
            });
          return l.length ? l : all;
        },
        want = clean(name),
        keys = (keywords || []).map(clean).filter(function (k) {
          return k.length;
        });
      if (!want.length) return null;
      for (var r of await rag.searchMany(ids, name + " " + (keywords || []).join(" "), 8)) {
        var src = await load(r.documentId),
          list = src.passages.filter(function (p) {
            return p.chunk && p.chunk.index === r.index;
          });
        if (!list.length) continue;
        var have = new Set(
            rag.terms(
              list
                .map(function (p) {
                  return p.text + " " + p.heading;
                })
                .join(" ")
            )
          ),
          hit = want.filter(function (t) {
            return have.has(t);
          }).length,
          k = keys.filter(function (x) {
            return x.every(function (t) {
              return have.has(t);
            });
          }).length;
        if (
          hit === want.length ||
          (want.length > 2 && hit / want.length >= 0.6 && (!keys.length || k > 0)) ||
          (keys.length >= 3 && k >= 3 && hit > 0)
        ) {
          var best = list.slice().sort(function (a, b) {
              return score(b) - score(a);
            })[0],
            ref = refOf(src, best.topic);
          ref.label = best.label;
          return ref;
        }
      }
      return null;
      function score(p) {
        var h = new Set(rag.terms(p.text + " " + p.heading));
        return want.filter(function (t) {
          return h.has(t);
        }).length;
      }
    };
  };

  /* ================= Drafting a roadmap with AI ================= */
  var T = function (max, min) {
      return { type: "string", minLength: min === undefined ? 1 : min, maxLength: max };
    },
    arr = function (i, a, b) {
      return { type: "array", items: i, minItems: a, maxItems: b };
    },
    obj = function (p) {
      return { type: "object", required: Object.keys(p), properties: p };
    };
  function clean(t) {
    return String(t == null ? "" : t)
      .replace(/\s*[\[(]\s*T\s*\d+[^\])]*[\])]/gi, "")
      .replace(/\*\*/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  P.topic = function (x) {
    return Object.assign(
      { id: crypto.randomUUID(), name: "", hours: 1, done: false, keywords: [], ref: null },
      x
    );
  };
  P.stage = function (x) {
    return Object.assign(
      { id: crypto.randomUUID(), name: "New stage", goal: "", topics: [], checkpoint: null },
      x
    );
  };
  P.draft = async function (spec, opts) {
    var step = opts.onStep || function () {},
      byDoc = spec.source === "document",
      got = byDoc ? await P.documentTopics(spec.documentId) : null;
    if (byDoc && !got) throw new ai.AiError("gone", "This document was deleted.");
    if (byDoc && !got.topics.length)
      throw new ai.AiError("request", "This document has no text to plan from.");
    var all = got ? got.topics : [],
      days = P.between(P.now().day, spec.deadline),
      title = byDoc ? got.m.doc.name.replace(/\.[^.]+$/, "") : spec.topic;
    var run = SB.events.run({
      documentId: byDoc ? spec.documentId : null,
      feature: "planner",
      title: "Drafting a roadmap for " + title
    });
    var code = run.code.enter("planner.draft", title);
    try {
      step(byDoc ? "Reading the topics of your document" : "Drafting the stages");
      var item = { name: T(120), hours: { type: "number", minimum: 0.1, maximum: 60 } };
      if (byDoc) item.parts = arr({ type: "integer" }, 0, 12);
      else item.keywords = arr(T(60), 2, 6);
      var o = {
        run: run,
        signal: opts.signal,
        label: "Planning the stages",
        temperature: 0.3,
        maxTokens: 2300,
        schema: obj({ stages: arr(obj({ name: T(80), goal: T(200), topics: arr(obj(item), 1, 10) }), 2, 7) }),
        system:
          "You plan study paths. Put topics in an order in which each one builds on those before it. Be realistic about time.",
        prompt:
          "Plan a study roadmap" +
          (byDoc ? " for the document" : ' about "' + spec.topic.slice(0, 200) + '"') +
          ".\nThe student's goal: \"" +
          (spec.goal || "Understand the material").slice(0, 300) +
          "\"\nThe student's level: " +
          P.LEVELS[spec.level] +
          "\nDays until the deadline: " +
          days +
          '\nWrite 2 to 7 stages. Each has a short name, a goal in one sentence that says what the student can do after it, and 1 to 8 topics. "hours" is the study time for the topic at this level, usually between 0.5 and 6.\n' +
          (byDoc
            ? 'The document lists its topics as [T1], [T2] and so on, with their length and first words. Use every one of them exactly once and give its numbers in "parts". You may join small ones. Add at most 3 topics that the student needs but the document does not cover, with an empty "parts" list.'
            : '"keywords" are 3 to 6 words or terms that a text about this topic would certainly contain.')
      };
      if (byDoc) {
        var room = await ai.documentRoom(o),
          each = Math.max(6, Math.min(60, Math.floor((room / all.length) * 0.7) - 14));
        run.use(
          S.chunksOf(
            all.map(function (t) {
              return t.list[0];
            })
          ),
          "for the roadmap"
        );
        o.document = all
          .slice(0, Math.floor(room / 20))
          .map(function (t, i) {
            return (
              "[T" +
              (i + 1) +
              "] " +
              t.name +
              " (" +
              t.words +
              " words" +
              (t.score === null ? "" : ", the student's mastery is " + t.score + "%") +
              "): " +
              t.list[0].text.split(/\s+/).slice(0, each).join(" ")
            );
          })
          .join("\n");
      }
      code.at(
        "request prepared",
        byDoc ? SB.code.count(all.length, "topic") + " in the document" : spec.topic,
        SB.code.count(days, "day") + " until the deadline"
      );
      var r = await ai.generateJSON(o),
        used = new Set(),
        names = new Set(),
        find = await P.finder(),
        covered = 0,
        total = 0;
      step("Checking which topics your documents cover");
      var stages = [];
      for (var s of r.data.stages) {
        var st = P.stage({ name: clean(s.name), goal: clean(s.goal) });
        for (var t of s.topics) {
          var n = clean(t.name),
            key = n.toLowerCase();
          if (!n || names.has(key)) continue;
          names.add(key);
          var parts = byDoc
              ? t.parts
                  .filter(function (x) {
                    return all[x - 1] && !used.has(x) && used.add(x);
                  })
                  .map(function (x) {
                    return all[x - 1];
                  })
              : [],
            ref = null;
          if (parts.length) {
            ref = Object.assign({}, parts[0].ref);
            if (parts.length > 1) {
              ref.pages = Array.from(
                new Set(
                  [].concat.apply(
                    [],
                    parts.map(function (p) {
                      return p.ref.pages;
                    })
                  )
                )
              ).slice(0, 20);
              ref.more = parts.slice(1).map(function (p) {
                return p.name;
              });
            }
          } else ref = await find(n, t.keywords);
          total++;
          if (ref) covered++;
          st.topics.push(
            P.topic({
              name: n,
              hours: Math.max(0.25, Math.min(40, Math.round(t.hours * 4) / 4)),
              keywords: (t.keywords || []).map(clean).slice(0, 6),
              ref: ref
            })
          );
        }
        if (st.topics.length) stages.push(st);
        code.at("stage checked", st.name, SB.code.count(st.topics.length, "topic"));
      }
      if (!stages.length) throw new ai.AiError("empty", "The draft had no usable topics. Try again.");
      var row = {
        id: crypto.randomUUID(),
        title: title,
        source: spec.source,
        documentId: byDoc ? spec.documentId : null,
        goal: spec.goal,
        level: spec.level,
        deadline: spec.deadline,
        createdAt: Date.now(),
        provider: r.provider,
        model: r.model,
        missing: all
          .filter(function (_, i) {
            return !used.has(i + 1);
          })
          .map(function (t) {
            return { name: t.name, hours: t.minutes / 60, ref: t.ref };
          }),
        stages: stages
      };
      await db.put("roadmaps", row);
      code.end("roadmap saved", SB.code.count(total, "topic"), covered + " covered by your documents");
      run.end({
        message:
          C.count(stages.length, "stage") +
          " with " +
          C.count(total, "topic") +
          ", " +
          covered +
          " covered by your documents",
        counts: { topics: total, covered: covered }
      });
      return row;
    } catch (e) {
      run.fail(e);
      throw e;
    }
  };
  /* The passages behind a covered topic, or [] */
  P.passages = function (src, ref) {
    var names = [ref.name].concat(ref.more || []),
      l = [].concat.apply(
        [],
        M.map(src)
          .topics.filter(function (t) {
            return names.indexOf(t.name) >= 0;
          })
          .map(function (t) {
            return t.list;
          })
      );
    return l.length
      ? l
      : src.passages.filter(function (p) {
          return ref.pages.indexOf(p.n) >= 0;
        });
  };
  /* 8 questions about the covered topics of a stage, from the document that covers most of them */
  P.checkpoint = async function (map, stage, opts) {
    var by = new Map();
    stage.topics.forEach(function (t) {
      if (t.ref) {
        if (!by.has(t.ref.documentId)) by.set(t.ref.documentId, []);
        by.get(t.ref.documentId).push(t);
      }
    });
    var best = null;
    for (var e of by) {
      if ((await db.get("documents", e[0])) && (!best || e[1].length > best[1].length)) best = e;
    }
    if (!best)
      throw new ai.AiError(
        "request",
        "None of these topics is covered by your documents, so there is nothing to make questions from."
      );
    var src = await S.load(best[0]),
      parts = best[1]
        .map(function (t) {
          return { label: t.name, list: P.passages(src, t.ref) };
        })
        .filter(function (p) {
          return p.list.length;
        });
    if (!parts.length)
      throw new ai.AiError("request", "The text of these topics was not found in the document any more.");
    var r = await SB.quiz.make(
      {
        documentId: best[0],
        kind: "quiz",
        source: "topics",
        topics: parts.map(function (p) {
          return p.label;
        }),
        count: 8,
        level: map.level === "good" ? "hard" : "medium",
        types: ["mcq", "tf", "blank"],
        minutes: 0,
        purpose: "checkpoint"
      },
      {
        signal: opts.signal,
        onStep: opts.onStep,
        parts: parts,
        name: "Checkpoint: " + stage.name,
        title: "Writing the checkpoint quiz for " + stage.name
      }
    );
    return r.test;
  };

  SB.code.show(thisFile, {
    "planner.draft": P.draft,
    "planner.schedule": P.schedule
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
