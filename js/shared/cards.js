/* Study Buddy flashcards: storage, spaced repetition and review history. No page code here.

   deck   { id, documentId, name, createdAt, origin }
   card   { id, deckId, documentId, type: "qa" | "term" | "blank", front, back, order, own, level, createdAt,
            source: { n, unit, label, text, heading, chunkId } or null,
            state: "new" | "learning" | "review" | "relearning", step, due, interval (days), ease, reps, lapses, lastAt }
   review { id, cardId, deckId, documentId, at, rating: 1 to 4, ratingName, correct, ms, type, level, topic, page,
            practice, stateBefore, stateAfter, intervalBefore, intervalAfter, easeAfter, dueAfter }

   For the Progress page and the AI agent:
     await StudyBuddy.cards.reviews({ documentId, since })   every saved answer, oldest first
     await StudyBuddy.cards.dueToday(documentId)             { review, fresh, total }; documentId is optional
   Reviews stay when a card or deck is deleted, and go only with the document. */
(function (SB) {
  "use strict";
  var K = (SB.cards = {}),
    db = SB.db,
    MIN = 60000,
    DAY = 86400000;
  K.RATINGS = [
    { id: 1, name: "Again" },
    { id: 2, name: "Hard" },
    { id: 3, name: "Good" },
    { id: 4, name: "Easy" }
  ];
  K.TYPES = { qa: "Question and answer", term: "Term and definition", blank: "Fill in the blank" };
  K.BLANK = "____";

  /* ================= Scheduling (based on SM-2, with short learning steps like Anki) =================
     A new card is learned in two steps, 1 and 10 minutes apart, then comes back after 1 day.
     After that every Good answer multiplies the wait by the card's ease, which starts at 2.5.
     Hard and Again lower the ease, Easy raises it. A forgotten card is relearned and its wait is halved. */
  function dayStart(t, add) {
    var d = new Date(t);
    d.setHours(0, 0, 0, 0);
    if (add) d.setDate(d.getDate() + add);
    return d.getTime();
  }
  K.endOfToday = function (now) {
    return dayStart(now || Date.now(), 1) - 1;
  };
  K.fresh = function () {
    return { state: "new", step: 0, due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, lastAt: 0 };
  };

  /* Returns the card's new schedule fields. Does not change the card. */
  K.schedule = function (card, rating, now) {
    now = now || Date.now();
    var c = {
      state: card.state,
      step: card.step,
      due: card.due,
      interval: card.interval,
      ease: card.ease,
      reps: card.reps + 1,
      lapses: card.lapses,
      lastAt: now
    };
    function minutes(m, step, state) {
      c.state = state;
      c.step = step;
      c.due = now + m * MIN;
      return c;
    }
    function days(n) {
      c.state = "review";
      c.step = 0;
      c.interval = Math.min(3650, Math.max(1, Math.round(n)));
      c.due = dayStart(now, c.interval);
      return c;
    }
    if (card.state !== "review") {
      var again = card.state === "relearning",
        state = again ? "relearning" : "learning";
      if (rating === 1) return minutes(1, 0, state);
      if (rating === 2) return minutes(6, card.step, state);
      if (rating === 3) return again ? days(card.interval) : card.step < 1 ? minutes(10, 1, state) : days(1);
      return days(again ? card.interval + 1 : 4);
    }
    if (rating === 1) {
      c.lapses++;
      c.ease = Math.max(1.3, card.ease - 0.2);
      c.interval = Math.max(1, Math.round(card.interval / 2));
      return minutes(10, 0, "relearning");
    }
    /* Each button always waits at least one day longer than the one before it. */
    var hard = Math.max(card.interval, Math.round(card.interval * 1.2)),
      good = Math.max(hard + 1, Math.round(card.interval * card.ease)),
      easy = Math.max(good + 1, Math.round(card.interval * card.ease * 1.3));
    if (rating === 2) {
      c.ease = Math.max(1.3, card.ease - 0.15);
      return days(hard);
    }
    if (rating === 3) return days(good);
    c.ease = Math.min(3.5, card.ease + 0.15);
    return days(easy);
  };
  /* "10 min", "4 days", "3 months": how long until the card returns */
  K.wait = function (next, now) {
    if (next.state !== "review")
      return Math.max(1, Math.round((next.due - (now || Date.now())) / MIN)) + " min";
    var d = next.interval;
    return d < 31
      ? d + (d === 1 ? " day" : " days")
      : d < 365
        ? Math.round(d / 30.4) + (Math.round(d / 30.4) === 1 ? " month" : " months")
        : (d / 365).toFixed(1).replace(/\.0$/, "") + " years";
  };
  K.when = function (card, now) {
    now = now || Date.now();
    if (card.state === "new") return "New";
    if (card.due <= K.endOfToday(now)) return "Due today";
    var d = Math.round((dayStart(card.due) - dayStart(now)) / DAY);
    return d === 1 ? "Due tomorrow" : "Due in " + d + " days";
  };
  K.isDue = function (c, now) {
    return c.state !== "new" && c.due <= K.endOfToday(now);
  };
  K.count = function (cards, now) {
    var r = cards.filter(function (c) {
        return K.isDue(c, now);
      }).length,
      f = cards.filter(function (c) {
        return c.state === "new";
      }).length;
    return { review: r, fresh: f, total: r + f };
  };

  /* The next card of a session. Cards learned minutes ago come back in time, or a little early if nothing else is left. */
  K.next = function (cards, now, last) {
    now = now || Date.now();
    var learning = cards
      .filter(function (c) {
        return c.state === "learning" || c.state === "relearning";
      })
      .sort(function (a, b) {
        return a.due - b.due;
      });
    if (learning[0] && learning[0].due <= now) return learning[0];
    var due =
      cards
        .filter(function (c) {
          return c.state === "review" && K.isDue(c, now);
        })
        .sort(function (a, b) {
          return a.mix - b.mix || a.due - b.due || a.order - b.order;
        })[0] ||
      cards
        .filter(function (c) {
          return c.state === "new";
        })
        .sort(function (a, b) {
          return a.mix - b.mix || a.createdAt - b.createdAt || a.order - b.order;
        })[0];
    if (due) return due;
    /* Avoid showing the same card twice in a row when there is another one. */
    var ahead = learning.filter(function (c) {
      return c.due <= now + 20 * MIN;
    });
    return (
      ahead.filter(function (c) {
        return c.id !== last;
      })[0] ||
      ahead[0] ||
      null
    );
  };

  /* ================= Storage ================= */
  function by(f) {
    return function (a, b) {
      return a[f] - b[f];
    };
  }
  K.decks = function () {
    return db.getAll("decks").then(function (d) {
      return d.sort(function (a, b) {
        return b.createdAt - a.createdAt;
      });
    });
  };
  K.of = function (deckId) {
    return db.getAllBy("cards", "deckId", deckId).then(function (c) {
      return c.sort(by("order"));
    });
  };
  K.dueToday = async function (documentId) {
    return K.count(
      documentId ? await db.getAllBy("cards", "documentId", documentId) : await db.getAll("cards")
    );
  };
  K.reviews = async function (want) {
    want = want || {};
    var r = want.documentId
      ? await db.getAllBy("reviews", "documentId", want.documentId)
      : await db.getAll("reviews");
    return r
      .filter(function (x) {
        return !want.since || x.at >= want.since;
      })
      .sort(by("at"));
  };
  function told(d) {
    SB.events.documentChanged(d);
  }
  K.createDeck = async function (documentId, name, origin) {
    var d = {
      id: crypto.randomUUID(),
      documentId: documentId,
      name: name.slice(0, 120),
      createdAt: Date.now(),
      origin: origin || "own"
    };
    await db.putFor(documentId, "decks", [d]);
    told(documentId);
    return d;
  };
  K.saveDeck = async function (deck) {
    await db.putFor(deck.documentId, "decks", [deck]);
    told(deck.documentId);
  };
  K.removeDeck = async function (deck) {
    var c = await K.of(deck.id);
    await db.change(deck.documentId, {
      decks: { remove: [deck.id] },
      cards: {
        remove: c.map(function (x) {
          return x.id;
        })
      }
    });
    told(deck.documentId);
  };
  K.make = function (deck, data, order) {
    return Object.assign(
      {
        id: crypto.randomUUID(),
        deckId: deck.id,
        documentId: deck.documentId,
        type: "qa",
        front: "",
        back: "",
        source: null,
        level: "",
        own: false,
        order: order,
        createdAt: Date.now()
      },
      K.fresh(),
      data
    );
  };
  K.saveCards = async function (documentId, cards) {
    await db.putFor(documentId, "cards", cards);
    told(documentId);
  };
  K.removeCard = async function (card) {
    await db.change(card.documentId, { cards: { remove: [card.id] } });
    told(card.documentId);
  };

  /* Saves one answer. practice: true keeps the schedule as it is. Resolves to { card, review }. */
  K.answer = async function (card, rating, ms, practice) {
    var now = Date.now(),
      next = practice ? card : Object.assign({}, card, K.schedule(card, rating, now));
    next = Object.assign({}, next);
    delete next.mix;
    var review = {
      id: crypto.randomUUID(),
      cardId: card.id,
      deckId: card.deckId,
      documentId: card.documentId,
      at: now,
      rating: rating,
      ratingName: K.RATINGS[rating - 1].name,
      correct: rating > 1,
      ms: Math.min(600000, Math.round(ms)),
      type: card.type,
      level: card.level,
      topic: card.source ? card.source.heading : "",
      page: card.source ? card.source.n : null,
      practice: !!practice,
      stateBefore: card.state,
      stateAfter: next.state,
      intervalBefore: card.interval,
      intervalAfter: next.interval,
      easeAfter: next.ease,
      dueAfter: next.due
    };
    await db.change(
      card.documentId,
      practice ? { reviews: { put: [review] } } : { cards: { put: [next] }, reviews: { put: [review] } }
    );
    return { card: next, review: review };
  };
  K.undo = function (before, review) {
    var c = Object.assign({}, before);
    delete c.mix;
    return db.change(c.documentId, { cards: { put: [c] }, reviews: { remove: [review.id] } });
  };

  /* ================= Duplicates ================= */
  function flat(t) {
    return t
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
      .trim();
  }
  function words(t) {
    return new Set(SB.rag.terms(t));
  }
  function alike(a, b) {
    if (!a.size || !b.size) return 0;
    var n = 0;
    a.forEach(function (x) {
      if (b.has(x)) n++;
    });
    return n / (a.size + b.size - n);
  }
  /* Two cards are the same if their fronts match, or if nearly all words of front and back do. */
  K.isDuplicate = function (card, others) {
    var f = flat(card.front),
      all = words(card.front + " " + card.back),
      front = words(card.front),
      back = flat(card.back);
    return others.some(function (o) {
      if (flat(o.front) === f) return true;
      return (
        alike(all, words(o.front + " " + o.back)) >= 0.8 ||
        (flat(o.back) === back && alike(front, words(o.front)) >= 0.6)
      );
    });
  };

  /* ================= CSV ================= */
  K.csv = function (deck, cards) {
    /* A leading = + - or @ could run as a formula in Excel, so it gets an apostrophe. */
    function cell(v) {
      v = String(v === null || v === undefined ? "" : v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return '"' + v.replace(/"/g, '""') + '"';
    }
    var rows = [
      ["Front", "Back", "Type", "Source", "Difficulty", "Deck", "Times reviewed", "Next review"]
    ].concat(
      cards.map(function (c) {
        return [
          c.front,
          c.back,
          K.TYPES[c.type],
          c.source ? c.source.label : c.own ? "Own card" : "",
          c.level,
          deck.name,
          c.reps,
          c.state === "new"
            ? "New"
            : new Date(c.due - new Date(c.due).getTimezoneOffset() * MIN).toISOString().slice(0, 10)
        ];
      })
    );
    /* The mark at the start lets Excel show Urdu correctly. */
    return new Blob(
      [
        "\ufeff" +
          rows
            .map(function (r) {
              return r.map(cell).join(",");
            })
            .join("\r\n") +
          "\r\n"
      ],
      { type: "text/csv;charset=utf-8" }
    );
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
