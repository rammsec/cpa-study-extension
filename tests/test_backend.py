"""Automated tests for the CPA Study Assistant backend."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "data"
    audio_dir = data_dir / "audio"
    db_path = data_dir / "test_cpa.db"

    from backend import config, db

    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "AUDIO_DIR", audio_dir)
    monkeypatch.setattr(config, "DB_PATH", db_path)
    monkeypatch.setattr(config, "DEMO_MODE", True)
    monkeypatch.setattr(config, "TTS_PROVIDER", "demo")

    config.ensure_dirs()
    db.init_db(db_path)

    from backend.main import app

    with TestClient(app) as tc:
        yield tc


def test_health(client: TestClient):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["demo_mode"] is True


def test_summarize_conversation_and_cache(client: TestClient):
    payload = {
        "url": "https://example.com/cpa/depreciation",
        "title": "Straight-Line Depreciation",
        "content": (
            "Depreciation allocates the cost of a tangible fixed asset over its useful life. "
            "Under the straight-line method, annual expense equals (cost minus salvage value) divided by useful life."
        ),
        "voice_mode": "conversation",
    }

    first = client.post("/summarize", json=payload)
    assert first.status_code == 200
    data1 = first.json()
    assert data1["cached"] is False
    assert data1["voice_mode"] == "conversation"
    assert data1["summary"]["tldr"]
    assert data1["summary"]["analogies"]
    assert data1["audio_url"]
    assert data1["tts_provider"] == "demo"

    # Audio endpoint serves the generated WAV
    audio_res = client.get(data1["audio_url"])
    assert audio_res.status_code == 200
    assert audio_res.headers["content-type"].startswith("audio/wav")

    # Second call returns cached DB entry
    second = client.post("/summarize", json=payload)
    assert second.status_code == 200
    data2 = second.json()
    assert data2["cached"] is True
    assert data2["id"] == data1["id"]


def test_summarize_lecturer_and_history_delete(client: TestClient):
    payload = {
        "url": "https://example.com/cpa/leases",
        "title": "ASC 842 Leases",
        "content": (
            "Under ASC 842, lessees recognize a right-of-use asset and a lease liability "
            "for most leases longer than twelve months."
        ),
        "voice_mode": "lecturer",
    }

    res = client.post("/summarize", json=payload)
    assert res.status_code == 200
    note = res.json()
    assert note["voice_mode"] == "lecturer"
    assert all(turn["speaker"] == "lecturer" for turn in note["script"])

    hist = client.get("/history")
    assert hist.status_code == 200
    items = hist.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == note["id"]

    del_res = client.delete(f"/notes/{note['id']}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True

    after = client.get(f"/notes/{note['id']}")
    assert after.status_code == 404


def test_audio_path_traversal_blocked(client: TestClient):
    res = client.get("/audio/..%2Ftest_cpa.db")
    assert res.status_code in (400, 404)
