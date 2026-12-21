# CPA Study Assistant (Standalone Chrome Extension)

A **standalone, zero-server** Chrome extension (Manifest V3 Side Panel) designed for **CPA exam preparation**.
It runs directly inside Chrome — so you can install it on **multiple Windows laptops** in 2 minutes with **no Python, no `setup.bat`, and no `start.bat` needed**.

Click **Read & Summarise** on any study webpage to get:
- **Simple Technical English summary** (TL;DR + Key Concepts)
- **Everyday analogies & examples**
- **CPA exam tips & clickable flashcards**
- **Easy-to-listen audio** in **2-Person Conversation (Tutor + Student)** or **Lecturer** mode using Chrome/Windows' built-in multi-voice Speech Synthesis (Play, Pause, Stop, `1x / 1.25x / 1.5x / 2x`)
- **Saved History** stored locally inside Chrome (`chrome.storage.local`)

---

## Setup on Each Windows Laptop (2 minutes)

1. Download or clone this repository on the laptop.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the **`extension`** folder.
5. Pin **CPA Study Assistant** to your Chrome toolbar and click it.
6. Open the **Settings** tab inside the extension:
   - Get a free API key at [Google AI Studio](https://aistudio.google.com/apikey)
   - Paste it into **Free Gemini API Key** and click **Save Settings**.
7. Open any CPA study webpage and click **Read & Summarise**!

*(Repeat steps 1–6 on your second Windows laptop — you can use the same free Gemini API key.)*

---

## Optional: Local Python Backend (for MP3/WAV Downloads)

The `backend/` folder is kept in this repo if you ever want to run a local FastAPI server with **Kokoro-TTS** or **Edge-TTS** MP3/WAV file generation. Run `setup.bat` and `start.bat` on Windows to start it.
