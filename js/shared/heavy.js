/* Study Buddy heavy work: cleaning, chunking, indexing and reading spreadsheets in a background
   worker, so the page keeps moving while a large file is processed.

   var h = StudyBuddy.heavy(check);          check() throws if the work must stop
   await h.clean(rows, onRow)                the same results as the functions in rag.js
   await h.chunk(rows, documentId, onChunk)
   await h.index(chunks, documentId)
   await h.sheets(bytes, kind, ctx)          the same results as parser.readSheets
   h.close()

   A page opened from a file cannot start a worker from another file, so the worker is built from
   the code that is already loaded. If the browser allows no workers, the same functions run here. */
(function (SB) {
  "use strict";
  var BATCH = 100;

  /* This function runs inside the worker. It only gets what is passed to it. */
  function inside(SB, readSheets) {
    var rows = [],
      list = [];
    function send(kind, value) {
      self.postMessage({ kind: kind, value: value });
    }
    /* Which code has run here, for the Code view. */
    function sendSteps() {
      var m = SB.code.drain();
      if (m.steps.length) send("code", m);
    }
    /* Results travel in groups: one message each would be slow, one big message would freeze the page. */
    function group() {
      var all = [];
      return {
        add: function (x) {
          all.push(x);
          if (all.length === 100) this.flush();
        },
        flush: function () {
          sendSteps();
          if (all.length) send("items", all);
          all = [];
        }
      };
    }
    var work = {
      clean: function () {
        var g = group(),
          stats = SB.rag.clean(
            rows,
            function (r, i, d) {
              g.add({ row: { blocks: r.blocks, text: r.text, words: r.words }, info: d });
            },
            SB.code.trace
          );
        g.flush();
        return stats;
      },
      chunk: function (id) {
        var g = group();
        SB.rag.chunk(
          rows,
          id,
          function (c) {
            g.add(c);
          },
          SB.code.trace
        );
        g.flush();
      },
      index: function (id) {
        return SB.rag.buildIndex(list, id, SB.code.trace);
      },
      sheets: function (a) {
        /* The library runs here without access to the browser's storage. */
        for (var o = self; o; o = Object.getPrototypeOf(o)) {
          try {
            delete o.indexedDB;
          } catch (e) {
            /* not here */
          }
        }
        try {
          importScripts(a.url);
        } catch (e) {
          var x = new Error("library");
          x.code = "library";
          throw x;
        }
        SB.code.show(null, { "parser.readSheets": readSheets });
        readSheets(
          self.XLSX,
          a.data,
          a.have,
          function (kind, value) {
            sendSteps();
            send("items", [{ kind: kind, value: value }]);
          },
          SB.code.trace
        );
      }
    };
    self.onmessage = function (e) {
      var m = e.data;
      if (m.add) {
        m.add.forEach(function (x) {
          rows.push(x);
          list.push(x);
        });
        return;
      }
      try {
        var out = work[m.work](m.with);
        rows = [];
        list = [];
        sendSteps();
        send("done", out);
      } catch (err) {
        send("error", { message: String((err && err.message) || err), code: (err && err.code) || "" });
      }
    };
  }

  function code() {
    return (
      "(function () { 'use strict'; var SB = { ai: {}, parser: { BULLET: " +
      SB.parser.BULLET +
      " }, code: " +
      SB.code.forWorker +
      " }, tokens = " +
      SB.ai.estimateTokens +
      ";\n" +
      "SB.ai.estimateTokens = tokens; SB.ai.splitText = " +
      SB.ai.splitText +
      ";\nSB.parser.isHeadingText = " +
      SB.parser.isHeadingText +
      ";\n" +
      "(" +
      SB.rag.code +
      ")(SB);\n(" +
      inside +
      ")(SB, " +
      SB.parser.readSheets +
      "); })();"
    );
  }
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

  /* trace: the recorder of the run, see code.js */
  SB.heavy = function (check, trace) {
    var worker = null,
      off = false;
    function start() {
      if (worker || off) return worker;
      try {
        var url = URL.createObjectURL(new Blob([code()], { type: "text/javascript" }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
      } catch (e) {
        off = true;
        worker = null;
      }
      return worker;
    }
    function close() {
      if (worker) worker.terminate();
      worker = null;
    }
    /* onItems(list) may be async; groups are handled one after the other. */
    async function run(work, arg, input, onItems) {
      var w = start();
      if (!w) return null;
      var queue = [],
        wake = null,
        w8 = function () {
          return new Promise(function (ok) {
            wake = ok;
          });
        };
      w.onmessage = function (e) {
        queue.push(e.data);
        if (wake) {
          wake();
          wake = null;
        }
      };
      w.onerror = function (e) {
        e.preventDefault();
        queue.push({ kind: "crash", value: e.message });
        if (wake) {
          wake();
          wake = null;
        }
      };
      try {
        for (var i = 0; i < input.length; i += BATCH) {
          check();
          w.postMessage({ add: input.slice(i, i + BATCH) });
          await pause();
        }
        w.postMessage({ work: work, with: arg });
        for (;;) {
          if (!queue.length) await w8();
          check();
          var m = queue.shift();
          if (m.kind === "code") {
            if (trace) trace.take(m.value);
            continue;
          }
          if (m.kind === "items") {
            await onItems(m.value);
            await pause();
            continue;
          }
          if (m.kind === "done") return { value: m.value };
          var err = new Error(
            (m.value && m.value.message) || String(m.value || "The background worker stopped.")
          );
          err.code = (m.value && m.value.code) || "";
          err.inWorker = true;
          throw err;
        }
      } catch (e) {
        close();
        throw e;
      }
    }
    function light(r) {
      return { n: r.n, unit: r.unit, lines: r.lines, blocks: r.blocks, via: r.via, height: r.height };
    }
    return {
      clean: async function (rows, onRow) {
        var i = 0,
          r = await run("clean", null, rows.map(light), function (list) {
            list.forEach(function (x) {
              var row = Object.assign(rows[i], x.row);
              onRow(row, i, x.info);
              i++;
            });
          });
        return r ? r.value : SB.rag.clean(rows, onRow, trace);
      },
      chunk: async function (rows, id, onChunk) {
        var out = [],
          r = await run(
            "chunk",
            id,
            rows.map(function (x) {
              return { n: x.n, unit: x.unit, blocks: x.blocks };
            }),
            function (list) {
              list.forEach(function (c) {
                out.push(c);
                onChunk(c);
              });
            }
          );
        return r ? out : SB.rag.chunk(rows, id, onChunk, trace);
      },
      index: async function (chunks, id) {
        var r = await run(
          "index",
          id,
          chunks.map(function (c) {
            return { text: c.text, path: c.path };
          }),
          function () {}
        );
        return r ? r.value : SB.rag.buildIndex(chunks, id, trace);
      },
      /* data: the text of a CSV file or the bytes of a workbook. onItem(kind, value). Resolves to false if there is no worker. */
      sheets: async function (url, data, have, onItem) {
        return !!(await run("sheets", { url: url, data: data, have: have }, [], function (list) {
          return onItem(list[0].kind, list[0].value);
        }));
      },
      close: close
    };
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
