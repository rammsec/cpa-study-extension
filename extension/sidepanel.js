const API_BASE = "http://127.0.0.1:8000";

const statusBadge = document.getElementById("statusBadge");
const statusMessage = document.getElementById("statusMessage");
const voiceModeEl = document.getElementById("voiceMode");
const summarizeBtn = document.getElementById("summarizeBtn");
const refreshBtn = document.getElementById("refreshBtn");
const resultContainer = document.getElementById("resultContainer");

const tabSummary = document.getElementById("tabSummary");
const tabHistory = document.getElementById("tabHistory");
const summaryView = document.getElementById("summaryView");
const historyView = document.getElementById("historyView");
const reloadHistoryBtn = document.getElementById("reloadHistoryBtn");
const historyList = document.getElementById("historyList");

const audioCard = document.getElementById("audioCard");
const audioPlayer = document.getElementById("audioPlayer");
const audioProvider = document.getElementById("audioProvider");
const downloadAudio = document.getElementById("downloadAudio");

function setStatus(text, isError = false) {
  statusMessage.textContent = text;
  statusMessage.classList.toggle("error", isError);
}

async function checkHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) throw new Error("Server returned error");
    const data = await res.json();
    if (data.demo_mode) {
      statusBadge.textContent = "Demo Mode";
      statusBadge.className = "badge badge-ok";
    } else if (data.gemini_configured) {
      statusBadge.textContent = "Ready";
      statusBadge.className = "badge badge-ok";
    } else {
      statusBadge.textContent = "Add API Key";
      statusBadge.className = "badge badge-err";
    }
  } catch {
    statusBadge.textContent = "Server Offline";
    statusBadge.className = "badge badge-err";
    setStatus("Start the local backend using start.bat", true);
  }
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
    target: { tabId: tab.id },
    func: () => {
      const container =
        document.querySelector("article") ||
        document.querySelector("main") ||
        document.body;
      if (!container) return null;
      const clone = container.cloneNode(true);
      clone
        .querySelectorAll("script, style, nav, footer, header, aside, noscript")
        .forEach((el) => el.remove());
      const text = (clone.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
      return {
        url: window.location.href,
        title: document.title || "CPA Topic",
        content: text,
      };
    },
  });

  const data = results?.[0]?.result;
  if (!data || !data.content || data.content.length < 30) {
    throw new Error("Could not find enough readable text on this page.");
  }
  return data;
}

function renderNote(note) {
  const summary = note.summary || {};
  document.getElementById("topicTitle").textContent = summary.title || note.title;
  const cachedTag = note.cached ? "Loaded from local DB" : "Saved to local DB";
  const modeLabel =
    note.voice_mode === "lecturer" ? "Lecturer" : "2-Person Conversation";
  document.getElementById("topicMeta").textContent = `${modeLabel} · ${cachedTag}`;
  document.getElementById("tldrText").textContent = summary.tldr || "";

  // Audio player
  if (note.audio_url) {
    const fullAudioUrl = `${API_BASE}${note.audio_url}`;
    audioPlayer.src = fullAudioUrl;
    audioProvider.textContent = note.tts_provider || "audio";
    downloadAudio.href = fullAudioUrl;
    downloadAudio.setAttribute(
      "download",
      note.audio_filename || "cpa-study-audio.mp3"
    );
    audioCard.classList.remove("hidden");
  } else {
    audioCard.classList.add("hidden");
    if (note.audio_error) {
      setStatus(`Summary ready, but audio failed: ${note.audio_error}`, true);
    }
  }

  // Key concepts
  const conceptsList = document.getElementById("conceptsList");
  conceptsList.innerHTML = "";
  (summary.key_concepts || []).forEach((item) => {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = `${item.term}: `;
    li.appendChild(strong);
    li.appendChild(document.createTextNode(item.explanation || ""));
    conceptsList.appendChild(li);
  });

  // Analogies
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

  // Exam tips
  const tipsList = document.getElementById("tipsList");
  tipsList.innerHTML = "";
  (summary.exam_tips || []).forEach((tip) => {
    const li = document.createElement("li");
    li.textContent = tip;
    tipsList.appendChild(li);
  });

  // Flashcards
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

  // Script
  const scriptList = document.getElementById("scriptList");
  scriptList.innerHTML = "";
  (note.script || []).forEach((line) => {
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
  summarizeBtn.disabled = true;
  refreshBtn.disabled = true;
  setStatus("Reading webpage and creating summary + audio…");

  try {
    const page = await extractActiveTabContent();
    const res = await fetch(`${API_BASE}/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: page.url,
        title: page.title,
        content: page.content,
        voice_mode: voiceModeEl.value,
        force_refresh: forceRefresh,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Summarization failed.");
    }
    renderNote(data);
    if (!data.audio_error) {
      setStatus(
        data.cached
          ? "Loaded saved summary & audio!"
          : "Summary and audio are ready!"
      );
    }
  } catch (err) {
    setStatus(err.message || "Something went wrong.", true);
  } finally {
    summarizeBtn.disabled = false;
    refreshBtn.disabled = false;
  }
}

async function loadHistory() {
  historyList.innerHTML = "<p class='meta-text'>Loading saved notes…</p>";
  try {
    const res = await fetch(`${API_BASE}/history`);
    const data = await res.json();
    const items = data.items || [];
    if (!items.length) {
      historyList.innerHTML =
        "<p class='meta-text'>No saved CPA topics yet. Click Read & Summarise on any study page.</p>";
      return;
    }
    historyList.innerHTML = "";
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "history-item";
      const title = document.createElement("p");
      title.className = "history-item-title";
      title.textContent = item.title;
      const meta = document.createElement("p");
      meta.className = "meta-text";
      meta.textContent = `${item.voice_mode} · ${item.updated_at.slice(0, 10)}`;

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
        await fetch(`${API_BASE}/notes/${item.id}`, { method: "DELETE" });
        loadHistory();
      });

      actions.append(openBtn, delBtn);
      card.append(title, meta, actions);
      historyList.appendChild(card);
    });
  } catch {
    historyList.innerHTML =
      "<p class='status-text error'>Could not connect to local server.</p>";
  }
}

function switchTab(tab) {
  const isSummary = tab === "summary";
  tabSummary.classList.toggle("active", isSummary);
  tabHistory.classList.toggle("active", !isSummary);
  summaryView.classList.toggle("hidden", !isSummary);
  historyView.classList.toggle("hidden", isSummary);
  if (!isSummary) {
    loadHistory();
  }
}

summarizeBtn.addEventListener("click", () => runSummarize(false));
refreshBtn.addEventListener("click", () => runSummarize(true));
tabSummary.addEventListener("click", () => switchTab("summary"));
tabHistory.addEventListener("click", () => switchTab("history"));
reloadHistoryBtn.addEventListener("click", loadHistory);

document.querySelectorAll(".speed-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const speed = Number(btn.dataset.speed || "1");
    audioPlayer.playbackRate = speed;
    document
      .querySelectorAll(".speed-btn")
      .forEach((b) => b.classList.toggle("active", b === btn));
  });
});

checkHealth();
