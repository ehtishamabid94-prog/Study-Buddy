/* Study Buddy code notes: one simple line for every function that the Code view can show, in each
   language of the website. They are written here, so they never use the free AI limit.

   Every function in SB.code.show() needs its line here: { en, ur, "roman-ur" }. */
(function (SB) {
  "use strict";
  SB.codeNotes = {
    "processor.add": {
      en: "It opens your file, checks what kind it is, and saves it in this browser.",
      ur: "یہ آپ کی فائل کھولتا ہے، اس کی قسم دیکھتا ہے اور اسے اسی براؤزر میں محفوظ کرتا ہے۔",
      "roman-ur":
        "Yeh aap ki file kholta hai, us ki qisam dekhta hai aur usay isi browser mein save karta hai."
    },
    "processor.process": {
      en: "It starts every stage in the right order, from reading to saving.",
      ur: "یہ پڑھنے سے محفوظ کرنے تک ہر مرحلہ صحیح ترتیب سے شروع کرتا ہے۔",
      "roman-ur": "Yeh parhne se save karne tak har stage sahi tarteeb se shuru karta hai."
    },
    "processor.extract": {
      en: "It asks for the text of each page and saves the page as soon as it is read.",
      ur: "یہ ہر صفحے کا متن لیتا ہے اور صفحہ پڑھتے ہی اسے محفوظ کر دیتا ہے۔",
      "roman-ur": "Yeh har page ka text leta hai aur page parhte hi usay save kar deta hai."
    },
    "processor.find": {
      en: "It saves each picture it finds, and counts what was skipped and why.",
      ur: "یہ ہر ملنے والی تصویر محفوظ کرتا ہے اور گنتا ہے کہ کیا چھوڑا گیا اور کیوں۔",
      "roman-ur": "Yeh har milne wali tasveer save karta hai aur ginta hai ke kya chora gaya aur kyun."
    },
    "processor.vision": {
      en: "It sends your pictures to Gemini one by one and saves what Gemini reads in them.",
      ur: "یہ آپ کی تصویریں ایک ایک کر کے Gemini کو بھیجتا ہے اور جو وہ پڑھتا ہے اسے محفوظ کرتا ہے۔",
      "roman-ur":
        "Yeh aap ki tasveerein ek ek kar ke Gemini ko bhejta hai aur jo woh parhta hai usay save karta hai."
    },
    "processor.prepareWith": {
      en: "It gives the text to a background worker for cleaning, chunking and indexing, and saves the results.",
      ur: "یہ متن کو صفائی، ٹکڑوں اور انڈیکس کے لیے پس منظر کے ورکر کو دیتا ہے اور نتیجے محفوظ کرتا ہے۔",
      "roman-ur":
        "Yeh text ko safai, chunks aur index ke liye background worker ko deta hai aur nateeje save karta hai."
    },
    "processor.embed": {
      en: "It sends the chunks in groups of 12 to get embeddings, so the chatbot can search by meaning.",
      ur: "یہ ٹکڑے بارہ بارہ کر کے بھیجتا ہے اور ان کی ایمبیڈنگ لیتا ہے تاکہ چیٹ بوٹ معنی سے تلاش کر سکے۔",
      "roman-ur":
        "Yeh chunks barah barah kar ke bhejta hai aur un ki embeddings leta hai taake chatbot matlab se search kar sake."
    },
    "processor.save": {
      en: "It reads everything back and counts it, to be sure that nothing is missing.",
      ur: "یہ سب کچھ دوبارہ پڑھ کر گنتا ہے تاکہ یقین ہو کہ کچھ رہ نہیں گیا۔",
      "roman-ur": "Yeh sab kuch dobara parh kar ginta hai taake yaqeen ho ke kuch reh nahi gaya."
    },
    "parser.extract": {
      en: "It chooses the right reader for your kind of file.",
      ur: "یہ آپ کی فائل کی قسم کے لیے صحیح ریڈر چنتا ہے۔",
      "roman-ur": "Yeh aap ki file ki qisam ke liye sahi reader chunta hai."
    },
    "parser.pdf": {
      en: "It takes the lines of text from each page of the PDF, with their place on the page.",
      ur: "یہ PDF کے ہر صفحے سے متن کی سطریں اور صفحے پر ان کی جگہ لیتا ہے۔",
      "roman-ur": "Yeh PDF ke har page se text ki lines aur page par un ki jagah leta hai."
    },
    "parser.pptx": {
      en: "It takes the title, text, tables and notes from each slide.",
      ur: "یہ ہر سلائیڈ سے عنوان، متن، جدول اور نوٹس لیتا ہے۔",
      "roman-ur": "Yeh har slide se title, text, tables aur notes leta hai."
    },
    "parser.docx": {
      en: "It turns the Word file into headings, paragraphs, lists and tables.",
      ur: "یہ Word فائل کو سرخیوں، پیراگراف، فہرستوں اور جدولوں میں بدلتا ہے۔",
      "roman-ur": "Yeh Word file ko headings, paragraphs, lists aur tables mein badalta hai."
    },
    "parser.readSheets": {
      en: "It turns each row of a table into text that also names the columns.",
      ur: "یہ جدول کی ہر قطار کو ایسے متن میں بدلتا ہے جس میں کالموں کے نام بھی ہوتے ہیں۔",
      "roman-ur":
        "Yeh table ki har row ko aisay text mein badalta hai jis mein columns ke naam bhi hote hain."
    },
    "pictures.pdf": {
      en: "It looks for pictures and figures on each page of the PDF and takes them out.",
      ur: "یہ PDF کے ہر صفحے پر تصویریں اور شکلیں ڈھونڈ کر نکالتا ہے۔",
      "roman-ur": "Yeh PDF ke har page par tasveerein aur figures dhoond kar nikalta hai."
    },
    "pictures.pptx": {
      en: "It takes the pictures from each slide, with their place on the slide.",
      ur: "یہ ہر سلائیڈ سے تصویریں اور سلائیڈ پر ان کی جگہ لیتا ہے۔",
      "roman-ur": "Yeh har slide se tasveerein aur slide par un ki jagah leta hai."
    },
    "pictures.docx": {
      en: "It takes the pictures out of the Word file and remembers the heading above each one.",
      ur: "یہ Word فائل سے تصویریں نکالتا ہے اور ہر ایک کے اوپر کی سرخی یاد رکھتا ہے۔",
      "roman-ur": "Yeh Word file se tasveerein nikalta hai aur har ek ke upar ki heading yaad rakhta hai."
    },
    "pictures.image": {
      en: "It opens the picture you uploaded and makes a small preview of it.",
      ur: "یہ آپ کی دی ہوئی تصویر کھولتا ہے اور اس کی چھوٹی جھلک بناتا ہے۔",
      "roman-ur": "Yeh aap ki di hui tasveer kholta hai aur us ka chota preview banata hai."
    },
    "rag.clean": {
      en: "It removes page numbers and repeated headers, and joins broken lines into paragraphs.",
      ur: "یہ صفحہ نمبر اور بار بار آنے والی سطریں ہٹاتا ہے اور ٹوٹی سطروں کو پیراگراف میں جوڑتا ہے۔",
      "roman-ur":
        "Yeh page numbers aur baar baar aane wali lines hatata hai aur tooti lines ko paragraphs mein jorta hai."
    },
    "rag.outline": {
      en: "It goes through the text and lists every heading.",
      ur: "یہ متن دیکھ کر ہر سرخی کی فہرست بناتا ہے۔",
      "roman-ur": "Yeh text dekh kar har heading ki list banata hai."
    },
    "rag.chunk": {
      en: "It divides the text into small pieces, called chunks, and ends them at whole sentences.",
      ur: "یہ متن کو چھوٹے ٹکڑوں میں بانٹتا ہے جو پورے جملوں پر ختم ہوتے ہیں۔",
      "roman-ur": "Yeh text ko chotay chunks mein baantta hai jo pooray jumlon par khatam hote hain."
    },
    "rag.buildIndex": {
      en: "It counts which words stand in which chunk, so keyword search is fast.",
      ur: "یہ گنتا ہے کہ کون سا لفظ کس ٹکڑے میں ہے، تاکہ لفظوں کی تلاش تیز ہو۔",
      "roman-ur": "Yeh ginta hai ke kaun sa lafz kis chunk mein hai, taake keyword search tez ho."
    },
    "ai.prepare": {
      en: "It writes the rules for the AI, such as the language and to use only your document.",
      ur: "یہ AI کے لیے اصول لکھتا ہے، جیسے زبان اور یہ کہ صرف آپ کی دستاویز استعمال ہو۔",
      "roman-ur": "Yeh AI ke liye rules likhta hai, jaise zaban aur yeh ke sirf aap ka document istemal ho."
    },
    "ai.text": {
      en: "It chooses who is asked: Groq first, and Gemini if Groq cannot answer.",
      ur: "یہ چنتا ہے کہ کس سے پوچھا جائے: پہلے Groq، اور وہ جواب نہ دے سکے تو Gemini۔",
      "roman-ur": "Yeh chunta hai ke kis se poocha jaye: pehle Groq, aur woh jawab na de sake to Gemini."
    },
    "ai.buildBody": {
      en: "It puts the rules, the question and the settings together into one request.",
      ur: "یہ اصول، سوال اور سیٹنگز کو ملا کر ایک درخواست بناتا ہے۔",
      "roman-ur": "Yeh rules, sawal aur settings ko mila kar ek request banata hai."
    },
    "ai.callOnce": {
      en: "It sends one request over the internet and waits for the answer.",
      ur: "یہ انٹرنیٹ پر ایک درخواست بھیجتا ہے اور جواب کا انتظار کرتا ہے۔",
      "roman-ur": "Yeh internet par ek request bhejta hai aur jawab ka intezar karta hai."
    },
    "ai.readStream": {
      en: "It collects the answer piece by piece, so you can read it while it arrives.",
      ur: "یہ جواب ٹکڑا ٹکڑا جمع کرتا ہے تاکہ آپ اسے آتے آتے پڑھ سکیں۔",
      "roman-ur": "Yeh jawab tukra tukra jama karta hai taake aap usay aate aate parh sakein."
    },
    "ai.condense": {
      en: "It takes notes on each part of a long text first, so it fits into one request.",
      ur: "یہ لمبے متن کے ہر حصے کے نوٹس پہلے بناتا ہے تاکہ وہ ایک درخواست میں آ جائے۔",
      "roman-ur": "Yeh lambay text ke har hissay ke notes pehle banata hai taake woh ek request mein aa jaye."
    },
    "ai.jsonOnce": {
      en: "It checks that the answer has the right form, and asks once more if it does not.",
      ur: "یہ دیکھتا ہے کہ جواب کی شکل صحیح ہے، اور نہ ہو تو ایک بار پھر پوچھتا ہے۔",
      "roman-ur": "Yeh dekhta hai ke jawab ki shakal sahi hai, aur na ho to ek baar phir poochta hai."
    },
    "ai.embedBatch": {
      en: "It sends texts to Gemini and gets a list of numbers for each, which stands for its meaning.",
      ur: "یہ متن Gemini کو بھیجتا ہے اور ہر ایک کے لیے نمبروں کی فہرست لیتا ہے جو اس کا مطلب بتاتی ہے۔",
      "roman-ur":
        "Yeh text Gemini ko bhejta hai aur har ek ke liye numbers ki list leta hai jo us ka matlab batati hai."
    },
    "ai.readPicture": {
      en: "It prepares one picture, asks Gemini what is in it, and checks the answer.",
      ur: "یہ ایک تصویر تیار کرتا ہے، Gemini سے پوچھتا ہے کہ اس میں کیا ہے، اور جواب جانچتا ہے۔",
      "roman-ur":
        "Yeh ek tasveer tayyar karta hai, Gemini se poochta hai ke us mein kya hai, aur jawab check karta hai."
    },
    "ask.receive": {
      en: "It takes your question and checks that there is a document to search.",
      ur: "یہ آپ کا سوال لیتا ہے اور دیکھتا ہے کہ تلاش کے لیے دستاویز موجود ہے۔",
      "roman-ur": "Yeh aap ka sawal leta hai aur dekhta hai ke search ke liye document maujood hai."
    },
    "ask.understand": {
      en: "It works out what your question is about and what kind of answer you need.",
      ur: "یہ سمجھتا ہے کہ سوال کس بارے میں ہے اور آپ کو کیسا جواب چاہیے۔",
      "roman-ur": "Yeh samajhta hai ke sawal kis bare mein hai aur aap ko kaisa jawab chahiye."
    },
    "ask.rewrite": {
      en: "It makes your question complete and adds other words to search for.",
      ur: "یہ آپ کا سوال مکمل کرتا ہے اور تلاش کے لیے دوسرے الفاظ جوڑتا ہے۔",
      "roman-ur": "Yeh aap ka sawal mukammal karta hai aur search ke liye dosray alfaaz jorta hai."
    },
    "ask.retrieve": {
      en: "It searches your chunks by keywords and by meaning, and joins both results.",
      ur: "یہ آپ کے ٹکڑوں میں لفظوں اور معنی دونوں سے تلاش کرتا ہے اور نتیجے ملاتا ہے۔",
      "roman-ur":
        "Yeh aap ke chunks mein keywords aur matlab dono se search karta hai aur nateeje milata hai."
    },
    "ask.rerank": {
      en: "It asks the AI which of the found chunks help most, and keeps the best.",
      ur: "یہ AI سے پوچھتا ہے کہ کون سے ٹکڑے سب سے زیادہ مدد کرتے ہیں، اور بہترین رکھتا ہے۔",
      "roman-ur":
        "Yeh AI se poochta hai ke kaun se chunks sab se zyada madad karte hain, aur behtareen rakhta hai."
    },
    "ask.buildContext": {
      en: "It puts the best chunks together as numbered sources for the answer.",
      ur: "یہ بہترین ٹکڑوں کو نمبر والے ماخذ بنا کر جواب کے لیے جوڑتا ہے۔",
      "roman-ur": "Yeh behtareen chunks ko number wale sources bana kar jawab ke liye jorta hai."
    },
    "ask.generate": {
      en: "It asks the AI to answer from these sources only.",
      ur: "یہ AI سے کہتا ہے کہ صرف انہی ماخذوں سے جواب دے۔",
      "roman-ur": "Yeh AI se kehta hai ke sirf inhi sources se jawab de."
    },
    "ask.verify": {
      en: "It checks every source number in the answer and removes those that do not exist.",
      ur: "یہ جواب کا ہر ماخذ نمبر جانچتا ہے اور جو موجود نہ ہو اسے ہٹا دیتا ہے۔",
      "roman-ur": "Yeh jawab ka har source number check karta hai aur jo maujood na ho usay hata deta hai."
    },
    "summary.generate": {
      en: "It sends your text to the AI, in parts if it is long, and saves the summary with its sources.",
      ur: "یہ آپ کا متن AI کو بھیجتا ہے، لمبا ہو تو حصوں میں، اور خلاصہ ماخذ کے ساتھ محفوظ کرتا ہے۔",
      "roman-ur":
        "Yeh aap ka text AI ko bhejta hai, lamba ho to hisson mein, aur summary sources ke saath save karta hai."
    },
    "summary.findWords": {
      en: "It asks for the most important terms and keeps only those that really stand in your text.",
      ur: "یہ سب سے اہم الفاظ مانگتا ہے اور صرف وہ رکھتا ہے جو واقعی آپ کے متن میں ہیں۔",
      "roman-ur": "Yeh sab se aham terms mangta hai aur sirf woh rakhta hai jo waqai aap ke text mein hain."
    },
    "summary.explain": {
      en: "It asks the AI to say one point again in simpler words.",
      ur: "یہ AI سے کہتا ہے کہ ایک نکتہ آسان الفاظ میں دوبارہ بتائے۔",
      "roman-ur": "Yeh AI se kehta hai ke ek point aasan alfaaz mein dobara bataye."
    },
    "flashcards.make": {
      en: "It asks for cards in small groups and leaves out repeated and unusable ones.",
      ur: "یہ کارڈ چھوٹے گروپوں میں مانگتا ہے اور دہرائے ہوئے یا بیکار کارڈ چھوڑ دیتا ہے۔",
      "roman-ur": "Yeh cards chotay groups mein mangta hai aur dohraye hue ya bekaar cards chor deta hai."
    },
    "mindmap.generate": {
      en: "It asks for the main topics and joins them into one map.",
      ur: "یہ بڑے موضوع مانگتا ہے اور انہیں ایک نقشے میں جوڑتا ہے۔",
      "roman-ur": "Yeh baray topics mangta hai aur unhein ek map mein jorta hai."
    },
    "mindmap.expand": {
      en: "It asks for more detail under one topic of your map.",
      ur: "یہ آپ کے نقشے کے ایک موضوع کی مزید تفصیل مانگتا ہے۔",
      "roman-ur": "Yeh aap ke map ke ek topic ki mazeed tafseel mangta hai."
    },
    "slides.plan": {
      en: "It asks the AI for an outline, so you can check it before any slide is written.",
      ur: "یہ AI سے خاکہ مانگتا ہے تاکہ سلائیڈ لکھنے سے پہلے آپ اسے دیکھ سکیں۔",
      "roman-ur": "Yeh AI se outline mangta hai taake slides likhne se pehle aap usay dekh sakein."
    },
    "slides.write": {
      en: "It writes the slides, up to four at a time, and saves each group.",
      ur: "یہ ایک وقت میں چار تک سلائیڈیں لکھتا ہے اور ہر گروپ محفوظ کرتا ہے۔",
      "roman-ur": "Yeh ek waqt mein chaar tak slides likhta hai aur har group save karta hai."
    },
    "quiz.write": {
      en: "It asks for questions, checks each one, and keeps those that pass.",
      ur: "یہ سوال مانگتا ہے، ہر ایک جانچتا ہے اور صحیح والے رکھتا ہے۔",
      "roman-ur": "Yeh sawal mangta hai, har ek check karta hai aur sahi wale rakhta hai."
    },
    "quiz.second": {
      en: "It lets the AI answer each question from its source, and drops questions whose answer does not match.",
      ur: "یہ AI سے ہر سوال کا جواب ماخذ سے لیتا ہے اور جن کا جواب نہ ملے وہ سوال نکال دیتا ہے۔",
      "roman-ur":
        "Yeh AI se har sawal ka jawab source se leta hai aur jin ka jawab na milay woh sawal nikal deta hai."
    },
    "quiz.gradeShort": {
      en: "It compares your short answers with the grading points and gives marks for each point.",
      ur: "یہ آپ کے مختصر جوابوں کا نمبروں کے نکات سے موازنہ کرتا ہے اور ہر نکتے کے نمبر دیتا ہے۔",
      "roman-ur":
        "Yeh aap ke mukhtasar jawabon ka marking points se muqabla karta hai aur har point ke marks deta hai."
    },
    "revise.explain": {
      en: "It looks for the likely reason behind your wrong answers.",
      ur: "یہ آپ کے غلط جوابوں کے پیچھے ممکنہ وجہ ڈھونڈتا ہے۔",
      "roman-ur": "Yeh aap ke ghalat jawabon ke peeche mumkina wajah dhoondta hai."
    },
    "revise.create": {
      en: "It writes a short lesson for one weak topic and keeps only what your document supports.",
      ur: "یہ ایک کمزور موضوع کا چھوٹا سبق لکھتا ہے اور صرف وہ رکھتا ہے جو آپ کی دستاویز میں ہے۔",
      "roman-ur":
        "Yeh ek kamzor topic ka chota sabaq likhta hai aur sirf woh rakhta hai jo aap ke document mein hai."
    },
    "planner.draft": {
      en: "It asks for study stages and connects their topics to your documents.",
      ur: "یہ پڑھائی کے مرحلے مانگتا ہے اور ان کے موضوع آپ کی دستاویزوں سے جوڑتا ہے۔",
      "roman-ur": "Yeh parhai ke stages mangta hai aur un ke topics aap ke documents se jorta hai."
    },
    "planner.schedule": {
      en: "It tries several ways to fit your topics into your free time, without any AI.",
      ur: "یہ AI کے بغیر، آپ کے موضوع فارغ وقت میں بٹھانے کے کئی طریقے آزماتا ہے۔",
      "roman-ur": "Yeh AI ke baghair, aap ke topics free time mein bithane ke kai tareeqay azmata hai."
    },
    "crawl.summarise": {
      en: "It picks excerpts from the whole document and asks for a short description.",
      ur: "یہ پوری دستاویز سے اقتباس چنتا ہے اور ایک مختصر تعارف مانگتا ہے۔",
      "roman-ur": "Yeh pooray document se hissay chunta hai aur ek mukhtasar description mangta hai."
    },
    "chat.better": {
      en: "It asks for four questions that your document can answer.",
      ur: "یہ چار ایسے سوال مانگتا ہے جن کا جواب آپ کی دستاویز میں ہے۔",
      "roman-ur": "Yeh chaar aisay sawal mangta hai jin ka jawab aap ke document mein hai."
    },
    "agent.run": {
      en: "It reads your progress and plans, finds what matters, and suggests changes.",
      ur: "یہ آپ کی پیش رفت اور منصوبے پڑھتا ہے، اہم باتیں ڈھونڈتا ہے اور تبدیلیاں تجویز کرتا ہے۔",
      "roman-ur":
        "Yeh aap ki progress aur plans parhta hai, aham baatein dhoondta hai aur changes suggest karta hai."
    },
    "agent.create_flashcards": {
      en: "It makes flashcards for the topic that the agent suggested.",
      ur: "یہ ایجنٹ کے تجویز کیے ہوئے موضوع کے فلیش کارڈ بناتا ہے۔",
      "roman-ur": "Yeh agent ke suggest kiye hue topic ke flashcards banata hai."
    },
    "settings.send": {
      en: "It sends your test question to the AI and shows the answer.",
      ur: "یہ آپ کا آزمائشی سوال AI کو بھیجتا ہے اور جواب دکھاتا ہے۔",
      "roman-ur": "Yeh aap ka test sawal AI ko bhejta hai aur jawab dikhata hai."
    }
  };
  SB.codeNotes.question = {
    en: "What is this code doing?",
    ur: "یہ کوڈ کیا کر رہا ہے؟",
    "roman-ur": "Yeh code kya kar raha hai?"
  };
  /* The function that does the work of a stage, for runs from before the Code view. */
  SB.codeNotes.stages = {
    document: "processor.process",
    read: "processor.add",
    extract: "processor.extract",
    pictures: "processor.find",
    vision: "processor.vision",
    clean: "rag.clean",
    headings: "rag.outline",
    chunk: "rag.chunk",
    index: "rag.buildIndex",
    embed: "processor.embed",
    save: "processor.save",
    query: "ask.receive",
    understand: "ask.understand",
    rewrite: "ask.rewrite",
    retrieve: "ask.retrieve",
    rerank: "ask.rerank",
    context: "ask.buildContext",
    answer: "ask.generate",
    verify: "ask.verify",
    use: "ai.prepare",
    generate: "ai.callOnce"
  };
})((window.StudyBuddy = window.StudyBuddy || {}));
