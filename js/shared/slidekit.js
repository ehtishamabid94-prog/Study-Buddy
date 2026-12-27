/* Study Buddy slide kit: one layout engine for the preview, present mode and the PowerPoint file.

   Slide: { id, layout, flip, title, text, points: [], left / right: { heading, points: [] }, table: { columns, rows },
            steps: [{ name, text }], chart: { kind, unit, items: [{ label, value }], own }, quote, by, notes, sources: [] }
   Deck:  { title, theme, language, slides }

   K.plan(slide, deck, number)   measured parts in inches on a 13.33 x 7.5 inch slide: { bg, parts, smallest }
   K.html(plan)                  the same parts as HTML
   K.pptx(deck, fileName)        the same parts as an editable PowerPoint file

   Text always fits: every text box gets the largest size at which its words fit, measured with a
   margin for small differences between browsers and PowerPoint. The fonts are ones PowerPoint has. */
(function (SB) {
  "use strict";
  var K = (SB.slides = {}),
    W = (K.W = 13.333),
    H = (K.H = 7.5),
    esc = SB.ui.escape,
    pen = document.createElement("canvas").getContext("2d");
  K.LAYOUTS = [
    ["title", "Title"],
    ["section", "Section"],
    ["points", "Points"],
    ["two", "Two columns"],
    ["table", "Comparison table"],
    ["process", "Process"],
    ["chart", "Chart"],
    ["quote", "Big quote"],
    ["summary", "Summary"]
  ].map(function (l) {
    return { id: l[0], label: l[1] };
  });
  K.THEMES = [
    {
      id: "midnight",
      name: "Midnight",
      bg: "06181C",
      panel: "12363D",
      text: "F6F3EA",
      soft: "AFC4C5",
      accents: ["FF5C3E", "FFC02E", "2FE3A5", "3DA9FF"],
      font: "Arial",
      art: "blocks"
    },
    {
      id: "citrus",
      name: "Citrus",
      bg: "FFC02E",
      panel: "FFE08A",
      text: "1F1500",
      soft: "4A3500",
      accents: ["1F1500", "FF5C3E", "FFFFFF", "0E7C66"],
      font: "Verdana",
      art: "circles"
    },
    {
      id: "cobalt",
      name: "Cobalt",
      bg: "1B2FD0",
      panel: "101E8C",
      text: "FFFFFF",
      soft: "D5DBFF",
      accents: ["FFE14D", "FF7A9C", "6FF0CE", "FFFFFF"],
      font: "Trebuchet MS",
      art: "triangles"
    },
    {
      id: "berry",
      name: "Berry",
      bg: "FFFFFF",
      panel: "F3E4F7",
      text: "2B0A3D",
      soft: "5F4470",
      accents: ["C4006A", "4B1A8C", "FFD23F", "00A38D"],
      font: "Georgia",
      art: "rings"
    }
  ];
  K.theme = function (id) {
    return (
      K.THEMES.filter(function (t) {
        return t.id === id;
      })[0] || K.THEMES[0]
    );
  };
  function light(c) {
    return [0, 2, 4]
      .map(function (i) {
        var v = parseInt(c.substr(i, 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      })
      .reduce(function (s, v, i) {
        return s + v * [0.2126, 0.7152, 0.0722][i];
      }, 0);
  }
  K.contrast = function (a, b) {
    var x = light(a),
      y = light(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  /* Dark or light text, whichever reads better on a colour. */
  function on(c) {
    return K.contrast(c, "0B0B14") >= K.contrast(c, "FFFFFF") ? "0B0B14" : "FFFFFF";
  }

  /* ================= Measuring ================= */
  var ARABIC = /[\u0600-\u06ff]/,
    SAFE = 1.07;
  function face(font, t) {
    return ARABIC.test(t) ? "Arial" : font;
  }
  function stack(font) {
    return font === "Georgia"
      ? 'Georgia, Gelasio, "Times New Roman", serif'
      : '"' + font + '", ' + (font === "Verdana" ? '"DejaVu Sans", ' : "") + "Arial, sans-serif";
  }
  function width(t, font, bold) {
    pen.font = (bold ? "700 " : "400 ") + "100px " + stack(face(font, t));
    return (pen.measureText(t).width / 7200) * SAFE;
  }
  /* How many lines a paragraph needs in a box w inches wide at this size. Counts pieces of words that are too long. */
  function lines(t, font, bold, size, w) {
    var n = 1,
      x = 0,
      space = width(" ", font, bold) * size;
    w = Math.max(0.1, w);
    t.split(/\s+/).forEach(function (word) {
      var a = width(word, font, bold) * size;
      if (x && x + space + a > w) {
        n++;
        x = 0;
      }
      if (a > w) {
        var more = Math.ceil((a / w) * 1.15) - 1;
        n += more;
        x = w;
      } else x += (x ? space : 0) + a;
    });
    return n;
  }
  function longest(t, font, bold) {
    return t.split(/\s+/).reduce(function (m, s) {
      return Math.max(m, width(s, font, bold));
    }, 0);
  }
  function leading(t) {
    return ARABIC.test(t) ? 1.55 : 1.2;
  }
  function high(p, size) {
    var all = p.paras.join(" "),
      lh = leading(all),
      ind = p.bullet ? (size * 1.05) / 72 : 0;
    return (
      p.paras.reduce(function (s, t) {
        return s + (lines(t, p.font, p.bold, size, p.w - ind) * size * lh) / 72;
      }, 0) +
      (Math.max(0, p.paras.length - 1) * size * p.gap) / 72
    );
  }
  /* The largest size that fits. Words are not broken unless even small text cannot hold them. */
  function fit(p, max) {
    var word = p.paras.reduce(function (m, t) {
      return Math.max(m, longest(t, p.font, p.bold));
    }, 0);
    for (var s = max; s > 5; s -= s > 14 ? 1 : 0.5)
      if (high(p, s) <= p.h && (s <= 11 || word * s <= p.w - (p.bullet ? (s * 1.05) / 72 : 0))) return s;
    return 5;
  }

  /* ================= Layouts ================= */
  function Sheet(theme, bg) {
    this.t = theme;
    this.bg = bg;
    this.parts = [];
  }
  Sheet.prototype.box = function (x, y, w, h, fill, shape, flip) {
    this.parts.push({ k: "box", x: x, y: y, w: w, h: h, fill: fill, shape: shape || "rect", flip: !!flip });
  };
  /* o: { max, bold, color, align, valign, bullet, gap, key, body } key: the field in the editor */
  Sheet.prototype.text = function (value, x, y, w, h, o) {
    var paras = (Array.isArray(value) ? value : [value])
      .map(function (v) {
        return String(v == null ? "" : v)
          .replace(/[\u0000-\u001f]+/g, " ")
          .trim();
      })
      .filter(Boolean);
    if (!paras.length) return null;
    var p = Object.assign(
      {
        k: "text",
        x: x,
        y: y,
        w: w,
        h: h,
        paras: paras,
        bold: false,
        align: "left",
        valign: "top",
        bullet: false,
        gap: 0.5,
        color: this.t.text
      },
      o
    );
    p.font = face(this.t.font, paras.join(" "));
    p.lh = leading(paras.join(" "));
    p.size = fit(p, o.max || 24);
    this.parts.push(p);
    return p;
  };
  /* Neighbours of the same kind get the same size. */
  function same(list) {
    list = list.filter(Boolean);
    var s = list.reduce(function (m, p) {
      return Math.min(m, p.size);
    }, 99);
    list.forEach(function (p) {
      p.size = s;
    });
    return s;
  }
  function heading(s, slide, w) {
    s.text(slide.title, 0.75, 0.55, w || 11.83, 1.3, { max: 40, bold: true, valign: "middle", key: "title" });
  }
  function accent(t, i) {
    return t.accents[i % 4];
  }

  function art(s, x, w) {
    var t = s.t,
      a = t.accents,
      half = w / 2;
    if (t.art === "blocks")
      [
        [0, 0, a[1]],
        [1, 0, t.bg],
        [1, 1, a[2]],
        [0, 2, a[3]],
        [1, 2, a[1]]
      ].forEach(function (r) {
        s.box(x + r[0] * half, r[1] * 2.5, half, 2.5, r[2]);
      });
    if (t.art === "circles") {
      s.box(x + 0.6, -1.4, 5.6, 5.6, a[1], "ellipse");
      s.box(x - 0.3, 4.1, 3.2, 3.2, a[2], "ellipse");
      s.box(x + 2.7, 5.2, 1.5, 1.5, t.bg, "ellipse");
    }
    if (t.art === "triangles")
      for (var i = 0; i < 6; i++)
        s.box(
          x + (i % 2) * half,
          Math.floor(i / 2) * 2.5,
          half,
          2.5,
          [a[1], a[2], t.bg, a[1], a[2], t.bg][i],
          "tri",
          i % 2 === Math.floor(i / 2) % 2
        );
    if (t.art === "rings")
      [
        [7.4, a[1]],
        [5, a[2]],
        [2.6, a[3]]
      ].forEach(function (r) {
        s.box(W - r[0] / 2 - 0.4, H / 2 - r[0] / 2, r[0], r[0], r[1], "ellipse");
      });
  }
  function strip(s, y, skip) {
    var t = s.t,
      w = W / 8,
      c = [t.accents[0], t.accents[2], t.accents[3], t.bg].filter(function (x) {
        return x !== s.bg;
      });
    for (var i = 0; i < 8; i++) {
      var f = c[i % c.length];
      if (t.art === "blocks")
        s.box(i * w, y + [0.5, 0, 0.9, 0.3][i % 4], w, H - y - [0.5, 0, 0.9, 0.3][i % 4], f);
      else if (t.art === "triangles") s.box(i * w, y, w, H - y, f, "tri", i % 2);
      else {
        s.box(i * w, y, w, w, f, "ellipse");
        if (t.art === "rings") s.box(i * w + w * 0.28, y + w * 0.28, w * 0.44, w * 0.44, s.bg, "ellipse");
      }
    }
  }

  var draw = {
    title: function (s, d) {
      var c = on(s.bg);
      art(s, 9.1, W - 9.1);
      s.text(d.title, 0.9, 1, 7.7, 3.9, { max: 60, bold: true, valign: "bottom", color: c, key: "title" });
      s.text(d.text, 0.9, 5.15, 7, 1.3, { max: 24, color: c, key: "text", body: true });
    },
    section: function (s, d) {
      var c = on(s.bg);
      strip(s, H - W / 8);
      s.text(d.title, 0.9, 0.9, 11.5, 2.6, { max: 60, bold: true, valign: "bottom", color: c, key: "title" });
      s.text(d.text, 0.9, 3.75, 9.4, 1.5, { max: 26, color: c, key: "text", body: true });
    },
    points: function (s, d) {
      var a = s.t.accents[0];
      if (!d.flip) {
        s.box(0, 0, 4.7, H, a);
        s.text(d.title, 0.6, 0.75, 3.6, 5.9, { max: 40, bold: true, color: on(a), key: "title" });
        s.text(d.points, 5.45, 0.75, 7.1, 5.9, {
          max: 32,
          bullet: true,
          valign: "middle",
          gap: 0.75,
          key: "points",
          body: true
        });
      } else {
        heading(s, d);
        s.box(0.75, 2.1, 11.83, 4.6, s.t.panel);
        s.box(0.75, 2.1, 0.35, 4.6, a);
        s.text(d.points, 1.6, 2.4, 10.5, 4, {
          max: 32,
          bullet: true,
          valign: "middle",
          gap: 0.7,
          key: "points",
          body: true
        });
      }
    },
    two: function (s, d) {
      heading(s, d);
      var a = s.t.accents[1],
        sides = [
          [d.left || {}, 0.75, s.t.panel, "left"],
          [d.right || {}, 6.815, a, "right"]
        ],
        heads = [],
        lists = [];
      sides.forEach(function (x) {
        s.box(x[1], 2.1, 5.765, 4.6, x[2]);
        var c = x[2] === a ? on(a) : s.t.text;
        heads.push(
          s.text(x[0].heading, x[1] + 0.4, 2.4, 4.965, 0.8, {
            max: 25,
            bold: true,
            valign: "middle",
            color: c,
            key: x[3] + ".heading"
          })
        );
        var up = (d.left || {}).heading || (d.right || {}).heading ? 3.35 : 2.45;
        lists.push(
          s.text(x[0].points || [], x[1] + 0.4, up, 4.965, 6.4 - up, {
            max: 28,
            bullet: true,
            color: c,
            key: x[3] + ".points",
            body: true
          })
        );
      });
      same(heads);
      same(lists);
    },
    table: function (s, d) {
      heading(s, d);
      var t = d.table || { columns: [], rows: [] },
        n = t.columns.length,
        rows = [t.columns].concat(t.rows).map(function (r) {
          return t.columns.map(function (c, i) {
            return String(r[i] == null ? "" : r[i]).trim();
          });
        });
      if (!n || !t.rows.length) return;
      var font = face(s.t.font, rows.join(" ")),
        lh = leading(rows.join(" ")),
        PADX = 0.14,
        PADY = 0.09,
        share = t.columns.map(function (c, i) {
          return Math.min(
            34,
            Math.max(
              9,
              rows.reduce(function (m, r) {
                return Math.max(m, r[i].length);
              }, 0)
            )
          );
        }),
        all = share.reduce(function (a, b) {
          return a + b;
        }),
        colW = share.map(function (v) {
          return 11.83 * ((v / all) * 0.7 + 0.3 / n);
        }),
        size,
        rowH;
      for (size = 24; size > 5; size -= size > 14 ? 1 : 0.5) {
        rowH = rows.map(function (r, k) {
          return (
            (r.reduce(function (m, c, i) {
              return Math.max(m, lines(c, font, !k || !i, size, colW[i] - PADX * 2));
            }, 1) *
              size *
              lh) /
              72 +
            PADY * 2
          );
        });
        var ok = rows.every(function (r, k) {
          return r.every(function (c, i) {
            return size <= 11 || longest(c, font, !k || !i) * size <= colW[i] - PADX * 2;
          });
        });
        if (
          ok &&
          rowH.reduce(function (a, b) {
            return a + b;
          }) <= 4.7
        )
          break;
      }
      var used = rowH.reduce(function (a, b) {
          return a + b;
        }),
        add = Math.min(4.7 - used, used * 0.5) / rows.length;
      rowH = rowH.map(function (h) {
        return h + Math.max(0, add);
      });
      s.parts.push({
        k: "table",
        x: 0.75,
        y: 2.05,
        w: 11.83,
        h: rowH.reduce(function (a, b) {
          return a + b;
        }),
        rows: rows,
        colW: colW,
        rowH: rowH,
        size: size,
        font: font,
        lh: lh,
        padX: PADX,
        padY: PADY,
        head: s.t.accents[0],
        headText: on(s.t.accents[0]),
        fills: [s.t.panel, s.t.bg],
        color: s.t.text,
        key: "table.columns.0",
        body: true
      });
    },
    process: function (s, d) {
      heading(s, d);
      var st = (d.steps || []).filter(function (x) {
          return x.name || x.text;
        }),
        n = st.length;
      if (!n) return;
      var cols = n <= 4 ? n : Math.ceil(n / 2),
        rows = Math.ceil(n / cols),
        g = 0.28,
        w = (11.83 - g * (cols - 1)) / cols,
        h = (4.6 - g * (rows - 1)) / rows,
        band = rows > 1 ? 0.6 : 0.95,
        names = [],
        texts = [];
      st.forEach(function (x, i) {
        var a = accent(s.t, i),
          X = 0.75 + (i % cols) * (w + g),
          Y = 2.1 + Math.floor(i / cols) * (h + g),
          any = st.some(function (y) {
            return y.name;
          }),
          nh = any ? (rows > 1 ? 0.5 : 0.95) : 0;
        s.box(X, Y, w, h, s.t.panel);
        s.box(X, Y, w, band, a);
        s.text(String(i + 1), X + 0.22, Y, w - 0.44, band, {
          max: rows > 1 ? 22 : 32,
          bold: true,
          valign: "middle",
          color: on(a)
        });
        names.push(
          s.text(x.name, X + 0.22, Y + band + 0.12, w - 0.44, nh, {
            max: 23,
            bold: true,
            valign: "middle",
            key: "steps." + d.steps.indexOf(x) + ".name"
          })
        );
        texts.push(
          s.text(x.text, X + 0.22, Y + band + nh + 0.2, w - 0.44, h - band - nh - 0.35, {
            max: 22,
            key: "steps." + d.steps.indexOf(x) + ".text",
            body: true
          })
        );
      });
      same(names);
      same(texts);
    },
    chart: function (s, d) {
      heading(s, d);
      var c = K.chartData(d),
        a = s.t.accents[0],
        side = !!(d.text || "").trim(),
        w = side ? 7.9 : 11.83;
      s.box(0.75, 2.1, w, 4.6, s.t.panel);
      if (side) {
        s.box(8.95, 2.1, 3.63, 4.6, a);
        s.text(d.text, 9.25, 2.4, 3.03, 4, {
          max: 25,
          bold: true,
          valign: "middle",
          color: on(a),
          key: "text",
          body: true
        });
      }
      if (c.items.length < 2) {
        s.parts.push({
          k: "hint",
          x: 0.75,
          y: 2.1,
          w: w,
          h: 4.6,
          t: "Type at least two numbers to draw the chart",
          color: s.t.text
        });
        return;
      }
      var unit = (d.chart.unit || "").trim();
      if (unit)
        s.text(unit, 1.05, 2.25, w - 0.6, 0.45, {
          max: 14,
          color: s.t.soft,
          valign: "middle",
          key: "chart.unit"
        });
      var y = unit ? 2.75 : 2.35,
        h = 6.55 - y,
        series = s.t.accents.concat([s.t.text, s.t.soft]).filter(function (x) {
          return K.contrast(x, s.t.panel) > 1.6;
        });
      while (series.length < 6) series.push(["7A8B8D", "B06AB3", "C97B2A"][series.length % 3]);
      var p = {
        k: "chart",
        kind: c.kind,
        x: 1.05,
        y: y,
        w: w - 0.6,
        h: h,
        items: c.items,
        max: c.max,
        min: c.min,
        color: s.t.text,
        font: s.t.font,
        fill: c.kind === "share" ? series : [K.contrast(a, s.t.panel) > 1.6 ? a : s.t.accents[1]],
        size: 16,
        hole: s.t.panel
      };
      if (
        ARABIC.test(
          c.items
            .map(function (i) {
              return i.label;
            })
            .join("")
        )
      )
        p.font = "Arial";
      if (c.kind === "share") {
        var r = Math.min(h, (w - 0.6) * 0.5),
          sum = c.items.reduce(function (t, i) {
            return t + i.value;
          }, 0),
          lx = 1.05 + r + 0.4,
          lh = Math.min(0.62, h / c.items.length),
          ly = y + (h - lh * c.items.length) / 2,
          keys = [];
        p.w = p.h = r;
        p.y = y + (h - r) / 2;
        p.sum = sum;
        c.items.forEach(function (it, i) {
          s.box(lx, ly + i * lh + lh / 2 - 0.11, 0.22, 0.22, series[i]);
          keys.push(
            s.text(it.label + ": " + K.number(it.value), lx + 0.35, ly + i * lh, w - 0.6 - r - 0.85, lh, {
              max: 17,
              valign: "middle",
              key: "chart.items." + it.at + ".label",
              body: true
            })
          );
        });
        same(keys);
      }
      /* Bars lie down when the names are long. */
      if (c.kind === "bar") {
        var each = p.w / c.items.length,
          lab = c.items.reduce(function (m, i) {
            return Math.max(m, width(i.label, p.font, false));
          }, 0);
        p.flat = lab * 16 > each * 0.92;
        if (p.flat) p.plot = { x: Math.min(0.42, (lab * 16 + 0.15) / p.w), y: 0.01, h: 0.98 };
        if (p.flat) {
          p.plot.w = 0.9 - p.plot.x;
          var room = p.plot.x * p.w - 0.12;
          while (p.size > 8 && lab * p.size > room) p.size -= 0.5;
          if (lab * p.size > room)
            c.items.forEach(function (i) {
              while (i.label.length > 4 && width(i.label, p.font, false) * p.size > room)
                i.label = i.label.replace(/.…?$/, "…");
            });
        }
      }
      if (c.kind === "line") {
        var e2 = p.w / c.items.length;
        c.items.forEach(function (i) {
          while (i.label.length > 3 && width(i.label, p.font, false) * 10 > e2 * 0.95)
            i.label = i.label.replace(/.…?$/, "…");
        });
        while (
          p.size > 10 &&
          c.items.some(function (i) {
            return width(i.label, p.font, false) * p.size > e2 * 0.95;
          })
        )
          p.size -= 0.5;
      }
      if (!p.plot) p.plot = { x: 0.02, y: 0.03, w: 0.96, h: 0.85 };
      s.parts.push(p);
    },
    quote: function (s, d) {
      var c = on(s.bg),
        q = (d.quote || "").trim(),
        exact = K.exact(d);
      s.box(0, 0, 0.5, H, s.t.accents[0]);
      s.text(exact ? "\u201c" + q + "\u201d" : q, 1.4, 0.9, 10.7, 4.5, {
        max: 46,
        bold: true,
        valign: "middle",
        color: c,
        key: "quote"
      });
      s.text(d.by || (exact && d.sources && d.sources[0] ? d.sources[0].label : ""), 1.4, 5.7, 10.7, 0.8, {
        max: 22,
        valign: "middle",
        color: c,
        key: "by",
        body: true
      });
    },
    summary: function (s, d) {
      heading(s, d);
      var pts = (d.points || []).filter(Boolean),
        n = pts.length;
      if (!n) return;
      var cols = n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4,
        rows = Math.ceil(n / cols),
        g = 0.28,
        h = (4.6 - g * (rows - 1)) / rows,
        out = [];
      pts.forEach(function (t, i) {
        var row = Math.floor(i / cols),
          inRow = row === rows - 1 ? n - row * cols : cols,
          w = (11.83 - g * (inRow - 1)) / inRow,
          X = 0.75 + (i % cols) * (w + g),
          Y = 2.1 + row * (h + g),
          a = accent(s.t, i + row);
        s.box(X, Y, w, h, a);
        out.push(
          s.text(t, X + 0.3, Y + 0.25, w - 0.6, h - 0.5, {
            max: 30,
            bold: true,
            valign: "middle",
            color: on(a),
            key: "points",
            body: true
          })
        );
      });
      same(out);
    }
  };

  K.number = function (v) {
    return Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
  };
  K.chartData = function (d) {
    var c = d.chart || {},
      items = (c.items || [])
        .map(function (i, k) {
          return {
            label:
              String(i.label || "")
                .replace(/\s+/g, " ")
                .trim() || "Value " + (k + 1),
            value: i.value === "" || i.value == null ? NaN : Number(i.value),
            at: k
          };
        })
        .filter(function (i) {
          return isFinite(i.value);
        })
        .slice(0, 10),
      kind = c.kind || "bar";
    if (
      kind === "share" &&
      (items.length > 6 ||
        items.some(function (i) {
          return i.value < 0;
        }) ||
        !items.some(function (i) {
          return i.value > 0;
        }))
    )
      kind = "bar";
    var hi = items.reduce(function (m, i) {
        return Math.max(m, i.value);
      }, 0),
      lo = items.reduce(function (m, i) {
        return Math.min(m, i.value);
      }, 0),
      span = hi - lo || 1;
    return { kind: kind, items: items, max: hi ? hi + span * 0.16 : 0, min: lo ? lo - span * 0.16 : 0 };
  };
  function plain(t) {
    return String(t || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }
  K.plain = plain;
  /* Quotation marks are only shown when the words are really in the document. */
  K.exact = function (d) {
    var q = plain(d.quote);
    return (
      q.length > 8 &&
      (d.sources || []).some(function (s) {
        return (" " + plain(s.text) + " ").indexOf(" " + q + " ") >= 0;
      })
    );
  };

  K.plan = function (slide, deck, number) {
    var t = K.theme(deck.theme),
      kind = draw[slide.layout] ? slide.layout : "points",
      bg = { title: t.accents[0], section: t.accents[1], quote: t.accents[2] }[kind] || t.bg,
      s = new Sheet(t, bg);
    draw[kind](s, slide);
    if (
      !/title|section/.test(kind) &&
      !s.parts.some(function (p) {
        return p.body || p.k === "hint" || p.key === "quote";
      })
    )
      s.parts.push({
        k: "hint",
        x: kind === "points" && !slide.flip ? 5.45 : 0.75,
        y: 2.1,
        w: kind === "points" && !slide.flip ? 7.1 : 11.83,
        h: 4.6,
        t: "Nothing here yet. Fill in the fields for this slide.",
        color: kind === "quote" ? on(bg) : t.text
      });
    if (number && !/title|section|quote/.test(kind))
      s.text(String(number), 11.58, 6.88, 1, 0.36, {
        max: 12,
        align: "right",
        valign: "middle",
        color: t.soft
      });
    var small = s.parts.reduce(function (m, p) {
        return p.body ? Math.min(m, p.size) : m;
      }, 99),
      low = s.parts.reduce(function (m, p) {
        return p.key === "title" ? Math.min(m, p.size) : m;
      }, 99);
    /* Urdu decks are mirrored as a whole. */
    if (deck.language === "ur")
      s.parts.forEach(function (p) {
        p.x = W - p.x - p.w;
        if (p.k === "box") p.flip = p.shape === "tri" ? !p.flip : false;
        if (p.k === "text") p.align = p.align === "left" ? "right" : "left";
        if (p.k === "table") {
          p.rows = p.rows.map(function (r) {
            return r.slice().reverse();
          });
          p.colW.reverse();
          p.mirrored = true;
        }
      });
    return { bg: bg, parts: s.parts, smallest: small, crowded: small < 15 || low < 20, title: slide.title };
  };

  /* ================= HTML ================= */
  function at(p) {
    return (
      "left:" +
      ((p.x / W) * 100).toFixed(3) +
      "%;top:" +
      ((p.y / H) * 100).toFixed(3) +
      "%;width:" +
      ((p.w / W) * 100).toFixed(3) +
      "%;height:" +
      ((p.h / H) * 100).toFixed(3) +
      "%;"
    );
  }
  function pt(v) {
    return ((v / 72 / W) * 100).toFixed(4) + "cqw";
  }
  function dir(t) {
    return ARABIC.test(t) ? ' dir="rtl"' : "";
  }
  K.html = function (plan, editing) {
    return (
      '<div class="sl" style="background:#' +
      plan.bg +
      '">' +
      plan.parts
        .map(function (p) {
          if (p.k === "box")
            return (
              '<i style="' +
              at(p) +
              "background:#" +
              p.fill +
              ";" +
              (p.shape === "ellipse"
                ? "border-radius:50%;"
                : p.shape === "tri"
                  ? "clip-path:polygon(" +
                    (p.flip ? "100% 0,100% 100%,0 100%" : "0 0,100% 100%,0 100%") +
                    ");"
                  : "") +
              '"></i>'
            );
          if (p.k === "hint")
            return editing
              ? '<div class="sl-hint" style="' +
                  at(p) +
                  "color:#" +
                  p.color +
                  ";font-size:" +
                  pt(18) +
                  '">' +
                  esc(p.t) +
                  "</div>"
              : "";
          if (p.k === "text")
            return (
              '<div class="sl-t is-' +
              p.valign +
              '"' +
              (p.key ? ' data-key="' + p.key + '"' : "") +
              ' style="' +
              at(p) +
              "color:#" +
              p.color +
              ";font:" +
              (p.bold ? 700 : 400) +
              " " +
              pt(p.size) +
              "/" +
              p.lh +
              " " +
              esc(stack(p.font)) +
              ";text-align:" +
              p.align +
              '">' +
              p.paras
                .map(function (t, i) {
                  return (
                    "<p" +
                    dir(t) +
                    (p.bullet ? ' class="sl-b"' : "") +
                    (i ? ' style="margin-top:' + pt(p.size * p.gap) + '"' : "") +
                    ">" +
                    esc(t) +
                    "</p>"
                  );
                })
                .join("") +
              "</div>"
            );
          if (p.k === "table")
            return (
              '<table class="sl-table" data-key="' +
              p.key +
              '" style="' +
              at(p) +
              "color:#" +
              p.color +
              ";font:400 " +
              pt(p.size) +
              "/" +
              p.lh +
              " " +
              esc(stack(p.font)) +
              '"><colgroup>' +
              p.colW
                .map(function (w) {
                  return '<col style="width:' + ((w / p.w) * 100).toFixed(3) + '%">';
                })
                .join("") +
              "</colgroup>" +
              p.rows
                .map(function (r, k) {
                  return (
                    '<tr style="height:' +
                    pt(p.rowH[k] * 72) +
                    ";background:#" +
                    (k ? p.fills[(k - 1) % 2] : p.head + ";color:#" + p.headText) +
                    '">' +
                    r
                      .map(function (c, i) {
                        var first = p.mirrored ? i === r.length - 1 : !i,
                          tag = !k ? "th" : "td";
                        return (
                          "<" +
                          tag +
                          dir(c) +
                          ' style="padding:0 ' +
                          pt(p.padX * 72) +
                          ";font-weight:" +
                          (first || !k ? 700 : 400) +
                          ";text-align:" +
                          (p.mirrored ? "right" : "left") +
                          '">' +
                          esc(c) +
                          "</" +
                          tag +
                          ">"
                        );
                      })
                      .join("") +
                    "</tr>"
                  );
                })
                .join("") +
              "</table>"
            );
          return chart(p);
        })
        .join("") +
      "</div>"
    );
  };
  function chart(p) {
    var U = 100,
      w = p.w * U,
      h = p.h * U,
      f = (p.size / 72) * U,
      n = p.items.length,
      q = p.plot,
      X = q.x * w,
      Y = q.y * h,
      PW = q.w * w,
      PH = q.h * h,
      span = p.max - p.min,
      out = "";
    var text = function (t, x, y, a) {
      return (
        '<text x="' +
        x.toFixed(1) +
        '" y="' +
        y.toFixed(1) +
        '" text-anchor="' +
        (a || "middle") +
        '"' +
        (ARABIC.test(t) ? ' direction="rtl"' : "") +
        ">" +
        esc(t) +
        "</text>"
      );
    };
    if (p.kind === "share") {
      var r = w / 2,
        from = 0;
      p.items.forEach(function (i, k) {
        var part = i.value / p.sum,
          end = from + part,
          a = function (v, rad) {
            return (
              (r + rad * Math.sin(v * 2 * Math.PI)).toFixed(2) +
              " " +
              (r - rad * Math.cos(v * 2 * Math.PI)).toFixed(2)
            );
          };
        if (part <= 0) return;
        if (part >= 0.9999)
          out += '<circle cx="' + r + '" cy="' + r + '" r="' + r + '" fill="#' + p.fill[k] + '"/>';
        else
          out +=
            '<path d="M' +
            r +
            " " +
            r +
            "L" +
            a(from, r) +
            "A" +
            r +
            " " +
            r +
            " 0 " +
            (part > 0.5 ? 1 : 0) +
            " 1 " +
            a(end, r) +
            'Z" fill="#' +
            p.fill[k] +
            '"/>';
        from = end;
      });
      out += '<circle cx="' + r + '" cy="' + r + '" r="' + r * 0.55 + '" fill="#' + p.hole + '"/>';
    } else if (p.flat) {
      var e = PH / n,
        zero = X - (p.min / span) * PW;
      p.items.forEach(function (i, k) {
        var len = (i.value / span) * PW,
          cy = Y + e * (k + 0.5);
        out +=
          '<rect x="' +
          Math.min(zero, zero + len).toFixed(1) +
          '" y="' +
          (cy - e / 3.2).toFixed(1) +
          '" width="' +
          Math.abs(len).toFixed(1) +
          '" height="' +
          (e / 1.6).toFixed(1) +
          '" fill="#' +
          p.fill[0] +
          '"/>' +
          text(i.label, X - 8, cy + f * 0.35, "end") +
          text(K.number(i.value), zero + len + (len < 0 ? -6 : 6), cy + f * 0.35, len < 0 ? "end" : "start");
      });
    } else {
      var c = PW / n,
        base = Y + PH + (p.min / span) * PH,
        pts = [];
      p.items.forEach(function (i, k) {
        var cx = X + c * (k + 0.5),
          y = base - (i.value / span) * PH;
        pts.push(cx.toFixed(1) + "," + y.toFixed(1));
        if (p.kind === "bar")
          out +=
            '<rect x="' +
            (cx - c / 3.2).toFixed(1) +
            '" y="' +
            Math.min(y, base).toFixed(1) +
            '" width="' +
            (c / 1.6).toFixed(1) +
            '" height="' +
            Math.abs(y - base).toFixed(1) +
            '" fill="#' +
            p.fill[0] +
            '"/>';
        else
          out +=
            '<circle cx="' + cx.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="7" fill="#' + p.fill[0] + '"/>';
        out +=
          text(K.number(i.value), cx, i.value < 0 && p.kind === "bar" ? y + f * 1.1 : y - f * 0.55) +
          text(i.label, cx, Y + PH + f * 1.35);
      });
      if (p.kind === "line")
        out =
          '<polyline points="' +
          pts.join(" ") +
          '" fill="none" stroke="#' +
          p.fill[0] +
          '" stroke-width="5" stroke-linejoin="round"/>' +
          out;
    }
    var names = p.items
      .map(function (i) {
        return i.label + " " + K.number(i.value);
      })
      .join(", ");
    return (
      '<svg class="sl-chart" data-key="chart.items.0.label" role="img" aria-label="Chart: ' +
      esc(names) +
      '" style="' +
      at(p) +
      '" viewBox="0 0 ' +
      w.toFixed(1) +
      " " +
      h.toFixed(1) +
      '" font-size="' +
      f.toFixed(2) +
      '" font-family="' +
      esc(stack(p.font)) +
      '" fill="#' +
      p.color +
      '">' +
      out +
      "</svg>"
    );
  }

  /* ================= Changing the layout keeps the content ================= */
  var FIELDS = {
    title: ["text"],
    section: ["text"],
    points: ["points"],
    summary: ["points"],
    two: ["left", "right"],
    table: ["table"],
    process: ["steps"],
    chart: ["chart", "text"],
    quote: ["quote", "by"]
  };
  function content(d) {
    return JSON.stringify(
      FIELDS[d.layout].map(function (f) {
        return d[f] === undefined ? null : d[f];
      })
    );
  }
  K.items = function (d) {
    var out = {
      points: d.points,
      summary: d.points,
      title: [d.text],
      section: [d.text],
      quote: [d.quote],
      two: ((d.left || {}).points || []).concat((d.right || {}).points || []),
      table: ((d.table || {}).rows || []).map(function (r) {
        return r[0] + (r.length > 1 ? ": " + r.slice(1).filter(Boolean).join(", ") : "");
      }),
      process: (d.steps || []).map(function (s) {
        return s.name && s.text ? s.name + ": " + s.text : s.name || s.text;
      }),
      chart: ((d.chart || {}).items || [])
        .filter(function (i) {
          return i.label || i.value !== "";
        })
        .map(function (i) {
          return i.label + ": " + i.value + (d.chart.unit ? " (" + d.chart.unit + ")" : "");
        })
        .concat(d.text || [])
    }[d.layout];
    return (out || [])
      .map(function (t) {
        return String(t || "").trim();
      })
      .filter(Boolean);
  };
  K.convert = function (d, to) {
    if (to === d.layout) return;
    /* Not edited since the last change of layout: start again from the original, so trying layouts never loses words. */
    if (d.was && d.was.made === content(d)) {
      var o = d.was.layout;
      JSON.parse(d.was.data).forEach(function (v, i) {
        if (v === null) delete d[FIELDS[o][i]];
        else d[FIELDS[o][i]] = v;
      });
      d.layout = o;
      if (o === to) {
        d.was = null;
        return;
      }
    }
    var it = K.items(d),
      old = { layout: d.layout, data: content(d) };
    var pair = function (t) {
      var m = /^(.{1,60}?):\s+(.+)$/.exec(t);
      return m ? [m[1], m[2]] : ["", t];
    };
    if (to === "points" || to === "summary") d.points = it;
    if (to === "title" || to === "section") d.text = it[0] || "";
    if (to === "two") {
      var half = Math.ceil(it.length / 2);
      d.left = { heading: "", points: it.slice(0, half) };
      d.right = { heading: "", points: it.slice(half) };
    }
    if (to === "table")
      d.table = {
        columns: ["Topic", "Detail"],
        rows: (it.length ? it : [""]).slice(0, 8).map(function (t) {
          var p = pair(t);
          return p[0] ? p : [t, ""];
        })
      };
    if (to === "process")
      d.steps = (it.length ? it : [""]).slice(0, 6).map(function (t) {
        var p = pair(t);
        return { name: p[0], text: p[1] };
      });
    if (to === "chart") {
      d.chart = {
        kind: "bar",
        unit: "",
        own: true,
        items: it
          .map(function (t) {
            var m = /-?\d[\d,]*(?:\.\d+)?/.exec(t);
            return (
              m && {
                label:
                  pair(t)[0] ||
                  t.replace(m[0], "").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" "),
                value: Number(m[0].replace(/,/g, ""))
              }
            );
          })
          .filter(Boolean)
          .slice(0, 8)
      };
      while (d.chart.items.length < 2) d.chart.items.push({ label: "", value: "" });
      d.text = "";
    }
    if (to === "quote") {
      d.quote = it[0] || d.title || "";
      d.by = "";
    }
    d.layout = to;
    d.was = { layout: old.layout, data: old.data, made: content(d) };
  };

  /* ================= PowerPoint ================= */
  K.sourceLine = function (d, name) {
    var s = d.sources || [],
      own =
        d.layout === "chart" && d.chart && d.chart.own
          ? "\nThe numbers in the chart were typed or changed by hand."
          : "";
    return (
      (s.length
        ? "Sources: " +
          s
            .map(function (x) {
              return x.label;
            })
            .join(", ") +
          " of " +
          name
        : "Sources: none, this slide was written by hand.") + own
    );
  };
  function xml(t) {
    return String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
  }
  K.pptx = async function (deck, name) {
    var P = await SB.parser.lib("pptx"),
      file = new P();
    file.layout = "LAYOUT_WIDE";
    file.title = xml(deck.title);
    file.author = "Study Buddy";
    file.company = "";
    file.subject = xml(name);
    if (deck.language === "ur") file.rtlMode = true;
    deck.slides.forEach(function (d, i) {
      var plan = K.plan(d, deck, i + 1),
        s = file.addSlide();
      s.background = { color: plan.bg };
      plan.parts.forEach(function (p, k) {
        var where = { x: p.x, y: p.y, w: p.w, h: p.h };
        if (p.k === "box")
          s.addShape(
            { rect: "rect", ellipse: "ellipse", tri: "rtTriangle" }[p.shape],
            Object.assign(where, { fill: { color: p.fill }, flipH: p.flip, objectName: "Shape " + (k + 1) })
          );
        if (p.k === "text")
          s.addText(
            p.paras.map(function (t, j) {
              return {
                text: xml(t),
                options: {
                  breakLine: j < p.paras.length - 1,
                  rtlMode: ARABIC.test(t),
                  bullet: p.bullet ? { indent: p.size * 1.05 } : false,
                  paraSpaceAfter: j < p.paras.length - 1 ? p.size * p.gap : 0,
                  align: p.align
                }
              };
            }),
            Object.assign(where, {
              margin: 0,
              fontFace: p.font,
              fontSize: p.size,
              color: p.color,
              bold: p.bold,
              align: p.align,
              valign: p.valign,
              lineSpacing: p.size * p.lh,
              wrap: true,
              fit: "none",
              objectName: p.key === "title" ? "Title" : "Text " + (k + 1)
            })
          );
        if (p.k === "table")
          s.addTable(
            p.rows.map(function (r, a) {
              return r.map(function (c, b) {
                var first = p.mirrored ? b === r.length - 1 : !b;
                return {
                  text: xml(c),
                  options: {
                    bold: !a || first,
                    color: a ? p.color : p.headText,
                    fill: { color: a ? p.fills[(a - 1) % 2] : p.head },
                    align: p.mirrored ? "right" : "left",
                    rtlMode: ARABIC.test(c)
                  }
                };
              });
            }),
            {
              x: p.x,
              y: p.y,
              w: p.w,
              colW: p.colW,
              rowH: p.rowH,
              fontFace: p.font,
              fontSize: p.size,
              valign: "middle",
              margin: [p.padY, p.padX, p.padY, p.padX],
              border: { type: "none" },
              lineSpacing: p.size * p.lh,
              objectName: "Table"
            }
          );
        if (p.k === "chart") {
          var share = p.kind === "share",
            type = share ? "doughnut" : p.kind === "line" ? "line" : "bar",
            whole = p.items.every(function (x) {
              return Number.isInteger(x.value);
            });
          s.addChart(
            type,
            [
              {
                name: xml((d.chart.unit || d.title || "Values").trim() || "Values"),
                labels: p.items.map(function (x) {
                  return xml(x.label);
                }),
                values: p.items.map(function (x) {
                  return x.value;
                })
              }
            ],
            Object.assign(where, {
              chartColors: share ? p.fill.slice(0, p.items.length) : [p.fill[0]],
              showLegend: false,
              showTitle: false,
              layout: share ? { x: 0.001, y: 0.001, w: 0.998, h: 0.998 } : p.plot,
              showValue: !share,
              showPercent: false,
              showLabel: false,
              dataBorder: share ? { pt: 0, color: p.fill[0] } : undefined,
              holeSize: 55,
              dataLabelColor: p.color,
              dataLabelFontSize: p.size,
              dataLabelFontFace: p.font,
              dataLabelFormatCode: whole ? "#,##0" : "General",
              dataLabelPosition: share ? undefined : p.kind === "line" ? "t" : "outEnd",
              barDir: p.flat ? "bar" : "col",
              barGapWidthPct: 60,
              catAxisOrientation: p.flat ? "maxMin" : "minMax",
              catAxisLabelColor: p.color,
              catAxisLabelFontSize: p.size,
              catAxisLabelFontFace: p.font,
              catAxisLabelPos: "low",
              catAxisLineShow: false,
              valAxisHidden: true,
              valAxisLineShow: false,
              valGridLine: { style: "none" },
              catGridLine: { style: "none" },
              valAxisMinVal: p.min,
              valAxisMaxVal: p.max,
              lineSize: 3.6,
              lineDataSymbolSize: 10,
              objectName: "Chart",
              altText: p.items
                .map(function (x) {
                  return xml(x.label) + " " + x.value;
                })
                .join(", ")
            })
          );
        }
      });
      s.addNotes(xml((d.notes || "").trim() + "\n\n" + K.sourceLine(d, name)).trim());
    });
    return await file.write({ outputType: "blob" });
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
