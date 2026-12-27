/* Study Buddy code service: which code is running, and what it is doing. The Code view shows it.

   Nothing here is a copy or a sample. A function in JavaScript can give its own source text, so
   the text on the screen is the text the browser is running. The line numbers come from the place
   that the browser itself reports for the file.

   IN EVERY FILE WITH FUNCTIONS THAT CAN BE SHOWN:
     (function thisFile(SB) { SB.code.file(thisFile); ...            at the top
     SB.code.show(thisFile, { "parser.pdf": pdf });                  at the end

   IN THE FUNCTION ITSELF, REAL CHECKPOINTS. Each one reports the code that stands before it:
     var code = trace.enter("parser.pdf", input);
     code.at("page read", input, output, place);                     place is optional: { n, chunkId, picture }
     code.end("file read", input, output);
     Every name is used once in a function, because the name finds the line.

   trace       StudyBuddy.code.trace({ documentId, runId }), or run.code from events.run()
   input,      short text or a number for the student. API keys are taken out of it, but never pass one.
   output

   Step: { f: function, c: checkpoint, k: "enter" | "at" | "end", n: how many times this checkpoint was reached,
           r: how many times the function was started, at, ms, input, output, place, worker, ai }
   Steps are saved in the "steps" store and are deleted with their document. */
