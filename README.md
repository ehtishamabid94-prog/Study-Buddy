# Study Buddy

A study website that reads your own notes and turns them into summaries, flashcards, mindmaps, slides, tests, a timetable and a chatbot. It runs in your browser. There is no account, no server and nothing to install.

## Start

1. Extract the whole zip. Do not open it from inside the zip.
2. Double click `index.html`. Use Google Chrome on a computer.
3. Open **Settings**, paste your free Groq and Gemini keys, and press **Save**, then **Test connection** for each.
4. Open **Library** and add a document. Then use any page from the menu.

You need the internet for AI features, and the first time you open each type of file. Notes in TXT, MD and HTML can be added offline.

### Which key does what

| Key | Used for | Without it |
|---|---|---|
| Groq | Text: summaries, cards, chat, tests | Gemini writes the text instead |
| Gemini | Search by meaning, scanned pages, pictures inside documents, backup for text | Search by keywords still works. Pictures are saved and shown, and wait until you add a key |
| None | | Reading files, keyword search, studying saved cards, progress, timetable and the agent's fixed rules still work |

## The pages

| Page | What it does |
|---|---|
| Dashboard | Today's plan, cards due, next exam, mastery, recent documents |
| Library | Add, read, rename and delete documents |
| Crawling | Shows live how a document and its pictures are read, with a report and replay |
| Summary | Quick or detailed summary, every point linked to its page |
| Flashcards | Decks with spaced repetition |
| Mindmap | A map you can edit and save as PNG or SVG |
| Slides | An editable presentation, with a PowerPoint download |
| Chatbot | Answers only from your documents, with sources |
| RAG Dashboard | The nine stages behind an answer |
| Pipeline | An animated diagram, with a demo or your own document |
| Tests | Quizzes and timed tests, with grading |
| Progress | Mastery by topic, gaps and revision sessions |
| Planner | Roadmap and timetable, with a calendar file |
| AI Agent | Suggests changes to your plan. You accept, edit or undo them |
| Settings | Keys, models, 4 themes, language, backup |

## Pictures inside documents

- Study Buddy takes pictures out of PDF, PowerPoint and Word files, and saves them with their page and place.
- If a file has more than 5 pictures, it asks first: read all, choose, or skip. Each picture uses one Gemini request.
- What Gemini reads becomes a chunk marked "From a picture". Summaries, tests and the chatbot can use it, and its citation opens the picture.
- A figure drawn with lines and shapes in a PDF is saved as an image of the whole page.
- EMF, WMF and TIFF pictures cannot be shown in a browser, and charts drawn by PowerPoint itself are not pictures. Save such a file as PDF and upload that.
- For documents from before this feature, press **Find pictures** in the Library. Your summaries, flashcards and results stay.

## The code view

The Crawling panel can show the real code while it works. Choose **Document**, **Code** or **Both** at the top of the panel. A phone has two tabs.

- The code is the source text of the functions that are loaded in your browser, with file name and line numbers. It is not a copy.
- The marked block is the one that has just reported. Study Buddy does not know the exact line that runs at a moment, so it does not pretend to.
- Fast code is never slowed down. Use the step list, the arrows or **Slow replay** afterwards.
- Click a line in the Activity log to open the code that wrote it.
- For AI requests you see the code, the model and the prompt. The thinking of the model happens on the provider's server.
- Keys are taken out of everything that is shown or saved here.

If you change or add code: read the top of `js/shared/code.js`. Every function that can be shown needs checkpoints and one line in `js/shared/codenotes.js`.

## Your data and your keys

- Everything is saved in this browser only. Clearing Chrome's site data deletes it, so use **Settings, Export my data** now and then.
- Keys are saved **without encryption**, and are sent only to Groq or Google. They are never in an export or in this folder.
- **Important:** when a website is opened from a folder, Chrome lets other HTML files opened from the same computer read its storage. Do not open HTML files you do not trust, and never save keys on a shared computer. If a key may have been seen, delete it on the Groq or Google website.
- AI features send parts of your document to Groq or Google. Google says it may use text sent on its free plan to improve its products, so do not upload private documents.
- An export holds your documents and answers. Share it only with people you trust.

## Limits

- One file can be up to 100 MB. A 100-page PDF takes a few seconds to read, plus the time Gemini needs for embeddings.
- Only the first 20,000 rows of a spreadsheet sheet are read.
- Old `.doc` and `.ppt` files must be saved as `.docx` or `.pptx` first.
- Free AI plans have limits per minute and per day. Study Buddy waits and shows a countdown, or tells you that the daily limit is used up.
- AI answers can be wrong. Open the source links to check them.
- The agent works only while Study Buddy is open. It sends no reminders when it is closed.

## If something goes wrong

| Problem | Try this |
|---|---|
| "did not accept this API key" | Copy the key again, without spaces, into the right box |
| "daily free limit is used up" | Wait until the next day, or choose another model in Settings |
| "could not be downloaded" | Check your internet connection or ad blocker, then press Try again |
| A document says "Needs attention" | Open it. The message says what is missing, usually a Gemini key or a password |
| My documents are gone | Use the same browser and the same Chrome profile. Import your last backup in Settings |

## For developers

Plain HTML, CSS and JavaScript in classic script tags. No build step.

