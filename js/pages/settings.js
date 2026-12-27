/* Settings page: API keys, models, theme, language, a real AI test and data. */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    ai = SB.ai,
    db = SB.db,
    cfg = SB.config,
    esc = ui.escape;
  function $(id) {
    return document.getElementById(id);
  }
  var canMask = window.CSS && CSS.supports("-webkit-text-security", "disc");

  /* ================= Page ================= */
  function keyCard(p, text) {
    var c = cfg.ai[p];
    return (
      '<div class="key-card" id="card-' +
      p +
      '"><div class="key-top"><h3>' +
      c.label +
      '</h3><span class="key-status" id="' +
      p +
      '-status">Loading…</span></div>' +
      "<p>" +
      text +
      ' <a class="text-link" href="' +
      c.keyUrl +
      '" target="_blank" rel="noopener noreferrer">Get a ' +
      c.label +
      " key</a></p>" +
      '<label class="field-label" for="' +
      p +
      '-key">' +
      c.label +
      " API key</label>" +
      '<div class="key-input"><input class="input' +
      (canMask ? " is-masked" : "") +
      '" id="' +
      p +
      '-key" type="' +
      (canMask ? "text" : "password") +
      '" autocomplete="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true" placeholder="Paste your key">' +
      '<button type="button" class="btn btn-quiet" id="' +
      p +
      '-show" aria-pressed="false"></button></div>' +
      '<div class="btn-row"><button type="button" class="btn" id="' +
      p +
      '-save">Save</button>' +
      '<button type="button" class="btn btn-quiet" id="' +
      p +
      '-test">' +
      SB.icon("plug-zap", 18) +
      "Test connection</button>" +
      '<button type="button" class="btn btn-quiet" id="' +
      p +
      '-remove" aria-label="Remove ' +
      c.label +
      ' key">Remove</button></div>' +
      '<div class="key-result" id="' +
      p +
      '-result" role="status"></div></div>'
    );
  }
  function row(id, title, text, body) {
    return (
      '<section class="set-row" aria-labelledby="' +
      id +
      '"><div><h2 id="' +
      id +
      '">' +
      title +
      "</h2><p>" +
      text +
      '</p></div><div class="set-stack">' +
      body +
      "</div></section>"
    );
  }
  function modelField(id, label) {
    return (
      '<div><label class="field-label" for="' +
      id +
      '">' +
      label +
      '</label><select class="input" id="' +
      id +
      '" disabled></select><p class="hint" id="' +
      id +
      '-hint"></p></div>'
    );
  }
  var tick = '<span class="tick" aria-hidden="true">' + SB.icon("check", 16) + "</span>";

  $("main").innerHTML =
    '<header class="set-head"><h1>Settings</h1><p>Add your own keys, choose how Study Buddy looks and writes, and manage your data.</p></header>' +
    row(
      "h-keys",
      "API keys",
      "Study Buddy uses your own free keys. Groq writes text first. Gemini takes over if Groq fails, and it creates the embeddings used for search.",
      '<div class="callout callout-warn">' +
        SB.icon("triangle-alert", 22) +
        "<div><strong>Do not save keys on a shared computer</strong><p>Keys are saved only in this browser, without encryption, and are sent only to Groq or Google. Anyone who uses this browser could read them. When Study Buddy is opened from a folder, Chrome also lets other web pages opened from this computer read its storage, so do not open HTML files you do not trust.</p></div></div>" +
        '<div class="set-two">' +
        keyCard("groq", "Fast text for summaries, cards and chat.") +
        keyCard("gemini", "Backup for text, and all embeddings.") +
        "</div>" +
        '<p class="hint">Google says it may use text sent on its free plan to improve its products. Avoid uploading private documents.</p>'
    ) +
    row(
      "h-models",
      "Models",
      "These lists come from each provider and load when you test a key.",
      '<div class="set-two">' +
        modelField("groqModel", "Groq text model") +
        modelField("geminiModel", "Gemini text model") +
        modelField("embeddingModel", "Gemini embedding model") +
        "</div>" +
        '<p class="hint">Free plan labels were checked on ' +
        cfg.ai.checked +
        " and can change.</p>"
    ) +
    row(
      "h-theme",
      "Theme",
      "Changes every page straight away.",
      '<fieldset class="theme-grid"><legend class="sr">Theme</legend>' +
        SB.themes
          .map(function (t) {
            return (
              '<label class="choice"><input type="radio" name="theme" value="' +
              t.id +
              '"><span class="choice-body"><span class="swatch" data-theme="' +
              t.id +
              '" aria-hidden="true"><i></i><i></i><i></i><i></i></span><strong>' +
              t.label +
              "</strong><small>" +
              t.note +
              "</small></span>" +
              tick +
              "</label>"
            );
          })
          .join("") +
        "</fieldset>"
    ) +
    row(
      "h-panel",
      "Crawling panel",
      "The split view that shows how your documents are being read.",
      '<label class="switch"><input type="checkbox" id="auto-panel" role="switch"><span class="switch-track" aria-hidden="true"></span><span><strong>Open by itself</strong><small>Opens when a document is processed or the AI writes something. You can always open it with the Crawling button.</small></span></label>'
    ) +
    row(
      "h-lang",
      "AI language",
      "The language for everything the AI writes. Menus stay in English.",
      '<fieldset class="lang-grid"><legend class="sr">AI language</legend>' +
        cfg.languages
          .map(function (l) {
            return (
              '<label class="choice"><input type="radio" name="language" value="' +
              l.id +
              '"><span class="choice-body"><strong>' +
              l.label +
              '</strong><span class="ai-text" data-sample="' +
              l.id +
              '"></span></span>' +
              tick +
              "</label>"
            );
          })
          .join("") +
        '</fieldset><p class="hint">The sentences are samples written by hand, not AI output.</p>'
    ) +
    row(
      "h-try",
      "Try it",
      "Sends one real request with your saved keys, models and language.",
      '<div><label class="field-label" for="try-prompt">Your question</label><textarea class="input" id="try-prompt" maxlength="2000">Explain photosynthesis in three short sentences.</textarea></div>' +
        '<div class="btn-row"><button type="button" class="btn" id="try-send">' +
        SB.icon("send", 18) +
        'Send</button></div><div id="try-out"></div><p class="hint try-meta" id="try-meta" role="status"></p>'
    ) +
    row(
      "h-data",
      "Your data",
      "Everything is stored in this browser. Clearing Chrome's site data also deletes it, so export a copy now and then.",
      '<dl class="data-list" id="data-list"></dl><div id="data-result" role="status"></div>' +
        '<div class="btn-row"><button type="button" class="btn btn-quiet" id="data-export">' +
        SB.icon("download", 18) +
        'Export my data</button><button type="button" class="btn btn-quiet" id="data-import">' +
        SB.icon("upload", 18) +
        'Import a backup</button><button type="button" class="btn btn-danger" id="data-delete">' +
        SB.icon("trash-2", 18) +
        "Delete all data</button></div>" +
        '<input type="file" id="data-file" accept=".json,application/json" hidden><p class="hint">Exports never include your API keys. They do include your documents and answers, so share them only with people you trust.</p>'
    );

  function report(target, title, err) {
    ui.callout($(target), "error", title, err.message, err.detail);
  }
  function guard(target, title, fn) {
    return function () {
      return Promise.resolve()
        .then(fn)
        .catch(function (e) {
          console.error(e);
          report(target, title, e);
        });
    };
  }

  /* ================= Keys ================= */
  function setStatus(p, text, cls) {
    var s = $(p + "-status");
    s.textContent = text;
    s.className = "key-status " + (cls || "");
  }

  ["groq", "gemini"].forEach(function (p) {
    var name = cfg.ai[p].label,
      input = $(p + "-key"),
      show = $(p + "-show"),
      test = $(p + "-test"),
      result = p + "-result",
      saved = "",
      typedEarly = false,
      ready = false;

    function setShown(yes) {
      if (canMask) input.classList.toggle("is-masked", !yes);
      else input.type = yes ? "text" : "password";
      show.setAttribute("aria-pressed", String(yes));
      show.innerHTML =
        SB.icon(yes ? "eye-off" : "eye", 18) +
        (yes ? "Hide" : "Show") +
        '<span class="sr"> ' +
        name +
        " key</span>";
    }
    function sync() {
      var typed = input.value.trim();
      $(p + "-save").disabled = !typed || typed === saved;
      test.disabled = !typed;
      $(p + "-remove").disabled = !saved;
      if (typed !== saved) setStatus(p, typed ? "Not saved" : "Saved key kept until you remove it");
      else setStatus(p, saved ? "Saved in this browser" : "No key yet", saved ? "is-ok" : "");
      if (!typed && !saved) setStatus(p, "No key yet");
    }
    /* Text typed or pasted before the saved key was read must not be lost. */
    async function load() {
      saved = await ai.getKey(p);
      if (ready || !typedEarly) input.value = saved;
      ready = true;
      setShown(false);
      sync();
    }

    show.addEventListener("click", function () {
      setShown(show.getAttribute("aria-pressed") !== "true");
    });
    input.addEventListener("input", function () {
      if (!ready) typedEarly = true;
      sync();
      $(result).replaceChildren();
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !$(p + "-save").disabled) $(p + "-save").click();
    });

    $(p + "-save").addEventListener(
      "click",
      guard(result, "The key was not saved", async function () {
        await ai.saveKey(p, input.value);
        await load();
        $(p + "-test").focus();
        ui.callout($(result), "success", name + " key saved", "Test the connection to load your models.");
      })
    );

    $(p + "-remove").addEventListener(
      "click",
      guard(result, "The key was not removed", async function () {
        if (
          !(await ui.ask({
            title: "Remove your " + name + " key?",
            text: [
              "It is deleted from this browser. You can paste it again later, or create a new one on the " +
                name +
                " website."
            ],
            buttons: [{ label: "Remove key", value: "yes", danger: true }]
          }))
        )
          return;
        await ai.removeKey(p);
        await load();
        await drawModels();
        input.focus();
        ui.callout(
          $(result),
          "success",
          name + " key removed",
          "To make it stop working everywhere, delete it on the " + name + " website too."
        );
      })
    );

    test.addEventListener(
      "click",
      guard(result, "The connection failed", async function () {
        test.disabled = true;
        $(result).innerHTML =
          '<div class="callout"><div class="spinner"></div><div><strong>Testing</strong><p>Sending real requests to ' +
          name +
          ".</p></div></div>";
        try {
          var typed = input.value.trim(),
            r = await ai.test(p, typed);
          /* The list belongs to this key, so keep it only when the key is the saved one. */
          if (typed === saved) {
            await db.setMeta("cache:models:" + p, r.models);
            var s = await ai.getSettings(),
              change = {},
              dropped = [];
            var check = function (field, list) {
              if (
                s[field] &&
                !list.some(function (m) {
                  return m.id === s[field];
                })
              ) {
                change[field] = "";
                dropped.push(s[field]);
              }
            };
            check(p + "Model", r.models.text);
            if (p === "gemini") check("embeddingModel", r.models.embedding);
            if (dropped.length) {
              await ai.saveSettings(change);
              ui.toast(
                dropped.join(" and ") +
                  " is no longer offered by " +
                  name +
                  ". The recommended model is used instead.",
                "warn"
              );
            }
            await drawModels();
          }
          var bad = r.textError || r.embedError,
            html = "";
          var line = function (good, title, text) {
            html +=
              '<div class="callout callout-' +
              (good ? "success" : "error") +
              '">' +
              SB.icon(good ? "check" : "circle-alert", 22) +
              "<div><strong>" +
              esc(title) +
              "</strong><p>" +
              esc(text) +
              "</p></div></div>";
          };
          line(
            true,
            "Key accepted",
            name +
              " listed " +
              r.models.text.length +
              " text models" +
              (p === "gemini" ? " and " + r.models.embedding.length + " embedding models" : "") +
              "." +
              (typed === saved ? "" : " Save the key to use them.")
          );
          if (r.textError)
            line(
              false,
              "Text failed with " + (r.textModel || "no model"),
              r.textError.message + " " + r.textError.detail
            );
          else
            line(
              true,
              "Text works",
              r.textModel + " replied in " + (r.ms / 1000).toFixed(1) + " s: “" + r.reply + "”"
            );
          if (p === "gemini") {
            if (r.embedError)
              line(
                false,
                "Embedding failed with " + (r.embeddingModel || "no model"),
                r.embedError.message + " " + r.embedError.detail
              );
            else line(true, "Embeddings work", r.embeddingModel + " returned " + r.size + " numbers.");
          }
          $(result).innerHTML = '<div class="set-stack" style="gap:8px">' + html + "</div>";
          if (typed === saved)
            setStatus(p, bad ? "Key works, model failed" : "Connected", bad ? "is-bad" : "is-ok");
        } catch (e) {
          if (e.code === "cancelled") ui.callout($(result), "info", "Test cancelled", "");
          else {
            report(result, "The connection failed", e);
            if (input.value.trim() === saved)
              setStatus(p, e.code === "key" ? "Key not accepted" : "Not connected", "is-bad");
          }
        } finally {
          test.disabled = !input.value.trim();
        }
      })
    );

    setShown(false);
    load().catch(function (e) {
      setStatus(p, "Unavailable", "is-bad");
      report(result, "Saved keys could not be read", e);
    });
  });

  /* ================= Models ================= */
  var FIELDS = [
    ["groqModel", "groq", false],
    ["geminiModel", "gemini", false],
    ["embeddingModel", "gemini", true]
  ];
  async function drawModels() {
    var s = await ai.getSettings();
    for (var f of FIELDS) {
      var sel = $(f[0]),
        hint = $(f[0] + "-hint"),
        models = await ai.cachedModels(f[1]),
        list = models ? (f[2] ? models.embedding : models.text) : [];
      sel.disabled = !list.length;
      if (!list.length) {
        sel.replaceChildren(
          new Option(models ? "No suitable model" : "Test your " + cfg.ai[f[1]].label + " key first", "")
        );
        hint.textContent = "";
        continue;
      }
      var def = ai.defaultModel(f[1], models, f[2]),
        names = { free: "free plan", paid: "not on the free plan", unknown: "check the plan" };
      sel.replaceChildren.apply(
        sel,
        [new Option("Recommended: " + def, "")].concat(
          list.map(function (m) {
            return new Option(m.label + ", " + names[m.tier], m.id);
          })
        )
      );
      sel.value = list.some(function (m) {
        return m.id === s[f[0]];
      })
        ? s[f[0]]
        : "";
      hint.textContent =
        list.length +
        (list.length === 1 ? " model" : " models") +
        " loaded on " +
        new Date(models.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) +
        (f[2] ? ". If you change this later, documents must be processed again." : ".");
    }
  }
  FIELDS.forEach(function (f) {
    $(f[0]).addEventListener("change", function () {
      var change = {};
      change[f[0]] = $(f[0]).value;
      ai.saveSettings(change)
        .then(function () {
          ui.toast("Model saved.", "success", 4);
        })
        .catch(function (e) {
          ui.toast("The model could not be saved. " + e.message, "error");
        });
    });
  });

  /* ================= Theme and language ================= */
  document.querySelectorAll('input[name="theme"]').forEach(function (i) {
    i.checked = i.value === SB.theme.get();
    i.addEventListener("change", function () {
      if (!SB.theme.set(i.value))
        ui.toast("This browser blocks saving, so the theme lasts for this page only.", "warn");
    });
  });
  document.querySelectorAll("[data-sample]").forEach(function (el) {
    var id = el.getAttribute("data-sample");
    ui.setAiText(
      el,
      cfg.languages.filter(function (l) {
        return l.id === id;
      })[0].sample,
      id
    );
  });
  function drawLanguage() {
    return ai.getSettings().then(function (s) {
      document.querySelectorAll('input[name="language"]').forEach(function (i) {
        i.checked = i.value === s.language;
      });
      $("auto-panel").checked = s.autoPanel !== false;
    });
  }
  document.querySelectorAll('input[name="language"]').forEach(function (i) {
    i.addEventListener("change", function () {
      ai.saveSettings({ language: i.value })
        .then(function () {
          ui.toast("AI language saved.", "success", 4);
        })
        .catch(function (e) {
          ui.toast("The language could not be saved. " + e.message, "error");
          drawLanguage();
        });
    });
  });

  $("auto-panel").addEventListener("change", function () {
    var on = $("auto-panel").checked;
    ai.saveSettings({ autoPanel: on })
      .then(function () {
        ui.toast(
          on ? "The panel will open by itself." : "The panel will stay closed until you open it.",
          "success",
          4
        );
      })
      .catch(function (e) {
        ui.toast("This could not be saved. " + e.message, "error");
        drawLanguage();
      });
  });

  /* ================= Try it ================= */
  $("try-send").addEventListener("click", send);
  async function send() {
    var btn = $("try-send"),
      out = $("try-out"),
      meta = $("try-meta"),
      prompt = $("try-prompt").value.trim();
    if (!prompt) {
      ui.callout(out, "error", "Write a question first", "");
      $("try-prompt").focus();
      return;
    }
    btn.disabled = true;
    meta.textContent = "";
    out.innerHTML = '<div class="try-out">Waiting for the first words…</div>';
    var box = out.firstChild,
      language = (
        await ai.getSettings().catch(function () {
          return { language: "en" };
        })
      ).language,
      got = "",
      run = SB.events.run({ documentId: null, feature: "try-it", title: "Answering your test question" });
    var code = run.code.enter(
      "settings.send",
      SB.code.count(prompt.length, "character") + " in your question"
    );
    try {
      var r = await ai.streamText({
        run: run,
        label: "Answering your question",
        prompt: prompt,
        maxTokens: 700,
        language: language,
        onText: function (t) {
          got = t;
          ui.setAiText(box, t, language);
        }
      });
      ui.setAiText(box, r.text, language);
      code.end("answer shown", r.model, SB.code.count(r.text.length, "character"));
      run.end({ message: "Answered by " + cfg.ai[r.provider].label });
      meta.textContent =
        "Answered by " +
        cfg.ai[r.provider].label +
        " with " +
        r.model +
        "." +
        (r.truncated ? " The answer reached its length limit and was cut off." : "");
    } catch (e) {
      run.fail(e);
      if (e.code === "cancelled" && got) meta.textContent = "Cancelled. The answer above is not complete.";
      else ui.state(out, ai.errorState(e, send));
    } finally {
      btn.disabled = false;
    }
  }

  /* ================= Data ================= */
  async function drawData() {
    var names = [
      ["documents", "Documents"],
      ["chunks", "Chunks"],
      ["embeddings", "Embeddings"],
      ["results", "Study results"],
      ["cards", "Flashcards"],
      ["attempts", "Test results"]
    ];
    var n = await Promise.all(
      names.map(function (x) {
        return db.count(x[0]);
      })
    );
    $("data-list").innerHTML = names
      .map(function (x, i) {
        return "<div><dt>" + x[1] + "</dt><dd>" + n[i] + "</dd></div>";
      })
      .join("");
    return n;
  }
  async function exportData() {
    var url = URL.createObjectURL(await db.exportAll({ theme: SB.theme.get() })),
      a = document.createElement("a"),
      d = new Date();
    a.href = url;
    a.download =
      "study-buddy-backup-" +
      d.getFullYear() +
      "-" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0") +
      ".json";
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 60000);
    ui.callout(
      $("data-result"),
      "success",
      "Backup created",
      "Look for " + a.download + " in your downloads. It does not contain your API keys."
    );
  }
  $("data-export").addEventListener("click", guard("data-result", "The export failed", exportData));
  $("data-import").addEventListener("click", function () {
    $("data-file").value = "";
    $("data-file").click();
  });
  $("data-file").addEventListener(
    "change",
    guard("data-result", "Nothing was imported", async function () {
      var file = $("data-file").files[0];
      if (!file) return;
      ui.callout($("data-result"), "info", "Checking the backup", "");
      var b = await db.readBackup(file),
        s = b.stores,
        when = new Date(b.exportedAt);
      var pick = await ui.ask({
        title: "Import this backup?",
        text: [
          "It was made " +
            (isNaN(when)
              ? "on an unknown date"
              : "on " + when.toLocaleDateString("en-GB", { dateStyle: "long" })) +
            " and holds " +
            s.documents.length +
            " documents, " +
            s.chunks.length +
            " chunks, " +
            s.embeddings.length +
            " embeddings, " +
            s.results.length +
            " study results, " +
            s.cards.length +
            " flashcards and " +
            (s.attempts || []).length +
            " test results, plus your preferences.",
          "Add keeps what you have now and updates matching items. Replace deletes what you have now first. Your API keys stay as they are."
        ],
        buttons: [
          { label: "Replace", value: "replace", danger: true },
          { label: "Add", value: "add", main: true }
        ]
      });
      if (!pick) {
        $("data-result").replaceChildren();
        return;
      }
      await db.importAll(b, pick === "replace");
      if (typeof b.prefs.theme === "string") {
        SB.theme.set(b.prefs.theme);
        document.querySelectorAll('input[name="theme"]').forEach(function (i) {
          i.checked = i.value === SB.theme.get();
        });
      }
      await Promise.all([drawData(), drawLanguage(), drawModels(), SB.documents.refresh()]);
      ui.callout(
        $("data-result"),
        "success",
        "Backup imported",
        "Your documents, results and preferences are ready."
      );
    })
  );
  $("data-delete").addEventListener(
    "click",
    guard("data-result", "Your data was not deleted", async function () {
      var n = await drawData();
      var pick = await ui.ask({
        title: "Delete all data?",
        text: [
          "This deletes " +
            n[0] +
            " documents, " +
            n[3] +
            " study results, " +
            n[4] +
            " flashcards with their review history, " +
            n[5] +
            " test results, your preferences and both API keys from this browser.",
          "It cannot be undone. Export a backup first if you might need anything."
        ],
        buttons: [
          { label: "Export first", value: "export" },
          { label: "Delete everything", value: "delete", danger: true }
        ]
      });
      if (pick === "export") return exportData();
      if (pick !== "delete") return;
      ai.cancelAll();
      await db.deleteAll();
      [localStorage, sessionStorage].forEach(function (st) {
        Object.keys(st).forEach(function (k) {
          if (k.indexOf("sb:") === 0) st.removeItem(k);
        });
      });
      /* Reload so nothing deleted is still shown; the message is picked up below. */
      sessionStorage.setItem("sb:deleted", "1");
      location.reload();
    })
  );

  try {
    if (sessionStorage.getItem("sb:deleted")) {
      sessionStorage.removeItem("sb:deleted");
      ui.callout($("data-result"), "success", "All data deleted", "Study Buddy is back to how it started.");
      $("h-data").scrollIntoView();
    }
  } catch (e) {
    /* storage blocked */
  }
  Promise.all([drawModels(), drawLanguage(), drawData()]).catch(function (e) {
    report("data-result", "Saved data could not be read", e);
  });

  SB.code.show(thisFile, {
    "settings.send": send
  });
})(window.StudyBuddy);