(function (SB) {
  "use strict";
  var code = (SB.code = {}),
    files = [],
    shown = new Map(),
    traces = new Map(),
    listeners = [],
    secrets = [];

  /* ================= Recording ================= */
  /* This function also runs inside the worker, so it uses nothing from outside.
     A checkpoint that is reached very often is not listed every time, which keeps crawling fast. The counter stays exact. */
  function tracer(push, counts) {
    function listed(n) {
      return n <= 150 || (n <= 1500 ? n % 10 === 0 : n % 100 === 0);
    }
    return {
      enter: function (f, input, place) {
        var runs = (counts[f] = (counts[f] || 0) + 1),
          begin = performance.now(),
          last = begin;
        function tell(kind, c, given, result, where, more) {
          var t = performance.now(),
            key = f + "|" + c,
            n = (counts[key] = (counts[key] || 0) + 1);
          push(
            {
              f: f,
              c: c,
              k: kind,
              n: n,
              r: runs,
              at: performance.timeOrigin + t,
              ms: kind === "end" ? t - begin : t - last,
              input: given === undefined || given === null ? "" : String(given).slice(0, 300),
              output: result === undefined || result === null ? "" : String(result).slice(0, 300),
              place: where || null,
              ai: more || null
            },
            listed(n)
          );
          last = t;
        }
        tell("enter", "start", input, null, place);
        return {
          at: function (c, given, result, where, more) {
            tell("at", c, given, result, where, more);
          },
          end: function (c, given, result, where, more) {
            tell("end", c, given, result, where, more);
          }
        };
      }
    };
  }
  code.none = {
    enter: function () {
      return { at: function () {}, end: function () {} };
    }
  };
  /* The recorder of a run, or one that does nothing. */
  code.of = function (run) {
    return (run && run.code) || code.none;
  };

  /* The part of this service that runs inside the worker (see heavy.js). Every function that runs there
     sends its own source text once, so the page can check that it is the same code as in the project file. */
  function inWorker(tracer) {
    var fns = {},
      sent = {},
      steps = [],
      counts = {},
      trace = tracer(function (s, listed) {
        if (listed) steps.push(s);
      }, counts);
    return {
      file: function () {},
      show: function (_, map) {
        Object.assign(fns, map);
      },
      none: trace,
      trace: trace,
      drain: function () {
        var texts = {};
        steps.forEach(function (s) {
          if (sent[s.f] || !fns[s.f]) return;
          sent[s.f] = true;
          texts[s.f] = String(fns[s.f]);
        });
        return { steps: steps.splice(0), counts: Object.assign({}, counts), texts: texts };
      }
    };
  }
  code.forWorker = "(" + inWorker + ")(" + tracer + ")";

  /* ================= API keys never get in ================= */
  var KEYS = /gsk_[\w-]{8,}|AIza[\w-]{16,}|AQ\.[\w-]{16,}/g;
  code.hide = function (key) {
    if (key && key.length > 5 && secrets.indexOf(key) < 0) secrets.push(key);
  };
  code.scrub = function (text) {
    text = String(text === null || text === undefined ? "" : text);
    secrets.forEach(function (k) {
      if (text.indexOf(k) >= 0) text = text.split(k).join("[your key]");
    });
    return text.replace(KEYS, "[a key]");
  };

  /* ================= Files and functions ================= */
  function lines(text) {
    var n = 0,
      i = -1;
    while ((i = text.indexOf("\n", i + 1)) >= 0) n++;
    return n;
  }
  /* The second line of a stack names the file and the line that called code.file(). */
  code.file = function (fn) {
    var at = /((?:file|https?):\/\/.*?\.js)[^:]*:(\d+):\d+/.exec(
        (new Error().stack || "").split("\n").slice(2).join("\n")
      ),
      path = at ? decodeURIComponent(at[1]) : "";
    files.push({ fn: fn, path: path.slice(path.lastIndexOf("/js/") + 1), line: at ? +at[2] : 0, text: null });
  };
  function textOf(file) {
    if (file.text === null) {
      file.text = String(file.fn);
      /* The line where the function of the whole file begins. */
      file.first = file.line - lines(file.text.slice(0, file.text.indexOf("SB.code.file(")));
    }
    return file.text;
  }
  code.show = function (fn, map) {
    var file = files.filter(function (f) {
      return f.fn === fn;
    })[0];
    Object.keys(map).forEach(function (id) {
      shown.set(id, { id: id, fn: map[id], file: file, info: null });
    });
  };
  /* A short fingerprint of a text (cyrb53). */
  function print(t) {
    var a = 0xdeadbeef,
      b = 0x41c6ce57;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  /* { id, file, name, line, end, text, hash } of a function that is loaded on this page, or null. */
  code.info = function (id) {
    var e = shown.get(id);
    if (!e) return null;
    if (e.info) return e.info;
    var all = textOf(e.file),
      text = String(e.fn),
      at = all.indexOf(text),
      before = all.slice(Math.max(0, at - 90), at),
      from = all.lastIndexOf("\n", at) + 1,
      to = all.indexOf("\n", at + text.length),
      line = e.file.first + lines(all.slice(0, at)),
      given = /([\w.$]+)\s*=\s*$/.exec(before) || /([\w$]+)\s*:\s*$/.exec(before);
    e.info = {
      id: id,
      file: e.file.path,
      name: e.fn.name || (given ? given[1] : id),
      line: line,
      end: line + lines(text),
      /* Whole lines of the file, so what is shown is exactly what stands there. */
      text: all.slice(from, to < 0 ? all.length : to),
      hash: print(text)
    };
    return e.info;
  };
  /* The code of a step: the one that ran then. how: "now" (loaded here and the same), "saved" (from storage) or "changed". */
  code.source = async function (id, hash) {
    var now = code.info(id);
    if (now && (!hash || now.hash === hash)) return Object.assign({ how: "now" }, now);
    var old = hash ? await SB.db.get("sources", hash) : null;
    if (old && old.id === id) return Object.assign({ how: "saved" }, old);
    return now ? Object.assign({ how: "changed" }, now) : null;
  };

  /* ================= Runs ================= */
  var channel = null,
    saved = new Set();
  try {
    channel = new BroadcastChannel("study-buddy-code");
    channel.onmessage = function (m) {
      var t = traces.get(m.data.runId);
      if (!t) {
        t = fresh(m.data.documentId, m.data.runId);
        t.whole = false;
      }
      m.data.steps.forEach(function (s) {
        t.steps.push(s);
        t.now = s;
      });
      more(t.counts, m.data.counts);
      Object.assign(t.hashes, m.data.hashes);
      tell(t);
    };
  } catch (e) {
    /* this tab only */
  }
  function more(into, from) {
    Object.keys(from).forEach(function (k) {
      into[k] = Math.max(into[k] || 0, +from[k] || 0);
    });
  }
  function tell(t) {
    listeners.forEach(function (fn) {
      fn(t);
    });
  }
  function fresh(documentId, runId) {
    var t = {
      documentId: documentId || null,
      runId: runId,
      steps: [],
      counts: {},
      hashes: {},
      now: null,
      pending: [],
      timer: 0,
      hold: false,
      whole: true
    };
    var record = tracer(function (s, listed) {
      take(t, s, listed);
    }, t.counts);
    t.enter = record.enter;
    traces.set(runId, t);
    if (traces.size > 40) traces.delete(traces.keys().next().value);
    return t;
  }
  function take(t, s, listed) {
    s.input = code.scrub(s.input);
    s.output = code.scrub(s.output);
    if (s.ai) s.ai = asked(s.ai);
    if (!t.hashes[s.f]) {
      var i = code.info(s.f);
      t.hashes[s.f] = i ? i.hash : "";
    }
    t.now = s;
    if (listed) {
      t.steps.push(s);
      t.pending.push(s);
      if (!t.timer)
        t.timer = setTimeout(function () {
          flush(t);
        }, 250);
    }
    tell(t);
  }
  /* What was sent to an AI model. Very long prompts are cut in the middle, and say so. */
  function asked(a) {
    var cut = function (x) {
      var s = code.scrub(x);
      return s.length > 8000
        ? s.slice(0, 5500) +
            "\n\n[" +
            (s.length - 7500).toLocaleString("en") +
            " characters are not shown here. They were sent.]\n\n" +
            s.slice(-2000)
        : s;
    };
    return {
      provider: String(a.provider),
      model: String(a.model),
      instructions: cut(a.instructions || ""),
      prompt: cut(a.prompt || ""),
      extra: code.scrub(a.extra || "")
    };
  }
  async function flush(t) {
    clearTimeout(t.timer);
    t.timer = 0;
    if (!t.pending.length || t.hold) return;
    var steps = t.pending.splice(0),
      sources = [],
      row = {
        id:
          t.runId +
          ":" +
          String(Math.round(steps[0].at)).padStart(14, "0") +
          ":" +
          crypto.randomUUID().slice(0, 8),
        documentId: t.documentId,
        runId: t.runId,
        steps: steps,
        counts: Object.assign({}, t.counts),
        hashes: Object.assign({}, t.hashes)
      };
    if (channel) channel.postMessage(row);
    if (!t.documentId) return;
    Object.keys(t.hashes).forEach(function (f) {
      var i = code.info(f);
      if (i && i.hash === t.hashes[f] && !saved.has(i.hash)) {
        saved.add(i.hash);
        sources.push(i);
      }
    });
    try {
      for (var s of sources) await SB.db.put("sources", s);
      await SB.db.putFor(t.documentId, "steps", [row]);
    } catch (e) {
      /* A deleted document needs no steps, and a full disk must not stop the crawl. */
      if (e.code !== "gone" && e.code !== "space") console.error("The code steps were not saved:", e);
    }
  }
  code.flush = function (runId) {
    var t = traces.get(runId);
    return t ? flush(t) : Promise.resolve();
  };
  /* The recorder of one run. hold: keep the steps until ready() is called, because the document is not saved yet. */
  code.trace = function (o) {
    var t = traces.get(o.runId) || fresh(o.documentId, o.runId);
    if (o.hold) t.hold = true;
    t.ready = function () {
      t.hold = false;
      flush(t);
    };
    /* Steps from the worker, with the source text of the functions that ran there. */
    t.take = function (m) {
      Object.keys(m.texts).forEach(function (f) {
        var i = code.info(f);
        t.hashes[f] = print(m.texts[f]);
        if (!i || i.hash !== t.hashes[f]) console.warn("The worker ran other code than the page knows:", f);
      });
      more(t.counts, m.counts);
      m.steps.forEach(function (s) {
        s.worker = 1;
        take(t, s, true);
      });
    };
    return t;
  };
  /* Which checkpoint reported last in a run. Events carry this, so a log line can open its code. */
  code.last = function (runId) {
    var t = traces.get(runId),
      s = t && t.now;
    return s ? { f: s.f, c: s.c, n: s.n } : null;
  };
  /* A run with all its steps, oldest first, also from earlier visits and other tabs. null if none were recorded. */
  code.load = async function (documentId, runId) {
    var t = traces.get(runId);
    if (t && t.whole) return t.steps.length ? t : null;
    var rows = documentId ? await SB.db.getAllBy("steps", "runId", runId) : [];
    if (!rows.length && !t) return null;
    if (!t) t = fresh(documentId, runId);
    var have = new Set(),
      all = [];
    rows.concat({ steps: t.steps, counts: {}, hashes: {} }).forEach(function (r) {
      r.steps.forEach(function (s) {
        var k = s.at + s.f + s.c;
        if (!have.has(k)) {
          have.add(k);
          all.push(s);
        }
      });
      more(t.counts, r.counts);
      t.hashes = Object.assign({}, r.hashes, t.hashes);
    });
    all.sort(function (a, b) {
      return a.at - b.at;
    });
    t.steps = all;
    t.now = all[all.length - 1] || null;
    t.whole = true;
    return t.steps.length ? t : null;
  };
  code.on = function (fn) {
    listeners.push(fn);
  };
  code.forget = function (documentId) {
    traces.forEach(function (t, k) {
      if (t.documentId === documentId) traces.delete(k);
    });
  };
  addEventListener("pagehide", function () {
    traces.forEach(flush);
  });

  /* ================= Reading JavaScript ================= */
  var WORDS = new Set(
    "async await break case catch class const continue default delete do else false finally for function if in instanceof let new null of return switch this throw true try typeof undefined var void while yield".split(
      " "
    )
  );
  /* Splits code into [kind, text]. kind: c comment, s string, r pattern, n number, k word of the language, f function call, p sign, w anything else */
  code.tokens = function (t) {
    var out = [],
      i = 0,
      before = "",
      kindBefore = "",
      open = [],
      m;
    function add(kind, text) {
      out.push([kind, text]);
      i += text.length;
      if (kind !== "c" && text.trim()) {
        before = text;
        kindBefore = kind;
      }
    }
    function eat(kind, re) {
      re.lastIndex = i;
      m = re.exec(t);
      if (m) add(kind, m[0]);
      return !!m;
    }
    /* Text of a template up to the next ${ or the closing sign. */
    function template(from) {
      var j = i + from;
      while (j < t.length) {
        if (t[j] === "\\") j += 2;
        else if (t[j] === "`") {
          add("s", t.slice(i, j + 1));
          return;
        } else if (t[j] === "$" && t[j + 1] === "{") {
          open.push("template");
          add("s", t.slice(i, j + 2));
          before = "(";
          kindBefore = "p";
          return;
        } else j++;
      }
      add("s", t.slice(i));
    }
    while (i < t.length) {
      if (eat("w", /\s+/y)) continue;
      if (eat("c", /\/\*[\s\S]*?\*\/|\/\/[^\n]*/y)) continue;
      if (eat("s", /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/y)) continue;
      if (t[i] === "`") {
        template(1);
        continue;
      }
      /* A slash starts a pattern where a value is expected; after a value it divides. */
      if (
        t[i] === "/" &&
        (kindBefore === "" ||
          (kindBefore === "p" && !/^[)\]}]$/.test(before)) ||
          (kindBefore === "k" && !/^(this|null|true|false|undefined)$/.test(before))) &&
        eat("r", /\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y)
      )
        continue;
      if (eat("n", /0x[\da-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+/iy)) continue;
      m = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
      m.lastIndex = i;
      m = m.exec(t);
      if (m) {
        var w = m[0];
        add(
          before !== "." && WORDS.has(w)
            ? "k"
            : /^\s*\(/.test(t.slice(i + w.length, i + w.length + 3))
              ? "f"
              : "w",
          w
        );
        continue;
      }
      if (t[i] === "}" && open.length && open[open.length - 1] === "template") {
        open.pop();
        template(1);
        continue;
      }
      if (t[i] === "{") open.push("{");
      else if (t[i] === "}") open.pop();
      add("p", t[i]);
    }
    return out;
  };
  /* The block that each checkpoint reports, as lines counted from 0: { "page read": { from, to, at } }.
     A block is the code of the same level that stands between the checkpoint before and this one. */
  code.blocks = function (text) {
    var list = code.tokens(text),
      out = {},
      stack = [{ from: 0 }],
      line = 0,
      i;
    function word(k) {
      /* the k-th token from i that is not space */
      for (var j = i; j < list.length; j++)
        if (list[j][1].trim() && list[j][0] !== "c") {
          if (!k--) return list[j];
        }
      return ["", ""];
    }
    var wait = null;
    for (i = 0; i < list.length; i++) {
      var t = list[i][1],
        top = stack[stack.length - 1];
      if (list[i][0] === "p" && t === "{") stack.push({ from: line + 1 });
      else if (list[i][0] === "p" && t === "}") {
        stack.pop();
        /* Code after a block that had its own checkpoints starts fresh. */
        if (top.had && stack.length) {
          stack[stack.length - 1].from = line + 1;
          stack[stack.length - 1].had = true;
        }
      }
      if (
        !wait &&
        list[i][0] === "w" &&
        t === "code" &&
        word(1)[1] === "." &&
        /^(at|end)$/.test(word(2)[1]) &&
        word(3)[1] === "("
      )
        wait = { c: JSON.parse(word(4)[1]), at: line, depth: 0, on: false };
      else if (!wait && list[i][0] === "f" && t === "enter" && !out.start)
        wait = { c: "start", at: line, depth: 0, on: false };
      if (wait && list[i][0] === "p") {
        if (t === "(") {
          wait.depth++;
          wait.on = true;
        } else if (t === ")" && !--wait.depth && wait.on) {
          top = stack[stack.length - 1];
          out[wait.c] = { from: wait.c === "start" ? 0 : Math.min(top.from, wait.at), to: line, at: wait.at };
          top.from = line + 1;
          top.had = true;
          wait = null;
        }
      }
      line += lines(t);
    }
    return out;
  };

  code.bytes = function (n) {
    return n < 1024
      ? n + " bytes"
      : n < 1048576
        ? Math.round(n / 1024) + " KB"
        : (n / 1048576).toFixed(1) + " MB";
  };
  code.count = function (n, one) {
    return Number(n).toLocaleString("en") + " " + one + (n === 1 ? "" : "s");
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
