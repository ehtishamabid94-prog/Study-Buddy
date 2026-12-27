/* Home page: hero animation, feature animations, scroll reveal, citation demo. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    root = document.documentElement;
  function $(s) {
    return document.querySelector(s);
  }
  function all(s, el) {
    return Array.prototype.slice.call((el || document).querySelectorAll(s));
  }

  all("[data-icon]").forEach(function (n) {
    n.innerHTML = SB.icon(n.getAttribute("data-icon"), 20);
  });
  $("#foot-links").innerHTML = SB.config.pages
    .map(function (p) {
      return '<a href="' + SB.url(p.id) + '">' + p.label + "</a>";
    })
    .join("");

  /* ================= Hero =================
     render(t) draws the whole scene for any moment t in seconds, so the
     animation can be paused, resumed or shown as one still picture. */
  var LOOP = 10.4,
    art = $("#hero-art");
  var chunks = all(".h-chunk", art),
    outs = all(".h-out", art),
    scan = $("#h-scan");
  var tints = chunks.map(function (c) {
    return c.querySelector(".h-tint");
  });
  var parts = outs.map(function (o) {
    return all(".h-part", o);
  });
  var branches = all(".h-branch", art),
    flip = $("#card-flip"),
    front = $("#card-front"),
    back = $("#card-back");
  var page = $("#h-page"),
    TILT = -4,
    CX = 127,
    CY = 296;
  var goesTo = [0, 1, 2, 0, 2, 1]; /* chunk -> output */
  var centre = [
    [446, 94],
    [453, 274],
    [432, 482]
  ]; /* output centres */
  var landed = [3.75, 3.9, 4.05];

  function clamp(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }
  function span(t, a, b) {
    return clamp((t - a) / (b - a));
  }
  function inOut(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  function out(x) {
    return 1 - Math.pow(1 - x, 3);
  }
  function backOut(x) {
    var c = 1.5;
    return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
  }
  function mix(a, b, k) {
    return a + (b - a) * k;
  }
  function around(p, k, sx) {
    return (
      "translate(" +
      p[0] +
      " " +
      p[1] +
      ") scale(" +
      (sx === undefined ? k : sx) +
      " " +
      k +
      ") translate(" +
      -p[0] +
      " " +
      -p[1] +
      ")"
    );
  }

  function render(t, still) {
    var rad = (TILT * Math.PI) / 180,
      end = inOut(span(t, 9.1, 9.7));
    page.setAttribute("transform", "rotate(" + TILT + " " + CX + " " + CY + ")");

    /* 1. A bar reads down the page */
    var s = span(t, 0.3, 2);
    scan.setAttribute(
      "transform",
      "rotate(" + TILT + " " + CX + " " + CY + ") translate(0 " + mix(98, 494, s) + ")"
    );
    scan.setAttribute("opacity", s > 0 && s < 1 ? 1 : 0);

    chunks.forEach(function (c, i) {
      var dy = 136 + i * 64 - CY,
        split = backOut(span(t, 2.05, 2.7)),
        sep = i - 2.5;
      /* 2. The page splits into chunks */
      var x = CX - Math.sin(rad) * dy + (i % 2 ? 14 : -6) * split;
      var y = CY + Math.cos(rad) * dy + sep * 11 * split;
      var r = TILT + (i % 2 ? 6 : 1) * split,
        k = 1,
        o = 1;
      /* 3. Each chunk travels to the output it belongs to */
      var f = inOut(span(t, 2.85 + i * 0.15, 3.85 + i * 0.15));
      if (f > 0) {
        var to = centre[goesTo[i]],
          mx = (x + to[0]) / 2,
          my = Math.min(y, to[1]) - 50;
        var a = (1 - f) * (1 - f),
          b = 2 * f * (1 - f),
          d = f * f;
        x = a * x + b * mx + d * to[0];
        y = a * y + b * my + d * to[1];
        r = mix(r, 0, f);
        k = mix(1, 0.8, f);
        o = 1 - span(f, 0.88, 1);
      }
      /* 5. The page fills again for the next loop */
      var tint = still ? 1 : span(t, 0.42 + i * 0.27, 0.62 + i * 0.27);
      if (t > 9.3) {
        var n = out(span(t, 9.35 + i * 0.1, 9.85 + i * 0.1));
        x = CX - Math.sin(rad) * dy;
        y = CY + Math.cos(rad) * dy;
        r = TILT;
        k = mix(0.9, 1, n);
        o = n;
        tint = 0;
      }
      c.setAttribute(
        "transform",
        "translate(" +
          x.toFixed(2) +
          " " +
          y.toFixed(2) +
          ") rotate(" +
          r.toFixed(2) +
          ") scale(" +
          k.toFixed(3) +
          ")"
      );
      c.setAttribute("opacity", o.toFixed(3));
      tints[i].setAttribute("opacity", tint);
    });

    /* 4. The outputs open and their contents appear */
    outs.forEach(function (g, i) {
      var p = still ? 1 : span(t, landed[i], landed[i] + 0.5) * (1 - end);
      g.setAttribute("transform", around(centre[i], mix(0.7, 1, p < 1 && !end ? backOut(p) : p)));
      g.setAttribute("opacity", span(p, 0, 0.35));
      parts[i].forEach(function (el, j) {
        el.setAttribute(
          "opacity",
          still ? 1 : span(t, landed[i] + 0.4 + j * 0.16, landed[i] + 0.75 + j * 0.16)
        );
      });
    });
    branches.forEach(function (b, i) {
      b.style.strokeDashoffset = still ? 0 : 1 - out(span(t, 4.65 + i * 0.16, 5.1 + i * 0.16));
    });
    var turn = still ? 0 : inOut(span(t, 6.3, 7));
    flip.setAttribute("transform", around(centre[1], 1, Math.max(0.001, Math.abs(1 - 2 * turn))));
    front.setAttribute("opacity", turn < 0.5 ? 1 : 0);
    back.setAttribute("opacity", turn < 0.5 ? 0 : 1);
  }

  /* ================= Play / pause ================= */
  var clock = 0,
    last = 0,
    frame = 0,
    heroSeen = true,
    userPaused = ui.pref("motion") === "paused";
  var toggle = $("#motion-toggle");

  function tick(now) {
    /* Cap the step so returning to the tab does not jump ahead. */
    clock = (clock + Math.min(0.05, (now - last) / 1000)) % LOOP;
    last = now;
    render(clock);
    frame = requestAnimationFrame(tick);
  }
  function update() {
    var reduced = ui.reducedMotion(),
      play = !reduced && !userPaused && heroSeen && !document.hidden;
    root.classList.toggle("motion-paused", userPaused && !reduced);
    toggle.hidden = reduced;
    toggle.innerHTML = SB.icon(userPaused ? "play" : "pause", 20);
    toggle.setAttribute("aria-label", userPaused ? "Play animations" : "Pause animations");
    toggle.title = userPaused ? "Play animations" : "Pause animations";
    cancelAnimationFrame(frame);
    frame = 0;
    if (reduced) render(2.75, true);
    else if (play) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else render(clock, userPaused && clock === 0);
  }
  toggle.addEventListener("click", function () {
    userPaused = !userPaused;
    ui.pref("motion", userPaused ? "paused" : "playing");
    update();
  });
  ui.onMotionChange(update);
  document.addEventListener("visibilitychange", update);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (e) {
      heroSeen = e[e.length - 1].isIntersecting;
      update();
    }).observe(art);
    /* Feature animations only run while they are on screen. */
    var live = new IntersectionObserver(
      function (es) {
        es.forEach(function (e) {
          e.target.classList.toggle("is-live", e.isIntersecting);
        });
      },
      { threshold: 0.15 }
    );
    all(".tile").forEach(function (t) {
      live.observe(t);
    });
    /* Steps open once, and stay open. */
    var reveal = new IntersectionObserver(
      function (es) {
        es.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            reveal.unobserve(e.target);
          }
        });
      },
      { rootMargin: "0px 0px -18% 0px" }
    );
    all(".step").forEach(function (s) {
      reveal.observe(s);
    });
  } else {
    all(".step").forEach(function (s) {
      s.classList.add("is-in");
    });
  }
  update();

  /* ================= Citation example ================= */
  all(".cite-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      var n = b.getAttribute("data-cite");
      all(".cite-btn").forEach(function (o) {
        o.setAttribute("aria-pressed", String(o === b));
      });
      all("#cite-paper mark").forEach(function (m) {
        m.classList.toggle("is-on", m.id === "cite-" + n);
      });
      $("#cite-" + n).scrollIntoView({ block: "nearest", behavior: ui.reducedMotion() ? "auto" : "smooth" });
    });
  });

  SB.home = { renderHero: render };
})(window.StudyBuddy);
