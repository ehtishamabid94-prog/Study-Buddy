/* Study Buddy RAG tools: cleaning, chunking and the keyword index. No AI calls here.

   Chunk: { id, documentId, index, unit, page, pageEnd, heading, path, text, overlap, tokens, words, segments }
     index      position in the document, from 0
     page       first page, slide, sheet or section number (see unit); pageEnd is the last one
     heading    the nearest heading; path is every heading above it, joined with " > "
     overlap    how many characters at the start repeat the end of the previous chunk
     picture    id of the picture this chunk was read from, and pictureNo its number; other chunks have neither.
                Picture chunks come after all text chunks, so finding pictures later changes no text chunk.
     segments   [{ page, start, end }]: which characters of `text` come from which page, for exact citations */
(function ragTools(SB) {
  "use strict";
  SB.code.file(ragTools);
  var rag = (SB.rag = {}),
    tokens = function (t) {
      return SB.ai.estimateTokens(t);
    };
  rag.code = ragTools; /* heavy.js runs this same code in a worker */
  rag.words = function (t) {
    return (t.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’\u200c-]*/gu) || []).length;
  };

  /* ================= Clean ================= */
  function tidy(t) {
    return t
      .replace(/[\ufb00-\ufb06\ufb50-\ufdff\ufe70-\ufefc]/g, function (c) {
        return c.normalize("NFKC");
      }) /* joined letters, also Arabic and Urdu */
      .replace(/[\u00ad\u200b\u2060\ufeff\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/g, "")
      .replace(/[\t\u00a0\u2000-\u200a\u202f\u3000]/g, " ")
      .replace(/ {2,}/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  function median(a) {
    a = a.slice().sort(function (x, y) {
      return x - y;
    });
    return a.length ? a[a.length >> 1] : 0;
  }
  var PAGE_NUMBER = /^[-–—\s|]*(page|p\.|صفحہ)?\s*[0-9ivxlc۰-۹٠-٩]{1,5}(\s*(of|\/)\s*\d{1,5})?[-–—\s|.]*$/i;

  /* Lines that repeat at the top or bottom of many pages are headers and footers. */
  function findRepeats(rows, body) {
    var pages = rows.filter(function (r) {
        return r.lines && r.lines.length > 2;
      }),
      seen = new Map();
    function key(l, h) {
      /* "1. Cells" and "2. Atoms" in large type are headings, so only small text may differ by number. */
      return (
        (l.s >= body * 1.15 ? l.t.toLowerCase() : l.t.toLowerCase().replace(/[0-9۰-۹٠-٩]+/g, "#"))
          .replace(/\s+/g, " ")
          .trim() +
        "@" +
        Math.round((l.y / (h || 800)) * 25)
      );
    }
    function edge(r) {
      var s = r.lines.slice().sort(function (a, b) {
        return b.y - a.y;
      });
      return new Set(s.slice(0, 3).concat(s.slice(-3)));
    }
    pages.forEach(function (r) {
      new Set(
        Array.from(edge(r), function (l) {
          return key(l, r.height);
        })
      ).forEach(function (k) {
        seen.set(k, (seen.get(k) || 0) + 1);
      });
    });
    var need = Math.max(3, Math.ceil(pages.length * 0.3));
    return function (r) {
      if (!r.lines || !r.lines.length) return new Set();
      var e = edge(r),
        ys = r.lines.map(function (l) {
          return l.y;
        }),
        top = Math.max.apply(null, ys),
        bottom = Math.min.apply(null, ys);
      return new Set(
        Array.from(e).filter(function (l) {
          return (
            (pages.length > 2 && seen.get(key(l, r.height)) >= need) ||
            (pages.length > 1 && (l.y === top || l.y === bottom) && PAGE_NUMBER.test(l.t))
          );
        })
      );
    };
  }

  function linesToBlocks(row, body, drop, stats) {
    var lines = row.lines.filter(function (l) {
      if (drop.has(l)) {
        stats.removed++;
        if (stats.sample.length < 8 && stats.sample.indexOf(l.t) < 0) stats.sample.push(l.t);
        return false;
      }
      return true;
    });
    var gaps = [],
      widest = 0,
      out = [],
      cur = null,
      i;
    for (i = 1; i < lines.length; i++) {
      var g = lines[i - 1].y - lines[i].y;
      if (g > 0 && g < 4 * body) gaps.push(g);
    }
    lines.forEach(function (l) {
      widest = Math.max(widest, l.w);
    });
    var usual = median(gaps) || body * 1.2;
    lines.forEach(function (l, i) {
      var t = tidy(l.t),
        prev = lines[i - 1];
      if (!t) return;
      var gap = prev ? prev.y - l.y : 0,
        big = l.s >= body * 1.15 && t.length < 160 && /\p{L}/u.test(t);
      var apart = !prev || gap > usual * 1.45,
        heading = big || ((apart || (cur && cur.type === "heading")) && SB.parser.isHeadingText(t));
      if (heading) {
        if (
          cur &&
          cur.type === "heading" &&
          cur.s === l.s &&
          gap > 0 &&
          gap < l.s * 2 &&
          !/^\d+(\.\d+)*\s/.test(t)
        ) {
          cur.text += " " + t;
          stats.joined++;
          return;
        }
        cur = { type: "heading", level: l.s >= body * 1.6 ? 1 : l.s >= body * 1.3 ? 2 : 3, text: t, s: l.s };
        out.push(cur);
        return;
      }
      var bullet = SB.parser.BULLET.test(t);
      /* A new paragraph: a gap, a bullet, or a short last line that ended its sentence. A jump up the page is a new column. */
      var ended = prev && prev.w < widest * 0.75 && /[.!?:۔؟]["')\]]?$/.test(prev.t),
        column = gap < -usual && /[.!?:۔؟]$/.test(prev ? prev.t : "");
      if (!cur || cur.type === "heading" || apart || bullet || ended || column) {
        cur = { type: bullet ? "list" : "para", text: t };
        out.push(cur);
        return;
      }
      stats.joined++;
      if (/\p{Ll}[-‐]$/u.test(cur.text) && /^\p{Ll}/u.test(t)) cur.text = cur.text.replace(/[-‐]$/, "") + t;
      else cur.text += " " + t;
    });
    out.forEach(function (b) {
      delete b.s;
    });
    return out;
  }

  /* rows in, the same rows out with `blocks` and `text`. stats: { removed, joined, chars before and after, sample } */
  rag.clean = function (rows, onRow, trace) {
    var code = (trace || SB.code.none).enter("rag.clean", rows.length + " pages"),
      stats = { removed: 0, joined: 0, before: 0, after: 0, sample: [] },
      weight = new Map();
    rows.forEach(function (r) {
      (r.lines || []).forEach(function (l) {
        weight.set(l.s, (weight.get(l.s) || 0) + l.t.length);
      });
    });
    var body = 0,
      most = 0;
    weight.forEach(function (n, s) {
      if (n > most) {
        most = n;
        body = s;
      }
    });
    var repeats = findRepeats(rows, body),
      last = null;
    code.at(
      "headers and footers found",
      "Normal letters have size " + body,
      "Repeated lines will be removed"
    );
    rows.forEach(function (r, i) {
      var read = r.via === "vision",
        removed = stats.removed,
        joined = stats.joined,
        drop = r.lines && !read ? repeats(r) : new Set();
      if (r.lines && !read) {
        r.lines.forEach(function (l) {
          stats.before += l.t.length;
        });
        r.blocks = linesToBlocks(r, body, drop, stats);
      } else
        (r.blocks || []).forEach(function (b) {
          stats.before += b.text.length;
        });
      r.blocks = (r.blocks || [])
        .map(function (b) {
          return Object.assign({}, b, { text: b.type === "code" ? b.text : tidy(b.text) });
        })
        .filter(function (b) {
          return b.text;
        });
      /* A sentence that runs over to the next page is marked, so chunks join it with a space. */
      var first = r.blocks[0];
      if (
        last &&
        first &&
        last.type === "para" &&
        first.type === "para" &&
        !/[.!?:۔؟"')\]]$/.test(last.text) &&
        /^[\p{Ll}\p{Lo}]/u.test(first.text)
      )
        first.joins = true;
      if (r.blocks.length) last = r.blocks[r.blocks.length - 1];
      r.text = r.blocks
        .map(function (b) {
          return b.text;
        })
        .join("\n\n");
      r.words = rag.words(r.text);
      stats.after += r.text.length;
      code.at(
        "page cleaned",
        rag.place({ unit: r.unit, page: r.n, pageEnd: r.n }) + ", " + r.blocks.length + " paragraphs",
        r.words + " words, " + (stats.removed - removed) + " lines removed",
        { n: r.n }
      );
      if (onRow)
        onRow(r, i, {
          removed: Array.from(drop, function (l) {
            return l.t;
          }),
          removedLines: stats.removed - removed,
          joinedLines: stats.joined - joined
        });
    });
    code.end("all pages cleaned", stats.before + " characters before", stats.after + " characters after");
    return stats;
  };

  /* The headings of the whole document, in order: [{ n (page), level, text }]. */
  rag.outline = function (rows, onHeading, trace) {
    var code = (trace || SB.code.none).enter("rag.outline", rows.length + " pages"),
      list = [];
    rows.forEach(function (r) {
      (r.blocks || []).forEach(function (b) {
        if (b.type === "heading") {
          var h = { n: r.n, level: b.level, text: b.text };
          list.push(h);
          code.at(
            "heading found",
            rag.place({ unit: r.unit, page: r.n, pageEnd: r.n }) + ", level " + h.level,
            h.text.slice(0, 120),
            { n: r.n, heading: h.text }
          );
          if (onHeading) onHeading(h, r, list.length);
        }
      });
    });
    code.end("all headings found", rows.length + " pages", list.length + " headings");
    return list;
  };

  /* ================= Chunk ================= */
  rag.CHUNK = { min: 400, target: 500, max: 600, overlap: 60 };
  rag.chunk = function (rows, documentId, onChunk, trace) {
    var code = (trace || SB.code.none).enter("rag.chunk", rows.length + " pages"),
      S = rag.CHUNK,
      chunks = [],
      cur = [],
      size = 0,
      stack = [];
    function sep(p) {
      return p.joins ? " " : p.type === "table" ? "\n" : "\n\n";
    }
    function join(list) {
      return list
        .map(function (p, i) {
          return (i ? sep(p) : "") + p.text;
        })
        .join("");
    }
    function tail(list) {
      /* The last whole sentences, up to the overlap size. */
      var last = list[list.length - 1];
      if (!last || last.type === "heading") return null;
      var parts = last.type === "table" ? last.text.split("\n") : last.text.split(/(?<=[.!?۔؟])\s+/),
        take = "";
      for (var i = parts.length - 1; i >= 0; i--) {
        var next = parts[i] + (take ? (last.type === "table" ? "\n" : " ") : "") + take;
        if (tokens(next) > S.overlap) break;
        take = next;
      }
      if (!take) {
        var words = last.text.split(" ");
        for (i = words.length - 1; i >= 0 && tokens(words[i] + " " + take) <= S.overlap; i--)
          take = words[i] + (take ? " " : "") + take;
      }
      return take && take.length < last.text.length
        ? Object.assign({}, last, { text: take, repeat: true, joins: false })
        : null;
    }
    function flush(repeat) {
      /* Headings at the very end belong to the text that follows. */
      var carry = [];
      while (cur.length > 1 && cur[cur.length - 1].type === "heading") carry.unshift(cur.pop());
      var fresh = cur.filter(function (p) {
        return !p.repeat;
      });
      /* The first real text decides the heading, so a title page does not name the chunk. */
      var lead =
        fresh.filter(function (p) {
          return p.type !== "heading";
        })[0] || fresh[0];
      if (fresh.length) {
        var text = "",
          segs = [],
          over = 0;
        cur.forEach(function (p, i) {
          text += i ? sep(p) : "";
          var start = text.length;
          text += p.text;
          var s = segs[segs.length - 1];
          if (s && s.page === p.page) s.end = text.length;
          else segs.push({ page: p.page, start: start, end: text.length });
          if (p.repeat) over = text.length;
        });
        chunks.push({
          id: documentId + ":" + String(chunks.length).padStart(5, "0"),
          documentId: documentId,
          index: chunks.length,
          unit: fresh[0].unit,
          page: fresh[0].page,
          pageEnd: fresh[fresh.length - 1].page,
          heading: lead.heading,
          path: lead.path,
          text: text,
          overlap: over,
          tokens: tokens(text),
          words: rag.words(text),
          segments: segs
        });
        var made = chunks[chunks.length - 1];
        code.at(
          "chunk made",
          rag.place(made) + ", " + made.words + " words",
          "Chunk " + chunks.length + ", " + made.tokens + " tokens",
          {
            n: made.page,
            chunkId: made.id
          }
        );
      }
      var again = repeat && !carry.length ? tail(cur) : null;
      cur = (again ? [again] : []).concat(carry);
      size = tokens(join(cur));
    }
    function add(p) {
      cur.push(p);
      size = tokens(join(cur));
    }
    var pictures = [];
    rows.forEach(function (r) {
      (r.blocks || []).forEach(function (b) {
        if (b.type === "picture") {
          pictures.push({
            row: r,
            block: b,
            heading: stack.length ? stack[stack.length - 1].text : "",
            path: stack
              .map(function (h) {
                return h.text;
              })
              .join(" > ")
          });
          return;
        }
        if (b.type === "heading") {
          stack = stack
            .filter(function (h) {
              return h.level < b.level;
            })
            .concat({ level: b.level, text: b.text });
          if (size >= S.min) flush(false);
        }
        var base = {
          type: b.type,
          unit: r.unit,
          page: r.n,
          heading: stack.length ? stack[stack.length - 1].text : "",
          path: stack
            .map(function (h) {
              return h.text;
            })
            .join(" > "),
          joins: b.joins
        };
        var rest = b.text,
          n;
        while (rest) {
          n = tokens(rest);
          if (size + n + 1 <= S.max) {
            add(Object.assign({}, base, { text: rest }));
            rest = "";
          } else if (size >= S.min) flush(true);
          else {
            /* Too long to add whole: fill this chunk up to the target size and carry on. */
            var room = Math.max(60, S.target - size),
              piece = SB.ai.splitText(rest.slice(0, room * 6), room)[0],
              at = rest.indexOf(piece) + piece.length;
            add(Object.assign({}, base, { text: piece }));
            rest = rest.slice(at).trim();
            base = Object.assign({}, base, { joins: b.type !== "code" });
            if (rest) flush(true);
          }
        }
      });
    });
    flush(false);
    /* Headings with nothing after them, at the end of the document. */
    if (
      cur.some(function (p) {
        return !p.repeat;
      })
    ) {
      var end = cur;
      cur = end.concat({
        type: "end",
        unit: end[0].unit,
        page: end[end.length - 1].page,
        heading: "",
        path: "",
        text: ""
      });
      flush(false);
    }
    pictures.forEach(function (p) {
      SB.ai.splitText(p.block.text, S.max - 20).forEach(function (t, i) {
        /* Every part says that it comes from a picture. */
        if (i) t = "From the same picture, continued:\n" + t;
        chunks.push({
          id: documentId + ":" + String(chunks.length).padStart(5, "0"),
          documentId: documentId,
          index: chunks.length,
          unit: p.row.unit,
          page: p.row.n,
          pageEnd: p.row.n,
          heading: p.heading,
          path: p.path,
          text: t,
          overlap: 0,
          tokens: tokens(t),
          words: rag.words(t),
          segments: [{ page: p.row.n, start: 0, end: t.length }],
          picture: p.block.pic,
          pictureNo: p.block.no
        });
        code.at(
          "picture chunk made",
          "Picture " + p.block.no,
          "Chunk " + chunks.length + ", " + tokens(t) + " tokens",
          {
            n: p.row.n,
            picture: p.block.pic
          }
        );
      });
    });
    code.end("all text divided", rows.length + " pages", chunks.length + " chunks");
    if (onChunk) chunks.forEach(onChunk);
    return chunks;
  };
  rag.place = function (c) {
    var names = { page: "Page", slide: "Slide", sheet: "Sheet", section: "Section", image: "Image" };
    return (
      names[c.unit] +
      (c.unit === "image" ? "" : c.pageEnd > c.page ? "s " + c.page + " to " + c.pageEnd : " " + c.page) +
      (c.pictureNo ? ", picture " + c.pictureNo : "")
    );
  };

  /* ================= Keyword index (BM25) ================= */
  var STOP = new Set(
    "a an and are as at be been but by can did do does for from had has have how i if in into is it its of on or our she he so than that the their them then there these they this to was we were what when where which who why will with you your ka ki ke hai hain ko se mein aur کا کی کے ہے ہیں کو سے میں اور".split(
      " "
    )
  );
  rag.terms = function (text) {
    return (
      text
        .normalize("NFKD")
        .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, "")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) || []
    )
      .filter(function (w) {
        return !STOP.has(w) && w.length < 40;
      })
      .map(function (w) {
        return /^[a-z]{4,}$/.test(w) ? w.replace(/(ies)$/, "y").replace(/([^su])s$/, "$1") : w;
      });
  };
  /* { documentId, count, average, lengths: [per chunk], terms: [[term, [chunk, times, chunk, times, ...]]] } */
  rag.buildIndex = function (chunks, documentId, trace) {
    var code = (trace || SB.code.none).enter("rag.buildIndex", chunks.length + " chunks"),
      terms = new Map(),
      lengths = [];
    chunks.forEach(function (c, i) {
      var n = new Map(),
        list = rag.terms(c.text + " " + c.path);
      lengths.push(list.length);
      list.forEach(function (t) {
        n.set(t, (n.get(t) || 0) + 1);
      });
      n.forEach(function (k, t) {
        if (!terms.has(t)) terms.set(t, []);
        terms.get(t).push(i, k);
      });
      code.at(
        "words counted",
        "Chunk " + (i + 1) + ", " + list.length + " words",
        terms.size + " different words so far"
      );
    });
    code.end("index built", chunks.length + " chunks", terms.size + " different words");
    return {
      documentId: documentId,
      count: chunks.length,
      average:
        lengths.reduce(function (a, b) {
          return a + b;
        }, 0) / (chunks.length || 1),
      lengths: lengths,
      terms: Array.from(terms)
    };
  };
  /* Searches several documents as if they were one. Resolves to [{ documentId, index, score }], best first. Works without any AI key. */
  rag.searchMany = async function (ids, query, limit) {
    var want = Array.from(new Set(rag.terms(query))),
      list = [],
      total = 0,
      words = 0,
      df = new Map();
    for (var id of ids) {
      var ix = await SB.db.get("keywords", id);
      if (!ix) continue;
      var found = ix.terms.filter(function (t) {
        return want.indexOf(t[0]) >= 0;
      });
      total += ix.count;
      words += ix.average * ix.count;
      found.forEach(function (t) {
        df.set(t[0], (df.get(t[0]) || 0) + t[1].length / 2);
      });
      list.push({ id: id, lengths: ix.lengths, found: found });
    }
    var average = words / (total || 1),
      out = [];
    list.forEach(function (d) {
      var scores = new Map();
      d.found.forEach(function (t) {
        var p = t[1],
          n = df.get(t[0]),
          idf = Math.log(1 + (total - n + 0.5) / (n + 0.5));
        for (var i = 0; i < p.length; i += 2)
          scores.set(
            p[i],
            (scores.get(p[i]) || 0) +
              (idf * p[i + 1] * 2.2) / (p[i + 1] + 1.2 * (0.25 + (0.75 * d.lengths[p[i]]) / average))
          );
      });
      scores.forEach(function (v, k) {
        out.push({ documentId: d.id, index: k, score: v });
      });
    });
    return out
      .sort(function (a, b) {
        return b.score - a.score;
      })
      .slice(0, limit || 20);
  };
  rag.searchKeywords = function (documentId, query, limit) {
    return rag.searchMany([documentId], query, limit);
  };

  SB.code.show(ragTools, {
    "rag.clean": rag.clean,
    "rag.outline": rag.outline,
    "rag.chunk": rag.chunk,
    "rag.buildIndex": rag.buildIndex
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
