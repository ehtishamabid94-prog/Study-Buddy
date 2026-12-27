/* Study Buddy UI helpers: escaping, element building, state panels, motion. */
(function (SB) {
  "use strict";
  var ui = (SB.ui = {});

  /* Use this for ANY text that came from a document, a file name or an AI. */
  ui.escape = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  /* Small preferences only (never keys or documents). Works if storage is blocked. */
  ui.pref = function (key, value) {
    try {
      if (value === undefined) return localStorage.getItem("sb:" + key);
      localStorage.setItem("sb:" + key, value);
    } catch (e) {
      /* storage blocked: the choice lasts for this page only */
    }
    return null;
  };

  /* One look for empty, loading, error and success on every page.
     opts: { kind, icon, title, text, actions: [{ label, href | onClick }] } */
  /* Text from an address after #. A damaged link gives an empty text, not a page error. */
  ui.fromHash = function (t) {
    try {
      return decodeURIComponent(t);
    } catch (e) {
      return "";
    }
  };
  ui.state = function (target, opts) {
    target.replaceChildren();
    /* If this message is all the page shows, its title is the page's main heading. */
    var main = document.getElementById("main"),
      tag =
        main &&
        main.contains(target) &&
        !Array.from(main.querySelectorAll("h1")).some(function (h) {
          return h.offsetParent;
        })
          ? "h1"
          : "h2";
    var icons = { empty: "library-big", loading: null, error: "circle-alert", success: "check" };
    var icon = opts.icon || icons[opts.kind];
    target.innerHTML =
      '<div class="state state-' +
      ui.escape(opts.kind) +
      '" role="' +
      (opts.kind === "error" ? "alert" : "status") +
      '">' +
      '<div class="state-mark">' +
      (icon ? SB.icon(icon, 28) : '<span class="spinner"></span>') +
      "</div>" +
      "<" +
      tag +
      ">" +
      ui.escape(opts.title) +
      "</" +
      tag +
      ">" +
      (opts.text ? "<p>" + ui.escape(opts.text) + "</p>" : "") +
      '<div class="state-actions"></div></div>';
    var box = target.querySelector(".state-actions");
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement(a.href ? "a" : "button");
      b.className = "btn";
      b.textContent = a.label;
      if (a.href) b.href = a.href;
      else {
        b.type = "button";
        b.addEventListener("click", a.onClick);
      }
      box.appendChild(b);
    });
  };

  /* Small message in the corner. kind: info, success, warn, error */
  function stack() {
    var s = document.getElementById("toasts");
    if (!s) {
      s = document.createElement("div");
      s.id = "toasts";
      s.className = "toasts";
      s.setAttribute("role", "region");
      s.setAttribute("aria-label", "Notices");
      s.innerHTML =
        '<div id="ai-jobs"></div><div id="toast-list" role="status" style="display:grid;gap:10px"></div>';
      document.body.appendChild(s);
    }
    return s;
  }
  ui.stack = stack;
  ui.toast = function (text, kind, seconds) {
    stack();
    var list = document.getElementById("toast-list"),
      t = document.createElement("div");
    t.className = "toast toast-" + (kind || "info");
    t.innerHTML =
      SB.icon({ success: "check", warn: "triangle-alert", error: "circle-alert" }[kind] || "info", 20) +
      "<span></span>" +
      '<button type="button" aria-label="Dismiss notice">' +
      SB.icon("x", 18) +
      "</button>";
    t.querySelector("span").textContent = text;
    t.querySelector("button").addEventListener("click", function () {
      t.remove();
    });
    while (list.children.length > 2) list.firstChild.remove();
    list.appendChild(t);
    /* Stays while the pointer or focus is on it. */
    (function later() {
      setTimeout(
        function () {
          if (t.matches(":hover, :focus-within")) later();
          else t.remove();
        },
        (seconds || 9) * 1000
      );
    })();
  };

  /* Inline message box. detail is shown exactly as given, for example a provider's own error. */
  ui.callout = function (target, kind, title, text, detail) {
    var icons = { success: "check", warn: "triangle-alert", error: "circle-alert", info: "info" };
    target.innerHTML =
      '<div class="callout callout-' +
      kind +
      '">' +
      SB.icon(icons[kind] || "info", 22) +
      "<div><strong>" +
      ui.escape(title) +
      "</strong>" +
      (text ? "<p>" + ui.escape(text) + "</p>" : "") +
      (detail ? "<p><code>" + ui.escape(detail) + "</code></p>" : "") +
      "</div></div>";
  };

  /* Asks first. buttons: [{ label, value, danger, main }]. Resolves to a value, or null for Cancel.
     With input: { label, value, password }, the main button resolves to the typed text. */
  ui.ask = function (opts) {
    return new Promise(function (resolve) {
      var d = document.createElement("dialog"),
        value = null;
      d.className = "dialog";
      d.setAttribute("aria-labelledby", "dialog-title");
      d.innerHTML =
        '<h2 id="dialog-title">' +
        ui.escape(opts.title) +
        "</h2>" +
        opts.text
          .map(function (p) {
            return "<p>" + ui.escape(p) + "</p>";
          })
          .join("") +
        (opts.input
          ? '<form method="dialog"><label class="field-label" for="dialog-input">' +
            ui.escape(opts.input.label) +
            '</label><input class="input" id="dialog-input" autocomplete="off" maxlength="200" required></form>'
          : "") +
        '<div class="btn-row"></div>';
      var field = d.querySelector("input");
      if (field) {
        field.type = opts.input.password ? "password" : "text";
        field.value = opts.input.value || "";
        field.form.addEventListener("submit", function (e) {
          e.preventDefault();
          d.querySelector("[data-main]").click();
        });
      }
      var row = d.querySelector(".btn-row");
      [{ label: "Cancel", value: null }].concat(opts.buttons).forEach(function (b) {
        var el = document.createElement("button");
        el.type = "button";
        el.textContent = b.label;
        el.className = "btn " + (b.danger ? "btn-danger" : b.main ? "" : "btn-quiet");
        if (b.main) el.setAttribute("data-main", "");
        el.addEventListener("click", function () {
          if (field && b.main) {
            if (!field.value.trim()) {
              field.focus();
              return;
            }
            value = opts.input.password ? field.value : field.value.trim();
          } else value = b.value;
          d.close();
        });
        row.appendChild(el);
      });
      d.addEventListener("close", function () {
        d.remove();
        resolve(value);
      });
      document.body.appendChild(d);
      d.showModal();
      if (field) {
        field.focus();
        field.select();
      }
    });
  };

  /* Shows AI text as plain text, in the right direction and font for its language. */
  ui.setAiText = function (el, text, languageId) {
    var l =
      SB.config.languages.filter(function (x) {
        return x.id === languageId;
      })[0] || SB.config.languages[0];
    if (l.id === "ur") ui.loadUrduFont();
    el.classList.add("ai-text");
    el.lang = l.code;
    el.dir = l.dir;
    el.textContent = text;
  };
  /* The Urdu font is large, so it is only loaded when Urdu is on the page. */
  ui.loadUrduFont = function () {
    if (document.getElementById("urdu-font")) return;
    var l = document.createElement("link");
    l.id = "urdu-font";
    l.rel = "stylesheet";
    l.href = "https://cdn.jsdelivr.net/npm/@fontsource-variable/noto-nastaliq-urdu@6.0.0/index.css";
    document.head.appendChild(l);
  };

  /* Motion: follows the system setting live. */
  var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  ui.reducedMotion = function () {
    return mq.matches;
  };
  ui.onMotionChange = function (fn) {
    mq.addEventListener("change", fn);
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
