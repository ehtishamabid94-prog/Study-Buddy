/* Study Buddy storage: the only file that talks to IndexedDB.
   Every function returns a Promise. */
(function (SB) {
  "use strict";
  var opening = null;

  /* name -> [keyPath, [indexes]] */
  var STORES = {
    documents: ["id", ["createdAt"]],
    chunks: ["id", ["documentId"]],
    embeddings: ["chunkId", ["documentId"]],
    results: ["id", ["documentId", "type"]],
    meta: ["key", []],
    files: ["documentId", []] /* { documentId, file }: the original upload */,
    pages: ["id", ["documentId"]] /* one row per page, slide, sheet or section */,
    pictures: ["id", ["documentId"]] /* pictures found inside a document, see picturefind.js */,
    keywords: ["documentId", []] /* keyword index, see rag.js */,
    events: ["id", ["documentId"]] /* see events.js */,
    steps: ["id", ["documentId", "runId"]] /* which code ran, with its live values, see code.js */,
    sources: [
      "hash",
      []
    ] /* the text of the functions that ran, for steps of other pages and older versions */,
    runs: ["id", ["documentId"]] /* one row per AI generation, see events.run() */,
    decks: ["id", ["documentId"]] /* flashcards: see cards.js */,
    cards: ["id", ["documentId", "deckId"]],
    reviews: ["id", ["documentId", "cardId", "at"]],
    chats: ["id", []] /* chatbot, see chat.js */,
    messages: ["id", ["chatId"]],
    traces: [
      "id",
      ["chatId"]
    ] /* the complete record of how an answer was made, see ask.js; same id as its message */,
    tests: ["id", ["documentId"]] /* questions, see quiz.js */,
    attempts: [
      "id",
      ["documentId", "testId"]
    ] /* every attempt in full, with its own copy of the questions */,
    sessions: ["id", ["documentId"]] /* revision sessions, see revise.js */,
    insights: ["id", ["documentId"]] /* the likely misunderstanding of a gap */,
    roadmaps: ["id", []] /* see planner.js; these stay when a document is deleted */,
    timetables: ["id", []],
    changes: ["id", []] /* what the AI Agent suggested or did, see agent.js */,
    cycles: ["id", []],
    talks: ["id", []],
    secrets: ["key", []] /* API keys only. exportAll() never reads this store. */
  };

  function open() {
    if (opening) return opening;
    opening = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("This browser does not support local storage of documents."));
        return;
      }
      var req = indexedDB.open(SB.config.db.name, SB.config.db.version);
      req.onupgradeneeded = function () {
        var db = req.result;
        Object.keys(STORES).forEach(function (name) {
          if (db.objectStoreNames.contains(name)) return;
          var store = db.createObjectStore(name, { keyPath: STORES[name][0] });
          STORES[name][1].forEach(function (i) {
            store.createIndex(i, i);
          });
        });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      req.onerror = function () {
        reject(req.error);
      };
      req.onblocked = function () {
        reject(new Error("Close other Study Buddy tabs, then reload."));
      };
    });
    opening.catch(function () {
      opening = null;
    });
    return opening;
  }

  var DATA_STORES = [
    "documents",
    "files",
    "pages",
    "pictures",
    "chunks",
    "embeddings",
    "keywords",
    "events",
    "steps",
    "runs",
    "results",
    "decks",
    "cards",
    "reviews",
    "chats",
    "messages",
    "traces",
    "tests",
    "attempts",
    "sessions",
    "insights",
    "roadmaps",
    "timetables",
    "changes",
    "cycles",
    "talks",
    "meta"
  ];
  var DOCUMENT_STORES = [
    "files",
    "pages",
    "pictures",
    "chunks",
    "embeddings",
    "keywords",
    "events",
    "steps",
    "runs",
    "results",
    "decks",
    "cards",
    "reviews",
    "tests",
    "attempts",
    "sessions",
    "insights"
  ];

  /* Runs one request and resolves only after the transaction has finished. */
  function run(store, mode, work) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode);
        var req = work(tx.objectStore(store));
        tx.oncomplete = function () {
          resolve(req && req.result);
        };
        tx.onerror = tx.onabort = function () {
          reject(tx.error || new Error("Saving in this browser failed."));
        };
      });
    });
  }

  SB.db = {
    open: open,
    get: function (store, key) {
      return run(store, "readonly", function (s) {
        return s.get(key);
      });
    },
    getAll: function (store) {
      return run(store, "readonly", function (s) {
        return s.getAll();
      });
    },
    getAllBy: function (store, index, value) {
      return run(store, "readonly", function (s) {
        return s.index(index).getAll(value);
      });
    },
    put: function (store, value) {
      return run(store, "readwrite", function (s) {
        return s.put(value);
      });
    },
    remove: function (store, key) {
      return run(store, "readwrite", function (s) {
        return s.delete(key);
      });
    },
    getMeta: function (key) {
      return SB.db.get("meta", key).then(function (row) {
        return row ? row.value : null;
      });
    },
    setMeta: function (key, value) {
      return SB.db.put("meta", { key: key, value: value });
    },
    /* ---- Documents. Each call is one transaction, and fails with code "gone" if the document was deleted. ---- */
    patch: function (documentId, change) {
      return forDocument(documentId, [], function (tx, doc) {
        Object.assign(doc, typeof change === "function" ? change(doc) : change, { updatedAt: Date.now() });
        tx.objectStore("documents").put(doc);
        return doc;
      });
    },
    putFor: function (documentId, store, rows) {
      return forDocument(documentId, [store], function (tx) {
        var s = tx.objectStore(store);
        rows.forEach(function (r) {
          s.put(r);
        });
      });
    },
    /* Several stores at once: { cards: { put: [...], remove: [ids] }, reviews: { put: [...] } } */
    change: function (documentId, data) {
      return forDocument(documentId, Object.keys(data), function (tx) {
        Object.keys(data).forEach(function (n) {
          var s = tx.objectStore(n);
          (data[n].put || []).forEach(function (r) {
            s.put(r);
          });
          (data[n].remove || []).forEach(function (k) {
            s.delete(k);
          });
        });
      });
    },
    /* Swaps all rows of the named stores: { chunks: [...], embeddings: [...] } */
    replaceFor: function (documentId, data) {
      var names = Object.keys(data);
      return forDocument(documentId, names, function (tx) {
        names.forEach(function (n) {
          clearRows(tx.objectStore(n), documentId, function (s) {
            data[n].forEach(function (r) {
              s.put(r);
            });
          });
        });
      });
    },
    countBy: function (store, index, value) {
      return run(store, "readonly", function (s) {
        return s.index(index).count(value);
      });
    },
    deleteDocument: function (documentId) {
      return transaction(["documents", "messages", "traces"].concat(DOCUMENT_STORES), function (tx) {
        /* Chats stay, but the passages they quote from this document go. */
        ["messages", "traces"].forEach(function (n) {
          tx.objectStore(n).openCursor().onsuccess = function () {
            var c = this.result;
            if (!c) return;
            if (forget(c.value, documentId)) c.update(c.value);
            c.continue();
          };
        });
        tx.objectStore("documents").delete(documentId);
        DOCUMENT_STORES.forEach(function (n) {
          clearRows(tx.objectStore(n), documentId);
        });
      });
    },
    /* One transaction over several stores: { messages: { put: [...], remove: [ids] }, traces: { ... } } */
    write: function (data) {
      return transaction(Object.keys(data), function (tx) {
        Object.keys(data).forEach(function (n) {
          var s = tx.objectStore(n);
          (data[n].put || []).forEach(function (r) {
            s.put(r);
          });
          (data[n].remove || []).forEach(function (k) {
            s.delete(k);
          });
        });
      });
    },
    count: function (store) {
      return run(store, "readonly", function (s) {
        return s.count();
      });
    },

    /* ---- API keys ---- */
    getSecret: function (key) {
      return SB.db.get("secrets", key).then(function (r) {
        return r ? r.value : "";
      });
    },
    setSecret: function (key, value) {
      return SB.db.put("secrets", { key: key, value: value });
    },
    removeSecret: function (key) {
      return SB.db.remove("secrets", key);
    },

    /* ---- Backup ---- */
    exportAll: exportAll,
    readBackup: readBackup,
    importAll: importAll,
    deleteAll: deleteAll
  };

  function forget(v, id) {
    var hit = false;
    if (!v || typeof v !== "object") return hit;
    if (v.documentId === id && !v.gone) {
      v.gone = true;
      ["text", "preview", "heading"].forEach(function (k) {
        if (typeof v[k] === "string") v[k] = "";
      });
      hit = true;
    }
    Object.keys(v).forEach(function (k) {
      if (forget(v[k], id)) hit = true;
    });
    /* The context of a trace also holds all its sources joined into one text. */
    if (
      Array.isArray(v.sources) &&
      v.budget !== undefined &&
      v.text &&
      v.sources.some(function (s) {
        return s.gone;
      })
    ) {
      v.text = "";
      hit = true;
    }
    return hit;
  }
  function transaction(names, work) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(names, "readwrite"),
          out = {},
          failure = null;
        out.fail = function (e) {
          failure = e;
          tx.abort();
        };
        tx.oncomplete = function () {
          resolve(out.value);
        };
        tx.onerror = tx.onabort = function () {
          var e = failure || tx.error || new Error("Saving in this browser failed.");
          if (e.name === "QuotaExceededError") {
            var q = new Error(
              "This browser has no storage space left. Delete documents you do not need, or free up disk space."
            );
            q.code = "space";
            e = q;
          }
          reject(e);
        };
        work(tx, out);
      });
    });
  }
  function forDocument(documentId, names, work) {
    return transaction(["documents"].concat(names), function (tx, out) {
      var get = tx.objectStore("documents").get(documentId);
      get.onsuccess = function () {
        if (!get.result) {
          var e = new Error("This document was deleted.");
          e.code = "gone";
          out.fail(e);
          return;
        }
        try {
          out.value = work(tx, get.result);
        } catch (e2) {
          out.fail(e2);
        }
      };
    });
  }
  /* Deletes a document's rows, then calls then(store) in the same transaction. */
  function clearRows(store, documentId, then) {
    if (store.keyPath === "documentId") {
      store.delete(documentId);
      if (then) then(store);
      return;
    }
    var req = store.index("documentId").openKeyCursor(IDBKeyRange.only(documentId));
    req.onsuccess = function () {
      var c = req.result;
      if (c) {
        store.delete(c.primaryKey);
        c.continue();
      } else if (then) then(store);
    };
  }

  /* Files and embeddings are binary, which JSON cannot hold, so they are stored as base64. */
  function toBase64(buffer) {
    var b = new Uint8Array(buffer),
      out = "";
    for (var i = 0; i < b.length; i += 32768)
      out += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return btoa(out);
  }
  function fromBase64(text) {
    var s = atob(text),
      b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b.buffer;
  }
  var ARRAYS = {
    Float32Array: Float32Array,
    Float64Array: Float64Array,
    Uint8Array: Uint8Array,
    Int8Array: Int8Array,
    Uint16Array: Uint16Array,
    Int16Array: Int16Array,
    Uint32Array: Uint32Array,
    Int32Array: Int32Array
  };

  async function encode(v) {
    if (v === null || typeof v !== "object") return v;
    if (v instanceof Blob)
      return { $sb: "blob", type: v.type, name: v.name || "", data: toBase64(await v.arrayBuffer()) };
    if (v instanceof ArrayBuffer) return { $sb: "buffer", data: toBase64(v) };
    if (v instanceof Date) return { $sb: "date", data: v.getTime() };
    if (ArrayBuffer.isView(v))
      return {
        $sb: v.constructor.name,
        data: toBase64(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))
      };
    if (Array.isArray(v)) return Promise.all(v.map(encode));
    var out = {};
    for (var k of Object.keys(v)) out[k] = await encode(v[k]);
    return out;
  }
  function decode(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(decode);
    if (typeof v.$sb === "string") {
      if (v.$sb === "blob")
        return v.name
          ? new File([fromBase64(v.data)], v.name, { type: v.type })
          : new Blob([fromBase64(v.data)], { type: v.type });
      if (v.$sb === "buffer") return fromBase64(v.data);
      if (v.$sb === "date") return new Date(v.data);
      if (Object.prototype.hasOwnProperty.call(ARRAYS, v.$sb)) return new ARRAYS[v.$sb](fromBase64(v.data));
      throw new Error("The backup holds a kind of data this version does not know.");
    }
    var out = {};
    Object.keys(v).forEach(function (k) {
      if (k !== "__proto__") out[k] = decode(v[k]);
    });
    return out;
  }

  /* A backup is a file from outside, so it may have been changed to attack the page. Fields that hold text
     for people are escaped wherever they are shown. Every other field (ids, states, numbers, names of
     fields) is used to build the page, so characters that could form HTML are replaced here. */
  var TEXT = new Set(
    (
      "text name title label heading path front back question answer accept explanation definition term note notes reason options points quote rows columns items steps brief preview sample message detail warnings " +
      "description facts unclear topic goal goals why thought reply said input output variations queries plain documentName documents scopeNames scopeLabel place misunderstanding problem example lesson sentence statement rubric keywords removed t value before after subject summary error searchNote prompt instructions"
    ).split(" ")
  );
  var LOOKALIKE = { "<": "\u2039", ">": "\u203a", '"': "\u201d", "'": "\u2019", "`": "\u2018", "&": "+" };
  function harmless(t) {
    return t.replace(/[<>"'`&]/g, function (c) {
      return LOOKALIKE[c];
    });
  }
  function safe(v, key, inList) {
    /* "points" is a list of texts on a slide, but a number in a test. */
    if (typeof v === "string") return TEXT.has(key) && (key !== "points" || inList) ? v : harmless(v);
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v))
      return v.map(function (x) {
        return safe(x, key, true);
      });
    var out = {},
      binary = typeof v.$sb === "string";
    Object.keys(v).forEach(function (k) {
      if (k !== "__proto__") out[harmless(k)] = binary && k === "data" ? v[k] : safe(v[k], k);
    });
    return out;
  }

  /* Returns a Blob. Meta rows starting with "cache:" can be fetched again, so they stay out. */
  async function exportAll(prefs) {
    var parts = [
      '{"app":"study-buddy","format":1,"exportedAt":' +
        JSON.stringify(new Date().toISOString()) +
        ',"prefs":' +
        JSON.stringify(prefs || {}) +
        ',"stores":{'
    ];
    for (var i = 0; i < DATA_STORES.length; i++) {
      var name = DATA_STORES[i],
        rows = await SB.db.getAll(name),
        first = true;
      parts.push((i ? "," : "") + JSON.stringify(name) + ":[");
      for (var row of rows) {
        if (name === "meta" && String(row.key).indexOf("cache:") === 0) continue;
        parts.push((first ? "" : ",") + JSON.stringify(await encode(row)));
        first = false;
      }
      parts.push("]");
    }
    parts.push("}}");
    return new Blob(parts, { type: "application/json" });
  }

  /* Checks a backup before anything is written. Throws a readable error. */
  async function readBackup(file) {
    var data;
    try {
      data = JSON.parse(await file.text());
    } catch (e) {
      throw new Error("This file is not valid JSON, so it is not a Study Buddy backup.");
    }
    if (!data || data.app !== "study-buddy" || !data.stores || typeof data.stores !== "object")
      throw new Error("This file is not a Study Buddy backup.");
    if (data.format !== 1) throw new Error("This backup was made by a different version of Study Buddy.");
    var out = {
      exportedAt: data.exportedAt,
      prefs: data.prefs && typeof data.prefs === "object" ? data.prefs : {},
      stores: {}
    };
    DATA_STORES.forEach(function (name) {
      var rows = data.stores[name] === undefined ? [] : data.stores[name],
        key = STORES[name][0];
      if (!Array.isArray(rows)) throw new Error('The backup is damaged: "' + name + '" is not a list.');
      out.stores[name] = rows.map(function (row) {
        if (!row || typeof row !== "object" || (typeof row[key] !== "string" && typeof row[key] !== "number"))
          throw new Error('The backup is damaged: an item in "' + name + '" has no ' + key + ".");
        try {
          return decode(safe(row, ""));
        } catch (e) {
          throw new Error('The backup is damaged: an item in "' + name + '" could not be read.');
        }
      });
    });
    return out;
  }

  /* One transaction: either everything is imported or nothing changes. Keys are not touched. */
  function importAll(backup, replace) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DATA_STORES, "readwrite");
        tx.oncomplete = function () {
          resolve();
        };
        tx.onerror = tx.onabort = function () {
          reject(tx.error || new Error("The import could not be saved."));
        };
        try {
          DATA_STORES.forEach(function (name) {
            var s = tx.objectStore(name);
            if (replace) s.clear();
            backup.stores[name].forEach(function (row) {
              s.put(row);
            });
          });
        } catch (e) {
          tx.abort();
          reject(e);
        }
      });
    });
  }

  /* Empties every store, API keys included. */
  function deleteAll() {
    var names = DATA_STORES.concat("sources", "secrets");
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(names, "readwrite");
        tx.oncomplete = function () {
          resolve();
        };
        tx.onerror = tx.onabort = function () {
          reject(tx.error || new Error("Your data could not be deleted."));
        };
        names.forEach(function (n) {
          tx.objectStore(n).clear();
        });
      });
    });
  }
})((window.StudyBuddy = window.StudyBuddy || {}));
