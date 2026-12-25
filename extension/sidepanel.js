const STORAGE_NOTES_KEY = "cpa_saved_notes";
const STORAGE_API_KEY = "gemini_api_key";
const STORAGE_MODEL_KEY = "gemini_model";
const STORAGE_TUTOR_VOICE = "tutor_voice_uri";
const STORAGE_STUDENT_VOICE = "student_voice_uri";
const STORAGE_DOWNLOAD_FOLDER = "download_folder";
const MAX_INPUT_CHARS = 30000;

const SYSTEM_PROMPT = `You are an expert CPA (Certified Public Accountant) tutor who explains complex accounting, auditing, tax, and business concepts in Simple Technical English.

Rules:
- Use short, clear sentences and plain everyday words.
- Keep official CPA terms, but define each term immediately in simple words.
- Make analogies relatable to everyday life (e.g., coffee shop, home rent, savings jar, gym membership).
- Carefully inspect any attached page screenshot for images, illustrations, diagrams, flowcharts, tables, and formulas. Explain every visual step-by-step and break every formula down into plain words with a short numeric example.
- Focus on what actually matters for passing the CPA exam.
- Return ONLY valid JSON matching the requested schema. Do not wrap in markdown fences.`;

const statusBadge = document.getElementById("statusBadge");
const statusMessage = document.getElementById("statusMessage");
const voiceModeEl = document.getElementById("voiceMode");
const includeVisualsEl = document.getElementById("includeVisuals");
const summarizeBtn = document.getElementById("summarizeBtn");
const refreshBtn = document.getElementById("refreshBtn");
const resultContainer = document.getElementById("resultContainer");
const visualsCard = document.getElementById("visualsCard");
const visualsList = document.getElementById("visualsList");
const examplesSummaryCard = document.getElementById("examplesSummaryCard");
const examplesSummaryText = document.getElementById("examplesSummaryText");
const playExamplesBtn = document.getElementById("playExamplesBtn");
const stopExamplesBtn = document.getElementById("stopExamplesBtn");

const tabSummary = document.getElementById("tabSummary");
const tabHistory = document.getElementById("tabHistory");
const tabSettings = document.getElementById("tabSettings");
const summaryView = document.getElementById("summaryView");
const historyView = document.getElementById("historyView");
const settingsView = document.getElementById("settingsView");

const reloadHistoryBtn = document.getElementById("reloadHistoryBtn");
const historyList = document.getElementById("historyList");

const geminiApiKeyInput = document.getElementById("geminiApiKey");
const geminiModelSelect = document.getElementById("geminiModel");
const tutorVoiceSelect = document.getElementById("tutorVoiceSelect");
const studentVoiceSelect = document.getElementById("studentVoiceSelect");
const downloadFolderInput = document.getElementById("downloadFolderInput");
const previewVoicesBtn = document.getElementById("previewVoicesBtn");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const settingsMessage = document.getElementById("settingsMessage");

const playBtn = document.getElementById("playBtn");
const pauseBtn = document.getElementById("pauseBtn");
const stopBtn = document.getElementById("stopBtn");
const nowSpeaking = document.getElementById("nowSpeaking");
const turnCounter = document.getElementById("turnCounter");
const downloadPdfBtn = document.getElementById("downloadPdfBtn");
const downloadScriptBtn = document.getElementById("downloadScriptBtn");

let currentNote = null;
let currentScript = [];
let currentVoiceMode = "conversation";
let currentSpeed = 1;
let speechIndex = 0;
let isPlaying = false;
let isPaused = false;

function setStatus(text, isError = false) {
  statusMessage.textContent = text;
  statusMessage.classList.toggle("error", isError);
}

function setSettingsMessage(text, isError = false) {
  settingsMessage.textContent = text;
  settingsMessage.classList.toggle("error", isError);
}

let savedTutorVoiceUri = "auto";
let savedStudentVoiceUri = "auto";
let savedDownloadFolder = "CPA/FRA";

async function getSettings() {
  const data = await chrome.storage.local.get([
    STORAGE_API_KEY,
    STORAGE_MODEL_KEY,
    STORAGE_TUTOR_VOICE,
    STORAGE_STUDENT_VOICE,
    STORAGE_DOWNLOAD_FOLDER,
  ]);
  const stored = (data[STORAGE_MODEL_KEY] || "").trim();
  const model =
    !stored || stored === "gemini-2.0-flash" || stored === "gemini-2.5-flash"
      ? "gemini-3.5-flash-lite"
      : stored;
  return {
    apiKey: (data[STORAGE_API_KEY] || "").trim(),
    model,
    tutorVoiceUri: (data[STORAGE_TUTOR_VOICE] || "auto").trim(),
    studentVoiceUri: (data[STORAGE_STUDENT_VOICE] || "auto").trim(),
    downloadFolder: (data[STORAGE_DOWNLOAD_FOLDER] || "CPA/FRA").trim(),
  };
}

