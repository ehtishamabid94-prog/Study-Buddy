/* Study Buddy config: the one list of pages that the sidebar, the mobile menu
   and the footer all read from. */
(function (SB) {
  "use strict";

  SB.config = {
    appName: "Study Buddy",
    db: { name: "study-buddy", version: 12 },

    /* color is one of: coral, marigold, mint, sky, pink */
    pages: [
      {
        id: "dashboard",
        label: "Dashboard",
        icon: "layout-dashboard",
        color: "marigold",
        intro: "Your starting point: recent documents, what to study next and quick links to every tool."
      },
      {
        id: "library",
        label: "Library",
        icon: "library-big",
        color: "sky",
        intro: "Upload your notes and keep every document in one place, saved in this browser."
      },
      {
        id: "crawling",
        label: "Crawling",
        icon: "scan-text",
        color: "sky",
        intro:
          "Watch your document being read, with the original on one side and the extracted text on the other."
      },
      {
        id: "summary",
        label: "Summary",
        icon: "file-text",
        color: "coral",
        intro: "A short version of your document with its most important keywords."
      },
      {
        id: "flashcards",
        label: "Flashcards",
        icon: "layers",
        color: "marigold",
        intro: "Question and answer cards made from your own notes."
      },
      {
        id: "mindmap",
        label: "Mindmap",
        icon: "waypoints",
        color: "pink",
        intro: "The topics in your document and how they connect."
      },
      {
        id: "slides",
        label: "Slides",
        icon: "presentation",
        color: "coral",
        intro: "Turn a document into a clear set of slides for revising or presenting."
      },
      {
        id: "chatbot",
        label: "Chatbot",
        icon: "message-circle",
        color: "mint",
        intro: "Ask questions about your document and get answers that cite the exact passage."
      },
      {
        id: "rag-dashboard",
        label: "RAG Dashboard",
        icon: "database-zap",
        color: "mint",
        intro: "See which passages were found for a question, and how closely each one matched."
      },
      {
        id: "pipeline",
        label: "Pipeline",
        icon: "workflow",
        color: "sky",
        intro: "An animated view of every stage a document goes through, from file to answer."
      },
      {
        id: "tests",
        label: "Tests",
        icon: "clipboard-check",
        color: "marigold",
        intro: "Quizzes and full tests built from your document, including an adaptive mode."
      },
      {
        id: "progress",
        label: "Progress",
        icon: "trending-up",
        color: "marigold",
        intro: "Your results over time, with the topics that need more work."
      },
      {
        id: "planner",
        label: "Planner",
        icon: "calendar-days",
        color: "pink",
        intro: "A study roadmap and a timetable that fits the days you have."
      },
      {
        id: "agent",
        label: "AI Agent",
        icon: "bot",
        color: "mint",
        intro: "A learning agent that plans a study session and uses the other tools with you."
      },
      {
        id: "settings",
        label: "Settings",
        icon: "settings",
        color: "sky",
        intro: "Add your Groq and Gemini keys, choose models and manage what is saved in this browser."
      }
    ],

    /* AI providers. Model names come from each provider's live list; these are only
       used to choose a starting model from that list and to label it.
       Checked on 25 December 2026 against:
       console.groq.com/docs (models, rate-limits, deprecations)
       ai.google.dev/gemini-api/docs (models, embeddings, pricing) */
    ai: {
      checked: "25 December 2026",
      groq: {
        label: "Groq",
        keyUrl: "https://console.groq.com/keys",
        prefer: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
        free: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
        paid: [],
        /* Free plan: 8,000 tokens a minute, and one request cannot be larger than that. */
        requestTokens: 7600,
        partTokens: 3500
      },
      gemini: {
        label: "Gemini",
        keyUrl: "https://aistudio.google.com/apikey",
        prefer: [
          "gemini-3.5-flash-lite",
          "gemini-3.8-flash",
          "gemini-4-hydrogen",
          "gemini-3.6-flash",
          "gemini-3.1-flash-lite"
        ],
        free: [
          "gemini-helium",
          "gemini-4-hydrogen",
          "gemini-3.8-flash",
          "gemini-3.6-flash",
          "gemini-3.5-flash-lite",
          "gemini-3.1-flash-lite",
          "gemini-3-flash-preview",
          "gemini-2.5-flash-lite",
          "gemini-embedding-2",
          "gemini-embedding-001"
        ],
        paid: ["gemini-4-carbon", "gemini-4-neon", "gemini-3.1-pro-preview"],
        preferEmbedding: ["gemini-embedding-2", "gemini-embedding-001"],
        requestTokens: 60000,
        partTokens: 20000
      },
      embeddingSize: 768
    },

    languages: [
      { id: "en", label: "English", code: "en", dir: "ltr", sample: "The cell is the basic unit of life." },
      { id: "ur", label: "Urdu", code: "ur", dir: "rtl", sample: "خلیہ زندگی کی بنیادی اکائی ہے۔" },
      {
        id: "roman-ur",
        label: "Roman Urdu",
        code: "ur-Latn",
        dir: "ltr",
        sample: "Khaliya zindagi ki bunyadi ikai hai."
      }
    ],

    /* Shown directly in the mobile bottom bar; everything else is behind Menu. */
    mobileTabs: ["dashboard", "library", "chatbot", "tests"]
  };

  SB.getPage = function (id) {
    return (
      SB.config.pages.filter(function (p) {
        return p.id === id;
      })[0] || null
    );
  };

  /* Pages live in /pages, index.html lives one level up. */
  var root = document.documentElement.getAttribute("data-root") || "";
  SB.url = function (id) {
    return id === "home" ? root + "index.html" : root + "pages/" + id + ".html";
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
