/* The floating chatbot button. It opens a small window with the same chat as the Chatbot page.
   The pipeline and the chat view are loaded only when the button is pressed for the first time. */
(function (SB) {
  "use strict";
  var ui = SB.ui,
    root = document.documentElement.getAttribute("data-root") || "",
    btn = document.createElement("button"),
    pop = null,
    view = null,
    loading = null;
  btn.type = "button";
  btn.className = "ask-btn";
  btn.innerHTML = SB.icon("message-circle", 28);
  btn.setAttribute("aria-label", "Ask the chatbot");
  btn.title = "Ask the chatbot";
  btn.setAttribute("aria-expanded", "false");
  document.body.appendChild(btn);
  document.body.classList.add("has-ask");
  function script(name, ready) {
    return ready()
      ? Promise.resolve()
      : new Promise(function (ok, no) {
          var s = document.createElement("script");
          s.src = root + "js/shared/" + name;
          s.onload = ok;
          s.onerror = function () {
            s.remove();
            no(new Error("A part of Study Buddy is missing: js/shared/" + name));
          };
          document.body.appendChild(s);
        });
  }
  function load() {
    return (loading =
      loading ||
      script("source.js", function () {
        return SB.source;
      })
        .then(function () {
          return script("ask.js", function () {
            return SB.ask;
          });
        })
        .then(function () {
          return script("chat.js", function () {
            return SB.chatView;
          });
        })
        .catch(function (e) {
          loading = null;
          throw e;
        }));
  }
  function build() {
    pop = document.createElement("section");
    pop.className = "ask-pop";
    pop.id = "ask-pop";
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Chatbot");
    pop.innerHTML =
      '<div class="ask-top"><h2>Chatbot</h2><button type="button" class="icon-btn" data-p="new" title="New chat" aria-label="New chat">' +
      SB.icon("message-circle-plus", 20) +
      '</button><a class="icon-btn" title="Open the Chatbot page" aria-label="Open the Chatbot page">' +
      SB.icon("arrow-up-right", 20) +
      '</a><button type="button" class="icon-btn" data-p="close" title="Close" aria-label="Close chatbot">' +
      SB.icon("x", 22) +
      "</button></div><div></div>";
    document.body.appendChild(pop);
    btn.setAttribute("aria-controls", "ask-pop");
    var link = pop.querySelector("a");
    view = SB.chatView(pop.lastChild, {
      compact: true,
      onChange: function (c) {
        link.href = SB.url("chatbot") + (c ? "#chat=" + c.id : "");
      }
    });
    link.href = SB.url("chatbot");
    pop.addEventListener("click", function (e) {
      var b = e.target.closest("[data-p]");
      if (!b) return;
      if (b.getAttribute("data-p") === "close") toggle(false);
      else view.open(null).then(view.focus);
    });
    pop.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.stopPropagation();
        toggle(false);
      }
    });
    return view.open(SB.chats.current());
  }
  async function toggle(on) {
    if (on) {
      btn.disabled = true;
      try {
        await load();
        if (!pop) await build();
      } catch (e) {
        console.error(e);
        ui.toast(e.message, "error");
        return;
      } finally {
        btn.disabled = false;
      }
    }
    pop.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
    document.body.classList.toggle("ask-open", on);
    btn.innerHTML = SB.icon(on ? "x" : "message-circle", 28);
    btn.setAttribute("aria-label", on ? "Close the chatbot" : "Ask the chatbot");
    if (on) view.focus();
    else btn.focus();
  }
  btn.addEventListener("click", function () {
    toggle(!pop || pop.hidden);
  });
})(window.StudyBuddy);
