/* Study Buddy mindmap layout and export. No page code here.

   Node: { id, label, children: [], collapsed, side: "left" | "right" (main branches), color (index), dx, dy (moved by hand) }
   var plan = StudyBuddy.map.layout(root);   [{ node, parent, depth, side, color, x, y (centre), w, h, lines }]

   Why labels never overlap: every node owns a horizontal band as tall as itself and all its
   children together, and bands are only ever stacked. Parts moved by hand are put back in
   one after another, each at the free place nearest to where it was dropped. */
(function (SB) {
  "use strict";
  var M = (SB.map = {}),
    DISPLAY = '"Bricolage Grotesque Variable", "Bricolage Grotesque", "Arial Black", sans-serif',
    BODY = '"Figtree Variable", "Figtree", "Segoe UI", sans-serif',
    URDU = '"Noto Nastaliq Urdu Variable", "Noto Nastaliq Urdu", serif';
  M.LEVELS = 4;
  /* Look of each level: font size, weight, text width before a new line, padding, and gaps */
  var STYLE = [
    { size: 25, weight: 750, max: 250, px: 28, py: 20, line: 1.14, font: DISPLAY, gap: 74 },
    { size: 19, weight: 700, max: 215, px: 20, py: 13, line: 1.18, font: DISPLAY, gap: 58, v: 20 },
    { size: 16, weight: 600, max: 210, px: 15, py: 9, line: 1.28, font: BODY, gap: 46, v: 12 },
    { size: 15, weight: 500, max: 215, px: 9, py: 6, line: 1.3, font: BODY, gap: 40, v: 8 }
  ];
  var TOGGLE = 26,
    MARGIN = 7,
    pen = document.createElement("canvas").getContext("2d");
  function urdu(t) {
    return /[\u0600-\u06ff]/.test(t);
  }
  M.style = function (depth, label) {
    var s = STYLE[Math.min(3, depth)];
    return urdu(label)
      ? Object.assign({}, s, { font: URDU, line: 2.05, weight: Math.min(700, s.weight) })
      : s;
  };

  function measure(n, depth) {
    var s = M.style(depth, n.label);
    pen.font = s.weight + " " + s.size + "px " + s.font;
    var lines = [],
      cur = "",
      width = function (t) {
        return pen.measureText(t).width;
      };
    n.label
      .split(/\s+/)
      .filter(Boolean)
      .forEach(function (w) {
        /* A single word longer than a line is cut into pieces. */
        while (width(w) > s.max) {
          var k = w.length;
          while (k > 1 && width(w.slice(0, k)) > s.max) k--;
          if (cur) {
            lines.push(cur);
            cur = "";
          }
          lines.push(w.slice(0, k));
          w = w.slice(k);
        }
        if (!w) return;
        if (cur && width(cur + " " + w) > s.max) {
          lines.push(cur);
          cur = w;
        } else cur += (cur ? " " : "") + w;
      });
    if (cur || !lines.length) lines.push(cur);
    /* A little extra width keeps the text inside when a fallback font is slightly wider. */
    return {
      lines: lines,
      w:
        Math.ceil(Math.max.apply(null, lines.map(width)) * 1.03) +
        s.px * 2 +
        (depth && n.children.length ? TOGGLE : 0),
      h: Math.ceil(lines.length * s.size * s.line) + s.py * 2
    };
  }

  M.layout = function (root) {
    var plan = [],
      items = new Map();
    function kids(n) {
      return n.collapsed ? [] : n.children;
    }
    function prepare(n, depth, parent, side, color) {
      var it = Object.assign(
        { node: n, parent: parent, depth: depth, side: side, color: color, x: 0, y: 0 },
        measure(n, depth)
      );
      items.set(n.id, it);
      plan.push(it);
      it.kids = kids(n).map(function (c, i) {
        return prepare(
          c,
          depth + 1,
          it,
          depth ? side : c.side || (i % 2 ? "left" : "right"),
          depth ? color : c.color || 0
        );
      });
      var gap = STYLE[Math.min(3, depth + 1)].v;
      it.band = Math.max(it.h, stack(it.kids, gap));
      return it;
    }
    function stack(list, gap) {
      return (
        list.reduce(function (s, k) {
          return s + k.band;
        }, 0) +
        gap * Math.max(0, list.length - 1)
      );
    }
    function spread(list, gap, edge, y, dir) {
      var top = y - stack(list, gap) / 2;
      list.forEach(function (k) {
        k.ax = edge + (dir * k.w) / 2;
        k.ay = top + k.band / 2;
        top += k.band + gap;
        spread(
          k.kids,
          STYLE[Math.min(3, k.depth + 1)].v,
          k.ax + dir * (k.w / 2 + STYLE[Math.min(3, k.depth)].gap),
          k.ay,
          dir
        );
      });
    }
    var top = prepare(root, 0, null, "", -1);
    top.ax = top.ay = 0;
    ["right", "left"].forEach(function (side) {
      var dir = side === "right" ? 1 : -1;
      spread(
        top.kids.filter(function (k) {
          return k.side === side;
        }),
        STYLE[1].v,
        dir * (top.w / 2 + STYLE[0].gap),
        0,
        dir
      );
    });

    /* Parts moved by hand, parents first. A part is a moved node with everything under it that was not moved itself. */
    var placed = [],
      parts = [];
    (function split(it, part) {
      if (it.parent && (it.node.dx || it.node.dy)) {
        part = { head: it, list: [] };
        parts.push(part);
      }
      part.list.push(it);
      it.kids.forEach(function (k) {
        split(k, part);
      });
    })(top, (parts[0] = { head: top, list: [] }));
    parts.forEach(function (p, i) {
      var h = p.head,
        dx = 0,
        dy = 0;
      if (i) {
        dx = h.parent.x - h.parent.ax + (h.node.dx || 0);
        dy = h.parent.y - h.parent.ay + (h.node.dy || 0);
        var free = nearest(p.list, dx, dy, placed);
        dx = free[0];
        dy = free[1];
      }
      p.list.forEach(function (it) {
        it.x = it.ax + dx;
        it.y = it.ay + dy;
        placed.push(it);
      });
    });
    plan.forEach(function (it) {
      it.right = it.parent ? it.x >= it.parent.x : true;
    });
    return plan;
  };
  function hits(list, dx, dy, placed) {
    return list.some(function (a) {
      return placed.some(function (b) {
        return (
          Math.abs(a.ax + dx - b.x) < (a.w + b.w) / 2 + MARGIN &&
          Math.abs(a.ay + dy - b.y) < (a.h + b.h) / 2 + MARGIN
        );
      });
    });
  }
  function nearest(list, dx, dy, placed) {
    if (!hits(list, dx, dy, placed)) return [dx, dy];
    for (var r = 14; ; r += r < 400 ? 14 : 60)
      for (var i = 0, n = Math.max(12, Math.round(r / 7)); i < n; i++) {
        var a = (i / n) * 2 * Math.PI,
          x = dx + Math.cos(a) * r,
          y = dy + Math.sin(a) * r;
        if (!hits(list, x, y, placed)) return [x, y];
      }
  }
  /* For tests, and before an export: pairs of nodes that overlap. Always empty. */
  M.overlaps = function (plan) {
    var out = [];
    plan.forEach(function (a, i) {
      plan.slice(i + 1).forEach(function (b) {
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2)
          out.push([a.node.label, b.node.label]);
      });
    });
    return out;
  };
  M.bounds = function (plan) {
    var b = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 };
    plan.forEach(function (p) {
      b.left = Math.min(b.left, p.x - p.w / 2);
      b.right = Math.max(b.right, p.x + p.w / 2);
      b.top = Math.min(b.top, p.y - p.h / 2);
      b.bottom = Math.max(b.bottom, p.y + p.h / 2);
    });
    b.width = b.right - b.left;
    b.height = b.bottom - b.top;
    return b;
  };
  /* The curve from a parent to its child, for any two positions. */
  M.path = function (p, c, pw, cw) {
    var d = c.x >= p.x ? 1 : -1,
      x1 = p.x + d * (pw / 2 - 4),
      x2 = c.x - (d * cw) / 2,
      gap = d * (x2 - x1),
      m = gap >= 0 ? Math.max(24, gap / 2) : Math.max(0, 24 + gap);
    /* One above the other: a straight line through the part they share, so it never loops behind them. */
    if (gap < 0) {
      var a = d * Math.max(d * x2, d * p.x),
        b = d * Math.min(d * x1, d * c.x);
      x1 = x2 = (a + b) / 2;
    }
    return (
      "M" +
      x1.toFixed(1) +
      " " +
      p.y.toFixed(1) +
      "C" +
      (x1 + d * m).toFixed(1) +
      " " +
      p.y.toFixed(1) +
      " " +
      (x2 - d * m).toFixed(1) +
      " " +
      c.y.toFixed(1) +
      " " +
      x2.toFixed(1) +
      " " +
      c.y.toFixed(1)
    );
  };
  M.stroke = function (depth) {
    return [0, 8, 4, 2.5][Math.min(3, depth)];
  };
  M.textX = function (p) {
    return p.depth && p.node.children.length ? ((p.right ? -1 : 1) * TOGGLE) / 2 : 0;
  };
  M.lineY = function (p, i) {
    var s = M.style(p.depth, p.node.label),
      lh = s.size * s.line;
    return (-p.lines.length * lh) / 2 + lh * (i + 0.5) + s.size * (urdu(p.node.label) ? 0.2 : 0.35);
  };

  /* ================= Colours ================= */
  var MORE = ["#B39BFF", "#C6E84A", "#F0CDA6"];
  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  M.color = function (i) {
    var own = ["--pink", "--sky", "--marigold", "--mint", "--coral"];
    return i < 0
      ? css("--text")
      : i < 5
        ? css(own[i])
        : i < 8
          ? MORE[i - 5]
          : "hsl(" + ((i * 47) % 360) + " 85% 74%)";
  };
  M.COLORS = 8;
  /* How one node is drawn: shared by the page, SVG and PNG. */
  M.look = function (p) {
    var c = M.color(p.color),
      ink = css("--ink"),
      text = css("--text");
    if (!p.depth)
      return { fill: text, stroke: "none", width: 0, text: css("--bg"), r: Math.min(p.h / 2, 34), line: c };
    if (p.depth === 1) return { fill: c, stroke: "none", width: 0, text: ink, r: 14, line: c };
    if (p.depth === 2) return { fill: css("--card"), stroke: c, width: 3, text: text, r: 9, line: c };
    return { fill: css("--bg"), stroke: "none", width: 0, text: text, r: 5, line: c, under: true };
  };

  /* ================= Export ================= */
  function x(t) {
    return SB.ui.escape(String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
  }
  /* The fonts go into the SVG file, so it looks the same on every computer. */
  async function fonts(plan) {
    var base = "https://cdn.jsdelivr.net/npm/@fontsource-variable/",
      list = [
        [
          "Bricolage Grotesque Variable",
          base + "bricolage-grotesque@6.0.0/files/bricolage-grotesque-latin-opsz-normal.woff2",
          "200 800"
        ],
        ["Figtree Variable", base + "figtree@6.0.0/files/figtree-latin-wght-normal.woff2", "300 900"]
      ];
    if (
      plan.some(function (p) {
        return urdu(p.node.label);
      })
    )
      list.push([
        "Noto Nastaliq Urdu Variable",
        base + "noto-nastaliq-urdu@6.0.0/files/noto-nastaliq-urdu-arabic-wght-normal.woff2",
        "400 700"
      ]);
    var out = await Promise.all(
      list.map(async function (f) {
        try {
          var r = await fetch(f[1]);
          if (!r.ok) throw 0;
          var b = new Uint8Array(await r.arrayBuffer()),
            s = "";
          for (var i = 0; i < b.length; i += 32768)
            s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
          return (
            '@font-face{font-family:"' +
            f[0] +
            '";font-weight:' +
            f[2] +
            ";src:url(data:font/woff2;base64," +
            btoa(s) +
            ') format("woff2")}'
          );
        } catch (e) {
          return "";
        }
      })
    );
    return { css: out.join(""), complete: out.every(Boolean) };
  }
  function shapes(plan) {
    return plan
      .filter(function (p) {
        return p.parent;
      })
      .map(function (p) {
        return { d: M.path(p.parent, p, p.parent.w, p.w), color: M.color(p.color), width: M.stroke(p.depth) };
      });
  }
  M.svg = async function (plan, title) {
    var b = M.bounds(plan),
      pad = 48,
      f = await fonts(plan),
      w = Math.ceil(b.width + pad * 2),
      h = Math.ceil(b.height + pad * 2);
    var s =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      w +
      '" height="' +
      h +
      '" viewBox="' +
      [b.left - pad, b.top - pad, w, h]
        .map(function (v) {
          return +v.toFixed(1);
        })
        .join(" ") +
      '"><title>' +
      x(title) +
      "</title>" +
      (f.css ? "<style>" + f.css + "</style>" : "") +
      '<rect x="' +
      (b.left - pad) +
      '" y="' +
      (b.top - pad) +
      '" width="' +
      w +
      '" height="' +
      h +
      '" fill="' +
      css("--bg") +
      '"/>' +
      shapes(plan)
        .map(function (e) {
          return (
            '<path d="' +
            e.d +
            '" fill="none" stroke="' +
            e.color +
            '" stroke-width="' +
            e.width +
            '" stroke-linecap="round"/>'
          );
        })
        .join("") +
      plan
        .map(function (p) {
          var l = M.look(p),
            st = M.style(p.depth, p.node.label),
            tx = p.x;
          return (
            '<g><rect x="' +
            (p.x - p.w / 2).toFixed(1) +
            '" y="' +
            (p.y - p.h / 2).toFixed(1) +
            '" width="' +
            p.w +
            '" height="' +
            p.h +
            '" rx="' +
            l.r +
            '" fill="' +
            l.fill +
            '" stroke="' +
            l.stroke +
            '" stroke-width="' +
            l.width +
            '"/>' +
            (l.under
              ? '<path d="M' +
                (p.x - p.w / 2 + 4) +
                " " +
                (p.y + p.h / 2 - 1) +
                "h" +
                (p.w - 8) +
                '" stroke="' +
                l.line +
                '" stroke-width="2.5" stroke-linecap="round"/>'
              : "") +
            p.lines
              .map(function (t, i) {
                return (
                  '<text x="' +
                  tx.toFixed(1) +
                  '" y="' +
                  (p.y + M.lineY(p, i)).toFixed(1) +
                  '" text-anchor="middle"' +
                  (urdu(t) ? ' direction="rtl"' : "") +
                  ' font-family="' +
                  x(st.font) +
                  '" font-size="' +
                  st.size +
                  '" font-weight="' +
                  st.weight +
                  '" fill="' +
                  l.text +
                  '">' +
                  x(t) +
                  "</text>"
                );
              })
              .join("") +
            "</g>"
          );
        })
        .join("") +
      "</svg>";
    return { blob: new Blob([s], { type: "image/svg+xml;charset=utf-8" }), fonts: f.complete };
  };
  M.png = function (plan) {
    var b = M.bounds(plan),
      pad = 48,
      w = b.width + pad * 2,
      h = b.height + pad * 2,
      k = Math.min(2.5, 12000 / Math.max(w, h), Math.sqrt(60e6 / (w * h))),
      c = document.createElement("canvas");
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    var g = c.getContext("2d");
    g.scale(k, k);
    g.fillStyle = css("--bg");
    g.fillRect(0, 0, w, h);
    g.translate(pad - b.left, pad - b.top);
    g.lineCap = "round";
    shapes(plan).forEach(function (e) {
      g.strokeStyle = e.color;
      g.lineWidth = e.width;
      g.stroke(new Path2D(e.d));
    });
    plan.forEach(function (p) {
      var l = M.look(p),
        st = M.style(p.depth, p.node.label);
      g.beginPath();
      g.roundRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, l.r);
      g.fillStyle = l.fill;
      g.fill();
      if (l.width) {
        g.strokeStyle = l.stroke;
        g.lineWidth = l.width;
        g.stroke();
      }
      if (l.under) {
        g.beginPath();
        g.moveTo(p.x - p.w / 2 + 4, p.y + p.h / 2 - 1);
        g.lineTo(p.x + p.w / 2 - 4, p.y + p.h / 2 - 1);
        g.strokeStyle = l.line;
        g.lineWidth = 2.5;
        g.stroke();
      }
      g.font = st.weight + " " + st.size + "px " + st.font;
      g.fillStyle = l.text;
      g.textAlign = "center";
      p.lines.forEach(function (t, i) {
        g.direction = urdu(t) ? "rtl" : "ltr";
        g.fillText(t, p.x, p.y + M.lineY(p, i));
      });
    });
    return new Promise(function (ok, no) {
      c.toBlob(function (x) {
        if (x) ok(x);
        else no(new Error("This map is too large for one picture. Collapse some branches, or use SVG."));
      }, "image/png");
    });
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
