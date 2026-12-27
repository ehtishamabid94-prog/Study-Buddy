/* Library page: upload, document list, and a reader for text, chunks and processing steps. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    db = SB.db,
    P = SB.processor,
    ev = SB.events,
    esc = ui.escape,
    main = document.getElementById("main");
  function $(id) {
    return document.getElementById(id);
  }
  function num(n) {
    return (Number(n) || 0).toLocaleString("en");
  }
  function count(n, one, many) {
    return num(n) + " " + (n === 1 ? one : many || one + "s");
  }
  function bytes(n) {
    return n < 1024
      ? n + " B"
      : n < 1048576
        ? Math.round(n / 1024) + " KB"
        : (n / 1048576).toFixed(1) + " MB";
  }
  function time(ms) {
    return ms < 1000
      ? Math.round(ms) + " ms"
      : ms < 60000
        ? (ms / 1000).toFixed(1) + " s"
        : Math.floor(ms / 60000) + " min " + Math.round((ms % 60000) / 1000) + " s";
  }
  var STAGE = {};
  ev.STAGES.forEach(function (s) {
    STAGE[s.id] = s.label;
  });
  var TYPES = {
    pdf: ["PDF", "coral"],
    docx: ["DOCX", "sky"],
    pptx: ["PPTX", "marigold"],
    sheet: ["XLSX", "mint"],
    csv: ["CSV", "mint"],
    image: ["Image", "pink"],
    markdown: ["MD", "sky"],
    html: ["HTML", "sky"],
    text: ["TXT", "sky"]
  };
  function badge(d) {
    var t = TYPES[d.kind] || ["File", "sky"],
      label =
        d.kind === "sheet" && d.ext === "xls"
          ? "XLS"
          : d.kind === "text" && d.ext && d.ext.length < 5
            ? d.ext.toUpperCase()
            : t[0];
    return '<span class="doc-type c-' + t[1] + '">' + esc(label) + "</span>";
  }
  function pages(d) {
    return d.unit === "image" || !d.unit ? "" : count(d.pages, d.unit);
  }

  main.innerHTML =
    '<div id="list-view"><section class="drop" id="drop" aria-labelledby="page-title"><div><h1 id="page-title">Library</h1>' +
    "<p>Drop your notes here, or choose files. They stay in this browser.</p>" +
    '<button type="button" class="btn btn-ink" id="browse">' +
    SB.icon("upload", 20) +
    'Choose files</button><input type="file" id="files" multiple hidden>' +
    '<p class="drop-types">PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, HTML and pictures, up to 100 MB each</p></div><span class="drop-icon" aria-hidden="true">' +
    SB.icon("library-big", 24) +
    "</span></section>" +
    '<div id="uploads" class="uploads" aria-live="polite"></div><div id="semantic-note"></div>' +
    '<div class="list-head" id="list-head" hidden><h2 id="list-title">Your documents</h2><div class="find"><label class="sr" for="find">Search documents by name</label>' +
    SB.icon("search", 18) +
    '<input class="input" id="find" type="search" placeholder="Search by name"></div></div>' +
    '<ul class="docs" id="docs" aria-labelledby="list-title"></ul><div id="list-state"></div></div><div id="doc-view" hidden></div>';

  /* ================= Upload ================= */
  var uploads = $("uploads"),
    chain = Promise.resolve();
  function addFiles(list) {
    Array.from(list).forEach(function (file) {
      var row = document.createElement("div");
      row.className = "upload";
      row.innerHTML =
        '<div class="upload-main"><strong></strong><p>Waiting</p><progress max="100" value="0" aria-label="Upload progress"></progress></div>';
      row.querySelector("strong").textContent = file.name;
      uploads.appendChild(row);
      var note = row.querySelector("p"),
        bar = row.querySelector("progress");
      chain = chain.then(async function () {
        try {
          note.textContent = "Reading " + bytes(file.size);
          var r = await P.add(file, function (a, b) {
            bar.value = Math.round((a / b) * 90);
          });
          if (r.state === "added") {
            row.remove();
            return;
          }
          finish(
            row,
            "warn",
            'You already have this file, saved as "' + r.document.name + '". It was not added again.',
            r.document.id
          );
        } catch (e) {
          if (!e.code) console.error(e);
          finish(row, "error", e.code ? e.message : "This file could not be added. " + e.message);
        }
      });
    });
  }
  function finish(row, kind, text, id) {
    row.className = "upload upload-" + kind;
    row.querySelector("progress").remove();
    row.querySelector("p").textContent = text;
    row.insertAdjacentHTML("afterbegin", SB.icon(kind === "warn" ? "triangle-alert" : "circle-alert", 22));
    if (id) {
      var a = document.createElement("a");
      a.className = "btn btn-ink";
      a.href = "#doc=" + encodeURIComponent(id);
      a.textContent = "Open it";
      row.appendChild(a);
    }
    var x = document.createElement("button");
    x.type = "button";
    x.className = "icon-btn";
    x.setAttribute("aria-label", "Dismiss message about " + row.querySelector("strong").textContent);
    x.innerHTML = SB.icon("x", 20);
    x.addEventListener("click", function () {
      row.remove();
      $("browse").focus();
    });
    row.appendChild(x);
  }
  $("browse").addEventListener("click", function () {
    $("files").value = "";
    $("files").click();
  });
  $("files").addEventListener("change", function () {
    addFiles($("files").files);
    $("files").value = "";
  });
  var depth = 0;
  function dragging(e) {
    return e.dataTransfer && Array.from(e.dataTransfer.types).indexOf("Files") >= 0;
  }
  document.addEventListener("dragenter", function (e) {
    if (dragging(e)) {
      e.preventDefault();
      depth++;
      $("drop").classList.add("is-over");
    }
  });
  document.addEventListener("dragover", function (e) {
    if (dragging(e)) e.preventDefault();
  });
  document.addEventListener("dragleave", function (e) {
    if (dragging(e) && --depth <= 0) {
      depth = 0;
      $("drop").classList.remove("is-over");
    }
  });
  document.addEventListener("drop", function (e) {
    if (!dragging(e)) return;
    e.preventDefault();
    depth = 0;
    $("drop").classList.remove("is-over");
    if (location.hash) location.hash = "";
    addFiles(e.dataTransfer.files);
  });

  /* ================= List ================= */
  var rows = new Map(),
    docs = [],
    activeId = null,
    hasKey = false;
  function status(d) {
    if (d.status === "ready") return ["Ready", "ok"];
    if (d.status === "queued") return ["Waiting to start", "busy"];
    if (d.status === "processing")
      return [
        (STAGE[d.stage] || "Starting") +
          (d.progress ? ", " + num(d.progress.done) + " of " + num(d.progress.total) : ""),
        "busy"
      ];
    return d.status === "waiting" ? ["Needs attention", "warn"] : ["Failed", "bad"];
  }
  function percent(d) {
    var order = ["extract", "pictures", "vision", "clean", "headings", "chunk", "index", "embed", "save"],
      i = Math.max(0, order.indexOf(d.stage)),
      w = [34, 8, 18, 4, 3, 4, 3, 24, 2],
      sum = 0;
    for (var k = 0; k < i; k++) sum += w[k];
    return sum + (d.progress && d.progress.total ? (w[i] * d.progress.done) / d.progress.total : 0);
  }
  function facts(d) {
    return [
      pages(d),
      d.words ? count(d.words, "word") : "",
      d.chunks ? count(d.chunks, "chunk") : "",
      bytes(d.size),
      d.status === "ready" && d.semantic === "off" ? "keyword search only" : ""
    ]
      .filter(Boolean)
      .join(", ");
  }
  /* What the student should know or can do about this document. */
  function advice(d) {
    if (d.error)
      return {
        text: d.error.message,
        detail: d.error.detail,
        act:
          d.error.code === "choose"
            ? hasKey
              ? "pictures"
              : "settings"
            : d.error.code === "password" && d.kind === "pdf"
              ? "password"
              : d.error.code === "no-key" && !hasKey
                ? "settings"
                : /^(empty|corrupt|old|unsupported|password)$/.test(d.error.code)
                  ? ""
                  : "retry",
        tone: d.status === "waiting" ? "warn" : "bad"
      };
    if (d.status !== "ready") return null;
    var t = [],
      act = "";
    if (d.unread && d.stopped && d.stopped.code === "choose" && hasKey) {
      t.push(count(d.unread, "picture") + " found. Choose which ones Gemini should read.");
      act = "pictures";
    } else if (d.unread) {
      t.push(
        count(d.unread, d.scans === d.unread && d.unit === "page" ? "scanned page" : "picture") +
          (d.unread === 1 ? " was" : " were") +
          " not read" +
          (d.stopped && !/^(no-key|choose)$/.test(d.stopped.code)
            ? ": " + d.stopped.message
            : hasKey
              ? "."
              : ", because there is no Gemini key.")
      );
      act = hasKey ? "retry" : "settings";
    }
    /* Without a key, the note at the top of the page and the facts line already say so. */
    if (d.semantic !== "on" && hasKey) {
      t.push(
        d.embedStopped
          ? "Semantic search is " + (d.embedded ? "partly ready" : "off") + ": " + d.embedStopped.message
          : "Semantic search is off. Keyword search works."
      );
      act = "retry";
    }
    return t.length || (d.warnings || []).length
      ? {
          text: t.concat(d.warnings || []).join(" "),
          detail: d.embedStopped ? d.embedStopped.detail : d.stopped ? d.stopped.detail : "",
          act: act,
          tone: "note"
        }
      : null;
  }
  /* Uploaded before pictures were saved. */
  function searchable(d) {
    return d.status === "ready" && !d.pictures && !d.wantPictures && SB.findPictures.KINDS.test(d.kind);
  }
  async function findPictures(d, file) {
    var r = await P.findPictures(d.id, file);
    if (r === "started") {
      ui.toast(
        "Looking for pictures in " + d.name + ". Your summaries, flashcards and results stay.",
        "info",
        6
      );
      return;
    }
    var ok = await ui.ask({
      title: "Choose the original file",
      text: [
        r === "other-file"
          ? "That is a different file, or it was changed since you uploaded it. Pictures can only be found in the same file."
          : 'The original file of "' + d.name + '" is not saved in this browser, so choose it again.',
        "Your summaries, flashcards and results stay."
      ],
      buttons: [{ label: "Choose file", value: true, main: true }]
    });
    if (!ok) return;
    var input = document.createElement("input");
    input.type = "file";
    input.id = "again";
    input.hidden = true;
    document.body.appendChild(input);
    input.addEventListener("change", function () {
      var f = input.files[0];
      input.remove();
      if (f)
        findPictures(d, f).catch(function (e) {
          console.error(e);
          ui.toast("That did not work. " + e.message, "error");
        });
    });
    input.addEventListener("cancel", function () {
      input.remove();
    });
    input.click();
  }
  function icon(name, label, act) {
    return (
      '<button type="button" class="icon-btn" data-act="' +
      act +
      '" title="' +
      label +
      '" aria-label="' +
      label +
      '">' +
      SB.icon(name, 20) +
      "</button>"
    );
  }

  function paint(li, d) {
    var s = status(d),
      a = advice(d),
      busy = d.status === "queued" || d.status === "processing",
      on = d.id === activeId && d.status === "ready";
    /* Rebuild only when something other than progress changed, so focus is not lost while a file is processed. */
    var sig = JSON.stringify([d.name, d.status, d.kind, facts(d), a, on, hasKey]);
    if (li.getAttribute("data-sig") !== sig) {
      var focus = li.contains(document.activeElement)
        ? document.activeElement.getAttribute("data-act")
        : null;
      li.setAttribute("data-sig", sig);
      li.innerHTML =
        badge(d) +
        '<div class="doc-main"><h3><a href="#doc=' +
        encodeURIComponent(d.id) +
        '" data-act="open">' +
        esc(d.name) +
        '</a></h3><p class="doc-facts">' +
        esc(facts(d)) +
        "</p>" +
        (busy ? '<progress max="100" aria-label="Processing ' + esc(d.name) + '"></progress>' : "") +
        (a
          ? '<div class="doc-advice is-' +
            a.tone +
            '"><p>' +
            esc(a.text) +
            "</p>" +
            (a.detail
              ? "<details><summary>Details</summary><code>" + esc(a.detail) + "</code></details>"
              : "") +
            (a.act === "retry"
              ? '<button type="button" class="btn btn-quiet" data-act="retry">' +
                (d.status === "failed" ? "Try again" : "Continue") +
                "</button>"
              : a.act === "pictures"
                ? '<button type="button" class="btn btn-quiet" data-act="pictures">See the pictures</button>'
                : a.act === "password"
                  ? '<button type="button" class="btn btn-quiet" data-act="password">Enter password</button>'
                  : a.act === "settings"
                    ? '<a class="btn btn-quiet" data-act="settings" href="' +
                      SB.url("settings") +
                      '">Open Settings</a>'
                    : "") +
            "</div>"
          : "") +
        '</div><div class="doc-side"><span class="doc-status"></span>' +
        (d.status === "ready"
          ? on
            ? '<span class="doc-active">' + SB.icon("check", 18) + "Active document</span>"
            : '<button type="button" class="btn btn-quiet" data-act="active">Set as active<span class="sr"> document: ' +
              esc(d.name) +
              "</span></button>"
          : "") +
        (searchable(d)
          ? '<button type="button" class="btn btn-quiet" data-act="find">Find pictures<span class="sr"> in ' +
            esc(d.name) +
            "</span></button>"
          : "") +
        '<div class="doc-tools">' +
        icon("pencil", "Rename " + esc(d.name), "rename") +
        icon("trash-2", "Delete " + esc(d.name), "delete") +
        "</div></div>";
      if (focus) {
        var f = li.querySelector('[data-act="' + focus + '"]') || li.querySelector("a");
        f.focus();
      }
    }
    var st = li.querySelector(".doc-status");
    st.textContent = s[0];
    st.className = "doc-status is-" + s[1];
    if (busy) li.querySelector("progress").value = percent(d);
  }
  async function draw() {
    try {
      var r = await Promise.all([
        db.getAll("documents"),
        db.getMeta("activeDocument"),
        SB.ai.getKey("gemini")
      ]);
      docs = r[0].sort(function (a, b) {
        return b.createdAt - a.createdAt;
      });
      activeId = r[1];
      hasKey = !!r[2];
    } catch (e) {
      console.error(e);
      ui.state($("list-state"), {
        kind: "error",
        title: "Your documents could not be loaded",
        text: e.message,
        actions: [{ label: "Try again", onClick: draw }]
      });
      return;
    }
    var find = $("find").value.trim().toLowerCase(),
      list = $("docs"),
      shown = docs.filter(function (d) {
        return d.name.toLowerCase().indexOf(find) >= 0;
      });
    $("list-head").hidden = !docs.length;
    rows.forEach(function (li, id) {
      if (
        !shown.some(function (d) {
          return d.id === id;
        })
      ) {
        li.remove();
        rows.delete(id);
      }
    });
    shown.forEach(function (d, i) {
      var li = rows.get(d.id);
      if (!li) {
        li = document.createElement("li");
        li.className = "doc";
        li.setAttribute("data-id", d.id);
        rows.set(d.id, li);
      }
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
      paint(li, d);
    });
    if (!docs.length)
      ui.state($("list-state"), {
        kind: "empty",
        title: "No documents yet",
        text: "Add your first file above. Study Buddy reads it, splits it into chunks and makes it searchable."
      });
    else if (!shown.length)
      ui.state($("list-state"), {
        kind: "empty",
        icon: "search",
        title: "No document has that name",
        text: "Try a shorter word.",
        actions: [
          {
            label: "Clear search",
            onClick: function () {
              $("find").value = "";
              draw();
              $("find").focus();
            }
          }
        ]
      });
    else $("list-state").replaceChildren();
    if (docs.length && !hasKey) {
      if (!$("semantic-note").firstChild) {
        ui.callout(
          $("semantic-note"),
          "info",
          "Semantic search is off",
          "Add a Gemini key to search by meaning and to read scanned pages. Until then, keyword search works."
        );
        $("semantic-note")
          .querySelector(".callout > div")
          .insertAdjacentHTML(
            "beforeend",
            '<p><a class="text-link" href="' + SB.url("settings") + '">Open Settings</a></p>'
          );
      }
    } else $("semantic-note").replaceChildren();
  }
  var drawing = null,
    wantMore = false;
  function redraw() {
    if (drawing) {
      wantMore = true;
      return;
    }
    drawing = draw().finally(function () {
      drawing = null;
      if (wantMore) {
        wantMore = false;
        redraw();
      }
    });
  }
  $("find").addEventListener("input", redraw);

  async function act(name, id) {
    var d = await db.get("documents", id);
    if (!d) {
      redraw();
      return;
    }
    if (name === "active") {
      await SB.documents.setActive(id);
      ui.toast(d.name + " is now the active document.", "success", 4);
      redraw();
    }
    if (name === "retry") await P.retry(id);
    if (name === "find") await findPictures(d);
    if (name === "pictures") {
      tab = "pictures";
      if (opened === id) pick("pictures", true);
      else location.hash = "doc=" + encodeURIComponent(id);
    }
    if (name === "password") {
      var p = await ui.ask({
        title: "Enter the password",
        text: ['The password for "' + d.name + '" is used once in this tab and is not saved.'],
        input: { label: "PDF password", password: true },
        buttons: [{ label: "Open file", main: true }]
      });
      if (p) await P.retry(id, { password: p });
    }
    if (name === "rename") {
      var n = await ui.ask({
        title: "Rename document",
        text: [],
        input: { label: "Name", value: d.name },
        buttons: [{ label: "Rename", main: true }]
      });
      if (n && n !== d.name) await P.rename(id, n);
    }
    if (
      name === "delete" &&
      (await ui.ask({
        title: "Delete this document?",
        text: [
          '"' +
            d.name +
            '", its chunks, search index, summaries, flashcards, review history, tests, test results and revision sessions are deleted from this browser. Roadmaps and timetables stay, without their links to it. The file on your computer is not touched.'
        ],
        buttons: [{ label: "Delete document", value: true, danger: true }]
      }))
    ) {
      await P.remove(id);
      ui.toast(d.name + " was deleted.", "success", 4);
      if (opened === id) location.hash = "";
      $("browse").focus();
    }
  }
  function onAct(e) {
    var b = e.target.closest("button[data-act]"),
      id = b && (b.closest("[data-id]") || {}).getAttribute;
    if (!b || !id) return;
    act(b.getAttribute("data-act"), b.closest("[data-id]").getAttribute("data-id")).catch(function (err) {
      console.error(err);
      ui.toast("That did not work. " + err.message, "error");
    });
  }
  main.addEventListener("click", onAct);

  /* Live progress comes from the real processing events. */
  ev.on(function (e) {
    var d = docs.filter(function (x) {
        return x.id === e.documentId;
      })[0],
      li = rows.get(e.documentId);
    if (
      !d ||
      !li ||
      e.runId !== d.runId ||
      e.stage === "document" ||
      e.type === "note" ||
      d.status === "ready"
    )
      return;
    d.status = "processing";
    d.stage = e.stage;
    d.progress = e.type === "progress" ? { done: e.counts.done, total: e.counts.total } : null;
    paint(li, d);
  });
  ev.onDocument(function (id) {
    redraw();
    if (opened === id) show();
  });
  document.addEventListener("sb:active-document", redraw);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) redraw();
  });

  /* ================= Reader ================= */
  var opened = null,
    tab = "text",
    view = $("doc-view"),
    seen = "";
  function rtl(t) {
    return /[\u0600-\u06ff]/.test(t.slice(0, 400));
  }
  function textOf(tag, text, cls) {
    var r = rtl(text);
    if (r) ui.loadUrduFont();
    return (
      "<" +
      tag +
      ' dir="auto"' +
      (cls || r ? ' class="' + [cls, r ? "is-urdu" : ""].filter(Boolean).join(" ") + '"' : "") +
      ">" +
      esc(text) +
      "</" +
      tag +
      ">"
    );
  }

  async function show() {
    var m = /^#doc=([^&]+)/.exec(location.hash),
      id = m ? SB.ui.fromHash(m[1]) : null;
    if (id !== opened) {
      if (tab !== "pictures" || opened) tab = "text";
      seen = "";
    }
    opened = id;
    $("list-view").hidden = !!id;
    view.hidden = !id;
    if (!id) {
      document.title = "Library | Study Buddy";
      view.replaceChildren();
      return;
    }
    var back = [{ label: "Back to Library", href: "#" }];
    try {
      var d = await db.get("documents", id),
        active = await db.getMeta("activeDocument");
      hasKey = !!(await SB.ai.getKey("gemini"));
      if (opened !== id) return;
      if (!d) {
        ui.state(view, {
          kind: "error",
          title: "This document is not in your library",
          text: "It may have been deleted.",
          actions: back
        });
        return;
      }
      /* While a file is processed, only redraw when a stage finished. */
      var sig = JSON.stringify([
        d.name,
        d.status,
        d.done,
        d.stage,
        d.semantic,
        d.embedded,
        active === id,
        hasKey,
        d.unread,
        d.choice,
        d.wantPictures,
        d.stopped
      ]);
      if (sig === seen) return;
      seen = sig;
      document.title = d.name + " | Study Buddy";
      var a = advice(d),
        s = status(d),
        focus = view.contains(document.activeElement) ? document.activeElement.id : "";
      view.innerHTML =
        '<a class="text-link back" id="v-back" href="#">' +
        SB.icon("arrow-left", 18) +
        "Back to Library</a>" +
        '<header class="reader-head" data-id="' +
        esc(id) +
        '">' +
        badge(d) +
        "<div><h1>" +
        esc(d.name) +
        "</h1><p>" +
        esc(facts(d)) +
        ". " +
        esc(s[0]) +
        (d.status === "ready"
          ? ", semantic search " + { on: "on", partial: "partly ready", off: "off" }[d.semantic]
          : "") +
        ".</p></div>" +
        '<div class="btn-row">' +
        (d.status === "ready"
          ? active === id
            ? '<span class="doc-active">' + SB.icon("check", 18) + "Active document</span>"
            : '<button type="button" class="btn" id="v-active" data-act="active">Set as active document</button>'
          : "") +
        (searchable(d)
          ? '<button type="button" class="btn btn-quiet" id="v-find" data-act="find">' +
            SB.icon("image", 18) +
            "Find pictures</button>"
          : "") +
        "</div></header>" +
        (a ? '<div data-id="' + esc(id) + '" id="v-advice"></div>' : "") +
        '<div class="tabs" role="tablist" aria-label="Document">' +
        tabsOf(d)
          .map(function (t) {
            return (
              '<button type="button" role="tab" id="tab-' +
              t[0] +
              '" aria-controls="panel" aria-selected="' +
              (t[0] === tab) +
              '" tabindex="' +
              (t[0] === tab ? 0 : -1) +
              '" data-tab="' +
              t[0] +
              '">' +
              t[1] +
              "</button>"
            );
          })
          .join("") +
        '</div><div id="panel" role="tabpanel" tabindex="0" aria-labelledby="tab-' +
        tab +
        '"></div>';
      if (a) {
        ui.callout(
          $("v-advice"),
          a.tone === "bad" ? "error" : a.tone === "warn" ? "warn" : "info",
          d.status === "ready" ? "Good to know" : s[0],
          a.text,
          a.detail
        );
        if (a.act)
          $("v-advice")
            .querySelector(".callout > div")
            .insertAdjacentHTML(
              "beforeend",
              "<p>" +
                (a.act === "settings"
                  ? '<a class="btn btn-ink btn-small" href="' + SB.url("settings") + '">Open Settings</a>'
                  : '<button type="button" class="btn btn-ink btn-small" data-act="' +
                    a.act +
                    '">' +
                    (a.act === "password"
                      ? "Enter password"
                      : a.act === "pictures"
                        ? "See the pictures"
                        : d.status === "failed"
                          ? "Try again"
                          : "Continue") +
                    "</button>") +
                "</p>"
            );
      }
      await panel(d);
      if (focus && $(focus)) $(focus).focus({ preventScroll: true });
    } catch (e) {
      console.error(e);
      ui.state(view, {
        kind: "error",
        title: "This document could not be opened",
        text: e.message,
        actions: back
      });
    }
  }
  function tabsOf(d) {
    return [["text", "Text"]].concat(
      d.pictures && (d.pictures.found || d.pictures.small || d.pictures.plain)
        ? [["pictures", "Pictures"]]
        : [],
      [
        ["chunks", "Chunks"],
        ["steps", "Processing steps"]
      ]
    );
  }
  async function panel(d) {
    if (tab === "pictures" && tabsOf(d).length < 4) {
      tab = "text";
      $("panel").setAttribute("aria-labelledby", "tab-text");
      $("tab-text").setAttribute("aria-selected", "true");
      $("tab-text").tabIndex = 0;
    }
    var box = $("panel"),
      busy = d.status === "queued" || d.status === "processing";
    if (!box.firstChild) ui.state(box, { kind: "loading", title: "Loading" });
    var want = tab,
      nothing = {
        kind: busy ? "loading" : "empty",
        title: busy ? "Still processing" : "Nothing to show",
        text: busy
          ? "This fills in as soon as the stage is finished."
          : "No text was saved for this document."
      };
    if (tab === "text") {
      var list = (await db.getAllBy("pages", "documentId", d.id)).sort(function (a, b) {
          return a.n - b.n;
        }),
        shown = await SB.pictures.list(d.id);
      if (tab !== want || opened !== d.id) return;
      if (!list.length || !d.done || !d.done.clean) {
        ui.state(box, nothing);
        return;
      }
      box.innerHTML =
        '<div class="reader">' +
        list
          .map(function (r) {
            var body =
              (r.blocks || [])
                .map(function (b) {
                  if (b.type === "picture") {
                    var q = shown.filter(function (p) {
                      return p.id === b.pic;
                    })[0];
                    return q
                      ? SB.pictures.figure(q, d) + textOf("p", b.text, "is-picture")
                      : textOf("p", b.text, "is-picture");
                  }
                  return b.type === "heading"
                    ? textOf("h3", b.text)
                    : b.type === "code"
                      ? "<pre>" + esc(b.text) + "</pre>"
                      : textOf("p", b.text, "is-" + b.type);
                })
                .join("") +
              shown
                .filter(function (p) {
                  return p.n === r.n && !p.whole && p.status !== "done";
                })
                .map(function (p) {
                  return SB.pictures.figure(p, d);
                })
                .join("");
            var bad = shown.filter(function (p) {
              return p.n === r.n && p.whole && p.status !== "done";
            })[0];
            var note =
              r.problem ||
              (r.vision && !r.vision.done
                ? (bad && /^(failed|skipped)$/.test(bad.status) && SB.pictures.reason(bad, d)) ||
                  "This " +
                    (r.unit === "image" ? "image" : r.unit) +
                    " is a picture that has not been read yet."
                : body
                  ? ""
                  : "This " + r.unit + " has no text.");
            return (
              '<section class="sheet"><h2>' +
              esc(r.label) +
              (r.via === "vision" ? " <span>Read by Gemini</span>" : "") +
              "</h2>" +
              (note ? '<p class="sheet-note">' + esc(note) + "</p>" : "") +
              body +
              "</section>"
            );
          })
          .join("") +
        "</div>";
    } else if (tab === "pictures") {
      var pics = await SB.pictures.list(d.id);
      if (tab !== want || opened !== d.id) return;
      var stateOf = function (p) {
          return SB.pictures.stateOf(p, d);
        },
        left = SB.crawl.picturesSkipped(d.pictures);
      box.innerHTML =
        '<div class="pi-page"><div id="v-ask"></div>' +
        SB.pictures.tiles(SB.pictures.numbers(pics, stateOf, left.total)) +
        '<div id="v-pics" class="is-grid"></div>' +
        (left.total
          ? '<h2>Not kept</h2><ul class="r-skips">' +
            left.list
              .map(function (x) {
                return "<li><strong>" + esc(x[0]) + "</strong><p>" + esc(x[1]) + "</p></li>";
              })
              .join("") +
            "</ul>"
          : "") +
        "</div>";
      if (pics.length) SB.pictures.strip($("v-pics"), pics, stateOf, null);
      await SB.pictures.ask($("v-ask"), d, pics);
    } else if (tab === "chunks") {
      var chunks = (await db.getAllBy("chunks", "documentId", d.id)).sort(function (a, b) {
          return a.index - b.index;
        }),
        vec = new Set(
          (await db.getAllBy("embeddings", "documentId", d.id)).map(function (e) {
            return e.chunkId;
          })
        );
      if (tab !== want || opened !== d.id) return;
      if (!chunks.length) {
        ui.state(box, nothing);
        return;
      }
      box.innerHTML =
        '<div class="chunk-find"><label class="field-label" for="chunk-q">Search inside this document (keyword search)</label><input class="input" type="search" id="chunk-q" placeholder="Type a word from your notes"><p class="hint" id="chunk-count" role="status"></p></div><div class="chunks" id="chunks"></div><button type="button" class="btn btn-quiet" id="chunk-more" hidden>Show more</button>';
      var limit = 40,
        turn = 0;
      var fill = async function () {
        var q = $("chunk-q").value.trim(),
          mine = ++turn,
          hits = q ? await SB.rag.searchKeywords(d.id, q, 50) : null;
        if (mine !== turn || !$("chunks")) return;
        var found = hits
          ? hits.map(function (h) {
              return { c: chunks[h.index], score: h.score };
            })
          : chunks.map(function (c) {
              return { c: c };
            });
        $("chunk-count").textContent = hits
          ? found.length
            ? count(found.length, "chunk") + " found, best match first."
            : "No chunk contains these words."
          : count(chunks.length, "chunk") + ". Grey text repeats the end of the chunk before it.";
        $("chunks").innerHTML = found
          .slice(0, limit)
          .map(function (f) {
            var c = f.c,
              r = rtl(c.text);
            if (r) ui.loadUrduFont();
            return (
              '<article class="chunk"><h2>Chunk ' +
              (c.index + 1) +
              '</h2><p class="chunk-meta">' +
              esc(SB.rag.place(c)) +
              (c.picture ? ". From a picture" : "") +
              (c.path ? ". " + esc(c.path) : "") +
              (c.picture
                ? '</p><p class="chunk-pic"><button type="button" class="btn btn-quiet" data-picture="' +
                  esc(c.picture) +
                  '">' +
                  SB.icon("image", 18) +
                  "Open the picture</button>"
                : "") +
              '</p><p class="chunk-meta">About ' +
              num(c.tokens) +
              " tokens" +
              (vec.has(c.id) ? ", embedding saved" : ", no embedding") +
              (f.score ? ", score " + f.score.toFixed(2) : "") +
              '</p><div class="chunk-text' +
              (r ? " is-urdu" : "") +
              '" dir="auto">' +
              (c.overlap ? "<span>" + esc(c.text.slice(0, c.overlap)) + "</span>" : "") +
              esc(c.text.slice(c.overlap)) +
              "</div></article>"
            );
          })
          .join("");
        $("chunk-more").hidden = found.length <= limit;
      };
      $("chunk-q").addEventListener("input", function () {
        limit = 40;
        fill();
      });
      $("chunk-more").addEventListener("click", function () {
        limit += 40;
        fill();
      });
      await fill();
    } else {
      var events = await ev.list(d.id, d.runId);
      if (tab !== want || opened !== d.id) return;
      if (!events.length) {
        ui.state(box, {
          kind: "empty",
          title: "No steps were saved",
          text: "Events are saved for documents uploaded from Step 4 on."
        });
        return;
      }
      var names = {
        bytes: "bytes",
        total: "in total",
        done: "done",
        pages: "pages",
        chunks: "chunks",
        embeddings: "embeddings",
        characters: "characters",
        pictures: "pictures",
        charactersBefore: "characters before",
        charactersAfter: "characters after",
        removedLines: "header and footer lines removed",
        joinedLines: "broken lines joined",
        words: "words",
        smallest: "tokens in the smallest",
        largest: "tokens in the largest",
        average: "tokens on average",
        terms: "different words",
        size: "numbers per embedding",
        read: "read",
        unread: "not read",
        lost: "cannot be shown",
        small: "too small",
        plain: "plain backgrounds",
        repeated: "repeats",
        linked: "only linked",
        design: "repeated designs",
        failed: "failed"
      };
      box.innerHTML =
        '<ol class="stage-list">' +
        ev.STAGES.slice(1)
          .concat(ev.STAGES[0])
          .map(function (s) {
            var own = events.filter(function (e) {
                return e.stage === s.id;
              }),
              last = own
                .filter(function (e) {
                  return e.type !== "note";
                })
                .pop();
            if (!last) return "";
            var word = {
              start: "Running",
              progress: "Running",
              resume: "Running",
              end: "Done",
              skip: "Skipped",
              error: "Failed"
            }[last.type];
            return (
              "<li><div><h2>" +
              esc(s.label) +
              "</h2><p>" +
              word +
              (last.ms !== null && last.type === "end" ? " in " + time(last.ms) : "") +
              ". " +
              count(own.length, "event") +
              " saved.</p></div><p>" +
              esc(
                Object.keys(last.counts)
                  .filter(function (k) {
                    return names[k] && last.counts[k] !== null;
                  })
                  .map(function (k) {
                    return num(last.counts[k]) + " " + names[k];
                  })
                  .join(", ")
              ) +
              (last.message ? (Object.keys(last.counts).length ? ". " : "") + esc(last.message) : "") +
              "</p></li>"
            );
          })
          .join("") +
        "</ol>";
    }
  }
  function pick(t, focus) {
    tab = t;
    view.querySelectorAll("[role=tab]").forEach(function (b) {
      var on = b.getAttribute("data-tab") === t;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $("panel").setAttribute("aria-labelledby", "tab-" + t);
    $("panel").replaceChildren();
    db.get("documents", opened)
      .then(panel)
      .catch(function (e) {
        ui.state($("panel"), { kind: "error", title: "This could not be loaded", text: e.message });
      });
  }
  view.addEventListener("click", function (e) {
    var t = e.target.closest("[data-tab]");
    if (t) pick(t.getAttribute("data-tab"));
  });
  view.addEventListener("keydown", function (e) {
    var t = e.target.closest("[data-tab]"),
      order = Array.from(view.querySelectorAll("[data-tab]")).map(function (b) {
        return b.getAttribute("data-tab");
      }),
      i = t ? order.indexOf(t.getAttribute("data-tab")) : -1;
    if (i < 0 || !/^Arrow(Left|Right)$/.test(e.key)) return;
    e.preventDefault();
    pick(order[(i + (e.key === "ArrowRight" ? 1 : order.length - 1)) % order.length], true);
  });
  document.addEventListener("sb:active-document", show);
  window.addEventListener("hashchange", function () {
    show();
    redraw();
    window.scrollTo(0, 0);
  });

  ui.state($("list-state"), { kind: "loading", title: "Loading your documents" });
  redraw();
  show();
})(window.StudyBuddy);
