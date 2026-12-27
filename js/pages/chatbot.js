/* Chatbot page: the list of saved chats beside the shared chat view (shared/chat.js). */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    chats = SB.chats,
    esc = ui.escape,
    main = document.getElementById("main");
  main.innerHTML =
    '<h1 class="sr">Chatbot</h1><div class="talk"><div class="talk-open"><button type="button" class="btn btn-quiet" data-t="list" aria-expanded="false">' +
    SB.icon("history", 18) +
    '<span>Chats</span></button><button type="button" class="btn btn-quiet" data-t="new">' +
    SB.icon("message-circle-plus", 18) +
    'New chat</button></div><nav class="talk-list" aria-label="Saved chats"><button type="button" class="btn" data-t="new">' +
    SB.icon("message-circle-plus", 20) +
    'New chat</button><h2>Your chats</h2><ul></ul></nav><section class="talk-view" aria-label="Chat"></section></div>';
  var box = main.lastChild,
    list = main.querySelector("ul"),
    view = SB.chatView(main.querySelector(".talk-view"), {
      onChange: function () {
        draw();
      }
    });
  function fail(e) {
    console.error(e);
    ui.toast("That did not work. " + e.message, "error");
  }
  function side(on) {
    box.classList.toggle("shows-list", on);
    var b = main.querySelector('[data-t="list"]');
    b.setAttribute("aria-expanded", String(on));
    b.querySelector("span").textContent = on ? "Back to chat" : "Chats";
  }
  async function draw() {
    try {
      var all = await chats.list(),
        on = view.chatId(),
        at = document.activeElement,
        keep =
          at && list.contains(at)
            ? [at.closest("li").getAttribute("data-id"), at.getAttribute("data-t")]
            : null;
      list.innerHTML = all.length
        ? all
            .map(function (c) {
              return (
                '<li data-id="' +
                c.id +
                '"' +
                (c.id === on ? ' class="is-on"' : "") +
                '><button type="button" data-t="open" dir="auto"' +
                (c.id === on ? ' aria-current="true"' : "") +
                ' title="' +
                esc(c.title) +
                '">' +
                esc(c.title) +
                '</button><button type="button" class="icon-btn" data-t="name" aria-label="Rename chat: ' +
                esc(c.title) +
                '" title="Rename">' +
                SB.icon("pencil", 16) +
                '</button><button type="button" class="icon-btn" data-t="del" aria-label="Delete chat: ' +
                esc(c.title) +
                '" title="Delete">' +
                SB.icon("trash-2", 16) +
                "</button></li>"
              );
            })
            .join("")
        : '<li class="hint">Your questions are saved here, in this browser only.</li>';
      if (keep) {
        var b = list.querySelector('[data-id="' + keep[0] + '"] [data-t="' + keep[1] + '"]');
        if (b) b.focus();
      }
    } catch (e) {
      fail(e);
    }
  }
  main.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-t]");
    if (!b) return;
    var k = b.getAttribute("data-t"),
      li = b.closest("li"),
      id = li && li.getAttribute("data-id");
    try {
      if (k === "list") {
        side(!box.classList.contains("shows-list"));
        return;
      }
      if (k === "new") {
        side(false);
        await view.open(null);
        view.focus();
      }
      if (k === "open") {
        side(false);
        await view.open(id);
      }
      if (k === "name") {
        var old = (await chats.list()).filter(function (c) {
            return c.id === id;
          })[0],
          t = await ui.ask({
            title: "Rename chat",
            text: [],
            input: { label: "Name", value: old.title },
            buttons: [{ label: "Rename", value: 1, main: true }]
          });
        if (t) {
          await chats.rename(id, t);
          if (view.chatId() === id) view.retitle(t.slice(0, 120));
          await draw();
        }
      }
      if (k === "del") {
        var c = (await chats.list()).filter(function (x) {
          return x.id === id;
        })[0];
        if (
          !(await ui.ask({
            title: "Delete this chat?",
            text: ['"' + c.title + '" is deleted from this browser with all its answers.'],
            buttons: [{ label: "Delete chat", value: 1, danger: true }]
          }))
        )
          return;
        var here = view.chatId() === id;
        await chats.remove(id);
        if (here) await view.open(null);
        await draw();
      }
    } catch (x) {
      fail(x);
    }
  });
  function route() {
    var id = /^#chat=([\w-]+)$/.exec(location.hash),
      topic = /^#topic=([^&]*)/.exec(location.hash);
    /* From the Mindmap: the question is only filled in, so you decide when it is sent. */
    if (topic) {
      var t = SB.ui.fromHash(topic[1]).slice(0, 200);
      return view.open(null).then(function () {
        view.fill(/[\u0600-\u06ff]/.test(t) ? '"' + t + '" کی وضاحت کریں' : 'Explain "' + t + '"');
      });
    }
    return view.open(id ? id[1] : chats.current());
  }
  addEventListener("hashchange", route);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) draw();
  });
  route().then(draw);
})(window.StudyBuddy);
