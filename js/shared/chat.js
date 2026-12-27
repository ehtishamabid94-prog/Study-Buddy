/* Study Buddy chats: storage, and the chat view used by the Chatbot page and the floating button.

   StudyBuddy.chats.list() / rename(id, title) / remove(id)
   var v = StudyBuddy.chatView(element, { compact, onChange });   v.open(chatId or null), v.ask(text), v.fill(text), v.chatId(), v.focus()

   chats     { id, title, scope: "active" | "some" | "all", picked: [documentIds], style, createdAt, updatedAt }
   messages  { id, chatId, role: "user" | "bot", at, text, ... }   a bot message also has status, the fields of ask.js "answer", question and scopeNames
   traces    see ask.js; the trace has the same id as its bot message */
(function thisFile(SB) {
  "use strict";
  SB.code.file(thisFile);
  var ui = SB.ui,
    db = SB.db,
    ai = SB.ai,
    A = SB.ask,
    S = SB.source,
    C = SB.crawl,
    esc = ui.escape;
  function urdu(t) {
    return /[\u0600-\u06ff]/.test(t || "");
  }
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }

  var chats = (SB.chats = {
    list: async function () {
      return (await db.getAll("chats")).sort(function (a, b) {
        return b.updatedAt - a.updatedAt;
      });
    },
    messages: async function (id) {
      return (await db.getAllBy("messages", "chatId", id)).sort(function (a, b) {
        return a.at - b.at;
      });
    },
    rename: async function (id, title) {
      var c = await db.get("chats", id);
      if (c) {
        c.title = title.slice(0, 120);
        await db.put("chats", c);
      }
    },
    remove: async function (id) {
      var m = await db.getAllBy("messages", "chatId", id),
        t = await db.getAllBy("traces", "chatId", id),
        ids = function (l) {
          return l.map(function (x) {
            return x.id;
          });
        };
      await db.write({ chats: { remove: [id] }, messages: { remove: ids(m) }, traces: { remove: ids(t) } });
    },
    /* The chat that is open in this tab, so the floating button and the page show the same one. */
    current: function (id) {
      try {
        if (id === undefined) return sessionStorage.getItem("sb:chat");
        if (id) sessionStorage.setItem("sb:chat", id);
        else sessionStorage.removeItem("sb:chat");
      } catch (e) {
        /* this page only */
      }
      return null;
    }
  });

  /* ================= Text with **bold**, lists and [1] ================= */
  /* chip(n, k) returns the HTML for the k-th citation. Everything else is escaped. */
  function format(text, chip) {
    var k = 0,
      out = [],
      list = null;
    function inline(t) {
      return esc(t)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*/g, "")
        .replace(/\[(\d+)\]/g, function (_, n) {
          return chip(Number(n), k++);
        });
    }
    function close() {
      if (list) {
        out.push(
          "<" +
            list.tag +
            (list.from > 1 ? ' start="' + list.from + '"' : "") +
            ">" +
            list.items.join("") +
            "</" +
            list.tag +
            ">"
        );
        list = null;
      }
    }
    text.split(/\r?\n/).forEach(function (l) {
      l = l.trim();
      if (!l || /^([-*_=]\s*){3,}$/.test(l)) {
        if (!l) return;
        close();
        return;
      }
      var b = /^[-*•–]\s+(.*)$/.exec(l),
        n = /^(\d{1,2}|[۰-۹]{1,2})[.)۔]\s+(.*)$/.exec(l),
        h = /^#{1,6}\s+(.*)$/.exec(l),
        tag = b ? "ul" : n ? "ol" : "";
      if (tag) {
        if (list && list.tag !== tag) close();
        list = list || { tag: tag, from: n ? parseInt(n[1], 10) || 1 : 1, items: [] };
        list.items.push('<li dir="auto">' + inline(b ? b[1] : n[2]) + "</li>");
        return;
      }
      close();
      out.push('<p dir="auto">' + (h ? "<strong>" + inline(h[1]) + "</strong>" : inline(l)) + "</p>");
    });
    close();
    return out.join("");
  }

  SB.chatFormat = format;

  /* ================= Suggested questions ================= */
  var DULL =
    /^(introduction|contents?|table of contents|index|references|bibliography|summary|conclusions?|abstract|appendix.*|acknowledge?ments?|chapter\s*\d*|unit\s*\d*|lecture\s*\d*|section\s*\d*|exercises?|questions?|objectives|learning outcomes|overview|notes|تعارف|فہرست|خلاصہ)$/i;
  async function suggestions(d) {
    var saved = await db.get("results", d.id + ":questions");
    if (saved && saved.sig === d.words + ":" + d.chunks) return { ai: true, list: saved.questions };
    var seen = new Set(),
      heads = (await db.getAllBy("chunks", "documentId", d.id))
        .sort(function (a, b) {
          return a.index - b.index;
        })
        .map(function (c) {
          return (c.heading || "")
            .replace(/^\s*(chapter|unit|lecture|section)?\s*[\d.]+[:.)\s-]*/i, "")
            .trim();
        })
        .filter(function (h) {
          var k = h.toLowerCase();
          return (
            h.length > 3 &&
            h.length < 64 &&
            /\p{L}{3}/u.test(h) &&
            !DULL.test(h) &&
            !seen.has(k) &&
            seen.add(k)
          );
        });
    var step = Math.max(1, heads.length / 3),
      out = [];
    for (var i = 0; i < heads.length && out.length < 3; i += step) {
      var h = heads[Math.floor(i)];
      out.push(urdu(h) ? '"' + h + '" کی وضاحت کریں' : 'Explain "' + h + '"');
    }
    return { ai: false, list: ["What are the main points of this document?"].concat(out) };
  }
  async function better(d, signal) {
    var run = SB.events.run({
      documentId: d.id,
      feature: "questions",
      title: "Suggesting questions",
      quiet: true
    });
    var code = run.code.enter("chat.better", d.name);
    try {
      var src = await S.load(d.id),
        list = S.spread(src.passages, 1500);
      code.at(
        "passages chosen",
        SB.code.count(src.passages.length, "passage"),
        SB.code.count(list.length, "passage")
      );
      run.use(S.chunksOf(list), "for suggested questions");
      var r = await ai.generateJSON({
        run: run,
        signal: signal,
        label: "Suggesting questions",
        maxTokens: 600,
        temperature: 0.5,
        schema: {
          type: "object",
          required: ["questions"],
          properties: {
            questions: {
              type: "array",
              minItems: 2,
              maxItems: 5,
              items: { type: "string", minLength: 6, maxLength: 160 }
            }
          }
        },
        prompt:
          "Write 4 questions a student could ask about this document. The document must answer each of them. Each has at most 14 words and is about a different part.",
        document: S.write(list).replace(/\[S\d+\] /g, "")
      });
      var q = r.data.questions
        .map(function (t) {
          return t.replace(/\s+/g, " ").trim();
        })
        .slice(0, 4);
      await db.putFor(d.id, "results", [
        {
          id: d.id + ":questions",
          documentId: d.id,
          type: "questions",
          questions: q,
          sig: d.words + ":" + d.chunks,
          language: r.language,
          model: r.model,
          createdAt: Date.now()
        }
      ]);
      code.end("questions saved", r.model, SB.code.count(q.length, "question"));
      run.end({ message: "4 questions suggested" });
      return q;
    } catch (e) {
      run.fail(e);
      throw e;
    }
  }

  /* ================= The view ================= */
  SB.chatView = function (root, opts) {
    opts = opts || {};
    var chat = null,
      msgs = [],
      docs = [],
      active = null,
      job = null,
      turn = 0,
      stick = true;
    root.classList.add("chat");
    root.innerHTML =
      '<div class="chat-log" tabindex="0" role="region" aria-label="Conversation"><div class="chat-in"></div></div><p class="sr" role="status"></p><form class="chat-box"><div class="chat-row"><textarea rows="1" maxlength="1000" dir="auto" aria-label="Your question" placeholder="Ask about your notes"></textarea><button type="submit" class="btn"></button></div><div class="chat-set"><select data-set="scope" aria-label="Ask from"></select><button type="button" data-set="pick" hidden></button><select data-set="style" aria-label="Answer style">' +
      A.STYLES.map(function (s) {
        return '<option value="' + s.id + '">' + s.label + "</option>";
      }).join("") +
      "</select></div></form>";
    var q = function (s) {
        return root.querySelector(s);
      },
      log = q(".chat-log"),
      inner = q(".chat-in"),
      box = q("textarea"),
      send = q("[type=submit]"),
      scope = q('[data-set="scope"]'),
      pick = q('[data-set="pick"]'),
      style = q('[data-set="style"]'),
      said = q("[role=status]");
    var set = { scope: "active", picked: [], style: ui.pref("chat-style") || "short" };
    function changed() {
      if (opts.onChange) opts.onChange(chat);
    }

    /* ---------- What to search ---------- */
    async function documents() {
      docs = (await db.getAll("documents"))
        .filter(function (d) {
          return d.status === "ready";
        })
        .sort(function (a, b) {
          return b.createdAt - a.createdAt;
        });
      active = await SB.documents.getActiveId();
      set.picked = set.picked.filter(function (id) {
        return docs.some(function (d) {
          return d.id === id;
        });
      });
    }
    function chosen() {
      return set.scope === "all"
        ? docs
        : docs.filter(function (d) {
            return set.scope === "some" ? set.picked.indexOf(d.id) >= 0 : d.id === active;
          });
    }
    function controls() {
      var a = docs.filter(function (d) {
        return d.id === active;
      })[0];
      scope.replaceChildren(
        new Option(
          a ? "Active: " + (a.name.length > 34 ? a.name.slice(0, 32) + "…" : a.name) : "Active document",
          "active"
        ),
        new Option("Selected documents", "some"),
        new Option("Whole library (" + docs.length + ")", "all")
      );
      scope.value = set.scope;
      style.value = set.style;
      pick.hidden = set.scope !== "some";
      pick.textContent = set.picked.length ? C.count(set.picked.length, "document") : "Choose documents";
      send.innerHTML = job
        ? SB.icon("square", 18) + "<span>Stop</span>"
        : SB.icon("send", 18) + "<span>Ask</span>";
      send.classList.toggle("is-stop", !!job);
      send.setAttribute("aria-label", job ? "Stop the answer" : "Ask");
      send.disabled = false;
    }
    function keep() {
      if (chat) {
        Object.assign(chat, { scope: set.scope, picked: set.picked, style: set.style });
        db.put("chats", chat).catch(fail);
      }
    }
    function pickDocs() {
      return new Promise(function (ok) {
        var d = document.createElement("dialog");
        d.className = "dialog";
        d.setAttribute("aria-labelledby", "pick-title");
        d.innerHTML =
          '<h2 id="pick-title">Choose documents</h2><form method="dialog"><div class="pick-docs">' +
          docs
            .map(function (x) {
              return (
                '<label><input type="checkbox" value="' +
                esc(x.id) +
                '"' +
                (set.picked.indexOf(x.id) >= 0 ? " checked" : "") +
                "><span>" +
                esc(x.name) +
                "</span></label>"
              );
            })
            .join("") +
          '</div><div class="btn-row"><button type="submit" class="btn">Use these</button></div></form>';
        d.querySelector("form").addEventListener("submit", function () {
          set.picked = Array.from(d.querySelectorAll("input:checked"), function (i) {
            return i.value;
          });
        });
        d.addEventListener("close", function () {
          d.remove();
          controls();
          keep();
          if (!msgs.length) draw();
          ok();
        });
        document.body.appendChild(d);
        d.showModal();
      });
    }

    /* ---------- Drawing ---------- */
    function name(s) {
      return s.documentName + ", " + s.label;
    }
    function chip(m, id) {
      return function (n, k) {
        var c = m.citations && m.citations[k];
        return c
          ? '<button type="button" class="src-link" data-cite="' +
              id +
              ":" +
              k +
              '" aria-label="Source ' +
              n +
              ", " +
              esc(c.label) +
              '" title="' +
              esc(c.label) +
              '">' +
              n +
              "</button>"
          : "";
      };
    }
    function answer(m, last) {
      var h = "",
        id = m.id;
      if (m.notFound)
        h =
          '<div class="msg-none"><strong>Your documents do not contain the answer to this.</strong><p>' +
          (m.looked.length
            ? "Study Buddy read the closest passages and did not find it there. You can look yourself:"
            : "No passage matched your question. Try other words, or ask from more documents.") +
          "</p></div>" +
          (m.looked.length
            ? '<ul class="msg-src">' +
              m.looked
                .map(function (s, i) {
                  return (
                    '<li><button type="button" data-look="' +
                    id +
                    ":" +
                    i +
                    '">' +
                    esc(name(s)) +
                    "</button></li>"
                  );
                })
                .join("") +
              "</ul>"
            : "");
      else
        h =
          '<div class="msg-text' +
          (urdu(m.text) ? " is-urdu" : "") +
          '">' +
          format(m.text, chip(m, id)) +
          "</div>" +
          (m.sources && m.sources.length
            ? '<ul class="msg-src" aria-label="Sources">' +
              m.sources
                .map(function (s, i) {
                  return (
                    '<li><button type="button" data-source="' +
                    id +
                    ":" +
                    i +
                    '"><b>' +
                    s.n +
                    "</b><span>" +
                    esc(name(s)) +
                    "</span></button></li>"
                  );
                })
                .join("") +
              "</ul>"
            : "");
      var notes = [];
      if (m.status === "stopped")
        notes.push(
          m.text
            ? "You stopped this answer, so it is not complete and its sources were not checked."
            : "You stopped this answer."
        );
      if (m.uncited) notes.push("This answer names no source. Check it against your notes.");
      if (m.truncated) notes.push("The answer reached its length limit and was cut off.");
      if (m.keywordOnly && m.searchNote) notes.push(m.searchNote);
      if (m.general) notes.push("This reply does not come from your documents.");
      h += notes
        .map(function (n) {
          return '<p class="msg-note">' + SB.icon("info", 18) + "<span>" + esc(n) + "</span></p>";
        })
        .join("");
      return (
        h +
        '<div class="msg-acts">' +
        (m.text
          ? '<button type="button" class="icon-btn" data-act="copy" title="Copy" aria-label="Copy answer">' +
            SB.icon("copy", 18) +
            "</button>"
          : "") +
        (last
          ? '<button type="button" class="icon-btn" data-act="again" title="Write again" aria-label="Write this answer again">' +
            SB.icon("refresh-cw", 18) +
            "</button>"
          : "") +
        (m.role === "bot"
          ? '<a class="msg-see" href="' +
            SB.url("rag-dashboard") +
            "#trace=" +
            m.id +
            '">' +
            SB.icon("database-zap", 18) +
            "See how this was answered</a>"
          : "") +
        '<details class="msg-how"><summary>How this was found</summary><div></div></details></div>'
      );
    }
    function one(m, i) {
      if (m.role === "user") {
        var open = i === msgs.length - 1 && !job;
        return (
          '<div class="msg-you' +
          (urdu(m.text) ? " is-urdu" : "") +
          '" dir="auto"><span class="sr">You asked: </span>' +
          esc(m.text) +
          "</div>" +
          (open
            ? '<div class="msg-bot"><p class="msg-note">' +
              SB.icon("info", 18) +
              '<span>No answer was saved for this question.</span></p><div class="btn-row"><button type="button" class="btn btn-quiet" data-act="again">Ask it again</button></div></div>'
            : "")
        );
      }
      return (
        '<article class="msg-bot" data-msg="' +
        m.id +
        '" aria-label="Answer">' +
        answer(m, i === msgs.length - 1 && !job) +
        "</article>"
      );
    }
    function draw() {
      if (
        msgs.some(function (m) {
          return urdu(m.text);
        })
      )
        ui.loadUrduFont();
      controls();
      if (!docs.length) {
        ui.state(inner, {
          kind: "empty",
          icon: "message-circle",
          title: "No document to ask about yet",
          text: "Upload your notes first. The chatbot answers only from them.",
          actions: [{ label: "Open Library", href: SB.url("library") }]
        });
        return;
      }
      if (!msgs.length && !job) {
        hello();
        return;
      }
      inner.innerHTML = msgs.map(one).join("");
      down(true);
    }
    async function hello() {
      var mine = ++turn,
        d = chosen(),
        one = d.length === 1 ? d[0] : null,
        tip = null,
        text = d.length
          ? "Answers come only from " +
            (one ? '"' + one.name + '"' : C.count(d.length, "document")) +
            ", with the page for every statement."
          : set.scope === "some"
            ? "Choose the documents to ask from, below."
            : "Pick the active document in the bar at the top, or ask from your whole library.";
      if (one)
        tip = await suggestions(one).catch(function () {
          return null;
        });
      if (mine !== turn || msgs.length || job) return;
      inner.innerHTML =
        '<section class="chat-hello"><h2>Ask your notes</h2><p>' +
        esc(text) +
        "</p>" +
        (tip
          ? '<div class="chat-tips">' +
            tip.list
              .map(function (t) {
                return '<button type="button" data-tip dir="auto">' + esc(t) + "</button>";
              })
              .join("") +
            (tip.ai
              ? ""
              : '<button type="button" class="is-more" data-act="better">' +
                SB.icon("sparkles", 18) +
                "<span>Suggest better questions (1 AI request)</span></button>") +
            "</div>"
          : "") +
        "</section>";
    }
    log.addEventListener("scroll", function () {
      stick = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    });
    function down(force) {
      if (force || stick) log.scrollTop = log.scrollHeight;
    }

    /* ---------- While it works: the stages that really run ---------- */
    function working() {
      var el = document.createElement("article");
      el.className = "msg-bot";
      el.setAttribute("aria-label", "Answer in progress");
      el.innerHTML =
        '<div class="askline"><ol aria-hidden="true">' +
        SB.events.ASK_STAGES.map(function (s) {
          return '<li data-s="' + s.id + '"></li>';
        }).join("") +
        '</ol><p><strong>Starting</strong><span class="hint"></span></p></div><div class="msg-text" hidden></div>';
      inner.appendChild(el);
      down(true);
      return el;
    }
    function progress(el, rec) {
      var li = el.querySelector('[data-s="' + rec.id + '"]');
      li.className = "is-" + rec.status;
      if (rec.status === "running") {
        el.querySelector(".askline strong").textContent = rec.label;
      } else el.querySelector(".askline .hint").textContent = rec.message || rec.note;
      down();
    }

    /* ---------- Asking ---------- */
    /* again: the last question is asked once more; its old answer is replaced only when the new one is ready. */
    async function ask(text, again) {
      if (job) return;
      text = text.replace(/\s+/g, " ").trim();
      if (!text) {
        box.focus();
        return;
      }
      job = { control: new AbortController(), chatId: null };
      var me = job;
      controls();
      try {
        await documents();
        var list = chosen();
        if (!list.length) {
          job = null;
          controls();
          if (set.scope === "some" && docs.length) {
            await pickDocs();
            if (!set.picked.length) return;
            return ask(text, again);
          }
          ui.toast(
            docs.length
              ? "Choose an active document first, or ask from the whole library."
              : "Upload a document first.",
            "info"
          );
          return;
        }
        var now = Date.now(),
          old = again && msgs.length && msgs[msgs.length - 1].role === "bot" ? msgs[msgs.length - 1] : null,
          before = msgs.slice(),
          history;
        if (!chat) {
          chat = { id: crypto.randomUUID(), title: text.slice(0, 80), createdAt: now, updatedAt: now };
        }
        var c = chat;
        me.chatId = c.id;
        Object.assign(c, { scope: set.scope, picked: set.picked, style: set.style, updatedAt: now });
        if (again) {
          history = before.slice(0, before.length - (old ? 2 : 1));
          await db.put("chats", c);
        } else {
          var m = { id: crypto.randomUUID(), chatId: c.id, role: "user", at: now, text: text };
          history = before;
          msgs.push(m);
          await db.write({ chats: { put: [c] }, messages: { put: [m] } });
          box.value = "";
          grow();
        }
        chats.current(c.id);
        changed();
        if (old) msgs.pop();
        draw();
        inner.querySelectorAll(".chat-hello").forEach(function (x) {
          x.remove();
        });
        var el = working(),
          body = el.querySelector(".msg-text"),
          latest = "",
          waiting = false,
          id = crypto.randomUUID();
        var paint = function () {
            waiting = false;
            if (!body.isConnected || job !== me) return;
            body.hidden = false;
            body.classList.toggle("is-urdu", urdu(latest));
            body.innerHTML = format(
              latest
                .replace(/[\[【][\d\s,;–-]*$/, "")
                .replace(/[\[【]\s*(\d[\d\s,;–-]*)[\]】]/g, function (_, r) {
                  return A.numbers(r)
                    .filter(function (n) {
                      return n <= me.sources;
                    })
                    .map(function (n) {
                      return "[" + n + "]";
                    })
                    .join("");
                }),
              function (n) {
                return '<span class="src-link">' + n + "</span>";
              }
            );
            down();
          },
          row,
          trace,
          extra = {
            id: id,
            chatId: c.id,
            role: "bot",
            question: text,
            style: set.style,
            scopeNames: list.map(function (d) {
              return d.name;
            })
          };
        try {
          var r = await A.run({
            id: id,
            chatId: c.id,
            question: text,
            history: history
              .filter(function (h) {
                return h.role === "user" || (h.status === "done" && !h.notFound);
              })
              .map(function (h) {
                return { role: h.role, text: h.text };
              }),
            documents: list,
            style: set.style,
            signal: me.control.signal,
            onStage: function (s) {
              if (el.isConnected) progress(el, s);
            },
            onNote: function (t, kind) {
              if (el.isConnected && /wait|fallback/.test(kind)) {
                el.querySelector(".askline .hint").textContent = t;
              }
            },
            onText: function (t, sources) {
              latest = t;
              me.sources = sources.length;
              if (urdu(t)) ui.loadUrduFont();
              if (!waiting) {
                waiting = true;
                requestAnimationFrame(paint);
                setTimeout(function () {
                  if (waiting) paint();
                }, 120);
              }
            }
          });
          row = Object.assign(extra, r.answer, { status: "done" });
          trace = r.trace;
        } catch (e) {
          if (!e.trace) throw e;
          if (!(e instanceof ai.AiError)) console.error(e);
          trace = e.trace;
          if (e.code === "cancelled" && !old)
            row = Object.assign(extra, {
              status: "stopped",
              text: e.partial,
              citations: [],
              sources: [],
              looked: []
            });
          else {
            job = null;
            if (e.code !== "cancelled" && (await db.get("chats", c.id))) await db.put("traces", trace);
            if (chat && chat.id === c.id) {
              if (old) msgs.push(old);
              draw();
              if (e.code !== "cancelled") {
                var err = document.createElement("div");
                err.className = "msg-bot";
                var st = ai.errorState(e, function () {
                  ask(text, true);
                });
                st.actions.push({
                  label: "See where it failed",
                  href: SB.url("rag-dashboard") + "#trace=" + trace.id
                });
                ui.state(err, st);
                var note = inner.querySelector(".msg-bot:last-child:not([data-msg])");
                if (note) note.remove();
                inner.appendChild(err);
                down(true);
              }
            }
            return;
          }
        }
        row.at = Date.now();
        if (!(await db.get("chats", c.id))) {
          job = null;
          return;
        }
        await db.write({
          messages: { put: [row], remove: old ? [old.id] : [] },
          traces: { put: [trace], remove: old ? [old.id] : [] },
          chats: { put: [Object.assign(c, { updatedAt: row.at })] }
        });
        job = null;
        if (chat && chat.id === c.id) {
          msgs.push(row);
          draw();
          var made = inner.lastElementChild;
          if (made && made.offsetHeight > log.clientHeight * 0.8)
            log.scrollTop = made.offsetTop - log.offsetTop - 10;
          said.textContent = row.notFound
            ? "Your documents do not contain the answer"
            : row.status === "stopped"
              ? "Stopped"
              : "The answer is ready";
        }
        changed();
      } catch (e) {
        fail(e);
      } finally {
        if (job === me) job = null;
        controls();
      }
    }

    /* ---------- Events ---------- */
    function grow() {
      box.style.height = "auto";
      box.style.height = Math.min(180, box.scrollHeight) + "px";
    }
    box.addEventListener("input", function () {
      grow();
      box.classList.toggle("is-urdu", urdu(box.value));
    });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!job) ask(box.value);
      }
    });
    q("form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (job) job.control.abort();
      else ask(box.value);
    });
    scope.addEventListener("change", function () {
      set.scope = scope.value;
      controls();
      keep();
      if (set.scope === "some" && docs.length) {
        pickDocs().catch(fail);
        return;
      }
      if (!msgs.length) draw();
    });
    style.addEventListener("change", function () {
      set.style = style.value;
      ui.pref("chat-style", set.style);
      keep();
    });
    pick.addEventListener("click", function () {
      pickDocs().catch(fail);
    });
    function by(v) {
      var p = v.split(":");
      return [
        msgs.filter(function (m) {
          return m.id === p[0];
        })[0],
        +p[1]
      ];
    }
    inner.addEventListener("click", function (e) {
      var c = e.target.closest("[data-cite]"),
        s = e.target.closest("[data-source]"),
        l = e.target.closest("[data-look]"),
        t = e.target.closest("[data-tip]"),
        a = e.target.closest("[data-act]"),
        hit = c ? "citations" : s ? "sources" : l ? "looked" : "";
      if (hit) {
        var p = by((c || s || l).getAttribute(c ? "data-cite" : s ? "data-source" : "data-look")),
          at = p[0][hit][p[1]];
        if (at.gone) {
          ui.toast("This document was deleted, so its passage is gone.", "warn");
          return;
        }
        S.open(at.documentId, { n: at.page, label: at.label, text: at.text, mode: "cite" }).catch(fail);
      }
      if (t) ask(t.textContent);
      if (!a) return;
      var k = a.getAttribute("data-act"),
        last = msgs[msgs.length - 1];
      if (k === "again" && last) ask(last.role === "user" ? last.text : last.question, true);
      if (k === "copy") {
        var m = msgs.filter(function (x) {
          return x.id === a.closest("[data-msg]").getAttribute("data-msg");
        })[0];
        navigator.clipboard
          .writeText(
            m.text.replace(/\*\*/g, "") +
              (m.sources && m.sources.length
                ? "\n\nSources:\n" +
                  m.sources
                    .map(function (x) {
                      return "[" + x.n + "] " + name(x);
                    })
                    .join("\n")
                : "")
          )
          .then(
            function () {
              ui.toast("Answer copied.", "success", 3);
            },
            function () {
              ui.toast("Chrome did not allow copying.", "error");
            }
          );
      }
      if (k === "better") {
        a.disabled = true;
        a.querySelector("span").textContent = "Thinking of questions";
        better(chosen()[0]).then(
          function () {
            if (!msgs.length && !job) hello();
          },
          function (x) {
            if (x.code !== "cancelled")
              ui.toast(x.message + (x.code === "no-key" ? "" : x.detail ? " " + x.detail : ""), "error", 10);
            if (!msgs.length && !job) hello();
          }
        );
      }
    });
    /* The saved trace, in short. */
    inner.addEventListener(
      "toggle",
      function (e) {
        var d = e.target;
        if (!d.open || !d.matches(".msg-how") || d.querySelector("dl")) return;
        db.get("traces", d.closest("[data-msg]").getAttribute("data-msg"))
          .then(function (t) {
            var out = d.querySelector("div");
            if (!t) {
              out.textContent = "The record of this answer is not saved.";
              return;
            }
            var st = function (id) {
                return (
                  t.stages.filter(function (s) {
                    return s.id === id;
                  })[0] || {}
                );
              },
              rw = st("rewrite").output,
              models = Array.from(
                new Set(
                  t.stages
                    .map(function (s) {
                      return s.model;
                    })
                    .filter(Boolean)
                )
              );
            var rows = [
              [
                "Searched in",
                t.documents
                  .map(function (x) {
                    return x.name;
                  })
                  .join(", ")
              ],
              ["Searched for", rw && rw.question ? [rw.question].concat(rw.variations).join("; ") : ""],
              ["Found", st("retrieve").message],
              ["Chosen", st("rerank").message],
              ["Sent to the AI", st("context").message],
              ["Citations", st("verify").message],
              ["Time", C.time(t.ms)],
              ["Models", models.join(", ")],
              [
                "Notes",
                t.stages
                  .map(function (s) {
                    return s.note;
                  })
                  .filter(Boolean)
                  .join(" ")
              ]
            ];
            out.innerHTML =
              "<dl>" +
              rows
                .filter(function (r) {
                  return r[1];
                })
                .map(function (r) {
                  return "<dt>" + r[0] + '</dt><dd dir="auto">' + esc(r[1]) + "</dd>";
                })
                .join("") +
              "</dl>";
          })
          .catch(fail);
      },
      true
    );

    async function open(id) {
      if (job) {
        if (id && job.chatId === id) return;
        job.control.abort();
      }
      var mine = ++turn;
      try {
        await documents();
        var c = id ? await db.get("chats", id) : null,
          m = c ? await chats.messages(c.id) : [];
        if (mine !== turn) return;
        chat = c;
        msgs = m;
        chats.current(c ? c.id : null);
        if (c)
          set = { scope: c.scope || "active", picked: (c.picked || []).slice(), style: c.style || "short" };
        else set = { scope: set.scope, picked: set.picked, style: set.style };
        draw();
        if (msgs.length) {
          log.scrollTop = log.scrollHeight;
        }
        changed();
      } catch (e) {
        console.error(e);
        if (mine === turn)
          ui.state(inner, {
            kind: "error",
            title: "The chat could not be opened",
            text: e.message,
            actions: [
              {
                label: "Try again",
                onClick: function () {
                  open(id);
                }
              }
            ]
          });
      }
    }
    async function refresh() {
      if (job) {
        await documents();
        controls();
        return;
      }
      var id = chat && chat.id;
      await documents();
      if (id && !(await db.get("chats", id))) {
        open(null);
        return;
      }
      if (!msgs.length) draw();
      else controls();
    }
    document.addEventListener("sb:active-document", function () {
      refresh().catch(fail);
    });
    var timer = 0;
    SB.events.onDocument(function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        refresh().catch(fail);
      }, 200);
    });
    addEventListener("beforeunload", function (e) {
      if (job) e.preventDefault();
    });
    controls();
    return {
      open: open,
      ask: ask,
      fill: function (t) {
        box.value = t;
        grow();
        box.focus();
      },
      chatId: function () {
        return chat && chat.id;
      },
      focus: function () {
        box.focus();
      },
      retitle: function (t) {
        if (chat) chat.title = t;
      }
    };
  };

  SB.code.show(thisFile, {
    "chat.better": better
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
