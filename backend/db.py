"""SQLite persistence layer for CPA study summaries and audio metadata."""

from __future__ import annotations

import contextlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from backend import config


def _connect(db_path: Optional[Path] = None) -> sqlite3.Connection:
    path = db_path or config.DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Optional[Path] = None) -> None:
    """Initialize the SQLite schema."""
    with contextlib.closing(_connect(db_path)) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                url TEXT NOT NULL,
                title TEXT NOT NULL,
                voice_mode TEXT NOT NULL,
                summary_json TEXT NOT NULL,
                script_json TEXT NOT NULL,
                audio_filename TEXT,
                audio_mime TEXT,
                tts_provider TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(url, voice_mode)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_notes_updated_at ON notes(updated_at DESC)"
        )
        conn.commit()


def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "url": row["url"],
        "title": row["title"],
        "voice_mode": row["voice_mode"],
        "summary": json.loads(row["summary_json"]),
        "script": json.loads(row["script_json"]),
        "audio_filename": row["audio_filename"],
        "audio_url": f"/audio/{row['audio_filename']}" if row["audio_filename"] else None,
        "audio_mime": row["audio_mime"],
        "tts_provider": row["tts_provider"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_by_url_and_mode(
    url: str, voice_mode: str, db_path: Optional[Path] = None
) -> Optional[dict[str, Any]]:
    with contextlib.closing(_connect(db_path)) as conn:
        row = conn.execute(
            "SELECT * FROM notes WHERE url = ? AND voice_mode = ?",
            (url, voice_mode),
        ).fetchone()
    return _row_to_dict(row) if row else None


def save_note(
    *,
    url: str,
    title: str,
    voice_mode: str,
    summary: dict[str, Any],
    script: list[dict[str, str]],
    audio_filename: Optional[str],
    audio_mime: Optional[str],
    tts_provider: Optional[str],
    db_path: Optional[Path] = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    with contextlib.closing(_connect(db_path)) as conn:
        existing = conn.execute(
            "SELECT id, created_at FROM notes WHERE url = ? AND voice_mode = ?",
            (url, voice_mode),
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE notes
                SET title = ?, summary_json = ?, script_json = ?,
                    audio_filename = ?, audio_mime = ?, tts_provider = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    title,
                    json.dumps(summary, ensure_ascii=False),
                    json.dumps(script, ensure_ascii=False),
                    audio_filename,
                    audio_mime,
                    tts_provider,
                    now,
                    existing["id"],
                ),
            )
            note_id = existing["id"]
        else:
            cur = conn.execute(
                """
                INSERT INTO notes (
                    url, title, voice_mode, summary_json, script_json,
                    audio_filename, audio_mime, tts_provider, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    url,
                    title,
                    voice_mode,
                    json.dumps(summary, ensure_ascii=False),
                    json.dumps(script, ensure_ascii=False),
                    audio_filename,
                    audio_mime,
                    tts_provider,
                    now,
                    now,
                ),
            )
            note_id = cur.lastrowid
        conn.commit()
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return _row_to_dict(row)


def list_notes(limit: int = 50, db_path: Optional[Path] = None) -> list[dict[str, Any]]:
    with contextlib.closing(_connect(db_path)) as conn:
        rows = conn.execute(
            """
            SELECT * FROM notes
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [_row_to_dict(r) for r in rows]


def get_note(note_id: int, db_path: Optional[Path] = None) -> Optional[dict[str, Any]]:
    with contextlib.closing(_connect(db_path)) as conn:
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return _row_to_dict(row) if row else None


def delete_note(note_id: int, db_path: Optional[Path] = None) -> bool:
    with contextlib.closing(_connect(db_path)) as conn:
        cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        conn.commit()
    return cur.rowcount > 0
