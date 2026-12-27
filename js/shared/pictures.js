/* Study Buddy pictures: shows the pictures found inside documents. Used by the Crawling panel, the report,
   the Library and every citation that comes from a picture. No reading here; see processor.js.

   await P.list(documentId)                  the saved pictures, in order
   P.reason(picture, doc)                    why it was not read, in words
   P.strip(target, list, stateOf, current)   thumbnails with their status; a click calls P.open
   P.card(target, picture, state, note)      one large picture with its status, and the result beside it
   P.ask(target, doc, list)                  "Read all, choose, or skip" when a file has many pictures
   P.open(documentId, id, { text, mode })    the picture viewer. text is marked in what Gemini read */
(function (SB) {
  "use strict";
  var P = (SB.pictures = {}),
    db = SB.db,
    ui = SB.ui,
    esc = ui.escape,
    cache = new Map(),
    urls = new Map();
  /* state: [label, icon, colour] */
  var STATE = {
    found: ["Found", "image", "sky"],
    waiting: ["Waiting", "clock", "sky"],
    queued: ["Waiting", "clock", "sky"],
    sending: ["Sending to Gemini", "upload", "marigold"],
    reading: ["Reading", "loader-circle", "pink"],
    done: ["Done", "check", "mint"],
    failed: ["Failed", "circle-alert", "coral"],
    notread: ["Not read yet", "eye-off", "marigold"],
    skipped: ["Skipped", "minus", "muted"],
    lost: ["Cannot be shown", "triangle-alert", "coral"]
  };
  var TYPE = {
    photo: "Photo",
    diagram: "Diagram",
    chart: "Chart",
    table: "Table",
    formula: "Formula",
    screenshot: "Screenshot",
    text: "Text"
  };
  P.state = function (s) {
    return STATE[s] || STATE.found;
  };
  function num(v) {
    v = Number(v);
    return isFinite(v) ? v : 0;
  }
  function urdu(t) {
    var r = /[\u0600-\u06ff]/.test(String(t).slice(0, 400));
    if (r) ui.loadUrduFont();
    return r;
  }
  function said(tag, t, cls) {
    var r = urdu(t);
    return (
      "<" +
      tag +
      ' dir="auto"' +
      (cls || r ? ' class="' + [cls, r ? "is-urdu" : ""].filter(Boolean).join(" ") + '"' : "") +
      ">" +
      esc(t) +
      "</" +
      tag +
      ">"
    );
  }

  P.list = function (id) {
    if (!cache.has(id)) {
      var ask = db.getAllBy("pictures", "documentId", id).then(function (l) {
        return l.sort(function (a, b) {
          return a.no - b.no;
        });
      });
      cache.set(id, ask);
      ask.catch(function () {
        cache.delete(id);
      });
    }
    return cache.get(id);
  };
  function forget(id) {
    cache.delete(id);
  }
  SB.events.on(function (e) {
    if (e.stage === "pictures" || e.stage === "vision" || e.stage === "clean") forget(e.documentId);
  });
  SB.events.onDocument(function (id) {
    forget(id);
    db.get("documents", id)
      .then(function (d) {
        if (d) return;
        urls.forEach(function (u, k) {
          if (k.indexOf(id) === 0) {
            URL.revokeObjectURL(u);
            urls.delete(k);
          }
        });
      })
      .catch(function () {
        /* the next look tells */
      });
  });
  P.url = function (p, small) {
    var b = small ? p.thumb || p.blob : p.blob,
      k = p.id + (small ? ":s" : ":l") + (b ? b.size : "");
    if (!b || p.hidden) return "";
    if (!urls.has(k)) urls.set(k, URL.createObjectURL(b));
    return urls.get(k);
  };
  P.title = function (p) {
    return p.whole ? p.label : "Picture " + p.no;
  };
  /* The state of a saved picture. While a crawl runs, the panel uses the state from its events instead. */
  P.stateOf = function (p, d) {
    return p.status === "found"
      ? (d && d.done && d.done.pictures && !/^(queued|processing)$/.test(d.status)) || (d && d.stopped)
        ? "notread"
        : "found"
      : p.status;
  };
  P.reason = function (p, d) {
    if (p.status === "lost") return p.lost || "It cannot be shown.";
    if (p.status === "skipped") return "You chose to skip " + (p.whole ? "it." : "this picture.");
    if (p.status === "failed") return "Gemini could not read it. " + (p.reason ? p.reason.message : "");
    if (p.status === "done") return "";
    var s = d && d.stopped;
    if (s)
      return s.code === "no-key"
        ? "Not read yet, because there is no Gemini key."
        : s.code === "choose"
          ? "Not read yet. Choose which pictures Gemini should read."
          : s.code === "cancelled"
            ? "Not read yet, because reading was cancelled."
            : "Not read yet. " + s.message;
    return "Not read yet.";
  };
  function badge(state) {
    var s = STATE[state] || STATE.found;
    return (
      '<span class="pi-state c-' +
      s[2] +
      " is-" +
      esc(state) +
      '">' +
      SB.icon(s[1], 16) +
      "<span>" +
      s[0] +
      "</span></span>"
    );
  }

  /* The picture itself, with the places where Gemini saw text. only: marks only these places. */
  function image(p, only) {
    var u = P.url(p, false);
    if (!u)
      return (
        '<div class="pi-none">' +
        SB.icon(p.hidden ? "eye-off" : "triangle-alert", 28) +
        "<p>" +
        esc(p.hidden || p.lost || "This picture cannot be shown.") +
        "</p></div>"
      );
    var areas = p.status === "done" ? p.areas || [] : [];
    return (
      '<div class="pi-img' +
      (p.dark ? " is-dark" : "") +
      '"><img src="' +
      u +
      '" alt="' +
      esc(p.description || P.title(p) + " from " + p.label) +
      '"' +
      (p.width ? ' width="' + num(p.width) + '" height="' + num(p.height) + '"' : "") +
      ">" +
      areas
        .map(function (a) {
          return (
            '<i class="' +
            (only && !only(a.text) ? "is-off" : "") +
            '" title="' +
            esc(a.text) +
            '" style="left:' +
            num(a.x) +
            "%;top:" +
            num(a.y) +
            "%;width:" +
            num(a.w) +
            "%;height:" +
            num(a.h) +
            '%"></i>'
          );
        })
        .join("") +
      "</div>"
    );
  }
  function plain(t) {
    return String(t)
      .normalize("NFKC")
      .replace(/[\s\u00ad•|*#-]+/g, "")
      .toLowerCase();
  }
  /* What Gemini wrote about a picture. hit(line): whether this line is part of the cited text. */
  function result(p, h, hit) {
    var line = function (t) {
      return hit && hit(t) ? "<mark>" + esc(t) + "</mark>" : esc(t);
    };
    var part = function (title, body) {
        return "<" + h + ">" + title + "</" + h + ">" + body;
      },
      r = function (t) {
        return ' dir="auto"' + (urdu(t) ? ' class="is-urdu"' : "");
      };
    return (
      '<div class="pi-text">' +
      (p.type ? '<p class="pi-type">' + TYPE[p.type] + "</p>" : "") +
      (p.description ? "<p" + r(p.description) + ">" + line(p.description) + "</p>" : "") +
      (p.text
        ? part(
            "Text in the picture",
            '<div class="pi-copy' +
              (urdu(p.text) ? " is-urdu" : "") +
              '" dir="auto">' +
              p.text.split("\n").map(line).join("\n") +
              "</div>"
          )
        : "") +
      ((p.facts || []).length
        ? part(
            "Key facts",
            "<ul>" +
              p.facts
                .map(function (f) {
                  return "<li" + r(f) + ">" + line(f) + "</li>";
                })
                .join("") +
              "</ul>"
          )
        : "") +
      ((p.unclear || []).length
        ? '<div class="pi-unclear"><' +
          h +
          ">Not sure about</" +
          h +
          "><ul>" +
          p.unclear
            .map(function (f) {
              return "<li" + r(f) + ">" + esc(f) + "</li>";
            })
            .join("") +
          "</ul></div>"
        : "") +
      (!p.text && !p.description ? "<p>Gemini found nothing to read or describe in this picture.</p>" : "") +
      "</div>"
    );
  }

  /* ================= Large picture in the panel ================= */
  P.card = function (box, p, state, note) {
    var sig = p ? [p.id, state, note, p.status].join("|") : "";
    if (box.getAttribute("data-sig") === sig) return;
    box.setAttribute("data-sig", sig);
    if (!p) {
      box.replaceChildren();
      box.hidden = true;
      return;
    }
    box.hidden = false;
    var done = state === "done" && p.status === "done",
      first = box.getAttribute("data-pic") !== p.id;
    if (first || done) {
      box.setAttribute("data-pic", p.id);
      box.innerHTML =
        '<figure class="pi-card"><div class="pi-frame"></div><figcaption><p class="pi-name"><strong></strong><span class="pi-place"></span></p><div class="pi-line"></div><p class="pi-note"></p><div class="pi-result" tabindex="0" role="region" aria-label="What Gemini read"></div></figcaption></figure>';
      box.querySelector(".pi-frame").innerHTML = image(p);
    }
    var f = box.firstChild;
    f.className = "pi-card is-" + state + (done ? " has-result" : "");
    f.querySelector("strong").textContent = P.title(p);
    f.querySelector(".pi-place").textContent = p.whole ? "" : p.label + (p.heading ? ", " + p.heading : "");
    f.querySelector(".pi-line").innerHTML = badge(state);
    f.querySelector(".pi-note").textContent = note || (p.from === "page" && !done ? p.note || "" : "");
    var r = f.querySelector(".pi-result");
    r.hidden = !done;
    if (done) r.innerHTML = result(p, "h4");
  };

  /* ================= Thumbnails ================= */
  P.strip = function (box, list, stateOf, current) {
    var ul = box.querySelector("ul");
    if (!list.length) {
      box.replaceChildren();
      return;
    }
    if (!ul) {
      box.innerHTML = '<ul class="pi-strip" aria-label="Pictures in this document"></ul>';
      ul = box.firstChild;
    }
    if (ul.getAttribute("data-doc") !== list[0].documentId || ul.children.length > list.length) {
      ul.replaceChildren();
      ul.setAttribute("data-doc", list[0].documentId);
    }
    list.forEach(function (p, i) {
      var li = ul.children[i],
        s = stateOf(p),
        sig = [p.id, s, p.id === current].join("|");
      if (li && li.getAttribute("data-sig") === sig) return;
      if (!li || li.getAttribute("data-id") !== p.id) {
        var made = document.createElement("li"),
          u = P.url(p, true);
        made.setAttribute("data-id", p.id);
        made.innerHTML =
          '<button type="button"><span class="pi-thumb' +
          (p.dark ? " is-dark" : "") +
          '">' +
          (u ? '<img src="' + u + '" alt="">' : SB.icon(p.hidden ? "eye-off" : "triangle-alert", 24)) +
          '</span><b></b><span class="pi-mini"></span></button>';
        made.querySelector("b").textContent = P.title(p);
        made.querySelector("button").addEventListener("click", function () {
          P.open(p.documentId, p.id).catch(function (e) {
            ui.toast("The picture could not be opened. " + e.message, "error");
          });
        });
        if (li) li.replaceWith(made);
        else ul.appendChild(made);
        li = made;
      }
      li.setAttribute("data-sig", sig);
      li.className = p.id === current ? "is-current" : "";
      li.querySelector(".pi-mini").innerHTML = badge(s);
      /* Only the strip moves, never the page around it. */
      if (p.id === current) {
        var a = li.offsetLeft - ul.offsetLeft;
        if (a < ul.scrollLeft || a + li.offsetWidth > ul.scrollLeft + ul.clientWidth) ul.scrollLeft = a - 20;
      }
    });
  };
  P.numbers = function (list, stateOf, auto) {
    var n = function (re) {
      return list.filter(function (p) {
        return re.test(stateOf(p));
      }).length;
    };
    return {
      found: list.length,
      read: n(/^done$/),
      skipped: n(/^skipped$/) + (auto || 0),
      failed: n(/^(failed|lost)$/)
    };
  };
  P.tiles = function (x) {
    return (
      '<dl class="crawl-tiles is-pics">' +
      [
        ["found", "Pictures found"],
        ["read", "Read"],
        ["skipped", "Skipped"],
        ["failed", "Failed"]
      ]
        .map(function (t) {
          return (
            "<div><dt>" + t[1] + '</dt><dd data-pic-n="' + t[0] + '">' + SB.crawl.num(x[t[0]]) + "</dd></div>"
          );
        })
        .join("") +
      "</dl>"
    );
  };

  /* ================= Reading: ask first when there are many ================= */
  /* Shows what can be done about pictures that were not read yet. Nothing is shown when all is done. */
  P.ask = async function (box, d, list) {
    var open = list.filter(SB.processor.unread),
      busy = /^(queued|processing)$/.test(d.status),
      skipped = list.filter(function (p) {
        return p.status === "skipped";
      }),
      key = !!(await SB.ai.getKey("gemini")),
      wait = d.stopped && d.stopped.code === "choose";
    var show = wait || (!busy && !d.wantPictures && (open.length || skipped.length)),
      sig = show
        ? [d.id, open.length, skipped.length, key, d.stopped && d.stopped.message, busy].join("|")
        : "";
    if (box.getAttribute("data-sig") === sig) return;
    box.setAttribute("data-sig", sig);
    if (!show) {
      box.replaceChildren();
      return;
    }
    var n = open.length,
      C = SB.crawl,
      title = !n
        ? C.count(skipped.length, "picture") + (skipped.length === 1 ? " was" : " were") + " skipped"
        : wait
          ? C.count(n, "picture") + " found. Which ones should Gemini read?"
          : C.count(n, "picture") + (n === 1 ? " is" : " are") + " not read yet";
    var text = !n
      ? "You can still have them read."
      : !key
        ? "Reading pictures needs a Gemini key. The pictures are saved, so you can read them later."
        : wait
          ? "Each picture uses one request of your free Gemini limit. The text of the file is processed in the meantime."
          : d.stopped && d.stopped.code !== "no-key"
            ? d.stopped.message
            : "You can read " + (n === 1 ? "it" : "them") + " now.";
    var some = '<button type="button" class="btn btn-quiet" data-pi="choose">Choose pictures</button>';
    box.innerHTML =
      '<div class="pi-ask"><p class="pi-ask-t"></p><p></p><div class="btn-row">' +
      (n && !key
        ? '<a class="btn btn-ink" href="' + SB.url("settings") + '">Open Settings</a>'
        : (n
            ? '<button type="button" class="btn btn-ink" data-pi="all">Read ' +
              (n === 1 ? "it" : "all " + n) +
              "</button>"
            : "") +
          (n > 1 || !n ? some : "") +
          (n
            ? '<button type="button" class="btn btn-quiet" data-pi="skip">Skip ' +
              (n === 1 ? "it" : "all") +
              "</button>"
            : "")) +
      "</div></div>";
    box.querySelector(".pi-ask-t").textContent = title;
    box.querySelector(".pi-ask-t + p").textContent = text;
    box.querySelectorAll("[data-pi]").forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.getAttribute("data-pi"),
          go =
            a === "all"
              ? P.read(
                  d.id,
                  open.map(function (p) {
                    return p.id;
                  }),
                  "keep"
                )
              : a === "skip"
                ? P.read(d.id, [], "skip")
                : choose(d, list);
        Promise.resolve(go).catch(function (e) {
          console.error(e);
          ui.toast("That did not work. " + e.message, "error");
        });
      });
    });
  };
  P.read = async function (id, ids, rest) {
    if (ids.length && !(await SB.ai.getKey("gemini"))) {
      ui.toast("Reading pictures needs a Gemini key. Add one in Settings.", "warn", 8);
      return false;
    }
    await SB.processor.readPictures(id, ids, rest);
    if (!ids.length) ui.toast("Skipped. You can read these pictures later.", "info", 6);
    return true;
  };
  function dialog(cls, label) {
    var box = document.createElement("dialog");
    box.className = "dialog " + cls;
    box.setAttribute("aria-label", label);
    box.addEventListener("click", function (e) {
      if (e.target === box) box.close();
    });
    box.addEventListener("close", function () {
      box.remove();
    });
    document.body.appendChild(box);
    return box;
  }
  function choose(d, list) {
    var some = list.filter(function (p) {
        return SB.processor.unread(p) || p.status === "skipped";
      }),
      box = dialog("pi-pick", "Choose pictures to read");
    box.innerHTML =
      '<header><h2>Choose pictures</h2><button type="button" class="icon-btn" aria-label="Close">' +
      SB.icon("x", 22) +
      '</button></header><p>Gemini reads the pictures you select. The others are skipped, and you can read them later.</p><ul class="pi-grid">' +
      some
        .map(function (p, i) {
          var u = P.url(p, true);
          return (
            '<li><label><input type="checkbox" value="' +
            i +
            '"><span class="pi-thumb' +
            (p.dark ? " is-dark" : "") +
            '">' +
            (u ? '<img src="' + u + '" alt="">' : SB.icon("eye-off", 24)) +
            "</span><b>" +
            esc(P.title(p)) +
            "</b><small>" +
            esc(p.whole ? "" : p.label) +
            "</small></label></li>"
          );
        })
        .join("") +
      '</ul><div class="btn-row"><button type="button" class="btn btn-quiet" data-all>Select all</button><button type="button" class="btn" data-go></button></div>';
    var boxes = Array.from(box.querySelectorAll("input")),
      go = box.querySelector("[data-go]"),
      all = box.querySelector("[data-all]");
    function count() {
      var n = boxes.filter(function (b) {
        return b.checked;
      }).length;
      go.disabled = !n;
      go.textContent = n ? "Read " + SB.crawl.count(n, "picture") : "Read pictures";
      all.textContent = n === boxes.length ? "Clear all" : "Select all";
    }
    box.addEventListener("change", count);
    all.addEventListener("click", function () {
      var on = boxes.some(function (b) {
        return !b.checked;
      });
      boxes.forEach(function (b) {
        b.checked = on;
      });
      count();
    });
    box.querySelector(".icon-btn").addEventListener("click", function () {
      box.close();
    });
    go.addEventListener("click", function () {
      var ids = boxes
        .filter(function (b) {
          return b.checked;
        })
        .map(function (b) {
          return some[+b.value].id;
        });
      box.close();
      P.read(d.id, ids, "skip").catch(function (e) {
        ui.toast("That did not work. " + e.message, "error");
      });
    });
    count();
    box.showModal();
  }

  /* ================= Viewer: thumbnails and citations open this ================= */
  /* The picture that a piece of cited text was read from, or null. */
  P.holding = async function (documentId, n, text) {
    var want = plain(text);
    if (want.length < 3) return null;
    return (
      (await P.list(documentId)).filter(function (p) {
        return (
          p.status === "done" &&
          !p.whole &&
          p.n === n &&
          plain(SB.processor.pictureText(p)).indexOf(want) >= 0
        );
      })[0] || null
    );
  };
  P.open = async function (documentId, id, at) {
    at = at || {};
    var d = await db.get("documents", documentId),
      list = await P.list(documentId),
      i = list.findIndex(function (p) {
        return p.id === id;
      });
    if (!d || i < 0) {
      ui.toast("This picture is no longer saved.", "warn");
      return;
    }
    var box = dialog("pi-view", "Picture"),
      cited = at.text ? plain(at.text) : "";
    box.innerHTML =
      '<header><div><h2></h2><p></p></div><button type="button" class="icon-btn" aria-label="Close picture">' +
      SB.icon("x", 22) +
      '</button></header><div class="pi-body"></div><div class="btn-row pi-foot"><span class="pi-acts"></span><button type="button" class="btn btn-quiet" data-step="-1">' +
      SB.icon("chevron-left", 18) +
      '<span>Previous</span></button><button type="button" class="btn btn-quiet" data-step="1"><span>Next</span>' +
      SB.icon("chevron-right", 18) +
      "</button></div>";
    function draw() {
      var p = list[i],
        state = P.stateOf(p, d),
        term = at.mode === "term" && at.text ? SB.source.termPattern(at.text) : null,
        hit =
          id === p.id &&
          (term
            ? function (t) {
                return term.test(t);
              }
            : cited
              ? function (t) {
                  var x = plain(t);
                  return x.length > 2 && (cited.indexOf(x) >= 0 || x.indexOf(cited) >= 0);
                }
              : null);
      box.querySelector("h2").textContent = P.title(p);
      box.querySelector("header p").textContent =
        d.name +
        (p.whole ? "" : ", " + p.label.toLowerCase()) +
        (p.heading ? ", " + p.heading : "") +
        (p.also && p.also.length
          ? ". Also on " + (p.unit === "section" ? "section " : p.unit + " ") + SB.crawl.ranges(p.also)
          : "");
      var some =
        hit &&
        (p.areas || []).some(function (a) {
          return hit(a.text);
        });
      box.querySelector(".pi-body").innerHTML =
        '<div class="pi-frame">' +
        image(p, some ? hit : null) +
        "</div><div>" +
        badge(state) +
        (p.note ? '<p class="hint">' + esc(p.note) + "</p>" : "") +
        (p.status === "done"
          ? (cited
              ? '<p class="hint">' + (term ? "The keyword" : "The cited text") + " is marked.</p>"
              : "") +
            result(p, "h3", hit) +
            (p.model
              ? '<p class="hint">Read by ' +
                esc(p.model) +
                ". AI can make mistakes, so compare it with the picture.</p>"
              : "")
          : "<p>" + esc(P.reason(p, d)) + "</p>") +
        "</div>";
      box.querySelector(".pi-acts").innerHTML =
        (p.status === "done" || p.status === "lost"
          ? ""
          : '<button type="button" class="btn" data-read>' +
            (p.status === "failed" ? "Try again" : "Read this picture") +
            "</button>") +
        (p.whole || !SB.source
          ? ""
          : '<button type="button" class="btn btn-quiet" data-place>Show the ' + esc(p.unit) + "</button>");
      box.querySelectorAll("[data-step]").forEach(function (b) {
        b.hidden = list.length < 2;
        b.disabled = !list[i + +b.getAttribute("data-step")];
      });
      if (hit) {
        var m = box.querySelector("mark");
        if (m) m.scrollIntoView({ block: "nearest" });
      }
    }
    box.addEventListener("click", function (e) {
      var s = e.target.closest("[data-step]"),
        p = list[i];
      if (e.target.closest("header .icon-btn")) box.close();
      if (s && list[i + +s.getAttribute("data-step")]) {
        i += +s.getAttribute("data-step");
        draw();
      }
      if (e.target.closest("[data-read]"))
        P.read(documentId, [p.id], "keep")
          .then(function (ok) {
            if (ok) {
              box.close();
              if (SB.panel) SB.panel.open({ documentId: documentId, view: "live" });
            }
          })
          .catch(function (x) {
            ui.toast("That did not work. " + x.message, "error");
          });
      if (e.target.closest("[data-place]")) {
        box.close();
        SB.source.open(documentId, { n: p.n, label: p.label, text: "", mode: "page", picture: p.id });
      }
    });
    box.addEventListener("keydown", function (e) {
      var k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (k && list[i + k]) {
        e.preventDefault();
        i += k;
        draw();
      }
    });
    draw();
    box.showModal();
  };
  /* A picture inside running text, for the Library reader and the page view. Without a document there is no status. */
  P.figure = function (p, d, on) {
    var u = P.url(p, true),
      s = d && P.stateOf(p, d);
    return (
      '<figure class="pi-inline' +
      (on ? " is-on" : "") +
      '"><button type="button" data-picture="' +
      esc(p.id) +
      '" aria-label="Open ' +
      esc(P.title(p).toLowerCase()) +
      '"><span class="pi-thumb' +
      (p.dark ? " is-dark" : "") +
      '">' +
      (u ? '<img src="' + u + '" alt="">' : SB.icon("triangle-alert", 24)) +
      "</span></button><figcaption><b>" +
      esc(P.title(p)) +
      "</b> " +
      (s ? badge(s) : "") +
      "</figcaption></figure>"
    );
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-picture]");
    if (!b) return;
    var id = b.getAttribute("data-picture");
    P.open(id.split(":")[0], id).catch(function (x) {
      ui.toast("The picture could not be opened. " + x.message, "error");
    });
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
