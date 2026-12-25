"""Configuration for the CPA Study Assistant backend."""

from pathlib import Path
import os
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / "backend" / ".env")
load_dotenv(BASE_DIR / ".env")

DATA_DIR = Path(os.getenv("CPA_DATA_DIR", BASE_DIR / "data"))
AUDIO_DIR = DATA_DIR / "audio"
DB_PATH = Path(os.getenv("CPA_DB_PATH", DATA_DIR / "cpa_notes.db"))

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()

# Free TTS provider: "kokoro" (local open-source), "edge" (free Edge neural voices), or "auto"
TTS_PROVIDER = os.getenv("TTS_PROVIDER", "auto").strip().lower()

# Kokoro voices (English)
KOKORO_TUTOR_VOICE = os.getenv("KOKORO_TUTOR_VOICE", "af_heart")
KOKORO_STUDENT_VOICE = os.getenv("KOKORO_STUDENT_VOICE", "am_michael")
KOKORO_LECTURER_VOICE = os.getenv("KOKORO_LECTURER_VOICE", "af_bella")

# Edge-TTS voices (free fallback, lightweight on Windows without GPU)
EDGE_TUTOR_VOICE = os.getenv("EDGE_TUTOR_VOICE", "en-US-AriaNeural")
EDGE_STUDENT_VOICE = os.getenv("EDGE_STUDENT_VOICE", "en-US-GuyNeural")
EDGE_LECTURER_VOICE = os.getenv("EDGE_LECTURER_VOICE", "en-US-JennyNeural")

# Optional demo mode for automated tests or trying the UI before adding a Gemini API key
DEMO_MODE = os.getenv("DEMO_MODE", "0").strip() == "1"

# Max characters of webpage text sent to Gemini
MAX_INPUT_CHARS = int(os.getenv("MAX_INPUT_CHARS", "30000"))


def ensure_dirs() -> None:
    """Create local data and audio directories if they do not exist."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
