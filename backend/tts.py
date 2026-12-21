"""Free TTS generator supporting local Kokoro-TTS and free Edge-TTS fallback."""

from __future__ import annotations

import asyncio
import hashlib
import io
import os
import tempfile
import wave
from pathlib import Path
from typing import Optional

from backend import config


def _make_filename(url: str, voice_mode: str, ext: str) -> str:
    digest = hashlib.sha256(f"{url}|{voice_mode}".encode("utf-8")).hexdigest()[:16]
    return f"cpa_{voice_mode}_{digest}.{ext}"


def _pick_kokoro_voice(speaker: str, voice_mode: str) -> str:
    if voice_mode == "lecturer" or speaker == "lecturer":
        return config.KOKORO_LECTURER_VOICE
    if speaker == "student":
        return config.KOKORO_STUDENT_VOICE
    return config.KOKORO_TUTOR_VOICE


def _pick_edge_voice(speaker: str, voice_mode: str) -> str:
    if voice_mode == "lecturer" or speaker == "lecturer":
        return config.EDGE_LECTURER_VOICE
    if speaker == "student":
        return config.EDGE_STUDENT_VOICE
    return config.EDGE_TUTOR_VOICE


def _synthesize_with_kokoro(
    script: list[dict[str, str]],
    voice_mode: str,
    output_path: Path,
) -> tuple[str, str]:
    """Synthesize multi-speaker WAV audio locally using Kokoro-TTS."""
    import numpy as np
    from kokoro import KPipeline

    pipeline = KPipeline(lang_code="a")
    sample_rate = 24000
    pause_samples = np.zeros(int(sample_rate * 0.35), dtype=np.float32)
    chunks: list[np.ndarray] = []

    for turn in script:
        text = turn.get("text", "").strip()
        if not text:
            continue
        voice = _pick_kokoro_voice(turn.get("speaker", "tutor"), voice_mode)
        for _, _, audio in pipeline(text, voice=voice, speed=1.0):
            if audio is not None and len(audio) > 0:
                chunks.append(np.asarray(audio, dtype=np.float32))
        chunks.append(pause_samples)

    if not chunks:
        raise RuntimeError("Kokoro-TTS produced no audio samples.")

    combined = np.concatenate(chunks)
    pcm16 = np.clip(combined * 32767.0, -32768, 32767).astype(np.int16)

    with wave.open(str(output_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())

    return output_path.name, "audio/wav"


async def _synthesize_with_edge_async(
    script: list[dict[str, str]],
    voice_mode: str,
    output_path: Path,
) -> tuple[str, str]:
    """Synthesize multi-speaker MP3 audio using free Edge-TTS."""
    import edge_tts

    audio_parts = bytearray()
    for turn in script:
        text = turn.get("text", "").strip()
        if not text:
            continue
        voice = _pick_edge_voice(turn.get("speaker", "tutor"), voice_mode)
        communicate = edge_tts.Communicate(text=text, voice=voice)
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_parts.extend(chunk["data"])

    if not audio_parts:
        raise RuntimeError("Edge-TTS produced no audio data.")

    output_path.write_bytes(bytes(audio_parts))
    return output_path.name, "audio/mpeg"


def _atomic_write_bytes(output_path: Path, data: bytes) -> None:
    """Write audio bytes atomically to avoid corrupt partial files on Windows."""
    fd, tmp_name = tempfile.mkstemp(dir=str(output_path.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as tmp_file:
            tmp_file.write(data)
        os.replace(tmp_name, output_path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _synthesize_silent_wav(output_path: Path) -> tuple[str, str]:
    """Tiny valid WAV used only in DEMO_MODE / unit tests when no TTS engine is installed."""
    sample_rate = 16000
    duration_sec = 1
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * (sample_rate * duration_sec))
    _atomic_write_bytes(output_path, buf.getvalue())
    return output_path.name, "audio/wav"


def generate_audio(
    *,
    script: list[dict[str, str]],
    url: str,
    voice_mode: str,
    audio_dir: Optional[Path] = None,
) -> tuple[Optional[str], Optional[str], Optional[str]]:
    """Generate audio file and return (filename, mime_type, provider_used).

    Short-circuits to a silent demo WAV when DEMO_MODE is enabled so local
    tests and UI previews never hang on external TTS providers.
    """
    target_dir = audio_dir or config.AUDIO_DIR
    target_dir.mkdir(parents=True, exist_ok=True)

    if config.DEMO_MODE:
        filename = _make_filename(url, voice_mode, "wav")
        name, mime = _synthesize_silent_wav(target_dir / filename)
        return name, mime, "demo"

    provider = config.TTS_PROVIDER
    errors: list[str] = []

    if provider in ("kokoro", "auto"):
        try:
            filename = _make_filename(url, voice_mode, "wav")
            out_path = target_dir / filename
            name, mime = _synthesize_with_kokoro(script, voice_mode, out_path)
            return name, mime, "kokoro"
        except Exception as exc:
            errors.append(f"kokoro: {exc}")
            if provider == "kokoro":
                if config.DEMO_MODE:
                    filename = _make_filename(url, voice_mode, "wav")
                    name, mime = _synthesize_silent_wav(target_dir / filename)
                    return name, mime, "demo"
                raise RuntimeError(f"Kokoro-TTS failed: {exc}") from exc

    if provider in ("edge", "auto"):
        try:
            filename = _make_filename(url, voice_mode, "mp3")
            out_path = target_dir / filename
            name, mime = asyncio.run(
                _synthesize_with_edge_async(script, voice_mode, out_path)
            )
            return name, mime, "edge-tts"
        except Exception as exc:
            errors.append(f"edge-tts: {exc}")
            if config.DEMO_MODE:
                filename = _make_filename(url, voice_mode, "wav")
                name, mime = _synthesize_silent_wav(target_dir / filename)
                return name, mime, "demo"
            raise RuntimeError(
                "All free TTS providers failed (" + "; ".join(errors) + ")"
            ) from exc

    if config.DEMO_MODE:
        filename = _make_filename(url, voice_mode, "wav")
        name, mime = _synthesize_silent_wav(target_dir / filename)
        return name, mime, "demo"

    raise ValueError(f"Unsupported TTS_PROVIDER: {provider}")
