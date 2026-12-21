# CPA Study Assistant (Chrome Extension + Local Free AI/TTS)

A local Windows-friendly Chrome extension (Manifest V3 Side Panel) designed for **CPA exam preparation**.

Click **Read & Summarise** on any study webpage to get:
- **Simple Technical English summary** (TL;DR + Key Concepts)
- **Everyday analogies & examples**
- **CPA exam tips & clickable flashcards**
- **Easy-to-listen audio** in **2-Person Conversation (Tutor + Student)** or **Lecturer** mode
- **Local SQLite history** so you can re-open and replay any topic instantly without regenerating

100% free-tool stack:
- **AI:** Google **Gemini API** free tier (`gemini-2.5-flash`)
- **TTS:** Local open-source **Kokoro-TTS** (`auto` fallback to free lightweight **Edge-TTS**)
- **Storage:** Local **SQLite** database + `data/audio/`

---

## Windows Setup (5 minutes)

1. **Install Python 3.10+** (make sure to check *"Add Python to PATH"*).
2. **Run `setup.bat`** (double-click it). This creates `.venv`, installs dependencies, and copies `backend\.env.example` to `backend\.env`.
3. **Add your free Gemini API key:**
   - Get a free key at [Google AI Studio](https://aistudio.google.com/apikey)
   - Open `backend\.env` and set `GEMINI_API_KEY=your_key_here`
   - *(Optional)* To test the UI immediately without an API key, set `DEMO_MODE=1`.
4. **Optional — Enable local Kokoro-TTS:**
   - `TTS_PROVIDER=auto` uses `kokoro` if installed and falls back to `edge-tts` automatically.
   - To install Kokoro locally:
     ```bat
     .venv\Scripts\activate.bat
     pip install kokoro numpy soundfile
     ```
5. **Start the local backend:** double-click **`start.bat`**.
   - Keep this window open while studying. Server runs at `http://127.0.0.1:8000`.
6. **Load the Chrome Extension:**
   - Open `chrome://extensions`
   - Enable **Developer mode** (top right)
   - Click **Load unpacked** and select the `extension` folder inside this repo
   - Pin **CPA Study Assistant** to your toolbar and click it on any CPA study page!

---

## Running Tests

```bat
.venv\Scripts\activate.bat
pytest -v
```