- `index.html`: Home page
- `pages/`: one HTML file per app page
- `css/styles.css`: the one shared stylesheet (colours and sizes are variables at the top)
- `js/shared/config.js`: list of pages, AI models and database name
- `js/shared/icons.js`: the Lucide 1.96.0 icons in use (ISC licence)
- `js/shared/theme.js`: the 4 themes (colours are at the top of `styles.css`)
- `js/shared/ai.js`: the only file that talks to Groq and Gemini; usage notes are at the top
- `js/shared/events.js`: the shared event system; every processing stage reports here
- `js/shared/parser.js`: reads PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, HTML and pictures
- `js/shared/rag.js`: cleaning, chunking and the keyword index
- `js/shared/heavy.js`: runs cleaning, chunking, indexing and spreadsheets in a background worker
- `js/shared/code.js`: finds the real source of functions and records checkpoints, also from the background worker
- `js/shared/codenotes.js`: "What is this code doing?" in English, Urdu and Roman Urdu
- `js/shared/codeview.js`: the code view in the Crawling panel
- `js/shared/picturefind.js`: takes pictures out of PDF, PPTX and DOCX files
- `js/shared/pictures.js`: thumbnails, large picture, chooser and picture viewer
- `js/shared/processor.js`: runs each document through all stages and resumes interrupted work
- `js/shared/crawl.js`: turns events into the live view, the replay and the crawl report
- `js/shared/panel.js`: the Crawling panel and split screen
- `js/shared/source.js`: numbered passages, citations and the source viewer
- `js/shared/docx.js`: writes Word files
- `js/shared/cards.js`: flashcard storage, spaced repetition and review history
- `js/shared/ask.js`: the question pipeline (RAG), one function per stage, with events and a saved trace
- `js/shared/chat.js`: saved chats and the chat view, used by the Chatbot page and the floating button
- `js/shared/chatbutton.js`: the floating chatbot button
- `js/shared/mastery.js`: mastery scores, gaps, streak and what to study next, all without AI
- `js/shared/adaptive.js`: the next question of an adaptive quiz
- `js/shared/revise.js`: likely misunderstandings and revision sessions
- `js/shared/planner.js`: roadmaps, coverage, the scheduler and the calendar file. Dates and times are worked out in code
- `js/shared/calendar.js`: draws a week or month and handles dragging
- `js/shared/agent.js`: the learning agent: its loop, tools, suggestions and undo
- `js/shared/agentwatch.js`: on every page, notices when the agent should look again
- `js/shared/today.js`: "Today's plan" on the Dashboard and the AI Agent page
- `js/shared/quiz.js`: questions, their checks, grading and attempts
- `js/shared/pipescene.js`: the animated diagram of the Pipeline page, drawn as a function of time
- `js/shared/slidekit.js`: slide themes and layouts, used by the preview, present mode and the PowerPoint file
- `js/shared/maplayout.js`: mindmap layout without overlaps, colours, PNG and SVG export
- `js/shared/db.js`: the only file that talks to IndexedDB
- `js/shared/ui.js`: text escaping, empty/loading/error/success panels, dialogs and messages
- `js/shared/layout.js`: sidebar, top bar, document selector, mobile bar and menu
- `js/pages/`: one script per page

Rules for new code:

- Pass every text from a document, a file name or the AI through `StudyBuddy.ui.escape()` before it goes into HTML.
- Send AI requests through `js/shared/ai.js`, with the document in `document` and never inside `prompt`.
- Report AI work with `StudyBuddy.events.run()`, so it shows in the Crawling panel. The notes are at the top of `js/shared/events.js`.
- If you save a new kind of text, add its field name to `TEXT` in `js/shared/db.js`. Other fields have HTML characters replaced when a backup is imported.

Libraries load from a CDN only when they are needed: pdf.js 3.11.174, mammoth 1.13.1, JSZip 3.10.2, SheetJS 0.20.3 and PptxGenJS 4.0.1. Chrome checks the fingerprint of the main file of each one except SheetJS, which runs in a worker without access to the saved data. Fonts come from jsDelivr with pinned versions. Offline, system fonts are used.

## Step log
- Step 1: brief and rules agreed
- Step 2: Home page, shared app layout, 15 linked pages (features not built yet)
- Step 3: Settings page, themes, AI language, backup, shared AI service
- Step 4: Library page and document processing engine
- Step 5: Crawling panel, crawl reports, replay and history
- Step 6: Summary page with citations, keywords, explanations and Word download
- Step 7: Flashcards page with decks, study mode and CSV export
- Step 8: Mindmap page with an interactive drawing, editing and export
- Step 9: Slides page with an outline to approve, an editor, present mode and a PowerPoint download
- Step 10: Chatbot page, the full question pipeline and a floating chatbot button
- Step 11: RAG dashboard with nine stages, a time chart and replay of saved questions
- Step 12: Pipeline page, an animated diagram from document to answer
- Step 13: Tests page with quizzes, timed tests, grading, saved attempts and printed papers
- Step 14: Progress page, mastery scores, learning gaps, revision sessions and the adaptive quiz
- Step 15: Planner page with roadmaps, a scheduler, week and month views, calendar file and print
- Step 16: AI Agent page and Dashboard
- Step 17: Full review: security, speed, failures, keyboard, contrast and README
- Step 17A: Pictures inside documents: finding, reading, chunks, citations, Crawling panel and Find pictures
- Step 17B: Code view: the real code that runs, with live values, step list and slow replay
