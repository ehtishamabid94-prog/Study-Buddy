/* Study Buddy Code view: shows the functions that code.js recorded, inside the Crawling panel.
   It never touches the real work. It only looks at the list of steps, at most five times a second.

   StudyBuddy.codeView.mount(box, hooks)      puts the view in a box. hooks: { page(place), take() }
   StudyBuddy.codeView.run(documentId, runId, state)     state: "running", "done" or "replay"
   StudyBuddy.codeView.follow(ref)            shows the step of an event in a replay. ref: { f, c, n }
   StudyBuddy.codeView.open(ref, stage)       shows the code of a log line and pauses

   Modes: live (the newest step), paused (the student looks around), slow (slow replay of the steps),
   events (follows the replay of the whole crawl). */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    code = SB.code,
    esc = ui.escape,
    V = (SB.codeView = {}),
    notes = SB.codeNotes;
  var root = document.createElement("section");
  root.className = "kv";
  root.setAttribute("aria-label", "Code");
  root.innerHTML =
    '<header class="kv-head"><div><h3 id="kv-name"></h3><p id="kv-file"></p></div><span class="kv-mode" id="kv-mode"></span></header>' +
    '<p class="kv-what"><strong id="kv-ask"></strong> <span id="kv-line"></span></p>' +
    '<p class="kv-note" id="kv-note" hidden></p>' +
    '<div class="kv-area"><div class="kv-bar"><p id="kv-said"></p><div>' +
    '<button type="button" class="kv-btn" id="kv-copy">' +
    SB.icon("copy", 18) +
    "<span>Copy</span></button>" +
    '<button type="button" class="kv-btn" id="kv-less" aria-label="Smaller code text">' +
    SB.icon("minus", 18) +
    '</button><span class="kv-size" id="kv-size" aria-live="polite"></span><button type="button" class="kv-btn" id="kv-more" aria-label="Larger code text">' +
    SB.icon("plus", 18) +
    "</button>" +
    '<button type="button" class="kv-btn" id="kv-full">' +
    SB.icon("maximize", 18) +
    "<span>Full screen</span></button></div></div>" +
    '<div class="kv-code" id="kv-code" tabindex="0" role="region" aria-label="Source code"></div></div>' +
    '<dl class="kv-vals"><div class="is-wide"><dt>Input</dt><dd id="kv-in"></dd></div><div class="is-wide"><dt>Output</dt><dd id="kv-out"></dd></div><div><dt>Time taken</dt><dd id="kv-ms"></dd></div><div><dt>Times run</dt><dd id="kv-n"></dd></div></dl>' +
    '<div class="kv-ai" id="kv-ai" hidden></div>' +
    '<div class="kv-steps"><div class="kv-go"><button type="button" class="btn btn-quiet kv-i" id="kv-prev" aria-label="Previous step">' +
    SB.icon("chevron-left", 20) +
    '</button><button type="button" class="btn btn-quiet" id="kv-pause"></button><button type="button" class="btn btn-quiet kv-i" id="kv-next" aria-label="Next step">' +
    SB.icon("chevron-right", 20) +
    '</button><button type="button" class="btn" id="kv-slow"></button><label class="sr" for="kv-speed">Slow replay speed</label><select class="input" id="kv-speed"><option value="4000">Very slow</option><option value="2000" selected>Slow</option><option value="800">Faster</option></select></div>' +
    '<input type="range" id="kv-pos" min="1" max="1" value="1" aria-label="Step"><p class="hint" id="kv-where"></p>' +
    '<label class="kv-every"><input type="checkbox" id="kv-every"> Show every repeat in the slow replay</label>' +
    '<details id="kv-all"><summary>List of steps</summary><ol class="kv-list" id="kv-list"></ol></details></div>';
  function $(id) {
    return root.querySelector("#" + id);
  }

  var hooks = { page: function () {}, take: function () {} },
    now = { documentId: null, runId: null, state: "done", t: null },
    mode = "live",
    pos = -1,
    free = null /* a function that is shown without a step */,
    timer = 0,
    slow = 0,
    due = 0,
    last = 0,
    drawn = { hash: "", key: "", pos: -2, list: "" },
    language = "en",
    turn = 0,
    size = Math.min(22, Math.max(12, +ui.pref("codeSize") || 15));

  /* ================= The code area ================= */
  var made = new Map();
  function markup(i) {
    if (made.has(i.hash + i.line)) return made.get(i.hash + i.line);
    var out = [""],
      list = code.tokens(i.text);
    list.forEach(function (k) {
      k[1].split("\n").forEach(function (part, n) {
        if (n) out.push("");
        if (part)
          out[out.length - 1] += /[wp]/.test(k[0])
            ? esc(part)
            : '<span class="t-' + k[0] + '">' + esc(part) + "</span>";
      });
    });
    var m = {
      html:
        "<pre>" +
        out
          .map(function (l, n) {
            return (
              '<div class="cl"><i aria-hidden="true">' +
              (i.line + n) +
              "</i><code>" +
              (l || " ") +
              "</code></div>"
            );
          })
          .join("") +
        "</pre>",
      blocks: code.blocks(i.text)
    };
    made.set(i.hash + i.line, m);
    if (made.size > 40) made.delete(made.keys().next().value);
    return m;
  }
  function resize() {
    root.style.setProperty("--code", size + "px");
    $("kv-size").textContent = size + " px";
    $("kv-less").disabled = size <= 12;
    $("kv-more").disabled = size >= 22;
  }
  function place(block) {
    var area = $("kv-code"),
      rows = area.querySelectorAll(".cl");
    area.querySelectorAll(".is-on, .is-at").forEach(function (x) {
      x.classList.remove("is-on", "is-at");
    });
    if (!block) {
      area.scrollTop = 0;
      return;
    }
    for (var n = block.from; n <= block.to && rows[n]; n++) rows[n].classList.add("is-on");
    if (rows[block.at]) rows[block.at].classList.add("is-at");
    var a = rows[block.from],
      z = rows[Math.min(block.to, rows.length - 1)];
    if (!a || !z) return;
    var tall = z.offsetTop + z.offsetHeight - a.offsetTop,
      room = area.clientHeight;
    area.scrollTop =
      tall < room * 0.8 ? a.offsetTop - room * 0.12 : z.offsetTop + z.offsetHeight - room * 0.9;
    area.scrollLeft = 0;
  }

  /* ================= Drawing one step ================= */
  function ms(v) {
    v = Number(v) || 0;
    return v < 1 ? "under 1 ms" : v < 1000 ? Math.round(v) + " ms" : (v / 1000).toFixed(1) + " s";
  }
  function num(v) {
    return (Number(v) || 0).toLocaleString("en");
  }
  function steps() {
    return now.t ? now.t.steps : [];
  }
  function put(id, text) {
    var e = $(id);
    if (e.textContent !== text) e.textContent = text;
  }
  /* The prompt that belongs to this step: its own, or the one that was prepared just before. */
  function asked(at, s) {
    if (s.ai) return s.ai;
    if (!/^ai\.(callOnce|readStream|embedBatch|buildBody)$/.test(s.f) || s.k === "enter") return null;
    for (var i = at, l = steps(); i >= 0 && i > at - 400; i--) if (l[i] && l[i].ai) return l[i].ai;
    return null;
  }
  function drawAi(s, at) {
    var box = $("kv-ai"),
      a = s && asked(at, s),
      on = !!s && /^ai\./.test(s.f),
      wait = !!s && mode === "live" && now.state === "running" && s.c === "request sent",
      key = on
        ? s.f + (a ? a.model + a.prompt.length + a.prompt.slice(0, 80) + a.prompt.slice(-40) : "") + wait
        : "";
    if (box.getAttribute("data-key") === key) return;
    box.setAttribute("data-key", key);
    box.hidden = !on;
    if (!on) return;
    var open = box.querySelector("details[open]") !== null;
    box.innerHTML =
      '<p class="kv-server">' +
      (wait ? "<strong>Waiting for the answer. No code is running for it on your computer.</strong> " : "") +
      "This code prepares the request, sends it and checks the answer. The thinking of the model itself happens on the provider's server, so it cannot be shown as code.</p>" +
      (a
        ? '<dl><div><dt>Provider</dt><dd></dd></div><div><dt>Model</dt><dd></dd></div></dl><details><summary>The prompt that was sent</summary><div class="kv-prompt"></div></details>'
        : "");
    if (!a) return;
    var dd = box.querySelectorAll("dd"),
      p = box.querySelector(".kv-prompt");
    dd[0].textContent = a.provider;
    dd[1].textContent = a.model;
    [
      ["Rules for the model", a.instructions],
      [s.f === "ai.embedBatch" ? "Texts" : "Question, with your document text", a.prompt],
      ["Also sent", a.extra]
    ].forEach(function (x) {
      if (!x[1]) return;
      var h = document.createElement("h4"),
        t = document.createElement("pre");
      h.textContent = x[0];
      t.textContent = x[1];
      t.dir = "auto";
      t.tabIndex = 0;
      p.append(h, t);
    });
    box.querySelector("details").open = open;
  }
  function label() {
    var m = $("kv-mode"),
      say =
        mode === "slow"
          ? "Slow replay, not live"
          : mode === "events" || now.state === "replay"
            ? "Replay, not live"
            : mode === "paused"
              ? now.state === "running"
                ? "Paused, the work goes on"
                : "Looking back"
              : now.state === "running"
                ? "Live"
                : "Finished";
    m.textContent = say;
    m.className = "kv-mode" + (say === "Live" ? " is-live" : /eplay/.test(say) ? " is-replay" : "");
    var run = now.state === "running",
      p = $("kv-pause");
    p.hidden = !run && mode === "live";
    p.innerHTML =
      mode === "live"
        ? SB.icon("pause", 18) + "Pause"
        : SB.icon("play", 18) + (run ? "Back to live" : "Go to the end");
    p.hidden =
      mode === "events" || (now.state !== "running" && (mode === "live" || pos === steps().length - 1));
    $("kv-slow").innerHTML =
      mode === "slow" ? SB.icon("pause", 18) + "Stop slow replay" : SB.icon("rotate-ccw", 18) + "Slow replay";
  }
  async function draw() {
    due = 0;
    if (!root.isConnected || !root.offsetParent) return;
    last = performance.now();
    var mine = ++turn,
      list = steps(),
      live = mode === "live" && now.t,
      s = free ? null : live ? now.t.now : list[pos],
      at = live ? list.length - 1 : pos,
      f = free ? free.f : s && s.f;
    if (live) pos = at;
    label();
    $("kv-prev").disabled = pos <= 0;
    $("kv-next").disabled = pos >= list.length - 1;
    $("kv-slow").disabled = !list.length;
    var bar = $("kv-pos");
    bar.max = Math.max(1, list.length);
    bar.value = pos + 1;
    bar.disabled = list.length < 2;
    var rare =
      list.length &&
      now.t.counts &&
      Object.keys(now.t.counts).some(function (k) {
        return now.t.counts[k] > 150;
      });
    put(
      "kv-where",
      list.length
        ? "Step " +
            num(Math.max(0, pos) + 1) +
            " of " +
            num(list.length) +
            (s ? ", " + new Date(s.at).toLocaleTimeString("en-GB") : "") +
            (rare
              ? ". To keep the work fast, a block that repeats more than 150 times is listed every 10th or 100th time. The counters are exact."
              : "")
        : "No steps yet"
    );
    root.classList.toggle("is-empty", !f);
    if (!f) {
      put("kv-name", now.state === "running" ? "Waiting for the first function" : "No code was recorded");
      put("kv-file", "");
      $("kv-code").innerHTML = "";
      drawn.hash = "";
      drawAi(null, 0);
      steplist();
      return;
    }
    var i = await code.source(f, now.t && now.t.hashes[f]);
    if (mine !== turn) return;
    var why = free && free.note ? free.note : "";
    if (!i)
      why =
        "This code belongs to another page of Study Buddy, and this browser has no copy of it. Use that feature here once, and its code can be shown.";
    else if (i.how === "changed")
      why = "This function was changed after this run. You see the code as it is now.";
    else if (i.how === "saved")
      why =
        "This code belongs to another page or an earlier version. You see the copy that was saved when it ran.";
    $("kv-note").hidden = !why;
    put("kv-note", why);
    put("kv-name", (i ? i.name : f) + "()");
    put(
      "kv-file",
      (i ? i.file + ", lines " + i.line + " to " + i.end : "") +
        (s && s.worker ? ". Runs in a background worker" : "")
    );
    var n = Object.prototype.hasOwnProperty.call(notes, f) ? notes[f] : null,
      l = $("kv-line"),
      q = $("kv-ask");
    if (drawn.key !== f + language) {
      drawn.key = f + language;
      l.textContent = n ? n[language] || n.en : "";
      q.textContent = notes.question[language] || notes.question.en;
      l.parentNode.dir = language === "ur" ? "rtl" : "ltr";
      l.parentNode.lang = language === "ur" ? "ur" : language === "roman-ur" ? "ur-Latn" : "en";
      l.parentNode.classList.toggle("is-urdu", language === "ur");
      if (language === "ur") ui.loadUrduFont();
    }
    var c = now.t ? now.t.counts : {},
      block = f + "|" + (s ? s.c : "");
    put("kv-in", s ? s.input || (s.k === "enter" ? "Nothing" : "Same as before") : "Not recorded");
    put(
      "kv-out",
      s ? s.output || (s.k === "enter" ? "Nothing yet, it has just started" : "Nothing") : "Not recorded"
    );
    put(
      "kv-ms",
      !s
        ? "Not recorded"
        : s.k === "enter"
          ? "Just started"
          : ms(s.ms) + (s.k === "end" ? " in total" : " for this block")
    );
    put(
      "kv-n",
      !s
        ? "Not recorded"
        : code.count(c[f] || s.r, "time") +
            (s.k === "enter"
              ? ""
              : ", this block " +
                (s.n < c[block] ? num(s.n) + " of " + num(c[block]) : code.count(s.n, "time")))
    );
    put(
      "kv-said",
      !s
        ? free && free.c
          ? 'This block reported "' + free.c + '"'
          : ""
        : s.k === "enter"
          ? "This function has just started"
          : 'The marked block has just reported: "' + s.c + '"'
    );
    var m = i && markup(i),
      area = $("kv-code");
    if (!i) {
      area.innerHTML = "";
      drawn.hash = "";
    } else if (drawn.hash !== i.hash + i.line) {
      area.innerHTML = m.html;
      drawn.hash = i.hash + i.line;
      drawn.block = "";
    }
    var mark = s ? s.c : free ? free.c : "";
    if (m && drawn.block !== mark) {
      drawn.block = mark;
      place(Object.prototype.hasOwnProperty.call(m.blocks, mark) ? m.blocks[mark] : null);
    }
    drawAi(s, at);
    steplist();
  }
  function steplist() {
    if (!$("kv-all").open) return;
    var list = steps(),
      from = Math.max(0, Math.min(pos - 30, list.length - 60)),
      some = list.slice(from, from + 60),
      sig = now.runId + from + ":" + some.length,
      ol = $("kv-list");
    if (drawn.list !== sig) {
      drawn.list = sig;
      ol.start = from + 1;
      ol.replaceChildren();
      some.forEach(function (s, k) {
        var li = document.createElement("li"),
          b = document.createElement("button"),
          a = document.createElement("strong"),
          x = document.createElement("span");
        b.type = "button";
        b.setAttribute("data-step", from + k);
        a.textContent = s.f + ": " + s.c;
        x.textContent = [s.input, s.output].filter(Boolean).join(" → ");
        x.dir = "auto";
        b.append(a, x);
        li.appendChild(b);
        ol.appendChild(li);
      });
    }
    ol.querySelectorAll("button").forEach(function (b) {
      var on = +b.getAttribute("data-step") === pos;
      if (on !== b.hasAttribute("aria-current")) {
        if (on) {
          b.setAttribute("aria-current", "step");
          ol.scrollTop = b.offsetTop - ol.clientHeight / 2;
        } else b.removeAttribute("aria-current");
      }
    });
  }
  /* At most five drawings a second, however fast the real code runs. */
  function soon() {
    if (due) return;
    due = setTimeout(
      function () {
        requestAnimationFrame(function () {
          draw().catch(function (e) {
            console.error("The code could not be shown:", e);
          });
        });
      },
      Math.max(0, 200 - (performance.now() - last))
    );
  }

  /* ================= Moving through the steps ================= */
  function go(to, how) {
    if (mode === "events") hooks.take();
    free = null;
    mode = how;
    pos = Math.max(0, Math.min(steps().length - 1, to));
    var s = steps()[pos];
    if (s && s.place) hooks.page(s.place);
    clearTimeout(due);
    due = 0;
    draw().catch(function (e) {
      console.error(e);
    });
  }
  function halt() {
    clearTimeout(slow);
    slow = 0;
  }
  function live() {
    halt();
    free = null;
    mode = "live";
    hooks.page(null);
    soon();
  }
  function tick() {
    var list = steps(),
      every = $("kv-every").checked,
      to = pos + 1;
    while (to < list.length - 1 && !every && list[to].n > 2 && list[to].k !== "end") to++;
    if (to >= list.length) {
      halt();
      mode = "paused";
      soon();
      return;
    }
    go(to, "slow");
    slow = setTimeout(tick, +$("kv-speed").value);
  }
  $("kv-slow").addEventListener("click", function () {
    if (mode === "slow") {
      halt();
      go(pos, "paused");
      return;
    }
    var start = pos >= steps().length - 1 || mode === "live" || free ? 0 : pos;
    halt();
    go(start, "slow");
    slow = setTimeout(tick, +$("kv-speed").value);
  });
  $("kv-pause").addEventListener("click", function () {
    halt();
    if (mode === "live") go(pos, "paused");
    else live();
  });
  $("kv-prev").addEventListener("click", function () {
    halt();
    go(pos - 1, "paused");
  });
  $("kv-next").addEventListener("click", function () {
    halt();
    go(pos + 1, "paused");
  });
  $("kv-pos").addEventListener("input", function () {
    halt();
    go(+this.value - 1, "paused");
  });
  $("kv-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-step]");
    if (!b) return;
    halt();
    go(+b.getAttribute("data-step"), "paused");
  });
  $("kv-all").addEventListener("toggle", function () {
    drawn.list = "";
    steplist();
  });
  /* Scrolling in the code means that the student is reading, so the view stops moving. */
  $("kv-code").addEventListener(
    "wheel",
    function (e) {
      if (mode === "live" && now.state === "running" && e.deltaY && steps().length) go(pos, "paused");
    },
    { passive: true }
  );

  /* ================= Copy, size and full screen ================= */
  $("kv-copy").addEventListener("click", async function () {
    var f = free ? free.f : steps()[pos] && steps()[pos].f,
      i = f && (await code.source(f, now.t && now.t.hashes[f]));
    if (!i) return;
    try {
      await navigator.clipboard.writeText(i.text);
      ui.toast("The code of " + i.name + "() was copied.", "success", 4);
    } catch (e) {
      ui.toast("The browser did not allow copying. Select the code and press Ctrl+C.", "warn");
    }
  });
  function change(by) {
    size = Math.min(22, Math.max(12, size + by));
    ui.pref("codeSize", String(size));
    resize();
    drawn.block = null;
    soon();
  }
  $("kv-less").addEventListener("click", function () {
    change(-1);
  });
  $("kv-more").addEventListener("click", function () {
    change(1);
  });
  var full = document.createElement("dialog"),
    home = null;
  full.className = "kv-full";
  full.setAttribute("aria-label", "Code, full screen");
  document.body.appendChild(full);
  function fullText() {
    $("kv-full").querySelector("span").textContent = full.open ? "Close full screen" : "Full screen";
    drawn.block = null;
    soon();
  }
  $("kv-full").addEventListener("click", function () {
    if (full.open) {
      full.close();
      return;
    }
    home = root.parentNode;
    full.appendChild(root);
    full.showModal();
    $("kv-full").focus();
    fullText();
  });
  full.addEventListener("close", function () {
    if (home && home.isConnected) home.appendChild(root);
    fullText();
    if (root.isConnected) $("kv-full").focus();
  });

  /* ================= For the panel ================= */
  V.mount = function (box, h) {
    hooks = h;
    home = box;
    if (!full.open) box.appendChild(root);
    resize();
    SB.ai.getSettings().then(
      function (s) {
        if (s.language !== language) {
          language = s.language;
          soon();
        }
      },
      function () {
        /* English */
      }
    );
    drawn.block = null;
    soon();
  };
  /* Shows another run, or a new state of the same one. */
  V.run = function (documentId, runId, state) {
    var same = now.runId === runId && (now.state === "replay") === (state === "replay");
    now.state = state;
    if (!same) {
      halt();
      now = { documentId: documentId, runId: runId, state: state, t: null };
      mode = state === "replay" ? "events" : "live";
      free = null;
      pos = -1;
      drawn.list = "";
      code.load(documentId, runId).then(
        function (t) {
          if (now.runId !== runId || !t) return;
          now.t = t;
          soon();
        },
        function (e) {
          console.error("The code steps could not be loaded:", e);
        }
      );
    }
    soon();
  };
  function find(ref) {
    var list = steps(),
      best = -1;
    for (var i = 0; i < list.length; i++)
      if (list[i].f === ref.f && list[i].c === ref.c) {
        if (list[i].n > ref.n && best >= 0) break;
        best = i;
        if (list[i].n >= ref.n) break;
      }
    return best;
  }
  var OLD =
    "This run was saved before Study Buddy recorded its code, so there are no live values. This is the code that does this work now.";
  function show(ref, stage, how) {
    /* The first event of a run comes just before its first step. */
    var at = ref ? find(ref) : steps().length ? 0 : -1;
    mode = how;
    if (at >= 0) {
      free = null;
      pos = at;
    } else {
      var f = ref
        ? ref.f
        : Object.prototype.hasOwnProperty.call(notes.stages, stage)
          ? notes.stages[stage]
          : "";
      free = f ? { f: f, c: ref ? ref.c : "", note: ref ? "" : OLD } : null;
    }
    soon();
  }
  V.follow = function (ref, stage) {
    if (mode === "events") show(ref, stage, "events");
  };
  V.events = function () {
    halt();
    mode = "events";
  };
  V.open = async function (ref, stage) {
    halt();
    if (!now.t) now.t = await code.load(now.documentId, now.runId);
    show(ref, stage, "paused");
  };
  /* True while the student is looking around, so the panel does not take the view away. */
  V.busy = function () {
    return full.open || mode === "paused" || mode === "slow";
  };
  V.browsing = function () {
    return mode === "paused" || mode === "slow";
  };
  code.on(function (t) {
    if (t.runId !== now.runId) return;
    if (now.t !== t && t.whole) now.t = t;
    if (mode === "live" || $("kv-all").open) soon();
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
