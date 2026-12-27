/* Study Buddy sources: numbered passages of a document, citations, and the source viewer.
   Every feature that cites the student's file uses this.

   var src = await StudyBuddy.source.load(documentId);   { doc, rows, chunks, passages, headings }
     passage  { id, unit, n (page), label, heading, headingIndex, text, chunk, picture (id, if it was read from a picture) }
     heading  { index, level, text, n, label, last }: passages with headingIndex from index to last belong to it
   source.write(passages)      the text for the AI; each passage starts with its marker, such as [S12]
   source.parse(text, known)   finds markers in an answer; known(id) says whether a marker is real
   source.open(documentId, { n, label, text, mode })   shows the page with the text highlighted */
(function (SB) {
  "use strict";
  var S = (SB.source = {}),
    db = SB.db,
    ui = SB.ui,
    tokens = function (t) {
      return SB.ai.estimateTokens(t);
    };
  var SIZE = 130;
  S.RULE =
    "Each passage starts with a marker such as [S12]. After every point, copy the marker of the passage it comes from, exactly in that form. Use one marker, or two if the point really needs both. Never write a marker that is not in the text.";

  function pause() {
    return new Promise(function (ok) {
      var c = new MessageChannel();
      c.port1.onmessage = function () {
        c.port1.close();
        ok();
      };
      c.port2.postMessage(0);
    });
  }
  S.load = async function (documentId) {
    var r = await Promise.all([
      db.get("documents", documentId),
      db.getAllBy("pages", "documentId", documentId),
      db.getAllBy("chunks", "documentId", documentId)
    ]);
    if (!r[0]) return null;
    var rows = r[1].sort(function (a, b) {
        return a.n - b.n;
      }),
      chunks = r[2].sort(function (a, b) {
        return a.index - b.index;
      });
    var headings = [],
      passages = [],
      cur = null,
      from = 0;
    function close() {
      if (cur && cur.text.trim()) {
        cur.text = cur.text.trim();
        cur.id = passages.length + 1;
        cur.chunk = cur.picture
          ? chunks.filter(function (c) {
              return c.picture === cur.picture && c.text.indexOf(cur.text.split("\n")[0].slice(0, 60)) >= 0;
            })[0] ||
            chunks.filter(function (c) {
              return c.picture === cur.picture;
            })[0] ||
            null
          : chunkOf(cur);
        passages.push(cur);
      }
      cur = null;
    }
    /* The chunk that holds this passage, looked for in reading order. */
    function chunkOf(p) {
      var key = p.text.split("\n")[0].slice(0, 60);
      for (var i = from; i < chunks.length; i++) {
        /* Chunks from pictures come last and are found by their picture. */
        var c = chunks[i];
        if (c.page > p.n || c.picture) break;
        if (c.pageEnd < p.n) continue;
        if (c.text.indexOf(key, Math.max(0, (c.overlap || 0) - 1)) >= 0) {
          from = i;
          return c;
        }
      }
      return (
        chunks.filter(function (c) {
          return !c.picture && c.page <= p.n && c.pageEnd >= p.n;
        })[0] || null
      );
    }
    for (var k0 = 0; k0 < rows.length; k0++) {
      /* A very long document is read in short turns, so the page does not freeze. */
      if (k0 % 25 === 24) await pause();
      read(rows[k0]);
    }
    function read(row) {
      close();
      (row.blocks || []).forEach(function (b) {
        if (b.type === "heading") {
          close();
          headings.push({
            index: headings.length,
            level: b.level || 1,
            text: b.text,
            n: row.n,
            label: row.label
          });
          return;
        }
        var h = headings[headings.length - 1],
          pic = b.type === "picture" ? b.pic : null;
        if (pic) close();
        SB.ai.splitText(b.text, pic ? SIZE * 2 : SIZE + 40).forEach(function (piece, part) {
          /* Every passage of a picture says so, and none mixes with the text around it. */
          if (pic) {
            cur = {
              id: 0,
              unit: row.unit,
              n: row.n,
              label: (row.unit === "section" ? "Section " + row.n : row.label) + ", picture " + b.no,
              heading: h ? h.text : "",
              headingIndex: h ? h.index : -1,
              text: (part ? "From the same picture: " : "") + piece,
              chunk: null,
              picture: pic
            };
            close();
            return;
          }
          if (cur && tokens(cur.text) + tokens(piece) > SIZE) close();
          if (!cur)
            cur = {
              id: 0,
              unit: row.unit,
              n: row.n,
              label: row.unit === "section" ? "Section " + row.n : row.label,
              heading: h ? h.text : "",
              headingIndex: h ? h.index : -1,
              text: "",
              chunk: null
            };
          cur.text += (cur.text ? "\n" : "") + piece;
        });
      });
    }
    close();
    headings.forEach(function (h, i) {
      var k = i + 1;
      while (k < headings.length && headings[k].level > h.level) k++;
      h.last = k - 1;
    });
    return { doc: r[0], rows: rows, chunks: chunks, passages: passages, headings: headings };
  };

  function safe(t) {
    return t.replace(/\[(\s*S\s*\d)/gi, "($1");
  }
  S.write = function (list) {
    var last = null;
    return list
      .map(function (p) {
        var head = p.headingIndex !== last && p.heading ? "## " + safe(p.heading) + "\n" : "";
        last = p.headingIndex;
        return head + "[S" + p.id + "] " + safe(p.text);
      })
      .join("\n\n");
  };
  S.cost = function (p) {
    return tokens(p.text) + tokens(p.heading) + 6;
  };
  S.chunksOf = function (list) {
    var seen = new Set();
    return list
      .map(function (p) {
        return p.chunk;
      })
      .filter(function (c) {
        return c && !seen.has(c.id) && seen.add(c.id);
      });
  };

  /* ================= Reading an answer with markers ================= */
  var MARK = /[\[(【]\s*(S\s*\d+(?:\s*(?:[,;،&–-]|and)?\s*S?\s*\d+)*)\s*[\])】]/gi;
  /* Returns blocks: { type: "heading" | "point", level, parts: [{ text, bold } | { cite: id }], cites: [ids], plain } */
  S.parse = function (text, known, streaming) {
    if (streaming) text = text.replace(/[\[(【]\s*(S[\d\s,;S–-]*)?$/i, "");
    var out = [];
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || /^([-*_=]\s*){3,}$/.test(line)) return;
      var h = /^(#{1,6})\s*(.*)$/.exec(line),
        type = "point",
        level = 0;
      if (h) {
        type = "heading";
        level = h[1].length;
        line = h[2];
      } else if (/^\*\*[^*]+\*\*:?$/.test(line) && line.length < 90) {
        type = "heading";
        level = 3;
        line = line.replace(/\*\*|:$/g, "");
      } else line = line.replace(/^([-*•–]|\(?[0-9۰-۹]{1,2}[.)۔])\s+/, "");
      var parts = [],
        cites = [],
        at = 0,
        m;
      MARK.lastIndex = 0;
      function words(t) {
        t.split(/(\*\*[^*]+\*\*)/).forEach(function (x) {
          if (x) {
            var b = /^\*\*(.+)\*\*$/.exec(x);
            parts.push({ text: b ? b[1] : x.replace(/\*\*/g, ""), bold: !!b });
          }
        });
      }
      while ((m = MARK.exec(line))) {
        words(line.slice(at, m.index).replace(/\s+$/, ""));
        at = m.index + m[0].length;
        (m[1].match(/\d+/g) || []).map(Number).forEach(function (id) {
          if (known(id) && cites.indexOf(id) < 0) {
            cites.push(id);
            parts.push({ cite: id });
          }
        });
      }
      words(line.slice(at));
      var plain = parts
        .map(function (p) {
          return p.text || "";
        })
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (plain)
        out.push({
          type: type,
          level: level,
          parts:
            type === "heading"
              ? parts.filter(function (p) {
                  return p.text;
                })
              : parts,
          cites: cites,
          plain: plain
        });
    });
    return out;
  };
  /* For a point the AI gave no marker: the passage that shares the most words, if it shares enough. */
  S.closest = function (plain, passages) {
    var want = Array.from(new Set(SB.rag.terms(plain)));
    if (want.length < 3) return null;
    var best = null,
      top = 0;
    passages.forEach(function (p) {
      var have = new Set(SB.rag.terms(p.text + " " + p.heading)),
        n =
          want.filter(function (t) {
            return have.has(t);
          }).length / want.length;
      if (n > top) {
        top = n;
        best = p;
      }
    });
    return top >= 0.6 ? best : null;
  };

  /* The source pages behind an AI item: its markers if they are real, otherwise the closest passage. One per page, up to 3. */
  S.sourcesOf = function (raw, plain, list) {
    var ids = (String(raw).match(/\d+/g) || []).map(Number),
      found = list
        .filter(function (p) {
          return ids.indexOf(p.id) >= 0;
        })
        .slice(0, 3),
      seen = {};
    if (!found.length) {
      var near = S.closest(plain, list);
      if (near) found = [near];
    }
    return found
      .filter(function (p) {
        return !seen[p.n] && (seen[p.n] = 1);
      })
      .map(S.asSource);
  };
  S.asSource = function (p) {
    return {
      n: p.n,
      unit: p.unit,
      label: p.label,
      text: p.text,
      heading: p.heading,
      chunkId: p.chunk ? p.chunk.id : null
    };
  };

  /* Passages about a topic the student typed, best first: words that are rare in the document count more. */
  S.match = function (passages, query) {
    var want = Array.from(new Set(SB.rag.terms(query))),
      sets = passages.map(function (p) {
        return SB.rag.terms(p.text + " " + p.heading);
      }),
      seen = new Map();
    want.forEach(function (t) {
      seen.set(
        t,
        sets.filter(function (s) {
          return s.indexOf(t) >= 0;
        }).length
      );
    });
    return passages
      .map(function (p, i) {
        return {
          passage: p,
          score: want.reduce(function (s, t) {
            var n = sets[i].filter(function (x) {
              return x === t;
            }).length;
            return s + (n ? Math.log(1 + passages.length / seen.get(t)) * (n / (n + 1.2)) : 0);
          }, 0)
        };
      })
      .filter(function (x) {
        return x.score > 0;
      })
      .sort(function (a, b) {
        return b.score - a.score;
      });
  };

  /* The passages for a topic: a heading with everything under it, or the best matches for typed words.
     A heading is also found without its number. pages: also use passages on these pages. most: how many matches at most. Throws a message for the student. */
  S.topic = function (src, text, pages, most) {
    var t = text.trim();
    if (!t) throw new Error("Type a topic, or pick one of the headings.");
    var bare = function (x) {
      return x
        .toLowerCase()
        .replace(/^[\d.]+[.:)\s]+/, "")
        .replace(/\s+/g, " ")
        .trim();
    };
    var h =
        src.headings.filter(function (x) {
          return x.text.toLowerCase() === t.toLowerCase();
        })[0] ||
        src.headings.filter(function (x) {
          return bare(x.text) && bare(x.text) === bare(t);
        })[0],
      list;
    if (h)
      list = src.passages.filter(function (p) {
        return p.headingIndex >= h.index && p.headingIndex <= h.last;
      });
    else {
      var on = new Set(
        S.match(src.passages, t)
          .slice(0, most || 40)
          .map(function (x) {
            return x.passage.id;
          })
      );
      if (pages && pages.length) {
        if (on.size > 14) on = new Set(Array.from(on).slice(0, 14));
        src.passages.forEach(function (p) {
          if (pages.indexOf(p.n) >= 0) on.add(p.id);
        });
      }
      list = src.passages.filter(function (p) {
        return on.has(p.id);
      });
    }
    if (!list.length)
      throw new Error('"' + t + '" was not found in this document. Try a word from your notes.');
    return { label: t, list: list };
  };
  /* Passages that fit in one request, spread evenly over the list, in document order. */
  S.spread = function (list, room) {
    var total = list.reduce(function (s, p) {
      return s + S.cost(p);
    }, 0);
    if (total <= room) return list;
    var step = total / room,
      out = [],
      sum = 0,
      next = 0;
    list.forEach(function (p, i) {
      if (i >= next && sum + S.cost(p) <= room) {
        out.push(p);
        sum += S.cost(p);
        next = Math.max(i + 1, next + step);
      }
    });
    return out;
  };

  /* ================= Terms ================= */
  S.termPattern = function (term, all) {
    var t = term
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/[\s-]+/g, "[\\s\\-]+");
    return new RegExp("(?<![\\p{L}\\p{N}])" + t + "(?:e?s)?(?![\\p{L}\\p{N}])", "iu" + (all ? "g" : ""));
  };
  /* Where a term really appears: [{ n, label, count }] */
  S.find = function (term, rows) {
    var re = S.termPattern(term, true);
    return rows
      .map(function (r) {
        return {
          n: r.n,
          unit: r.unit,
          label: r.unit === "section" ? "Section " + r.n : r.label,
          count: ((r.text || "").match(re) || []).length
        };
      })
      .filter(function (x) {
        return x.count;
      });
  };

  /* ================= Source viewer ================= */
  S.open = async function (documentId, at) {
    /* Text that was read from a picture opens that picture, whichever page asks for it. */
    if (at.mode !== "page" && at.mode !== "term") {
      var pic = await SB.pictures.holding(
        documentId,
        at.n,
        String(at.text || "").replace(/^From the same picture: /, "")
      );
      if (pic) return SB.pictures.open(documentId, pic.id, { text: at.text });
    }
    if (at.mode === "term") {
      var on = await db.get("pages", documentId + ":" + String(at.n).padStart(5, "0")),
        re = S.termPattern(at.text),
        inside =
          on &&
          (on.blocks || []).filter(function (b) {
            return re.test(b.text);
          });
      if (
        inside &&
        inside.length &&
        inside.every(function (b) {
          return b.type === "picture";
        })
      )
        return SB.pictures.open(documentId, inside[0].pic, { text: at.text, mode: "term" });
    }
    var d = await db.get("documents", documentId),
      row = await db.get("pages", documentId + ":" + String(at.n).padStart(5, "0"));
    if (!d || !row) {
      ui.toast("The source is no longer in your Library.", "warn");
      return;
    }
    var box = document.createElement("dialog");
    box.className = "dialog source";
    box.setAttribute("aria-labelledby", "source-title");
    box.innerHTML =
      '<header><div><h2 id="source-title"></h2><p></p></div><button type="button" class="icon-btn" aria-label="Close source">' +
      SB.icon("x", 22) +
      "</button></header>" +
      '<div class="crawl-paper" tabindex="0" role="region" aria-label="Source page"></div>' +
      (at.mode === "term" || at.mode === "page"
        ? ""
        : '<h3>Matching passage</h3><blockquote dir="auto" tabindex="0" aria-label="Matching passage"></blockquote>') +
      '<div class="btn-row"><a class="btn btn-quiet" href="' +
      SB.url("library") +
      "#doc=" +
      encodeURIComponent(documentId) +
      '">Read the whole document</a></div>';
    box.querySelector("h2").textContent = at.label;
    box.querySelector("header p").textContent =
      d.name +
      (row.via === "vision" ? ", read by Gemini from a picture" : "") +
      (at.mode === "term" ? ', showing "' + at.text + '"' : "");
    if (at.mode !== "term" && at.mode !== "page") {
      var q = box.querySelector("blockquote");
      q.textContent = at.text;
      if (/[\u0600-\u06ff]/.test(at.text)) {
        ui.loadUrduFont();
        q.classList.add("is-urdu");
      }
    }
    if (at.gone)
      box
        .querySelector("blockquote")
        .insertAdjacentHTML(
          "afterend",
          '<p class="hint">This document has changed since, so the passage may have moved.</p>'
        );
    box.querySelector("button").addEventListener("click", function () {
      box.close();
    });
    box.addEventListener("click", function (e) {
      if (e.target === box) box.close();
    });
    box.addEventListener("close", function () {
      box.remove();
      view.close();
    });
    document.body.appendChild(box);
    box.showModal();
    var view = SB.pageView(function () {
      return box.querySelector(".crawl-paper");
    });
    view.show(documentId, {
      mode: at.mode || "cite",
      n: at.n,
      text: at.text,
      chunkId: null,
      removed: [],
      picture: at.picture || null
    });
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
