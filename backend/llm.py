"""Gemini AI summarization and audio-script generation for CPA study pages."""

from __future__ import annotations

import json
import re
from typing import Any

from backend import config


SYSTEM_PROMPT = """You are an expert CPA (Certified Public Accountant) tutor who explains complex accounting, auditing, tax, and business concepts in Simple Technical English.

Rules:
- Use short, clear sentences and plain everyday words.
- Keep official CPA terms, but define each term immediately in simple words.
- Make analogies relatable to everyday life (e.g., coffee shop, home rent, savings jar, gym membership).
- Also explain any formulas, tables, diagrams, flowcharts, or illustrations in plain English (break formulas down step by step with a quick example).
- Focus on what actually matters for passing the CPA exam.
- Return ONLY valid JSON matching the requested schema. Do not wrap in markdown fences.
"""


def _build_user_prompt(title: str, url: str, content: str, voice_mode: str) -> str:
    clipped = content[: config.MAX_INPUT_CHARS]
    if voice_mode == "lecturer":
        script_instructions = (
            'Create an audio script of 4 to 8 short spoken segments with "speaker": "lecturer". '
            "The tone should be warm, calm, and clear like a helpful professor explaining the topic with one analogy."
        )
    else:
        script_instructions = (
            'Create a natural 2-person podcast conversation of 8 to 12 short turns alternating between '
            '"speaker": "tutor" and "speaker": "student". '
            "The student should ask realistic beginner questions and the tutor should answer simply with an analogy and an exam tip."
        )

    return f"""Summarize the following CPA study webpage into JSON.

Page Title: {title}
Page URL: {url}

Voice Mode: {voice_mode}
Audio Script Instructions: {script_instructions}

Required JSON schema:
{{
  "title": "Clean short topic title",
  "tldr": "One clear paragraph in Simple Technical English summarizing the topic.",
  "key_concepts": [
    {{"term": "Term name", "explanation": "Short plain-English explanation"}}
  ],
  "analogies": [
    {{"concept": "Concept name", "analogy": "Everyday analogy", "example": "Short concrete numeric or practical example"}}
  ],
  "exam_tips": ["Practical CPA exam tip or common trap to avoid"],
  "flashcards": [
    {{"question": "Short recall question", "answer": "Short clear answer"}}
  ],
  "script": [
    {{"speaker": "tutor", "text": "Spoken line with no markdown or bullet symbols"}}
  ]
}}

Webpage Content:
{clipped}
"""


def _extract_json(raw_text: str) -> dict[str, Any]:
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return json.loads(text)


def _demo_result(title: str, content: str, voice_mode: str) -> dict[str, Any]:
    snippet = " ".join(content.split())[:220]
    topic = title or "CPA Study Topic"
    if voice_mode == "lecturer":
        script = [
            {
                "speaker": "lecturer",
                "text": f"Welcome! Today we are reviewing {topic} in simple terms.",
            },
            {
                "speaker": "lecturer",
                "text": "Think of this like running a small coffee shop. You always track what you own, what you owe, and what you actually earned.",
            },
            {
                "speaker": "lecturer",
                "text": "For the CPA exam, slow down and check the timing and the exact rule being tested. You have got this!",
            },
        ]
    else:
        script = [
            {
                "speaker": "tutor",
                "text": f"Hey! Ready to break down {topic} in plain English?",
            },
            {
                "speaker": "student",
                "text": "Yes, please! The textbook wording always feels so dense.",
            },
            {
                "speaker": "tutor",
                "text": "Let us make it easy. Picture a small coffee shop buying an espresso machine. You spread its cost over the years it helps make coffee.",
            },
            {
                "speaker": "student",
                "text": "Oh, that makes way more sense! What should I watch out for on the exam?",
            },
            {
                "speaker": "tutor",
                "text": "Watch the dates and watch whether the question asks about cash flow or accounting income.",
            },
        ]
    return {
        "title": topic,
        "tldr": f"[Demo Mode Summary] {snippet or 'Set GEMINI_API_KEY in backend/.env for live AI summaries.'}",
        "key_concepts": [
            {
                "term": "Core Rule",
                "explanation": "Add your free GEMINI_API_KEY in backend/.env to generate full topic-specific concepts.",
            }
        ],
        "analogies": [
            {
                "concept": topic,
                "analogy": "Like tracking money in a small coffee shop jar.",
                "example": "You match each expense to the period when it helps earn revenue.",
            }
        ],
        "exam_tips": [
            "Read the last sentence of the CPA question first to see what is actually asked."
        ],
        "flashcards": [
            {
                "question": f"How do you enable real Gemini summaries for {topic}?",
                "answer": "Set GEMINI_API_KEY in backend/.env and disable DEMO_MODE.",
            }
        ],
        "script": script,
    }


def generate_summary_and_script(
    *, title: str, url: str, content: str, voice_mode: str
) -> dict[str, Any]:
    """Generate structured summary, analogies, flashcards, and audio script."""
    if not content or not content.strip():
        raise ValueError("Webpage content is empty. Cannot generate summary.")

    if voice_mode not in ("conversation", "lecturer"):
        raise ValueError("voice_mode must be 'conversation' or 'lecturer'.")

    if config.DEMO_MODE:
        return _demo_result(title, content, voice_mode)

    if not config.GEMINI_API_KEY:
        raise RuntimeError(
            "GEMINI_API_KEY is not set. Get a free key from Google AI Studio and add it to backend/.env."
        )

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=config.GEMINI_API_KEY)
    prompt = _build_user_prompt(title, url, content, voice_mode)

    response = client.models.generate_content(
        model=config.GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.4,
            response_mime_type="application/json",
        ),
    )

    data = _extract_json(response.text)
    if not isinstance(data.get("script"), list) or not data["script"]:
        raise ValueError("AI response did not include a valid audio script.")
    return data