async function refreshBadge() {
  const { apiKey, model, tutorVoiceUri, studentVoiceUri, downloadFolder } =
    await getSettings();
  savedTutorVoiceUri = tutorVoiceUri;
  savedStudentVoiceUri = studentVoiceUri;
  savedDownloadFolder = downloadFolder || "CPA/FRA";
  geminiApiKeyInput.value = apiKey;
  geminiModelSelect.value = model;
  if (downloadFolderInput) downloadFolderInput.value = savedDownloadFolder;
  populateVoiceSelects();
  if (apiKey) {
    statusBadge.textContent = "Ready";
    statusBadge.className = "badge badge-ok";
  } else {
    statusBadge.textContent = "Add API Key";
    statusBadge.className = "badge badge-err";
    setStatus("Open Settings tab and paste your free Gemini API key.", true);
  }
}

async function loadSavedNotes() {
  const data = await chrome.storage.local.get([STORAGE_NOTES_KEY]);
  return Array.isArray(data[STORAGE_NOTES_KEY]) ? data[STORAGE_NOTES_KEY] : [];
}

async function saveNoteToStorage(note) {
  const notes = await loadSavedNotes();
  const idx = notes.findIndex(
    (n) => n.url === note.url && n.voice_mode === note.voice_mode
  );
  if (idx >= 0) {
    notes.splice(idx, 1);
  }
  notes.unshift(note);
  await chrome.storage.local.set({ [STORAGE_NOTES_KEY]: notes.slice(0, 100) });
  return note;
}

async function findCachedNote(url, voiceMode) {
  const notes = await loadSavedNotes();
  return notes.find((n) => n.url === url && n.voice_mode === voiceMode) || null;
}

async function extractActiveTabContent() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    throw new Error("No active browser tab found.");
  }

  const tabUrl = tab.url || "";
  if (tabUrl && !/^https?:\/\//i.test(tabUrl)) {
    throw new Error(
      "This page cannot be read (try an http:// or https:// CPA study webpage)."
    );
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    func: () => {
      const selected = (window.getSelection?.()?.toString() || "").trim();
      if (selected.length >= 30) {
        return {
          url: window.location.href,
          title: document.title || "",
          content: selected,
          isSelection: true,
        };
      }

      const extractFrom = (el) => {
        if (!el) return "";
        const clone = el.cloneNode(true);
        clone
          .querySelectorAll("script, style, noscript, svg, canvas, iframe")
          .forEach((node) => node.remove());
        if (el === document.body) {
          clone
            .querySelectorAll("nav, footer, aside")
            .forEach((node) => node.remove());
        }
        return (clone.textContent || "")
          .replace(/[ \t]+/g, " ")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      };

      const candidates = [
        document.querySelector("article"),
        document.querySelector("main"),
        document.body,
      ];

      let bestText = "";
      for (const candidate of candidates) {
        const txt = extractFrom(candidate);
        if (txt.length > bestText.length) {
          bestText = txt;
        }
        if (bestText.length >= 150) break;
      }

      if (bestText.length < 30 && document.body) {
        bestText = (document.body.innerText || "").trim();
      }

      return {
        url: window.location.href,
        title: document.title || "",
        content: bestText,
        isSelection: false,
      };
    },
  });

  const frameResults = (results || []).map((r) => r?.result).filter(Boolean);
  const selectedFrame = frameResults.find((f) => f.isSelection);
  if (selectedFrame) {
    return {
      url: tab.url || selectedFrame.url,
      title: tab.title || selectedFrame.title || "CPA Topic",
      content: selectedFrame.content,
    };
  }

  // Combine unique non-trivial text blocks from top frame + embedded iframes
  const seen = new Set();
  const chunks = [];
  for (const frame of frameResults) {
    const txt = (frame.content || "").trim();
    if (txt.length >= 20 && !seen.has(txt)) {
      seen.add(txt);
      chunks.push(txt);
    }
  }

  return {
    url: tab.url || frameResults[0]?.url || "",
    title: tab.title || frameResults[0]?.title || "CPA Topic",
    content: chunks.join("\n\n").trim(),
  };
}

