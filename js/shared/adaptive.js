/* Study Buddy adaptive quiz: which question comes next. An attempt with attempt.adaptive =
     { count, topic, focus: [{ name, score }], start: level, pool: [questions not asked yet], path: [{ id, want, why }] }
   Rule: a right answer makes the next question one level harder, a wrong one makes it one level easier. */
(function (SB) {
  "use strict";
  var A = (SB.adaptive = {}),
    Q = SB.quiz,
    M = SB.mastery,
    db = SB.db,
    L = (A.LEVELS = ["easy", "medium", "hard"]),
    BATCH = 6;

  /* The topics to ask about: weak ones first, then those without enough data, then the lowest scores. */
  A.focus = function (m, topic) {
    var all = m.topics.filter(function (t) {
        return t.list.length;
      }),
      one =
        topic &&
        all.filter(function (t) {
          return t.name === topic;
        });
    if (one && one.length) all = one;
    return all
      .slice()
      .sort(function (a, b) {
        return need(b) - need(a) || a.order - b.order;
      })
      .slice(0, 4)
      .map(function (t) {
        return { name: t.name, score: t.score };
      });
  };
  function need(t) {
    return t.score === null
      ? t.items && t.items.length
        ? 47
        : 45
      : t.score < M.WEAK
        ? 120 - t.score
        : 100 - t.score;
  }
  A.begin = function (focus) {
    var s = focus.filter(function (f) {
      return f.score !== null;
    });
    if (!s.length) return "medium";
    var v =
      s.reduce(function (n, f) {
        return n + f.score;
      }, 0) / s.length;
    return v < 40 ? "easy" : v < M.STRONG ? "medium" : "hard";
  };
  /* The level for the next question, replayed from the answers so far */
  A.level = function (a) {
    var i = L.indexOf(a.adaptive.start);
    a.questions.forEach(function (q) {
      var g = a.grades[q.id];
      if (!g) return;
      if (g.points >= g.max) i = Math.min(2, i + 1);
      else if (!g.points) i = Math.max(0, i - 1);
    });
    return L[i];
  };
  function gap(q, want) {
    return Math.abs(L.indexOf(q.level) - L.indexOf(want));
  }
  A.left = function (a) {
    return a.adaptive.count - a.questions.length;
  };

  /* Moves the best question from the pool to the attempt. exact: only at the wanted level. Returns it or null. */
  A.pick = function (a, exact) {
    var d = a.adaptive,
      want = A.level(a);
    if (A.left(a) <= 0) return null;
    var asked = function (n) {
        return a.questions.filter(function (q) {
          return q.topic === n;
        }).length;
      },
      worth = function (q) {
        var f = d.focus.filter(function (x) {
          return x.name === q.topic;
        })[0];
        return (f ? need(f) : 0) - 22 * asked(q.topic);
      };
    var q = d.pool
      .filter(function (x) {
        return !exact || x.level === want;
      })
      .sort(function (x, y) {
        return gap(x, want) - gap(y, want) || worth(y) - worth(x);
      })[0];
    if (!q) return null;
    var last = a.questions[a.questions.length - 1],
      g = last && a.grades[last.id],
      f = d.focus.filter(function (x) {
        return x.name === q.topic;
      })[0],
      why;
    if (!last)
      why =
        "Starting at " +
        q.level +
        (f && f.score !== null ? ", because your mastery here is " + f.score + "%" : "");
    else if (q.level !== want) why = "No " + want + " question was ready, so this one is " + q.level;
    else {
      var move = L.indexOf(q.level) - L.indexOf(last.level);
      why =
        move > 0
          ? "Harder, because your last answer was right"
          : move < 0
            ? "Easier, because your last answer was wrong"
            : g && g.points >= g.max
              ? "Still " + q.level + ", after a right answer"
              : "Still " + q.level + ", after a wrong answer";
    }
    d.pool = d.pool.filter(function (x) {
      return x !== q;
    });
    d.path.push({ id: q.id, want: want, why: why });
    a.questions.push(q);
    return q;
  };
  /* How many questions of each level to write now, or null if the pool can serve every possible next step. */
  A.want = function (a) {
    var d = a.adaptive,
      left = A.left(a);
    if (left <= 0) return null;
    var at = L.indexOf(A.level(a)),
      last = a.questions[a.questions.length - 1],
      open = last && !a.grades[last.id],
      next = open ? [Math.min(2, at + 1), Math.max(0, at - 1)] : [at];
    if (open && left < 1) return null;
    var have = function (i) {
      return d.pool.filter(function (q) {
        return q.level === L[i];
      }).length;
    };
    if (next.every(have) && d.pool.length >= Math.min(left, 2)) return null;
    var out = { easy: 0, medium: 0, hard: 0 },
      n = Math.min(BATCH, Math.max(3, left)),
      list = next
        .filter(function (i) {
          return !have(i);
        })
        .concat(next, [at]);
    for (var i = 0; i < n; i++) out[L[list[i % list.length]]]++;
    return out;
  };
  /* Writes questions for the pool. Used before the quiz starts, and in the background while it runs. */
  A.fill = async function (a, levels, opts) {
    var m = await M.load(a.documentId),
      d = a.adaptive,
      n = levels.easy + levels.medium + levels.hard;
    if (!m) throw new SB.ai.AiError("gone", "This document was deleted.");
    /* Mostly the first two topics of the focus, and a third for variety. */
    var turn = Math.floor(d.fills++ % 2),
      parts = (d.focus.length > 3 && turn ? [d.focus[0], d.focus[1], d.focus[3]] : d.focus.slice(0, 3))
        .map(function (f) {
          var t = M.topic(m, f.name);
          return t && { label: t.name, list: t.list };
        })
        .filter(function (p) {
          return p && p.list.length;
        });
    var r = await Q.write(
      {
        documentId: a.documentId,
        kind: "quiz",
        source: "topics",
        topics: parts.map(function (p) {
          return p.label;
        }),
        count: n,
        level: "mixed",
        levels: levels,
        types: ["mcq", "blank"],
        minutes: 0
      },
      Object.assign(
        {
          parts: parts,
          known: a.questions.concat(d.pool),
          extra: 1,
          title: "Writing questions for an adaptive quiz"
        },
        opts
      )
    );
    r.questions.forEach(function (q) {
      if (!Q.isDuplicate(q, a.questions.concat(d.pool))) d.pool.push(q);
    });
    if (r.error && r.error.code === "cancelled") throw r.error;
    return r;
  };
  A.start = async function (opts) {
    var m = await M.load(opts.documentId);
    if (!m) throw new SB.ai.AiError("gone", "This document was deleted.");
    var focus = A.focus(m, opts.topic),
      old = await Q.seen(opts.documentId),
      lang = (await SB.ai.getSettings()).language;
    if (!focus.length)
      throw new SB.ai.AiError("request", "This document has no text to make questions from.");
    var a = {
      id: crypto.randomUUID(),
      testId: null,
      documentId: opts.documentId,
      name: "Adaptive quiz: " + (opts.topic || m.doc.name.replace(/\.[^.]+$/, "")),
      kind: "quiz",
      level: "adaptive",
      language: lang,
      questions: [],
      status: "running",
      at: 0,
      limit: 0,
      left: 0,
      used: 0,
      startedAt: Date.now(),
      submittedAt: null,
      timeUp: false,
      answers: {},
      shown: {},
      grades: {},
      result: null,
      adaptive: {
        count: opts.count,
        topic: opts.topic || null,
        focus: focus,
        start: A.begin(focus),
        pool: [],
        path: [],
        fills: 0
      }
    };
    /* Questions written for an earlier adaptive quiz and never shown are used first. */
    old.spare.forEach(function (q) {
      if (
        focus.some(function (f) {
          return f.name === q.topic;
        }) &&
        !Q.isDuplicate(q, old.shown.concat(a.adaptive.pool))
      )
        a.adaptive.pool.push(q);
    });
    var p = a.adaptive.pool,
      s = L.indexOf(a.adaptive.start);
    if (
      !L.every(function (l, i) {
        return (
          Math.abs(i - s) > 1 ||
          p.some(function (q) {
            return q.level === l;
          })
        );
      }) ||
      p.length < 3
    ) {
      var each = { easy: 2, medium: 2, hard: 2 };
      await A.fill(a, each, opts);
    }
    if (!A.pick(a))
      throw new SB.ai.AiError("empty", "No question passed the checks. Try again, or choose another topic.");
    await Q.save(a);
    return a;
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
