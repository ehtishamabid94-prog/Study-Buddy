/* Study Buddy app layout: sidebar, top bar, document selector, mobile bar and menu.
   A page only needs <body data-page="id"><main id="main"></main></body>. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    cfg = SB.config;
  var current = document.body.getAttribute("data-page");
  var page = SB.getPage(current);
  if (!page) return;

  function link(p, cls) {
    var on = p.id === current;
    return (
      '<a class="' +
      cls +
      " c-" +
      p.color +
      '" href="' +
      SB.url(p.id) +
      '"' +
      (on ? ' aria-current="page"' : "") +
      ' data-label="' +
      p.label +
      '">' +
      SB.icon(p.icon, 20) +
      "<span>" +
      p.label +
      "</span></a>"
    );
  }
  function logo() {
    return (
      '<a class="logo" href="' +
      SB.url("home") +
      '" aria-label="Study Buddy home"><span class="logo-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="logo-name">Study Buddy</span></a>'
    );
  }

  document.title = page.label + " | " + cfg.appName;
  var main = document.getElementById("main");
  main.className = "app-main";
  main.tabIndex = -1;

  /* .page is the left side of the split screen; .shell is the layout grid inside it. */
  var pane = document.createElement("div"),
    shell = document.createElement("div");
  pane.className = "page";
  shell.className = "shell";
  main.before(pane);
  pane.appendChild(shell);
  shell.appendChild(main);

  main.insertAdjacentHTML(
    "beforebegin",
    '<a class="skip" href="#main">Skip to content</a>' +
      '<aside class="sidebar" id="sidebar">' +
      '<div class="sidebar-head">' +
      logo() +
      "</div>" +
      '<nav aria-label="Main" class="sidebar-nav">' +
      cfg.pages
        .map(function (p) {
          return link(p, "side-link");
        })
        .join("") +
      "</nav>" +
      '<button type="button" class="side-toggle" id="side-toggle" aria-controls="sidebar"></button>' +
      "</aside>" +
      '<header class="topbar">' +
      '<div class="topbar-logo">' +
      logo() +
      "</div>" +
      '<div class="topbar-title" aria-hidden="true">' +
      page.label +
      "</div>" +
      '<div class="doc-picker"><label for="doc-select">' +
      SB.icon("file-text", 18) +
      "<span>Active document</span></label>" +
      '<select id="doc-select" disabled><option>Loading…</option></select>' +
      '<span class="doc-note" id="doc-note" role="status"></span></div>' +
      '<button type="button" class="crawl-btn" data-crawl-toggle>' +
      SB.icon("scan-text", 20) +
      "<span>Crawling</span></button>" +
      "</header>"
  );

  main.insertAdjacentHTML(
    "afterend",
    '<nav class="mobilebar" aria-label="Quick links">' +
      cfg.mobileTabs
        .map(function (id) {
          return link(SB.getPage(id), "tab");
        })
        .join("") +
      '<button type="button" class="tab" id="menu-open" aria-haspopup="dialog">' +
      SB.icon("menu", 20) +
      "<span>Menu</span></button>" +
      "</nav>" +
      '<dialog class="menu" id="menu" aria-label="All pages">' +
      '<div class="menu-head">' +
      logo() +
      '<button type="button" class="icon-btn" id="menu-close" aria-label="Close menu">' +
      SB.icon("x", 22) +
      "</button></div>" +
      '<nav class="menu-grid" aria-label="All pages">' +
      cfg.pages
        .map(function (p) {
          return link(p, "menu-link");
        })
        .join("") +
      "</nav>" +
      "</dialog>"
  );

  /* ---- Sidebar collapse: remembered; narrow screens start collapsed ---- */
  var toggle = document.getElementById("side-toggle");
  function setCollapsed(yes) {
    document.body.classList.toggle("is-collapsed", yes);
    toggle.setAttribute("aria-expanded", String(!yes));
    toggle.setAttribute("aria-label", yes ? "Expand sidebar" : "Collapse sidebar");
    toggle.innerHTML = SB.icon(yes ? "panel-left-open" : "panel-left-close", 20) + "<span>Collapse</span>";
  }
  var saved = ui.pref("sidebar");
  setCollapsed(saved ? saved === "collapsed" : window.innerWidth < 1100);
  /* The panel needs the room, so the sidebar folds while it is open, and comes back after. */
  document.addEventListener("sb:panel", function (e) {
    setCollapsed(
      e.detail.open && pane.clientWidth < 1100
        ? true
        : ui.pref("sidebar")
          ? ui.pref("sidebar") === "collapsed"
          : window.innerWidth < 1100
    );
  });
  toggle.addEventListener("click", function () {
    var yes = !document.body.classList.contains("is-collapsed");
    setCollapsed(yes);
    hideTip();
    ui.pref("sidebar", yes ? "collapsed" : "open");
  });

  /* Names for the collapsed icons. Fixed position, so the scrolling nav cannot clip them. */
  var tip = document.createElement("div");
  tip.className = "side-tip";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true");
  document.body.appendChild(tip);
  function showTip(e) {
    var a = e.target.closest(".side-link");
    if (!a || !document.body.classList.contains("is-collapsed")) return;
    var r = a.getBoundingClientRect();
    tip.textContent = a.getAttribute("data-label");
    tip.style.top = r.top + r.height / 2 + "px";
    tip.style.left = r.right + 10 + "px";
    tip.hidden = false;
  }
  function hideTip() {
    tip.hidden = true;
  }
  var nav = document.querySelector(".sidebar-nav");
  nav.addEventListener("mouseover", showTip);
  nav.addEventListener("focusin", showTip);
  nav.addEventListener("mouseleave", hideTip);
  nav.addEventListener("focusout", hideTip);
  nav.addEventListener("scroll", hideTip);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") hideTip();
  });
  /* Bring the current page into view inside the nav on short screens. */
  var active = nav.querySelector("[aria-current]");
  if (active) nav.scrollTop = Math.max(0, active.offsetTop - nav.clientHeight / 2);

  /* ---- Mobile menu: <dialog> gives us focus trapping and Escape ---- */
  var menu = document.getElementById("menu");
  document.getElementById("menu-open").addEventListener("click", function () {
    menu.showModal();
  });
  document.getElementById("menu-close").addEventListener("click", function () {
    menu.close();
  });
  menu.addEventListener("click", function (e) {
    if (e.target === menu) menu.close();
  });
  window.matchMedia("(min-width: 768px)").addEventListener("change", function (e) {
    if (e.matches && menu.open) menu.close();
  });

  /* ---- Active document selector ---- */
  var select = document.getElementById("doc-select"),
    note = document.getElementById("doc-note");
  function only(text) {
    select.disabled = true;
    select.replaceChildren(new Option(text, ""));
  }

  SB.documents = {
    /* Call after adding, renaming or deleting documents. */
    refresh: function () {
      return Promise.all([SB.db.getAll("documents"), SB.db.getMeta("activeDocument")])
        .then(function (r) {
          var docs = r[0].sort(function (a, b) {
              return (b.createdAt || 0) - (a.createdAt || 0);
            }),
            id = r[1];
          note.textContent = "";
          if (!docs.length) {
            only("No documents yet");
            return;
          }
          /* Only documents that can be studied. Ones still being processed join when they are ready. */
          docs = docs.filter(function (d) {
            return !d.status || d.status === "ready";
          });
          if (!docs.length) {
            only("No document is ready yet");
            return;
          }
          /* new Option() sets plain text, so a file name can never become HTML. */
          select.replaceChildren(new Option("Choose a document", ""));
          docs.forEach(function (d) {
            select.add(new Option(d.name || "Untitled document", d.id));
          });
          select.value = docs.some(function (d) {
            return d.id === id;
          })
            ? id
            : "";
          select.disabled = false;
        })
        .catch(function (err) {
          console.error("Document list failed:", err);
          only("Documents unavailable");
          note.textContent =
            "Saved documents could not be read. Reload the page, and check that Chrome allows site data.";
        });
    },
    setActive: function (id) {
      return SB.db
        .setMeta("activeDocument", id)
        .then(SB.documents.refresh)
        .then(function () {
          SB.events.documentChanged(id);
          document.dispatchEvent(new CustomEvent("sb:active-document", { detail: { id: id } }));
        });
    },
    getActiveId: function () {
      return SB.db.getMeta("activeDocument");
    }
  };
  select.addEventListener("change", function () {
    var id = select.value || null;
    SB.db
      .setMeta("activeDocument", id)
      .then(function () {
        note.textContent = "";
        SB.events.documentChanged(id);
        document.dispatchEvent(new CustomEvent("sb:active-document", { detail: { id: id } }));
      })
      .catch(function () {
        note.textContent = "Your choice could not be saved.";
      });
  });
  /* Pick up documents that were added in another tab. */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) SB.documents.refresh();
  });
  SB.events.onDocument(function () {
    SB.documents.refresh();
  });
  SB.documents.refresh();
})((window.StudyBuddy = window.StudyBuddy || {}));
