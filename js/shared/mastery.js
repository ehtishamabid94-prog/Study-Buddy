/* Study Buddy mastery: how well each topic is known, worked out from saved answers. No AI here.
   Nothing is stored: scores are recalculated from the attempts and reviews, so they can never disagree with them.

   var m = await SB.mastery.load(documentId, { until })     until: only what happened up to this time
     m.topics  [{ name, list: passages, score: 0 to 100 or null, enough, plus, minus, answers, questions, cards, missing, items, wrong, repeated }]
     m.gaps    the topics with a gap, worst first     m.overall   the average of the judged topics, or null
   Evidence item { at, topic, kind: "question" | "card", key, value: 0 to 1, level, again, chunk, q, a, card } */
(function (SB) {
  "use strict";
  var M = (SB.mastery = {}),
    db = SB.db,
    S = SB.source;
  M.PLUS = { easy: 1, medium: 1.5, hard: 2 };
  M.MINUS = { easy: 2, medium: 1.5, hard: 1 };
  M.CARD = 0.4;
  M.REPEAT = 0.5;
  M.HALF = 8;
  M.ANSWERS = 5;
  M.QUESTIONS = 3;
  M.WEAK = 60;
  M.STRONG = 80;
  M.band = function (s) {
    return s === null ? "none" : s < M.WEAK ? "weak" : s < M.STRONG ? "middle" : "strong";
  };
  M.BANDS = { weak: "Weak", middle: "Getting there", strong: "Strong", none: "Not enough data yet" };

  /* ================= Topics of a document =================
     The headings of the first two levels. A document without headings is cut into up to 8 parts by page. */
  M.map = function (src) {
    var H = src.headings,
      P = src.passages,
      out = [],
      by = new Map();
    function up(i, max) {
      var h = H[i];
      while (h.level > max) {
        var k = h.index - 1;
        while (k >= 0 && H[k].level >= h.level) k--;
        if (k < 0) break;
        h = H[k];
      }
      return h;
    }
    function bare(t) {
      return (
        t
          .replace(/^\s*(?:(?:chapter|unit|lecture|section)\s*)?[\d.]+[:.)\s-]+/i, "")
          .replace(/\s+/g, " ")
          .trim() || t
      );
    }
    function add(key, name, p) {
      var t = by.get(key);
      if (!t) {
        t = { name: name, list: [] };
        by.set(key, t);
        out.push(t);
      }
      t.list.push(p);
      p.topic = t;
    }
    if (
      P.some(function (p) {
        return p.headingIndex >= 0;
      })
    ) {
      var max = 2,
        used = function (l) {
          return new Set(
            P.filter(function (p) {
              return p.headingIndex >= 0;
            }).map(function (p) {
              return up(p.headingIndex, l).index;
            })
          ).size;
        };
      if (used(2) > 24 && used(1) >= 3) max = 1;
      var names = new Map();
      P.forEach(function (p) {
        if (p.headingIndex < 0) {
          add("start", "Start of the document", p);
          return;
        }
        var h = up(p.headingIndex, max),
          n = bare(h.text).slice(0, 80);
        if (names.has(n) && names.get(n) !== h.index && !by.has(h.index)) {
          var k = h.index - 1;
          while (k >= 0 && H[k].level >= h.level) k--;
          n = n + (k >= 0 ? " in " + bare(H[k].text).slice(0, 60) : ", " + p.label);
        }
        if (!names.has(n)) names.set(n, h.index);
        add(h.index, n, p);
      });
    } else {
      var pages = Array.from(
          new Set(
            P.map(function (p) {
              return p.n;
            })
          )
        ),
        size = Math.ceil(pages.length / Math.min(8, pages.length || 1));
      if (pages.length < 2)
        P.forEach(function (p) {
          add(0, "Whole document", p);
        });
      else
        P.forEach(function (p) {
          var i = Math.floor(pages.indexOf(p.n) / size),
            a = pages[i * size],
            b = pages[Math.min(pages.length, (i + 1) * size) - 1],
            u = p.unit || "page";
          add(
            i,
            (a === b ? u + " " + a : u + "s " + a + " to " + b).replace(/^./, function (c) {
              return c.toUpperCase();
            }),
            p
          );
        });
    }
    /* The topic of a saved source { n, heading, chunkId } */
    function of(s) {
      if (!s) return null;
      var p =
        P.filter(function (x) {
          return x.n === s.n && x.heading === s.heading;
        })[0] ||
        (s.heading &&
          P.filter(function (x) {
            return x.heading === s.heading;
          })[0]) ||
        P.filter(function (x) {
          return x.n === s.n;
        })[0];
      return p ? p.topic.name : null;
    }
    return { topics: out, of: of };
  };

  /* ================= Evidence ================= */
  var RATING = { 1: 0, 2: 0.5, 3: 1, 4: 1 };
  M.evidence = function (attempts, reviews, cards, of) {
    var out = [],
      seen = new Set(),
      known = new Map(
        cards.map(function (c) {
          return [c.id, c];
        })
      );
    attempts
      .filter(function (a) {
        return a.status !== "running" && a.submittedAt;
      })
      .sort(function (a, b) {
        return a.submittedAt - b.submittedAt;
      })
      .forEach(function (a) {
        a.questions.forEach(function (q) {
          var g = a.grades[q.id],
            x = a.answers[q.id],
            v =
              x && x.value !== null && x.value !== undefined && String(x.value).trim() !== ""
                ? x.value
                : null;
          if (!g || !g.max || (v === null && a.timeUp)) return;
          out.push({
            at: a.submittedAt,
            topic: of(q.source) || q.topic,
            kind: "question",
            key: q.id,
            value: g.points / g.max,
            level: q.level,
            again: seen.has(q.id),
            chunk: q.source ? q.source.chunkId || q.source.n : null,
            q: q,
            a: a,
            given: v
          });
          seen.add(q.id);
        });
      });
    reviews.forEach(function (r) {
      var c = known.get(r.cardId),
        t = c && c.source ? of(c.source) : r.topic || r.page ? of({ n: r.page, heading: r.topic }) : null;
      if (t)
        out.push({
          at: r.at,
          topic: t,
          kind: "card",
          key: r.cardId,
          value: RATING[r.rating],
          level: r.level || "medium",
          again: false,
          chunk: c && c.source ? c.source.chunkId : null,
          card: c || null
        });
    });
    return out.sort(function (a, b) {
      return a.at - b.at;
    });
  };

  /* ================= The score =================
     Each answer counts for or against. Right and hard counts double, wrong and easy counts double.
     Newer answers count more, a flashcard counts less than a question, a repeated question counts half.
     The score starts at 50 with the weight of one answer:   score = 100 * for / (for + against) */
  M.score = function (items) {
    var plus = 0.5,
      minus = 0.5,
      newer = 0,
      keys = { question: new Set(), card: new Set() };
    for (var i = items.length - 1; i >= 0; i--) {
      var x = items[i],
        base = (x.kind === "card" ? M.CARD : 1) * (x.again ? M.REPEAT : 1),
        w = base * Math.pow(0.5, newer / M.HALF),
        l = M.PLUS[x.level] ? x.level : "medium";
      plus += w * x.value * M.PLUS[l];
      minus += w * (1 - x.value) * M.MINUS[l];
      newer += base;
      keys[x.kind].add(x.key);
    }
    var q = keys.question.size,
      n = q + keys.card.size,
      enough = n >= M.ANSWERS && q >= M.QUESTIONS;
    return {
      score: enough ? Math.round((100 * plus) / (plus + minus)) : null,
      enough: enough,
      plus: plus,
      minus: minus,
      answers: n,
      questions: q,
      cards: keys.card.size,
      missing: Math.max(M.ANSWERS - n, M.QUESTIONS - q, 0)
    };
  };

  /* ================= Mistakes =================
     A mistake counts until it is put right: the same question answered well later, or two later right answers from the same passage. */
  M.mistakes = function (items) {
    var out = [],
      done = new Set(),
      late = items.slice(-40);
    for (var i = late.length - 1; i >= 0; i--) {
      var x = late[i];
      if (done.has(x.kind + x.key)) continue;
      done.add(x.kind + x.key);
      var same = late.filter(function (y) {
        return y.key === x.key && y.kind === x.kind;
      });
      if (x.kind === "question") {
        if (x.value > 0.5) continue;
        var after = late.slice(i + 1).filter(function (y) {
          return y.kind === "question" && y.chunk === x.chunk && y.value > 0.5 && y.at > x.at;
        });
        if (after.length >= 2) continue;
        out.push({
          kind: "question",
          key: x.key,
          times: same.filter(function (y) {
            return y.value <= 0.5;
          }).length,
          at: x.at,
          chunk: x.chunk,
          item: x
        });
      } else {
        var bad = same.filter(function (y) {
            return !y.value;
          }),
          days = new Set(
            bad.map(function (y) {
              return new Date(y.at).toDateString();
            })
          );
        if (
          !x.card ||
          (bad.length < 3 && days.size < 2) ||
          same.slice(-2).every(function (y) {
            return y.value === 1;
          })
        )
          continue;
        out.push({ kind: "card", key: x.key, times: bad.length, at: x.at, chunk: x.chunk, item: x });
      }
    }
    return out;
  };
  /* Mistakes that repeat: the same question or card again, or two different questions about the same passage. */
  M.repeats = function (wrong) {
    var by = new Map();
    wrong.forEach(function (w) {
      if (w.chunk === null) return;
      if (!by.has(w.chunk)) by.set(w.chunk, []);
      by.get(w.chunk).push(w);
    });
    var out = [],
      used = new Set();
    by.forEach(function (l) {
      if (
        l.filter(function (w) {
          return w.kind === "question";
        }).length > 1
      ) {
        out.push({ kind: "passage", list: l });
        l.forEach(function (w) {
          used.add(w.key);
        });
      }
    });
    wrong.forEach(function (w) {
      if (w.times > 1 && !used.has(w.key)) out.push({ kind: w.kind, list: [w] });
    });
    return out;
  };

  M.load = async function (documentId, opts) {
    var src = await S.load(documentId);
    if (!src) return null;
    var r = await Promise.all([
      db.getAllBy("attempts", "documentId", documentId),
      db.getAllBy("reviews", "documentId", documentId),
      db.getAllBy("cards", "documentId", documentId)
    ]);
    return M.build(src, r[0], r[1], r[2], opts);
  };
  M.build = function (src, attempts, reviews, cards, opts) {
    var map = M.map(src),
      until = opts && opts.until !== undefined ? opts.until : Infinity,
      all = M.evidence(attempts, reviews, cards, map.of).filter(function (x) {
        return x.at <= until;
      });
    all.forEach(function (x) {
      if (
        !map.topics.some(function (t) {
          return t.name === x.topic;
        })
      )
        map.topics.push({ name: x.topic, list: [], old: true });
    });
    var topics = map.topics.map(function (t, i) {
      var items = all.filter(function (x) {
          return x.topic === t.name;
        }),
        s = M.score(items),
        w = M.mistakes(items);
      return Object.assign(
        {
          name: t.name,
          list: t.list,
          order: i,
          old: !!t.old,
          items: items,
          wrong: w,
          repeated: M.repeats(w)
        },
        s
      );
    });
    var gaps = topics
        .filter(function (t) {
          return (
            !t.old &&
            ((t.enough && t.score < M.WEAK) || (t.repeated.length && !(t.enough && t.score >= M.STRONG)))
          );
        })
        .sort(function (a, b) {
          return (
            (a.score === null ? 50 : a.score) - (b.score === null ? 50 : b.score) ||
            b.wrong.length - a.wrong.length
          );
        }),
      judged = topics.filter(function (t) {
        return t.enough;
      });
    return {
      src: src,
      doc: src.doc,
      topics: topics,
      gaps: gaps,
      judged: judged,
      evidence: all,
      attempts: attempts,
      overall: judged.length
        ? Math.round(
            judged.reduce(function (s, t) {
              return s + t.score;
            }, 0) / judged.length
          )
        : null
    };
  };
  M.topic = function (m, name) {
    return (
      m.topics.filter(function (t) {
        return t.name === name;
      })[0] || null
    );
  };
  /* What one attempt changed: [{ name, before, after }] with scores or null */
  M.change = async function (a) {
    var one = await M.load(a.documentId, { until: a.submittedAt - 1 });
    if (!one) return [];
    var two = await M.load(a.documentId, { until: a.submittedAt }),
      names = new Set(
        two.evidence
          .filter(function (x) {
            return x.a && x.a.id === a.id;
          })
          .map(function (x) {
            return x.topic;
          })
      );
    return two.topics
      .filter(function (t) {
        return names.has(t.name);
      })
      .map(function (t) {
        var b = M.topic(one, t.name);
        return { name: t.name, before: b ? b.score : null, after: t.score, missing: t.missing };
      });
  };

  /* ================= Streak ================= */
  function day(t, add) {
    var d = new Date(t);
    d.setHours(0, 0, 0, 0);
    if (add) d.setDate(d.getDate() + add);
    return d.getTime();
  }
  M.day = day;
  /* times: when something was answered. A streak is still alive until the end of today. */
  M.streak = function (times, now) {
    now = now || Date.now();
    var count = new Map();
    times.forEach(function (t) {
      var d = day(t);
      count.set(d, (count.get(d) || 0) + 1);
    });
    var today = count.has(day(now)),
      d = today ? day(now) : day(now, -1),
      n = 0;
    while (count.has(d)) {
      n++;
      d = day(d, -1);
    }
    var best = 0;
    count.forEach(function (_, x) {
      if (count.has(day(x, -1))) return;
      var l = 0,
        y = x;
      while (count.has(y)) {
        l++;
        y = day(y, 1);
      }
      best = Math.max(best, l);
    });
    return {
      days: n,
      best: best,
      today: today,
      last: Array.from({ length: 28 }, function (_, i) {
        var x = day(now, i - 27);
        return { at: x, n: count.get(x) || 0 };
      })
    };
  };

  /* ================= What to study next ================= */
  M.next = function (m, more) {
    var open = (more.sessions || [])
      .filter(function (s) {
        return s.status !== "done";
      })
      .sort(function (a, b) {
        return b.createdAt - a.createdAt;
      })[0];
    if (open)
      return {
        kind: "session",
        session: open,
        topic: open.topic,
        title: "Finish your revision of " + open.topic,
        why: "You started it and have not answered its questions yet."
      };
    var g = m.gaps[0];
    if (g)
      return {
        kind: "revise",
        topic: g.name,
        title: "Revise " + g.name,
        why:
          g.enough && g.score < M.WEAK
            ? "It is your weakest topic, at " +
              g.score +
              "%" +
              (g.repeated.length ? ", and you repeat the same mistakes there." : ".")
            : "You made the same kind of mistake more than once there."
      };
    if (more.due)
      return {
        kind: "cards",
        title: "Review " + SB.crawl.count(more.due, "flashcard"),
        why: "They are due today, and no topic is weak right now."
      };
    if (!m.evidence.length)
      return {
        kind: "adaptive",
        title: "Take a first adaptive quiz",
        why: "There are no answers for this document yet. A quiz shows what you know already."
      };
    var few = m.topics.filter(function (t) {
      return !t.enough && !t.old;
    });
    if (few.length)
      return {
        kind: "adaptive",
        title: "Take an adaptive quiz",
        why:
          SB.crawl.count(few.length, "topic") +
          (few.length === 1 ? " does" : " do") +
          " not have enough answers yet to be judged."
      };
    var low = m.judged.slice().sort(function (a, b) {
      return a.score - b.score;
    })[0];
    return {
      kind: "adaptive",
      topic: low.name,
      title: "Practise " + low.name,
      why: "No topic is weak. This one has the lowest score, " + low.score + "%."
    };
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
