"""FastAPI server for the local CPA Study Assistant Chrome extension."""

from __future__ import annotations

import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from backend import config, db, llm, tts

AUDIO_FILENAME_RE = re.compile(r"^cpa_(conversation|lecturer)_[0-9a-f]{16}\.(wav|mp3)$")


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.ensure_dirs()
    db.init_db()
    yield


app = FastAPI(title="CPA Study Assistant API", version="1.0.0", lifespan=lifespan)

# Local-only API accessed by the Chrome extension Side Panel
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(chrome-extension://.*|http://localhost(:\d+)?|http://127\.0\.0\.1(:\d+)?)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class SummarizeRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)
    title: str = Field(default="Untitled CPA Topic", max_length=500)
    content: str = Field(..., min_length=10, max_length=200_000)
    voice_mode: Literal["conversation", "lecturer"] = "conversation"
    force_refresh: bool = False


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": config.GEMINI_MODEL,
        "gemini_configured": bool(config.GEMINI_API_KEY),
        "tts_provider": config.TTS_PROVIDER,
        "demo_mode": config.DEMO_MODE,
    }


@app.post("/summarize")
def summarize(payload: SummarizeRequest):
    if not payload.force_refresh:
        cached = db.get_by_url_and_mode(payload.url, payload.voice_mode)
        if cached:
            cached["cached"] = True
            return cached

    try:
        ai_result = llm.generate_summary_and_script(
            title=payload.title,
            url=payload.url,
            content=payload.content,
            voice_mode=payload.voice_mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    script = ai_result.get("script", [])
    summary = {
        "title": ai_result.get("title", payload.title),
        "tldr": ai_result.get("tldr", ""),
        "key_concepts": ai_result.get("key_concepts", []),
        "analogies": ai_result.get("analogies", []),
        "exam_tips": ai_result.get("exam_tips", []),
        "flashcards": ai_result.get("flashcards", []),
    }

    audio_filename: Optional[str] = None
    audio_mime: Optional[str] = None
    tts_provider: Optional[str] = None
    audio_error: Optional[str] = None

    try:
        audio_filename, audio_mime, tts_provider = tts.generate_audio(
            script=script,
            url=payload.url,
            voice_mode=payload.voice_mode,
        )
    except Exception as exc:
        # Still return and save the summary even if local audio failed
        audio_error = str(exc)

    saved = db.save_note(
        url=payload.url,
        title=summary["title"],
        voice_mode=payload.voice_mode,
        summary=summary,
        script=script,
        audio_filename=audio_filename,
        audio_mime=audio_mime,
        tts_provider=tts_provider,
    )
    saved["cached"] = False
    if audio_error:
        saved["audio_error"] = audio_error
    return saved


@app.get("/history")
def history(limit: int = 50):
    safe_limit = max(1, min(limit, 200))
    return {"items": db.list_notes(limit=safe_limit)}


@app.get("/notes/{note_id}")
def get_note(note_id: int):
    note = db.get_note(note_id)
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    return note


@app.delete("/notes/{note_id}")
def delete_note(note_id: int):
    note = db.get_note(note_id)
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    if note.get("audio_filename"):
        audio_path = (config.AUDIO_DIR / Path(note["audio_filename"]).name).resolve()
        if audio_path.parent == config.AUDIO_DIR.resolve() and audio_path.is_file():
            try:
                audio_path.unlink(missing_ok=True)
            except OSError:
                pass
    db.delete_note(note_id)
    return {"deleted": True, "id": note_id}


@app.get("/audio/{filename}")
def get_audio(filename: str):
    if not AUDIO_FILENAME_RE.match(filename):
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = (config.AUDIO_DIR / filename).resolve()
    if path.parent != config.AUDIO_DIR.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="Audio file not found")
    media_type = "audio/wav" if path.suffix.lower() == ".wav" else "audio/mpeg"
    return FileResponse(path, media_type=media_type, filename=filename)
