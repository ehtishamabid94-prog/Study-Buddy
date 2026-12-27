/* Study Buddy pipeline scene: the animated diagram of the Pipeline page. No page code here.

   Everything is a function of time, so playing, dragging the timeline and still steps show the same picture:
     var s = StudyBuddy.pipeScene(data);     s.stages [{ id, label, start, dur, still }], s.total
     s.draw(ctx, t, cam, { width, height, colors, whole, poster })      s.focus(t)  the view that shows the current stage
     s.layout("wide" | "tall")      s.hit(x, y)  the stage at a point of the drawing

   data: { name, unit, count, lines: [{ t, junk }], removed, chunks: [{ n, label, text, nums, pos: [x, y, z] }] (the first four are cut from the text),
           totalChunks, dims, embedded, answered, question, intent, topic, language, rewritten, variations, query: { pos, nums },
           found: [chunk index], order: [{ i, from, to, kept, score }], context: { sources: [i], used, budget }, model, answer, notFound } */
(function (SB) {
  "use strict";
  var FONT = '"Figtree Variable", "Figtree", "Segoe UI", sans-serif',
    HEAD = '"Bricolage Grotesque Variable", "Bricolage Grotesque", "Arial Black", sans-serif',
    URDU = '"Segoe UI", Tahoma, Arial, sans-serif',
    ARABIC = /[\u0600-\u06ff]/;
  var LIST = [
    ["document", "Document", 4, 0.9],
    ["extract", "Text extraction", 6.5, 0.72],
    ["clean", "Cleaning", 6, 0.36],
    ["chunk", "Chunking", 6.5, 0.95],
    ["embed", "Embeddings", 6.5, 0.95],
    ["store", "Vector store", 7.5, 0.95],
    ["question", "Question", 4.5, 0.95],
    ["understand", "Query understanding", 5, 0.95],
    ["rewrite", "Rewriting", 6, 0.95],
    ["retrieve", "Retrieval", 12, 0.6],
    ["rerank", "Reranking", 8, 0.62],
    ["context", "Context", 6.5, 0.95],
    ["llm", "LLM", 7, 0.8],
    ["answer", "Answer with citations", 9, 0.97]
  ];
  var W = 300,
    H = 232,
    COL = ["coral", "marigold", "mint", "sky", "pink"];
  function clamp(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }
  function seg(p, a, b) {
    return clamp((p - a) / (b - a));
  }
  function E(v) {
    v = clamp(v);
    return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
  }
  function back(v) {
    v = clamp(v);
    return 1 + 2.2 * Math.pow(v - 1, 3) + 1.2 * Math.pow(v - 1, 2);
  }
  function mix(a, b, k) {
    return a + (b - a) * k;
  }

  SB.pipeScene = function (D) {
    var S = {},
      at = 0,
      count = D.answered ? 14 : 6;
    S.data = D;
    S.stages = LIST.map(function (l, i) {
      var s = { id: l[0], label: l[1], dur: l[2], still: l[3], index: i, on: i < count, start: at };
      if (i < count) at += l[2];
      return s;
    });
    S.total = at;
    S.at = function (t) {
      for (var i = count - 1; i > 0; i--) if (t >= S.stages[i].start - 1e-6) return i;
      return 0;
    };
    S.still = function (i) {
      var s = S.stages[i];
      return s.start + s.dur * s.still;
    };
    function P(i, t) {
      var s = S.stages[i];
      return s.on ? clamp((t - s.start) / s.dur) : 0;
    }

    /* ================= Where things are ================= */
    var L = null;
    S.layout = function (kind) {
      if (L && L.kind === kind) return;
      var n = [],
        i;
      if (kind === "wide") {
        for (i = 0; i < 5; i++) n.push({ x: 180 + i * 356, y: 215, w: W, h: H });
        n.push({ x: 2145, y: 215, w: 640, h: 330 });
        for (i = 0; i < 8; i++) n.push({ x: 180 + i * 320, y: 745, w: W - 8, h: H });
        L = {
          kind: kind,
          n: n,
          bands: [
            [0, 0, 2500, 432],
            [0, 560, 2600, 360]
          ],
          w: 2600,
          h: 920,
          pipe: [
            [2145, 382],
            [2145, 497],
            [n[9].x, 497],
            [n[9].x, 627]
          ]
        };
      } else {
        var y = 190;
        for (i = 0; i < 14; i++) {
          if (i === 6) y += 70;
          var h = i === 5 ? 330 : H;
          n.push({ x: 0, y: y + h / 2, w: 320, h: h });
          y += h + 96;
        }
        L = {
          kind: kind,
          n: n,
          bands: [
            [-185, 110, 370, n[5].y + 165 + 66 - 110],
            [-185, n[6].y - H / 2 - 80, 370, n[13].y + H / 2 + 70 - (n[6].y - H / 2 - 80)]
          ],
          w: 370,
          h: y,
          pipe: [
            [160, n[5].y + 60],
            [176, n[5].y + 60],
            [176, n[9].y],
            [160, n[9].y]
          ]
        };
      }
      S.box = L;
    };
    S.layout("wide");
    /* A point on the pipe between the vector store and Retrieval, 0 at the store. */
    function pipe(q) {
      var p = L.pipe,
        len = [],
        all = 0,
        i;
      for (i = 1; i < p.length; i++) {
        len.push(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
        all += len[i - 1];
      }
      var d = clamp(q) * all;
      for (i = 0; i < len.length; i++) {
        if (d <= len[i] || i === len.length - 1) {
          var k = clamp(d / len[i]);
          return [mix(p[i][0], p[i + 1][0], k), mix(p[i][1], p[i + 1][1], k)];
        }
        d -= len[i];
      }
    }

    /* The view for a moment: the camera goes to the store while Retrieval searches in it. */
    S.focus = function (t) {
      var i = S.at(t),
        n = L.n[i],
        p = P(i, t),
        wide = L.kind === "wide",
        box = function (k) {
          var m = L.n[k];
          return {
            x: m.x,
            y: m.y + 16,
            w: k === 5 ? (wide ? 800 : 360) : wide ? 620 : 350,
            h: m.h + (wide ? 118 : 92)
          };
        };
      if (i !== 9) return box(i);
      var a = box(9),
        b = box(5),
        k = p < 0.5 ? E(seg(p, 0.08, 0.22)) : 1 - E(seg(p, 0.66, 0.8));
      return { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.w, b.w, k), h: mix(a.h, b.h, k) };
    };
    S.hit = function (x, y) {
      for (var i = 0; i < 14; i++) {
        var n = L.n[i];
        if (Math.abs(x - n.x) < n.w / 2 + 10 && y > n.y - n.h / 2 - 10 && y < n.y + n.h / 2 + 58) return i;
      }
      return -1;
    };

    /* ================= Drawing tools ================= */
    var g,
      C,
      Z,
      now,
      cache = new Map();
    function face(s) {
      return ARABIC.test(s) ? URDU : FONT;
    }
    function width(s, size, weight, font) {
      var k = weight + "|" + (font || "") + "|" + s,
        v = cache.get(k);
      if (v === undefined) {
        var old = g.font;
        g.font = weight + " 100px " + (font || face(s));
        v = g.measureText(s).width / 100;
        g.font = old;
        if (cache.size > 4000) cache.clear();
        cache.set(k, v);
      }
      return v * size;
    }
    function lines(s, size, weight, w, max) {
      var key = "L" + [size, weight, w, max, s].join("|"),
        had = cache.get(key);
      if (had) return had;
      var out = [],
        cur = "",
        cut = false;
      s.split(/\s+/)
        .filter(Boolean)
        .some(function (x) {
          while (width(x, size, weight) > w && x.length > 4) x = x.slice(0, -2);
          var n = cur ? cur + " " + x : x;
          if (cur && width(n, size, weight) > w) {
            out.push(cur);
            cur = x;
            if (out.length === max) {
              cut = true;
              return true;
            }
          } else cur = n;
          return false;
        });
      if (!cut && cur) out.push(cur);
      if (cut && out.length) {
        var l = out[out.length - 1];
        while (l && width(l + "…", size, weight) > w) l = l.slice(0, -1);
        out[out.length - 1] = l + "…";
      }
      cache.set(key, out);
      return out;
    }
    function rect(x, y, w, h, r, fill, stroke, sw) {
      g.beginPath();
      g.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = sw || 2;
        g.stroke();
      }
    }
    /* Text that would be too small to read is drawn as bars. o: { size, weight, color, align, max, font, lh, show } show: part of the letters, 0 to 1 */
    function text(s, x, y, w, o) {
      s = String(s || "");
      var size = o.size || 13,
        wt = o.weight || 500,
        ls = lines(s, size, wt, w, o.max || 1),
        lh = size * (o.lh || 1.32),
        rtl = ARABIC.test(s),
        al = o.align || (rtl ? "right" : "left"),
        left = o.show === undefined ? 1e9 : Math.round(ls.join("").length * o.show);
      g.fillStyle = o.color || C.text;
      if (o.middle) y -= (ls.length * lh) / 2;
      ls.forEach(function (l, i) {
        if (left <= 0) return;
        var part = left < l.length ? l.slice(0, left) : l;
        left -= l.length;
        var tx = al === "center" ? x + w / 2 : al === "right" ? x + w : x;
        if (size * Z < 5.2) {
          var bw = width(part, size, wt);
          fade(0.55, function () {
            g.fillRect(
              al === "center" ? tx - bw / 2 : al === "right" ? tx - bw : tx,
              y + lh * i + lh * 0.3,
              bw,
              size * 0.42
            );
          });
          return;
        }
        g.font = wt + " " + size + "px " + (o.font || face(s));
        g.textAlign = al;
        g.textBaseline = "middle";
        g.direction = rtl ? "rtl" : "ltr";
        g.fillText(part, tx, y + lh * (i + 0.5));
      });
      return ls.length * lh;
    }
    function group(alpha, work, x, y, scale, turn) {
      if (alpha <= 0.004) return;
      g.save();
      g.globalAlpha *= clamp(alpha);
      if (x || y) g.translate(x || 0, y || 0);
      if (turn) g.rotate(turn);
      if (scale !== undefined && scale !== 1) g.scale(scale, scale);
      work();
      g.restore();
    }
    function fade(a, work) {
      var old = g.globalAlpha;
      g.globalAlpha = old * clamp(a);
      work();
      g.globalAlpha = old;
    }
    function path(pts, color, w, dash) {
      g.beginPath();
      pts.forEach(function (p, i) {
        if (i) g.lineTo(p[0], p[1]);
        else g.moveTo(p[0], p[1]);
      });
      g.strokeStyle = color;
      g.lineWidth = w;
      g.setLineDash(dash || []);
      g.lineJoin = "round";
      g.lineCap = "round";
      g.stroke();
      g.setLineDash([]);
    }
    /* The colour of a chunk stays the same at every stage. */
    var tint = new Map();
    ((D.context && D.context.sources) || []).concat([0, 1, 2, 3]).forEach(function (i) {
      if (!tint.has(i)) tint.set(i, COL[tint.size % 5]);
    });
    function color(i) {
      return C[tint.get(i) || "paper"];
    }
    function tag(s, x, y, fill, size) {
      var w = width(s, size || 13, 700) + 18;
      rect(x, y, w, 24, 6, fill);
      text(s, x + 9, y + 12, w, { size: size || 13, weight: 700, color: C.ink, middle: true });
      return w;
    }
    function chunkCard(i, x, y, w, h, max) {
      var c = D.chunks[i];
      if (!c) return;
      rect(x, y, w, h, 7, C.paper);
      g.save();
      g.beginPath();
      g.roundRect(x, y, w, h, 7);
      g.clip();
      g.fillStyle = color(i);
      g.fillRect(x, y, w, 20);
      g.restore();
      text("Chunk " + c.n, x + 8, y + 10, w - 14, { size: 11.5, weight: 700, color: C.ink, middle: true });
      text(c.text, x + 8, y + 25, w - 16, { size: 10.5, color: C.ink, max: max || 3, lh: 1.25 });
    }
    function sheet(x, y, w, h) {
      rect(x + 4, y + 5, w, h, 5, C.field);
      rect(x, y, w, h, 5, C.paper);
    }

    /* ================= The stages, each centred on 0, 0. p goes from 0 to 1 ================= */
    var A = {
      document: function (p) {
        var n = Math.min(4, Math.max(1, D.count)),
          k = back(seg(p, 0, 0.4));
        group(
          seg(p, 0, 0.2),
          function () {
            for (var i = n - 1; i >= 0; i--) sheet(-66 + i * 9 * k, -98 + i * -4 * k + 14, 128, 168);
            rect(-66, -84, 128, 26, [5, 5, 0, 0], C.sky);
            text(D.name, -58, -71, 112, { size: 11.5, weight: 700, color: C.ink, middle: true });
            D.lines.slice(0, 7).forEach(function (l, i) {
              text(l.t, -56, -50 + i * 17, 108, { size: 9.5, color: C.ink });
            });
          },
          0,
          mix(-46, 0, k)
        );
        group(
          seg(p, 0.45, 0.6),
          function () {
            tag(D.count + " " + D.unit + (D.count === 1 ? "" : "s"), 20, 66, C.marigold);
          },
          0,
          0
        );
      },
      extract: function (p) {
        var scan = E(seg(p, 0.32, 0.9)),
          top = -88,
          step = 21;
        group(seg(p, 0.16, 0.22), function () {
          sheet(-108, -100, 212, 196);
          D.lines.slice(0, 8).forEach(function (l, i) {
            var y = top + i * step,
              done = scan * 8 > i + 0.4;
            if (done) text(l.t, -96, y + 8, 190, { size: 11.5, weight: 500, color: C.ink, middle: true });
            else
              fade(0.4, function () {
                for (var b = 0, x = -96; b < 5; b++) {
                  var w = 18 + ((i * 7 + b * 13) % 27);
                  if (x + w > 92) break;
                  rect(x, y + 1, w, 13, 2, C.ink);
                  x += w + 6;
                }
              });
          });
          if (p > 0.3 && p < 0.93) {
            var y = -96 + scan * 184;
            fade(0.22, function () {
              g.fillStyle = C.sky;
              g.fillRect(-108, y - 20, 212, 20);
            });
            path(
              [
                [-116, y],
                [112, y]
              ],
              C.sky,
              4
            );
          }
        });
      },
      clean: function (p) {
        var hit = seg(p, 0.16, 0.32),
          go = E(seg(p, 0.44, 0.66)),
          y = -88;
        group(seg(p, 0.1, 0.16), function () {
          sheet(-108, -100, 212, 196);
          D.lines.slice(0, 8).forEach(function (l) {
            var h = l.junk ? 21 * (1 - go) : 21;
            if (l.junk) {
              if (go < 1)
                group(
                  1 - go,
                  function () {
                    fade(hit, function () {
                      rect(-100, y - 1, 196, 19, 4, C.coral);
                    });
                    text(l.t, -94, y + 8, 186, { size: 11.5, color: C.ink, middle: true });
                    if (hit)
                      path(
                        [
                          [-94, y + 8],
                          [-94 + Math.min(184, width(l.t, 11.5, 500)) * hit, y + 8]
                        ],
                        C.ink,
                        1.6
                      );
                  },
                  go * 70
                );
            } else text(l.t, -96, y + 8, 190, { size: 11.5, color: C.ink, middle: true });
            y += h;
          });
        });
        group(seg(p, 0.7, 0.82), function () {
          var s = D.removed
              ? D.removed + (D.removed === 1 ? " repeated line" : " repeated lines") + " removed"
              : "Nothing had to be removed",
            w = width(s, 12.5, 700) + 18;
          tag(s, -w / 2, 74, C.marigold, 12.5);
        });
      },
      chunk: function (p) {
        var n = Math.min(4, D.chunks.length),
          cut = seg(p, 0.18, 0.36),
          go = E(seg(p, 0.4, 0.78));
        group(seg(p, 0.1, 0.16), function () {
          for (var i = 0; i < n; i++) {
            var x0 = -74,
              y0 = -100 + i * 49,
              x1 = n === 1 ? -70 : -141 + (i % 2) * 145,
              y1 = n <= 2 ? -46 : -104 + (i >> 1) * 107,
              x = mix(x0, x1, go),
              y = mix(y0, y1, go),
              w = mix(148, n === 1 ? 140 : 136, go),
              h = mix(48, 98, go);
            if (go < 0.02) {
              rect(x, y, w, 49, 0, C.paper);
              fade(cut, function () {
                g.fillStyle = color(i);
                g.fillRect(x, y, 6, 49);
              });
              text(D.chunks[i].text, x + 13, y + 5, w - 20, { size: 10.5, color: C.ink, max: 3, lh: 1.25 });
            } else
              group(1, function () {
                chunkCard(i, x, y, w, h, go > 0.5 ? 5 : 2);
              });
          }
          if (cut && go < 0.3)
            for (i = 1; i < n; i++) {
              var c = seg(cut, (i - 1) / n, i / n);
              group(1 - go * 3, function () {
                path(
                  [
                    [-92, -100 + i * 49],
                    [-92 + 184 * c, -100 + i * 49]
                  ],
                  C.coral,
                  3,
                  [8, 6]
                );
              });
            }
        });
        group(seg(p, 0.82, 0.92), function () {
          var s = SB.crawl.count(D.totalChunks, "chunk"),
            w = width(s, 13, 700) + 18;
          tag(s, -w / 2, -12, C.marigold);
        });
      },
      embed: function (p) {
        if (!D.embedded) {
          group(seg(p, 0.1, 0.3), function () {
            text("This document has no embeddings, so only its keywords can be searched.", -120, 0, 240, {
              size: 15,
              weight: 600,
              max: 4,
              align: "center",
              middle: true
            });
          });
          return;
        }
        var n = Math.min(3, D.chunks.length);
        for (var r = 0; r < n; r++)
          group(seg(p, 0.1 + r * 0.04, 0.18 + r * 0.04), function () {
            var y = -100 + r * 62,
              c = D.chunks[r];
            rect(-142, y, 92, 48, 6, C.paper);
            rect(-142, y, 6, 48, [6, 0, 0, 6], color(r));
            text(c.text, -131, y + 5, 78, { size: 9.5, color: C.ink, max: 3, lh: 1.28 });
            var k = E(seg(p, 0.22 + r * 0.07, 0.34 + r * 0.07));
            path(
              [
                [-44, y + 24],
                [-44 + 22 * k, y + 24]
              ],
              color(r),
              4
            );
            c.nums.slice(0, 5).forEach(function (v, i) {
              var q = back(seg(p, 0.32 + r * 0.08 + i * 0.035, 0.42 + r * 0.08 + i * 0.035));
              if (q <= 0) return;
              group(
                q,
                function () {
                  var a = Math.min(1, Math.abs(v) / D.top);
                  rect(-14, -20, 28, 40, 4, C.card3);
                  fade(0.3 + 0.7 * a, function () {
                    rect(-14, -20, 28, 40, 4, color(r));
                  });
                  rect(-14, -8, 28, 16, 0, C.bg);
                  text(v.toFixed(3).replace("0.", "."), -14, 0, 28, {
                    size: 9.5,
                    weight: 700,
                    align: "center",
                    middle: true
                  });
                },
                1 + i * 30,
                y + 24,
                0.4 + 0.6 * q
              );
            });
          });
        group(seg(p, 0.78, 0.88), function () {
          var s = SB.crawl.num(D.dims) + " numbers for each chunk",
            w = width(s, 12.5, 700) + 18;
          tag(s, -w / 2, 88, C.marigold, 12.5);
        });
      },
      question: function (p) {
        var k = back(seg(p, 0, 0.3));
        group(
          seg(p, 0, 0.12),
          function () {
            rect(-136, -84, 272, 142, 20, C.mint);
            g.beginPath();
            g.moveTo(-92, 50);
            g.lineTo(-98, 90);
            g.lineTo(-48, 50);
            g.fill();
            text(D.question, -116, -13, 232, {
              size: 18,
              weight: 600,
              color: C.ink,
              max: 5,
              middle: true,
              show: seg(p, 0.22, 0.78)
            });
          },
          0,
          0,
          0.7 + 0.3 * k
        );
      },
      understand: function (p) {
        [
          ["Intent", D.intent, "marigold"],
          ["Topic", D.topic || "none", "sky"],
          ["Language", D.language, "pink"]
        ].forEach(function (r, i) {
          var k = back(seg(p, 0.2 + i * 0.17, 0.4 + i * 0.17));
          group(
            seg(p, 0.2 + i * 0.17, 0.28 + i * 0.17),
            function () {
              rect(-138, -27, 276, 54, 9, C[r[2]]);
              text(r[0], -124, 0, 80, { size: 13, weight: 600, color: C.ink, middle: true });
              text(r[1], -44, 0, 172, { size: 18, weight: 700, color: C.ink, middle: true, max: 2, lh: 1.1 });
            },
            mix(-60, 0, k),
            -72 + i * 66
          );
        });
      },
      rewrite: function (p) {
        var had = new Set(D.question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
        group(seg(p, 0.1, 0.2), function () {
          rect(-138, -102, 276, 52, 9, C.card3);
          text(D.question, -126, -76, 252, { size: 14, weight: 500, max: 2, middle: true, lh: 1.25 });
        });
        group(seg(p, 0.24, 0.34), function () {
          path(
            [
              [0, -46],
              [0, -30]
            ],
            C.mint,
            4
          );
          path(
            [
              [-7, -36],
              [0, -29],
              [7, -36]
            ],
            C.mint,
            4
          );
        });
        group(seg(p, 0.32, 0.42), function () {
          rect(-138, -24, 276, 74, 9, C.mint);
          words(D.rewritten, -126, -18, 252, 14.5, 3, function (w, i, all) {
            return {
              show: seg(p, 0.4 + (0.35 * i) / all, 0.44 + (0.35 * i) / all),
              mark: !had.has((w.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [""])[0])
            };
          });
        });
        (D.variations || []).slice(0, 2).forEach(function (v, i) {
          group(seg(p, 0.8 + i * 0.06, 0.88 + i * 0.06), function () {
            rect(-138, 57 + i * 25, 276, 22, 6, C.card3);
            text(v, -128, 68 + i * 25, 256, { size: 11.5, weight: 600, middle: true });
          });
        });
      },
      retrieve: function (p) {
        (D.found || []).slice(0, 5).forEach(function (i, r) {
          group(seg(p, 0.76 + r * 0.02, 0.8 + r * 0.02), function () {
            row(i, r + 1, -106 + r * 37, 34, C.paper);
          });
        });
        if (D.found && D.found.length > 5)
          group(seg(p, 0.9, 0.96), function () {
            var s = SB.crawl.count(D.foundTotal, "chunk") + " found",
              w = width(s, 12.5, 700) + 18;
            tag(s, 138 - w, 83, C.marigold, 12.5);
          });
      },
      rerank: function (p) {
        var go = E(seg(p, 0.22, 0.6)),
          out = E(seg(p, 0.7, 0.88)),
          rows = D.order || [],
          h = Math.min(38, 208 / Math.max(1, rows.length));
        rows.forEach(function (o) {
          var y0 = -104 + o.a * h,
            y1 = -104 + o.b * h,
            lift = Math.sin(go * Math.PI) * (o.b < o.a ? 10 : o.b > o.a ? -10 : 0);
          group(
            seg(p, 0.08, 0.14) * (o.kept ? 1 : 1 - out * 0.72),
            function () {
              row(
                o.i,
                go < 0.5 ? o.from : o.to,
                0,
                h - 4,
                o.kept && p > 0.64 ? C.mint : C.paper,
                go > 0.5 ? o.score : "",
                !o.kept && out > 0.3
              );
            },
            lift + (o.kept ? 0 : out * 8),
            mix(y0, y1, go)
          );
        });
      },
      context: function (p) {
        var s = ((D.context && D.context.sources) || []).slice(0, 5);
        group(seg(p, 0.06, 0.14), function () {
          sheet(-116, -106, 228, 172);
        });
        if (!s.length)
          text("No sources", -100, -20, 200, { size: 15, weight: 600, color: C.ink, align: "center" });
        s.forEach(function (i, k) {
          var q = back(seg(p, 0.14 + k * 0.1, 0.3 + k * 0.1));
          group(
            seg(p, 0.14 + k * 0.1, 0.2 + k * 0.1),
            function () {
              rect(-108, -14, 24, 26, 5, color(i));
              text(String(k + 1), -108, -1, 24, {
                size: 14,
                weight: 800,
                color: C.ink,
                align: "center",
                middle: true
              });
              text(D.chunks[i].text, -78, -1, 182, {
                size: 10,
                color: C.ink,
                max: 2,
                middle: true,
                lh: 1.25
              });
            },
            mix(-90, 0, q),
            -84 + k * 32
          );
        });
        if (D.context)
          group(seg(p, 0.1, 0.2), function () {
            rect(-116, 78, 228, 14, 4, C.card3);
            rect(
              -116,
              78,
              228 * Math.min(1, D.context.used / D.context.budget) * E(seg(p, 0.2, 0.85)),
              14,
              4,
              C.mint
            );
            text(
              SB.crawl.num(D.context.used) + " of " + SB.crawl.num(D.context.budget) + " tokens",
              -116,
              95,
              228,
              { size: 11.5, weight: 600 }
            );
          });
      },
      llm: function (p, t) {
        var inn = E(seg(p, 0.06, 0.26)),
          on = seg(p, 0.24, 0.34);
        group(
          1 - seg(p, 0.22, 0.28),
          function () {
            sheet(-34, -40, 68, 80);
          },
          mix(-150, -76, inn),
          -12,
          1 - inn * 0.5
        );
        rect(-140, -92, 128, 156, 18, C.mint);
        for (var i = 0; i < 5; i++) {
          var w = on ? 0.45 + 0.55 * Math.abs(Math.sin(t * 2.6 + i * 0.9)) : 0.35;
          rect(-122, -72 + i * 25, 92 * w, 14, 4, C.ink);
        }
        text(D.model || "AI model", -140, 70, 280, { size: 12, weight: 700, max: 1 });
        var out = (D.answer || "")
          .replace(/\s*\[\d+\]/g, "")
          .replace(/\*\*/g, "")
          .replace(/\s+/g, " ");
        if (p > 0.3) {
          path(
            [
              [-6, -14],
              [-6 + 16 * seg(p, 0.3, 0.36), -14]
            ],
            C.mint,
            4
          );
          text(out || "Not in your documents", 20, -96, 118, {
            size: 13,
            weight: 600,
            max: 9,
            show: seg(p, 0.36, 0.98),
            lh: 1.34
          });
        }
      },
      answer: function (p, t, cam) {
        if (D.notFound) {
          var k = back(seg(p, 0.05, 0.3));
          group(
            seg(p, 0.05, 0.15),
            function () {
              rect(-136, -76, 272, 130, 14, C.marigold);
              text("Your documents do not contain the answer to this.", -116, -11, 232, {
                size: 19,
                weight: 700,
                color: C.ink,
                max: 4,
                middle: true
              });
            },
            0,
            0,
            0.8 + 0.2 * k
          );
          return;
        }
        group(seg(p, 0.02, 0.1), function () {
          rect(-142, -110, 284, 132, 10, C.card3);
        });
        var say = function (on) {
            return words(D.answer || "", -130, -104, 260, 13, 7, function (w, i, all) {
              return { show: on ? seg(p, 0.06 + (0.4 * i) / all, 0.1 + (0.4 * i) / all) : 0 };
            });
          },
          chips = say(false),
          src = ((D.context && D.context.sources) || [])
            .map(function (i, k) {
              return { i: i, n: k + 1 };
            })
            .filter(function (s) {
              return (D.answer || "").indexOf("[" + s.n + "]") >= 0;
            })
            .slice(0, 5),
          w = src.length ? Math.min(66, 284 / src.length - 6) : 0;
        src.forEach(function (s, k) {
          var x = -142 + k * (284 / src.length) + (284 / src.length - w) / 2,
            q = back(seg(p, 0.48 + k * 0.03, 0.58 + k * 0.03));
          s.x = x + w / 2;
          group(
            seg(p, 0.48 + k * 0.03, 0.54 + k * 0.03),
            function () {
              rect(x, 62, w, 46, 7, color(s.i));
              text(String(s.n), x, 77, w, {
                size: 17,
                weight: 800,
                color: C.ink,
                align: "center",
                middle: true,
                font: HEAD
              });
              text(D.chunks[s.i].label, x + 3, 96, w - 6, {
                size: 9.5,
                weight: 700,
                color: C.ink,
                align: "center",
                middle: true
              });
            },
            0,
            (1 - q) * 26
          );
        });
        chips.forEach(function (c, k) {
          var s = src.filter(function (z) {
              return z.n === c.n;
            })[0],
            q = E(seg(p, 0.6 + k * 0.03, 0.74 + k * 0.03));
          if (!s || q <= 0) return;
          var x1 = c.x,
            y1 = c.y + 9,
            x2 = s.x,
            y2 = 62;
          g.save();
          g.beginPath();
          g.moveTo(x1, y1);
          for (var u = 0; u <= q; u += 0.05) {
            var a = 1 - u;
            g.lineTo(
              a * a * a * x1 + 3 * a * a * u * x1 + 3 * a * u * u * x2 + u * u * u * x2,
              a * a * a * y1 + 3 * a * a * u * (y1 + 34) + 3 * a * u * u * (y2 - 34) + u * u * u * y2
            );
          }
          g.strokeStyle = color(s.i);
          g.lineWidth = 3;
          g.lineCap = "round";
          g.stroke();
          g.restore();
        });
        say(true);
        S.cited = src;
      }
    };
    function row(i, n, y, h, fill, score, struck) {
      var c = D.chunks[i];
      if (!c) return;
      rect(-140, y, 280, h, 7, fill);
      rect(-140, y, 32, h, [7, 0, 0, 7], color(i));
      text(String(n), -140, y + h / 2, 32, {
        size: Math.min(15, h * 0.5),
        weight: 800,
        color: C.ink,
        align: "center",
        middle: true
      });
      text(h > 30 ? c.label + ": " + c.text : c.label, -100, y + h / 2, score ? 176 : 232, {
        size: 11,
        weight: 600,
        color: C.ink,
        max: h > 30 ? 2 : 1,
        middle: true,
        lh: 1.22
      });
      if (score)
        text(score, 78, y + h / 2, 56, { size: 12, weight: 800, color: C.ink, align: "right", middle: true });
      if (struck)
        path(
          [
            [-100, y + h / 2],
            [70, y + h / 2]
          ],
          C.ink,
          1.6
        );
    }
    /* Words one after the other; [1] becomes a chip. Returns where the chips are. */
    function words(s, x, y, w, size, max, look) {
      var rtl = ARABIC.test(s),
        parts = s
          .replace(/\*\*/g, "")
          .replace(/(\[\d+\])/g, " $1 ")
          .split(/\s+/)
          .filter(Boolean),
        lh = size * 1.42,
        cx = 0,
        line = 0,
        chips = [],
        full = false,
        m0 = false;
      parts.forEach(function (q, i) {
        if (full) return;
        var m = /^\[(\d+)\]$/.exec(q),
          pw = m ? size * 1.55 : width(q, size, 600);
        if (cx && cx + pw > w) {
          cx = 0;
          line++;
          if (line >= max) {
            full = true;
            text("…", rtl ? x : x + w - 12, y + (max - 1) * lh, 14, {
              size: size,
              weight: 700,
              color: C.text
            });
            return;
          }
        }
        if (/^[.,;:!?۔،)]+$/.test(q) && cx) cx -= m0 ? 4 : size * 0.27;
        m0 = !!m;
        var a = look(q, i, parts.length),
          px = rtl ? x + w - cx - pw : x + cx,
          py = y + line * lh;
        group(a.show, function () {
          if (m) {
            var i2 = ((D.context && D.context.sources) || [])[+m[1] - 1];
            rect(px, py + 1, pw, lh - 3, 4, i2 === undefined ? C.field : color(i2));
            text(m[1], px, py + lh / 2, pw, {
              size: size * 0.85,
              weight: 800,
              color: C.ink,
              align: "center",
              middle: true
            });
          } else {
            if (a.mark) rect(px - 2, py + 1, pw + 4, lh - 2, 4, C.marigold);
            text(q, px, py + lh / 2, pw + 6, {
              size: size,
              weight: 600,
              color: a.mark !== undefined ? C.ink : C.text,
              middle: true,
              align: rtl ? "right" : "left"
            });
          }
        });
        if (m) chips.push({ n: +m[1], x: px + pw / 2, y: py + lh / 2 });
        cx += pw + (m ? 5 : size * 0.27);
      });
      return chips;
    }

    /* ================= The space of vectors ================= */
    function project(pos, t) {
      var n = L.n[5],
        a = 0.5 + t * 0.1,
        c = Math.cos(a),
        s = Math.sin(a),
        x = pos[0] * c - pos[2] * s,
        z = pos[0] * s + pos[2] * c,
        y = pos[1],
        tilt = 0.24,
        y2 = y * Math.cos(tilt) - z * Math.sin(tilt),
        z2 = y * Math.sin(tilt) + z * Math.cos(tilt),
        k = 5 / (5 + z2),
        r = Math.min(n.w, n.h) * 0.285;
      return [n.x + x * r * k * (n.w > 500 ? 1.75 : 1.12), n.y - 6 - y2 * r * k, k, z2];
    }
    S.where = function (pos, t) {
      return project(pos, t);
    };
    function store(t, poster) {
      var p = poster ? 1 : P(5, t),
        r = poster ? 0.6 : P(9, t),
        n = L.n[5],
        e,
        vis = function (i) {
          return i < 3 ? 0 : ((i * 37) % 100) / 100;
        };
      if (p <= 0) return;
      if (!D.embedded) {
        group(seg(p, 0.2, 0.4), function () {
          text(
            "No vectors for this document. The keyword index is used instead.",
            n.x - n.w / 2 + 30,
            n.y,
            n.w - 60,
            { size: 18, weight: 600, max: 4, align: "center", middle: true }
          );
        });
        return;
      }
      group(seg(p, 0, 0.2), function () {
        var c = [];
        for (var i = 0; i < 8; i++) c.push(project([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1], t));
        [
          [0, 1],
          [0, 2],
          [0, 4],
          [1, 3],
          [1, 5],
          [2, 3],
          [2, 6],
          [3, 7],
          [4, 5],
          [4, 6],
          [5, 7],
          [6, 7]
        ].forEach(function (l) {
          path([c[l[0]], c[l[1]]], C.field, 1.5);
        });
      });
      var lit = seg(r, 0.42, 0.6),
        near = D.found ? D.found.slice(0, D.lit) : [],
        q = D.query && D.answered ? project(D.query.pos, t) : null;
      /* The question comes up the pipe, then takes its place in the space. */
      var qp = null;
      if (q && r > 0.06) {
        var a = E(seg(r, 0.08, 0.24)),
          b = E(seg(r, 0.24, 0.36));
        var tp = pipe(1 - a);
        qp = [mix(tp[0], q[0], b), mix(tp[1], q[1], b)];
      }
      if (qp && lit > 0)
        near.forEach(function (i, k) {
          var c = project(D.chunks[i].pos, t),
            z = E(seg(lit, (k / near.length) * 0.6, (k / near.length) * 0.6 + 0.4));
          if (z > 0) path([qp, [mix(qp[0], c[0], z), mix(qp[1], c[1], z)]], color(i), 2.5);
        });
      if (qp && r > 0.34 && r < 0.62) {
        var ring = E(seg(r, 0.34, 0.5));
        group(1 - seg(r, 0.5, 0.62), function () {
          g.beginPath();
          g.arc(q[0], q[1], ring * 130, 0, 7);
          g.strokeStyle = C.mint;
          g.lineWidth = 3;
          g.stroke();
        });
      }
      D.chunks
        .map(function (c, i) {
          return { c: c, i: i, p: project(c.pos, t) };
        })
        .sort(function (x, y) {
          return y.p[3] - x.p[3];
        })
        .forEach(function (o) {
          var on = near.indexOf(o.i) >= 0,
            x = o.p[0],
            y = o.p[1],
            size = 6 * o.p[2] * o.p[2],
            a = seg(p, 0.3 + vis(o.i) * 0.45, 0.42 + vis(o.i) * 0.45);
          if (o.i < 3 && !poster) {
            var f = E(seg(p, 0.03 + o.i * 0.1, 0.3 + o.i * 0.1)),
              m = L.n[4];
            a = f > 0 ? 1 : 0;
            x = mix(m.x + 60, x, f);
            y = mix(m.y - 76 + o.i * 62, y, f) - Math.sin(f * Math.PI) * 60;
            if (f < 1) {
              group(
                1,
                function () {
                  for (var k = 0; k < 5; k++) rect(-34 + k * 14, -9, 12, 18, 3, color(o.i));
                },
                x,
                y,
                mix(1, 0.25, f)
              );
              return;
            }
          }
          if (a <= 0) return;
          var hot = on
              ? E(
                  seg(
                    lit,
                    (near.indexOf(o.i) / near.length) * 0.6,
                    (near.indexOf(o.i) / near.length) * 0.6 + 0.3
                  )
                )
              : 0,
            dim = lit > 0 && !on ? 1 - lit * 0.6 : 1;
          group(a * dim, function () {
            g.beginPath();
            g.arc(x, y, size * (1 + hot * 0.8), 0, 7);
            g.fillStyle = hot > 0 || (o.i < 3 && !lit) ? color(o.i) : C.sky;
            g.fill();
            if (hot > 0.5) {
              g.lineWidth = 2.5;
              g.strokeStyle = C.text;
              g.stroke();
            }
          });
        });
      if (qp) {
        g.save();
        g.translate(qp[0], qp[1]);
        g.rotate(Math.PI / 4);
        rect(-10, -10, 20, 20, 3, C.mint, C.text, 3);
        g.restore();
        if (r > 0.36) {
          var l = "Your question",
            lw = width(l, 13, 700) + 16;
          group(seg(r, 0.36, 0.42), function () {
            tag(l, Math.min(n.x + n.w / 2 - lw - 8, qp[0] + 16), qp[1] - 34, C.mint);
          });
        }
      }
      group(seg(p, 0.8, 0.92) * (lit > 0 ? 0 : 1), function () {
        var s2 = "Close together means similar meaning",
          w = width(s2, 13, 700) + 18;
        tag(s2, n.x - w / 2, n.y + n.h / 2 - 34, C.marigold);
      });
      /* The chunks that were found travel down to Retrieval. */
      if (!poster)
        (D.found || []).slice(0, 5).forEach(function (i, k) {
          var d = seg(r, 0.62 + k * 0.022, 0.74 + k * 0.022);
          if (d <= 0 || d >= 1) return;
          var c = project(D.chunks[i].pos, t),
            up = E(seg(d, 0, 0.3)),
            s0 = pipe(0),
            pt = d < 0.3 ? [mix(c[0], s0[0], up), mix(c[1], s0[1], up)] : pipe(E(seg(d, 0.3, 1)));
          rect(pt[0] - 19, pt[1] - 12, 38, 24, 5, color(i), C.bg, 2);
          text(String(D.chunks[i].n), pt[0] - 19, pt[1], 38, {
            size: 12,
            weight: 800,
            color: C.ink,
            align: "center",
            middle: true
          });
        });
    }

    /* ================= What travels from one stage to the next ================= */
    function between(t) {
      var i = S.at(t),
        p = P(i, t);
      if (!i || i === 5 || i === 6 || i === 9 || !S.stages[i].on) return;
      var a = L.n[i - 1],
        b = L.n[i],
        k = E(seg(p, 0, 0.16)),
        last = i === 1 ? 0.2 : 0.14;
      if (p >= last) return;
      if (i === 1) k = E(seg(p, 0, 0.2));
      var x = mix(a.x, b.x, k),
        y = mix(a.y, b.y, k) - Math.sin(k * Math.PI) * (L.kind === "wide" ? (i === 1 ? 70 : 26) : 0);
      group(
        1,
        function () {
          if (i === 1) {
            sheet(-64, -84, 128, 168);
            D.lines.slice(0, 7).forEach(function (l, j) {
              fade(0.4, function () {
                rect(-52, -66 + j * 20, 60 + ((j * 31) % 44), 11, 2, C.ink);
              });
            });
          } else if (i === 2 || i === 3 || i === 12) sheet(-34, -40, 68, 80);
          else if (i === 4 || i === 11 || i === 10)
            (i === 4
              ? [0, 1, 2]
              : (i === 11 ? (D.context && D.context.sources) || [] : D.found || []).slice(0, 4)
            ).forEach(function (c, j) {
              rect(-34 + j * 8, -28 + j * 13, 60, 22, 4, C.paper);
              rect(-34 + j * 8, -28 + j * 13, 7, 22, [4, 0, 0, 4], color(c));
            });
          else if (i === 13)
            [40, 58, 30].forEach(function (w, j) {
              rect(-w / 2, -20 + j * 16, w, 9, 3, C.mint);
            });
          else {
            rect(-36, -18, 72, 34, 12, C.mint);
          }
        },
        x,
        y,
        i === 1 ? mix(1, 1.18, k) : 1,
        i === 1 ? Math.sin(k * Math.PI) * 0.12 : 0
      );
    }

    /* ================= The whole picture ================= */
    S.draw = function (ctx, t, cam, o) {
      g = ctx;
      C = o.colors;
      Z = cam.k;
      now = t;
      var poster = !!o.poster,
        i = S.at(t),
        wide = L.kind === "wide";
      g.setTransform(o.ratio, 0, 0, o.ratio, 0, 0);
      g.clearRect(0, 0, o.width, o.height);
      g.translate(o.width / 2, o.height / 2);
      g.scale(Z, Z);
      g.translate(-cam.x, -cam.y);
      var small = Math.max(wide ? 22 : 15, 13.5 / Z);
      L.bands.forEach(function (b, k) {
        rect(b[0], b[1], b[2], b[3], 34, C.card);
      });
      if (wide) {
        text("Preparing the document, once", 34, 34, 900, {
          size: Math.max(24, 15 / Z),
          weight: 750,
          font: HEAD,
          color: C.sky2,
          middle: true
        });
        text("Answering a question, every time", 34, 594, 1000, {
          size: Math.max(24, 15 / Z),
          weight: 750,
          font: HEAD,
          color: C.mint2,
          middle: true
        });
      } else {
        text("Preparing the document, once", -165, 146, 330, {
          size: 19,
          weight: 750,
          font: HEAD,
          color: C.sky2,
          middle: true
        });
        text("Answering a question, every time", -165, L.bands[1][1] + 32, 330, {
          size: 19,
          weight: 750,
          font: HEAD,
          color: C.mint2,
          middle: true
        });
      }
      /* Lines between the stages */
      for (var k = 0; k < 13; k++) {
        if (k === 5) continue;
        var a = L.n[k],
          b2 = L.n[k + 1],
          done = poster || (S.stages[k + 1].on && t >= S.stages[k + 1].start),
          c = done ? (k < 5 ? C.sky : C.mint) : C.field;
        var pts = wide
          ? [
              [a.x + a.w / 2 + 4, a.y],
              [b2.x - b2.w / 2 - 8, b2.y]
            ]
          : [
              [0, a.y + a.h / 2 + 58],
              [0, b2.y - b2.h / 2 - 8]
            ];
        path(pts, c, 5);
        var e = pts[1];
        path(
          wide
            ? [[e[0] - 9, e[1] - 9], e, [e[0] - 9, e[1] + 9]]
            : [[e[0] - 9, e[1] - 9], e, [e[0] + 9, e[1] - 9]],
          c,
          5
        );
      }
      var pulling = poster || P(9, t) > 0.06;
      path(L.pipe, pulling ? C.mint : C.field, 9);
      path(L.pipe, C.card, 3, [2, 10]);
      L.n.forEach(function (n, k) {
        var s = S.stages[k],
          active = !poster && k === i,
          both = !poster && i === 9 && k === 5,
          reached = poster ? s.on : s.on && t >= s.start - 1e-6,
          ac = k < 6 ? C.sky : C.mint;
        rect(n.x - n.w / 2, n.y - n.h / 2, n.w, n.h, 18, C.card2);
        if (active || both) rect(n.x - n.w / 2 - 3, n.y - n.h / 2 - 3, n.w + 6, n.h + 6, 20, null, ac, 5);
        var size = Math.min(small, wide ? 31 : 16),
          label = k + 1 + ". " + s.label,
          ls = lines(label, size, 700, n.w - (active ? 24 : 4), 2),
          ly = n.y + n.h / 2 + 14;
        if (active) rect(n.x - n.w / 2, ly - 4, n.w, ls.length * size * 1.2 + 10, 9, ac);
        text(label, n.x - n.w / 2 + (active ? 12 : 2), ly + 1, n.w - (active ? 24 : 4), {
          size: size,
          weight: 700,
          max: 2,
          lh: 1.2,
          color: active ? C.ink : reached ? C.text : C.muted,
          align: "left"
        });
        if (!s.on) {
          group(
            1,
            function () {
              text(k === 9 || !wide ? "Waiting for a question" : "", -n.w / 2 + 20, 0, n.w - 40, {
                size: 15,
                weight: 600,
                color: C.muted,
                align: "center",
                middle: true,
                max: 2
              });
            },
            n.x,
            n.y
          );
          return;
        }
        if (k === 5 || !reached) return;
        g.save();
        g.beginPath();
        g.rect(n.x - n.w / 2, n.y - n.h / 2, n.w, n.h);
        g.clip();
        g.translate(n.x, n.y);
        A[s.id](poster ? (k === 9 ? 0.97 : s.still) : P(k, t), t, cam);
        g.restore();
      });
      g.save();
      store(poster ? 3 : t, poster);
      g.restore();
      if (!poster) between(t);
      /* From the answer back to the chunks in the space */
      var pa = poster ? 1 : P(13, t);
      if (wide && D.answered && !D.notFound && D.embedded && pa > 0.76) {
        var ap = L.n[13];
        /* not over the answer itself */ g.save();
        g.beginPath();
        g.rect(-200, -200, L.w + 400, L.h + 400);
        g.rect(ap.x - ap.w / 2 - 6, ap.y - ap.h / 2 - 6, ap.w + 12, ap.h + 12);
        g.clip("evenodd");
        (S.cited || []).forEach(function (s, k) {
          var q = E(seg(pa, 0.78 + k * 0.02, 0.94 + k * 0.01)),
            n = L.n[13],
            x1 = n.x + s.x,
            y1 = n.y + 62,
            to = project(D.chunks[s.i].pos, poster ? 3 : t);
          if (q <= 0) return;
          g.beginPath();
          g.moveTo(x1, y1);
          for (var u = 0; u <= q + 0.001; u += 0.04) {
            var a = 1 - u,
              cy1 = y1 - 260,
              cx2 = to[0],
              cy2 = to[1] + 260;
            g.lineTo(
              a * a * a * x1 + 3 * a * a * u * x1 + 3 * a * u * u * cx2 + u * u * u * to[0],
              a * a * a * y1 + 3 * a * a * u * cy1 + 3 * a * u * u * cy2 + u * u * u * to[1]
            );
          }
          g.strokeStyle = color(s.i);
          g.lineWidth = 3;
          g.setLineDash([10, 7]);
          g.stroke();
          g.setLineDash([]);
        });
        g.restore();
      }
    };
    /* After fonts have loaded, text is measured again. */
    S.fresh = function () {
      cache.clear();
    };
    return S;
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