function buildUserPrompt(title, url, content, voiceMode) {
  const clipped = content.slice(0, MAX_INPUT_CHARS);
  const scriptInstructions =
    voiceMode === "lecturer"
      ? 'Create an audio script of 4 to 8 short spoken segments with "speaker": "lecturer". Use a warm, calm, clear tone like a helpful professor explaining the topic with one analogy.'
      : 'Create a natural 2-person podcast conversation of 8 to 12 short turns alternating between "speaker": "tutor" and "speaker": "student". The student asks realistic beginner questions and the tutor answers simply with an analogy and an exam tip.';

  return `Summarize the following CPA study webpage into JSON.

Page Title: ${title}
Page URL: ${url}
Voice Mode: ${voiceMode}
Audio Script Instructions: ${scriptInstructions}

Required JSON schema:
{
  "title": "Clean short topic title",
  "tldr": "One clear paragraph in Simple Technical English summarizing the topic.",
  "visuals_and_formulas": [
    {"type": "formula | flowchart | diagram | image | table", "name": "Short label", "explanation": "Plain-English step-by-step explanation or formula breakdown with a quick example"}
  ],
  "key_concepts": [
    {"term": "Term name", "explanation": "Short plain-English explanation"}
  ],
  "analogies": [
    {"concept": "Concept name", "analogy": "Everyday analogy", "example": "Short concrete numeric or practical example"}
  ],
  "examples_summary": "A clear, easy-to-listen summary (4-6 short sentences) walking through the best concrete example(s) and numeric takeaway from this topic in plain English.",
  "exam_tips": ["Practical CPA exam tip or common trap to avoid"],
  "flashcards": [
    {"question": "Short recall question", "answer": "Short clear answer"}
  ],
  "script": [
    {"speaker": "tutor", "text": "Spoken line with no markdown or bullet symbols"}
  ]
}

If the page or screenshot has images, illustrations, flowcharts, diagrams, or formulas, make sure to explain them in "visuals_and_formulas" AND briefly mention the key ones in "script". If there are none, return an empty array [].

Webpage Content:
${clipped}`;
}

async function captureTabScreenshot() {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(null, {
      format: "jpeg",
      quality: 75,
    });
    if (!dataUrl || !dataUrl.includes(",")) return null;
    return {
      mimeType: "image/jpeg",
      data: dataUrl.split(",")[1],
    };
  } catch {
    return null;
  }
}

function extractJson(rawText) {
  let text = (rawText || "").trim();
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  return JSON.parse(text);
}

