/* Study Buddy themes. Loaded in <head> so the right colours are there before
   the first paint. The colours themselves live at the top of css/styles.css. */
(function (SB) {
  "use strict";
  var KEY = "sb:theme",
    DEFAULT = "midnight-coral",
    root = document.documentElement;
  SB.themes = [
    { id: "midnight-coral", label: "Midnight Coral", note: "Dark teal with coral" },
    { id: "royal-plum", label: "Royal Plum", note: "Deep purple with orchid" },
    { id: "emerald-gold", label: "Emerald Gold", note: "Dark green with gold" },
    { id: "daylight", label: "Daylight", note: "Light, for bright rooms" }
  ];
  function known(id) {
    return SB.themes.some(function (t) {
      return t.id === id;
    });
  }
  function apply(id) {
    root.setAttribute("data-theme", known(id) ? id : DEFAULT);
  }

  SB.theme = {
    get: function () {
      return root.getAttribute("data-theme");
    },
    /* Returns false when the browser would not remember the choice. */
    set: function (id) {
      apply(id);
      try {
        localStorage.setItem(KEY, SB.theme.get());
        return true;
      } catch (e) {
        return false;
      }
    }
  };
  var saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch (e) {
    /* storage blocked: default theme */
  }
  apply(saved);
  window.addEventListener("storage", function (e) {
    if (e.key === KEY) apply(e.newValue);
  });
})((window.StudyBuddy = window.StudyBuddy || {}));