async function callGeminiDirect({
  apiKey,
  model,
  title,
  url,
  content,
  voiceMode,
  screenshot,
}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts = [{ text: buildUserPrompt(title, url, content, voiceMode) }];
  if (screenshot && screenshot.data) {
    parts.push({
      inlineData: {
        mimeType: screenshot.mimeType,
        data: screenshot.data,
      },
    });
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [
        {
          role: "user",
          parts,
        },
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini API error (${res.status})`;
    throw new Error(msg);
  }

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini returned an empty response. Try again.");
  }

  const parsed = extractJson(rawText);
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.script)) {
    throw new Error("AI response was missing the audio script. Try again.");
  }
  return parsed;
}

// --- Built-in Multi-Voice Speech Synthesis ---

function scoreVoice(voice, preferredLang) {
  const name = (voice.name || "").toLowerCase();
  const lang = (voice.lang || "").toLowerCase();
  let score = 0;

  if (lang === preferredLang) score += 40;
  else if (lang.startsWith(preferredLang.slice(0, 2))) score += 15;

  // Strongly prefer modern human-sounding neural/natural voices over old SAPI5 desktop voices
  if (name.includes("natural")) score += 60;
  if (name.includes("neural")) score += 55;
  if (name.includes("online")) score += 45;
  if (name.includes("google")) score += 35;
  if (name.includes("natasha") || name.includes("william") || name.includes("aria") || name.includes("jenny") || name.includes("guy")) {
    score += 15;
  }
  if (name.includes("desktop") || name.includes("david") || name.includes("zira") || name.includes("mark")) {
    score -= 20;
  }
  return score;
}

function getEnglishVoices() {
  const voices = window.speechSynthesis.getVoices() || [];
  const english = voices.filter((v) => /^en(-|_)/i.test(v.lang));
  return english.length ? english : voices;
}

function populateVoiceSelects() {
  if (!tutorVoiceSelect || !studentVoiceSelect) return;
  const voices = getEnglishVoices();
  const sortedForTutor = [...voices].sort(
    (a, b) => scoreVoice(b, "en-au") - scoreVoice(a, "en-au")
  );
  const sortedForStudent = [...voices].sort(
    (a, b) => scoreVoice(b, "en-au") - scoreVoice(a, "en-au")
  );

  const fill = (selectEl, list, savedUri, autoLabel) => {
    selectEl.innerHTML = "";
    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = autoLabel;
    selectEl.appendChild(autoOpt);
    list.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      selectEl.appendChild(opt);
    });
    selectEl.value = list.some((v) => v.voiceURI === savedUri) ? savedUri : "auto";
  };

  fill(
    tutorVoiceSelect,
    sortedForTutor,
    savedTutorVoiceUri,
    "Auto (Best Natural en-AU Voice)"
  );
  fill(
    studentVoiceSelect,
    sortedForStudent,
    savedStudentVoiceUri,
    "Auto (2nd Best Natural en-AU Voice)"
  );
}

if (typeof window !== "undefined" && window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = populateVoiceSelects;
}

function pickVoice(speaker, voiceMode) {
  const pool = getEnglishVoices();
  if (!pool.length) return null;

  const isStudent = voiceMode === "conversation" && speaker === "student";
  const selectedUri = isStudent ? savedStudentVoiceUri : savedTutorVoiceUri;
  if (selectedUri && selectedUri !== "auto") {
    const manual = pool.find((v) => v.voiceURI === selectedUri);
    if (manual) return manual;
  }

  if (isStudent) {
    const tutorVoice = pickVoice("tutor", "lecturer");
    const sorted = [...pool].sort(
      (a, b) => scoreVoice(b, "en-au") - scoreVoice(a, "en-au")
    );
    const different = sorted.find((v) => !tutorVoice || v.voiceURI !== tutorVoice.voiceURI);
    return different || sorted[0];
  }

  // Tutor / Lecturer: prefer Australian English Natural/Neural voice first
  const sorted = [...pool].sort(
    (a, b) => scoreVoice(b, "en-au") - scoreVoice(a, "en-au")
  );
  return sorted[0];
}

function stopSpeech() {
  isPlaying = false;
  isPaused = false;
  speechIndex = 0;
  window.speechSynthesis.cancel();
  nowSpeaking.textContent = "Ready to play.";
  turnCounter.textContent = currentScript.length
    ? `0 / ${currentScript.length}`
    : "";
}

function speakNextTurn() {
  if (!isPlaying) return;
  if (speechIndex >= currentScript.length) {
    isPlaying = false;
    isPaused = false;
    speechIndex = 0;
    nowSpeaking.textContent = "Finished playing.";
    turnCounter.textContent = `${currentScript.length} / ${currentScript.length}`;
    return;
  }

  const turn = currentScript[speechIndex];
  const speaker = (turn.speaker || "tutor").toLowerCase();
  const text = (turn.text || "").trim();
  if (!text) {
    speechIndex += 1;
    speakNextTurn();
    return;
  }

  const utter = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(speaker, currentVoiceMode);
  if (voice) utter.voice = voice;
  utter.rate = currentSpeed;
  // Keep pitch natural (1.0) so voices don't sound robotic; only shift slightly if only 1 voice exists
  const tutorVoice = pickVoice("tutor", "lecturer");
  const studentVoice = pickVoice("student", "conversation");
  if (
    currentVoiceMode === "conversation" &&
    tutorVoice &&
    studentVoice &&
    tutorVoice.voiceURI === studentVoice.voiceURI
  ) {
    utter.pitch = speaker === "student" ? 1.08 : 0.97;
  } else {
    utter.pitch = 1.0;
  }

  nowSpeaking.textContent = `${speaker.toUpperCase()}: ${text.slice(0, 80)}${
    text.length > 80 ? "…" : ""
  }`;
  turnCounter.textContent = `${speechIndex + 1} / ${currentScript.length}`;

  utter.onend = () => {
    if (!isPlaying) return;
    speechIndex += 1;
    setTimeout(speakNextTurn, 250);
  };
  utter.onerror = () => {
    if (!isPlaying) return;
    isPlaying = false;
    nowSpeaking.textContent = "Audio playback stopped.";
  };

  window.speechSynthesis.speak(utter);
}

function playSpeech() {
  if (!currentScript.length) {
    nowSpeaking.textContent = "No script to play yet.";
    return;
  }
  if (isPaused && window.speechSynthesis.paused) {
    isPaused = false;
    isPlaying = true;
    window.speechSynthesis.resume();
    return;
  }
  window.speechSynthesis.cancel();
  isPlaying = true;
  isPaused = false;
  if (speechIndex >= currentScript.length) {
    speechIndex = 0;
  }
  speakNextTurn();
}

function pauseSpeech() {
  if (isPlaying && !isPaused) {
    isPaused = true;
    window.speechSynthesis.pause();
    nowSpeaking.textContent = "Paused.";
  }
}

function renderNote(note) {
  stopSpeech();
  currentNote = note;
  const summary = note.summary || {};
  currentScript = Array.isArray(note.script) ? note.script : [];
  currentVoiceMode = note.voice_mode || "conversation";

  document.getElementById("topicTitle").textContent = summary.title || note.title;
  const cachedTag = note.cached ? "Loaded from Chrome" : "Saved in Chrome";
  const modeLabel =
    currentVoiceMode === "lecturer" ? "Lecturer" : "2-Person Conversation";
  document.getElementById("topicMeta").textContent = `${modeLabel} · ${cachedTag}`;
  document.getElementById("tldrText").textContent = summary.tldr || "";
  turnCounter.textContent = currentScript.length
    ? `0 / ${currentScript.length}`
    : "";

  const visuals = Array.isArray(summary.visuals_and_formulas)
    ? summary.visuals_and_formulas
    : [];
  visualsList.innerHTML = "";
  if (visuals.length) {
    visuals.forEach((item) => {
      const div = document.createElement("div");
      div.className = "analogy-item";
      const label = document.createElement("strong");
      const kind = item.type ? `[${String(item.type).toUpperCase()}] ` : "";
      label.textContent = `${kind}${item.name || "Visual"}`;
      const desc = document.createElement("p");
      desc.style.margin = "2px 0";
      desc.textContent = item.explanation || "";
      div.append(label, desc);
      visualsList.appendChild(div);
    });
    visualsCard.classList.remove("hidden");
  } else {
    visualsCard.classList.add("hidden");
  }

  const conceptsList = document.getElementById("conceptsList");
  conceptsList.innerHTML = "";
  (summary.key_concepts || []).forEach((item) => {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = `${item.term || "Concept"}: `;
    li.append(strong, document.createTextNode(item.explanation || ""));
    conceptsList.appendChild(li);
  });

  const analogiesList = document.getElementById("analogiesList");
  analogiesList.innerHTML = "";
  (summary.analogies || []).forEach((item) => {
    const div = document.createElement("div");
    div.className = "analogy-item";
    const title = document.createElement("strong");
    title.textContent = item.concept || "Analogy";
    const analogy = document.createElement("p");
    analogy.style.margin = "2px 0";
    analogy.textContent = item.analogy || "";
    const example = document.createElement("p");
    example.style.margin = "2px 0";
    example.style.color = "#475569";
    example.textContent = item.example ? `Example: ${item.example}` : "";
    div.append(title, analogy, example);
    analogiesList.appendChild(div);
  });

  const tipsList = document.getElementById("tipsList");
  tipsList.innerHTML = "";
  (summary.exam_tips || []).forEach((tip) => {
    const li = document.createElement("li");
    li.textContent = tip;
    tipsList.appendChild(li);
  });

  const flashcardsList = document.getElementById("flashcardsList");
  flashcardsList.innerHTML = "";
  (summary.flashcards || []).forEach((card) => {
    const wrap = document.createElement("div");
    wrap.className = "flashcard";
    const q = document.createElement("div");
    q.className = "flashcard-q";
    q.textContent = `Q: ${card.question || ""}`;
    const a = document.createElement("div");
    a.className = "flashcard-a hidden";
    a.textContent = `A: ${card.answer || ""}`;
    wrap.append(q, a);
    wrap.addEventListener("click", () => a.classList.toggle("hidden"));
    flashcardsList.appendChild(wrap);
  });

  const scriptList = document.getElementById("scriptList");
  scriptList.innerHTML = "";
  currentScript.forEach((line) => {
    const p = document.createElement("p");
    p.className = "script-line";
    const tag = document.createElement("span");
    tag.className = "speaker-tag";
    tag.textContent = `${line.speaker || "speaker"}:`;
    p.append(tag, document.createTextNode(` ${line.text || ""}`));
    scriptList.appendChild(p);
  });

  resultContainer.classList.remove("hidden");
}

async function runSummarize(forceRefresh = false) {
  const { apiKey, model } = await getSettings();
  if (!apiKey) {
    setStatus("Please paste your free Gemini API key in Settings first.", true);
    switchTab("settings");
    return;
  }

  summarizeBtn.disabled = true;
  refreshBtn.disabled = true;
  setStatus("Reading webpage and creating summary + script…");

  try {
    const page = await extractActiveTabContent();
    const voiceMode = voiceModeEl.value;

    if (!forceRefresh) {
      const cached = await findCachedNote(page.url, voiceMode);
      if (cached) {
        renderNote({ ...cached, cached: true });
        setStatus("Loaded saved summary from Chrome!");
        return;
      }
    }

    const includeVisuals = includeVisualsEl ? includeVisualsEl.checked : false;
    const screenshot = includeVisuals ? await captureTabScreenshot() : null;

    if ((!page.content || page.content.length < 30) && !screenshot) {
      throw new Error(
        "Could not find enough readable text on this page. Try highlighting text or enabling the screenshot option."
      );
    }

    if (screenshot) {
      setStatus(
        page.content.length < 30
          ? "Reading page via screenshot (PDF / iframe / visual view)…"
          : "Analyzing page text, images, flowcharts & formulas…"
      );
    }

    const aiResult = await callGeminiDirect({
      apiKey,
      model,
      title: page.title,
      url: page.url,
      content: page.content,
      voiceMode,
      screenshot,
    });

    const note = {
      id: `${Date.now()}`,
      url: page.url,
      title: aiResult.title || page.title,
      voice_mode: voiceMode,
      summary: {
        title: aiResult.title || page.title,
        tldr: aiResult.tldr || "",
        visuals_and_formulas: aiResult.visuals_and_formulas || [],
        key_concepts: aiResult.key_concepts || [],
        analogies: aiResult.analogies || [],
        examples_summary: aiResult.examples_summary || "",
        exam_tips: aiResult.exam_tips || [],
        flashcards: aiResult.flashcards || [],
      },
      script: aiResult.script || [],
      updated_at: new Date().toISOString(),
    };

    await saveNoteToStorage(note);
    renderNote({ ...note, cached: false });
    setStatus("Summary ready! Click Play to listen.");
  } catch (err) {
    setStatus(err.message || "Something went wrong.", true);
  } finally {
    summarizeBtn.disabled = false;
    refreshBtn.disabled = false;
  }
}

async function loadHistory() {
  const notes = await loadSavedNotes();
  historyList.innerHTML = "";
  if (!notes.length) {
    const p = document.createElement("p");
    p.className = "meta-text";
    p.textContent = "No saved CPA topics yet. Click Read & Summarise on any study page.";
    historyList.appendChild(p);
    return;
  }

  notes.forEach((item) => {
    const card = document.createElement("div");
    card.className = "history-item";
    const title = document.createElement("p");
    title.className = "history-item-title";
    title.textContent = item.title;
    const meta = document.createElement("p");
    meta.className = "meta-text";
    meta.textContent = `${item.voice_mode} · ${(item.updated_at || "").slice(0, 10)}`;

    const actions = document.createElement("div");
    actions.className = "history-actions";
    const openBtn = document.createElement("button");
    openBtn.className = "btn-small";
    openBtn.textContent = "Open";
    openBtn.addEventListener("click", () => {
      renderNote({ ...item, cached: true });
      switchTab("summary");
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn-small";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", async () => {
      const all = await loadSavedNotes();
      const filtered = all.filter((n) => n.id !== item.id);
      await chrome.storage.local.set({ [STORAGE_NOTES_KEY]: filtered });
      loadHistory();
    });

    actions.append(openBtn, delBtn);
    card.append(title, meta, actions);
    historyList.appendChild(card);
  });
}

function switchTab(tab) {
  tabSummary.classList.toggle("active", tab === "summary");
  tabHistory.classList.toggle("active", tab === "history");
  tabSettings.classList.toggle("active", tab === "settings");
  summaryView.classList.toggle("hidden", tab !== "summary");
  historyView.classList.toggle("hidden", tab !== "history");
  settingsView.classList.toggle("hidden", tab !== "settings");
  if (tab === "history") loadHistory();
}

saveSettingsBtn.addEventListener("click", async () => {
  const apiKey = geminiApiKeyInput.value.trim();
  const model = geminiModelSelect.value;
  const tutorVoiceUri = tutorVoiceSelect ? tutorVoiceSelect.value : "auto";
  const studentVoiceUri = studentVoiceSelect ? studentVoiceSelect.value : "auto";
  const downloadFolder = (downloadFolderInput?.value || "CPA/FRA")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  savedTutorVoiceUri = tutorVoiceUri;
  savedStudentVoiceUri = studentVoiceUri;
  savedDownloadFolder = downloadFolder || "CPA/FRA";
  await chrome.storage.local.set({
    [STORAGE_API_KEY]: apiKey,
    [STORAGE_MODEL_KEY]: model,
    [STORAGE_TUTOR_VOICE]: tutorVoiceUri,
    [STORAGE_STUDENT_VOICE]: studentVoiceUri,
    [STORAGE_DOWNLOAD_FOLDER]: savedDownloadFolder,
  });
  await refreshBadge();
  setSettingsMessage(
    apiKey ? "Settings saved on this laptop!" : "API key cleared.",
    !apiKey
  );
  if (apiKey) setStatus("Ready! Click Read & Summarise on any CPA page.");
});

if (playExamplesBtn) {
  playExamplesBtn.addEventListener("click", () => {
    const text = (examplesSummaryText?.textContent || "").trim();
    if (!text) return;
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(text);
    const auVoice = pickVoice("tutor", "lecturer");
    if (auVoice) utter.voice = auVoice;
    utter.rate = currentSpeed;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
    setStatus(`Playing Examples Summary (${auVoice?.name || "AU voice"})…`);
  });
}

if (stopExamplesBtn) {
  stopExamplesBtn.addEventListener("click", () => {
    window.speechSynthesis.cancel();
    setStatus("Stopped examples audio.");
  });
}

if (previewVoicesBtn) {
  previewVoicesBtn.addEventListener("click", () => {
    savedTutorVoiceUri = tutorVoiceSelect ? tutorVoiceSelect.value : "auto";
    savedStudentVoiceUri = studentVoiceSelect ? studentVoiceSelect.value : "auto";
    window.speechSynthesis.cancel();
    const tutor = pickVoice("tutor", "lecturer");
    const student = pickVoice("student", "conversation");
    const u1 = new SpeechSynthesisUtterance(
      "Hi! I am your CPA tutor explaining this topic in simple English."
    );
    if (tutor) u1.voice = tutor;
    u1.rate = currentSpeed;
    const u2 = new SpeechSynthesisUtterance(
      "Thanks! Can you give me a quick everyday example?"
    );
    if (student) u2.voice = student;
    u2.rate = currentSpeed;
    window.speechSynthesis.speak(u1);
    window.speechSynthesis.speak(u2);
    setSettingsMessage(
      `Tutor: ${tutor?.name || "default"} · Student: ${student?.name || "default"}`
    );
  });
}

summarizeBtn.addEventListener("click", () => runSummarize(false));
refreshBtn.addEventListener("click", () => runSummarize(true));
tabSummary.addEventListener("click", () => switchTab("summary"));
tabHistory.addEventListener("click", () => switchTab("history"));
tabSettings.addEventListener("click", () => switchTab("settings"));
reloadHistoryBtn.addEventListener("click", loadHistory);

playBtn.addEventListener("click", playSpeech);
pauseBtn.addEventListener("click", pauseSpeech);
stopBtn.addEventListener("click", stopSpeech);

document.querySelectorAll(".speed-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentSpeed = Number(btn.dataset.speed || "1");
    document
      .querySelectorAll(".speed-btn")
      .forEach((b) => b.classList.toggle("active", b === btn));
    if (isPlaying && !isPaused) {
      window.speechSynthesis.cancel();
      speakNextTurn();
    }
  });
});

const downloadUpdateBtn = document.getElementById("downloadUpdateBtn");
const copyUpdateCmdBtn = document.getElementById("copyUpdateCmdBtn");
const updateMessage = document.getElementById("updateMessage");

if (downloadUpdateBtn) {
  downloadUpdateBtn.addEventListener("click", () => {
    chrome.tabs.create({
      url: "https://github.com/rammsec/cpa-study-extension/archive/refs/heads/main.zip",
    });
    if (updateMessage) {
      updateMessage.textContent = "Downloading latest ZIP in a new tab…";
      updateMessage.classList.remove("error");
    }
  });
}

if (copyUpdateCmdBtn) {
  copyUpdateCmdBtn.addEventListener("click", async () => {
    const cmd =
      'Expand-Archive -Path "$HOME\\Downloads\\cpa-study-extension-main.zip" -DestinationPath "C:\\cpa-study-extension-main" -Force';
    try {
      await navigator.clipboard.writeText(cmd);
      if (updateMessage) {
        updateMessage.textContent =
          "Copied! Paste into PowerShell, then reload the extension in chrome://extensions.";
        updateMessage.classList.remove("error");
      }
    } catch {
      if (updateMessage) {
        updateMessage.textContent = cmd;
        updateMessage.classList.add("error");
      }
    }
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function makeSafeFilename(title, ext) {
  const slug = String(title || "cpa-summary")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  return `${slug || "cpa-summary"}.${ext}`;
}

if (downloadPdfBtn) {
  downloadPdfBtn.addEventListener("click", () => {
    if (!currentNote) return;
    const s = currentNote.summary || {};
    const title = s.title || currentNote.title || "CPA Study Summary";
    const url = currentNote.url || "";
    const visuals = Array.isArray(s.visuals_and_formulas)
      ? s.visuals_and_formulas
      : [];
    const concepts = Array.isArray(s.key_concepts) ? s.key_concepts : [];
    const analogies = Array.isArray(s.analogies) ? s.analogies : [];
    const tips = Array.isArray(s.exam_tips) ? s.exam_tips : [];
    const cards = Array.isArray(s.flashcards) ? s.flashcards : [];
    const script = Array.isArray(currentNote.script) ? currentNote.script : [];

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #1b2430; max-width: 780px; margin: 28px auto; padding: 0 20px; line-height: 1.5; }
    h1 { margin: 0 0 4px; font-size: 22px; }
    h2 { margin: 20px 0 8px; font-size: 15px; color: #2563eb; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .meta { font-size: 12px; color: #5c6b7f; margin-bottom: 14px; word-break: break-all; }
    .tldr { background: #eff6ff; padding: 12px; border-radius: 8px; }
    .block { border-left: 3px solid #2563eb; padding-left: 10px; margin: 10px 0; }
    ul { padding-left: 20px; }
    li { margin-bottom: 6px; }
    .speaker { font-weight: 700; text-transform: uppercase; font-size: 11px; color: #475569; }
    @media print { body { margin: 12px auto; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Source: ${escapeHtml(url)}<br />Mode: ${escapeHtml(currentNote.voice_mode || "conversation")}</div>
  <div class="tldr">${escapeHtml(s.tldr || "")}</div>
  ${visuals.length ? `<h2>Visuals, Flowcharts &amp; Formulas</h2>${visuals.map((v) => `<div class="block"><strong>[${escapeHtml((v.type || "visual").toUpperCase())}] ${escapeHtml(v.name || "")}</strong><br />${escapeHtml(v.explanation || "")}</div>`).join("")}` : ""}
  ${concepts.length ? `<h2>Key Concepts</h2><ul>${concepts.map((c) => `<li><strong>${escapeHtml(c.term || "")}:</strong> ${escapeHtml(c.explanation || "")}</li>`).join("")}</ul>` : ""}
  ${analogies.length ? `<h2>Analogies &amp; Examples</h2>${analogies.map((a) => `<div class="block"><strong>${escapeHtml(a.concept || "")}</strong><br />${escapeHtml(a.analogy || "")}${a.example ? `<br /><em>Example: ${escapeHtml(a.example)}</em>` : ""}</div>`).join("")}` : ""}
  ${tips.length ? `<h2>CPA Exam Tips</h2><ul>${tips.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>` : ""}
  ${cards.length ? `<h2>Quick Flashcards</h2><ul>${cards.map((c) => `<li><strong>Q:</strong> ${escapeHtml(c.question || "")}<br /><strong>A:</strong> ${escapeHtml(c.answer || "")}</li>`).join("")}</ul>` : ""}
  ${script.length ? `<h2>Audio Script</h2>${script.map((l) => `<p><span class="speaker">${escapeHtml(l.speaker || "speaker")}:</span> ${escapeHtml(l.text || "")}</p>`).join("")}` : ""}
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) {
      setStatus("Popup blocked — allow popups for this extension to save PDF.", true);
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  });
}

if (downloadScriptBtn) {
  downloadScriptBtn.addEventListener("click", () => {
    if (!currentNote) return;
    const s = currentNote.summary || {};
    const title = s.title || currentNote.title || "CPA Study Summary";
    const folder = (savedDownloadFolder || "CPA/FRA")
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");

    // If a backend MP3/WAV audio URL exists, download the real audio file
    if (currentNote.audio_url) {
      const targetName = `${folder}/${makeSafeFilename(title, "mp3")}`;
      if (chrome.downloads && chrome.downloads.download) {
        chrome.downloads.download({
          url: currentNote.audio_url,
          filename: targetName,
          saveAs: false,
        });
        setStatus(`Saving audio to Downloads/${targetName}`);
        return;
      }
    }

    // Standalone Chrome cannot export live speechSynthesis to MP3, so save the formatted script
    const lines = [
      title,
      currentNote.url ? `Source: ${currentNote.url}` : "",
      "",
      ...(s.examples_summary ? ["--- EXAMPLES SUMMARY ---", s.examples_summary, ""] : []),
      "--- AUDIO SCRIPT ---",
      "",
      ...(currentNote.script || []).map(
        (l) => `${String(l.speaker || "speaker").toUpperCase()}: ${l.text || ""}`
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    const filename = `${folder}/${makeSafeFilename(title, "txt")}`;

    if (chrome.downloads && chrome.downloads.download) {
      chrome.downloads.download({
        url: blobUrl,
        filename,
        saveAs: false,
      });
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      setStatus(
        `Saved script to Downloads/${filename} (for .mp3 files, run optional start.bat).`
      );
    } else {
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = makeSafeFilename(title, "txt");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      setStatus("Downloaded audio script (.txt).");
    }
  });
}

refreshBadge();
