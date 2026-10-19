"""Claude analysis of an imported textbook (optional; enabled by NIHONGO_ANTHROPIC_API_KEY or ANTHROPIC_API_KEY).

The browser extracts a compact digest of the book (outline, headings of every page, the first pages, audio file
names and where they are mentioned, the offline analyzer's draft) and, for scanned books, small images of the first
pages. Claude returns the lesson structure and the authors' study recommendations as JSON.
"""
import importlib.util
import os
from typing import Literal

from pydantic import BaseModel

from .config import get_settings

Skill = Literal['grammar', 'reading', 'listening']


class AIUnit(BaseModel):
    label: str  # as in the book: "第1課", "1日目", "Unit 3"
    title: str
    first_page: int  # PDF page numbers (1-based), not the printed ones
    last_page: int
    skills: list[Skill]
    points: list[str]  # grammar patterns taught in the lesson, e.g. "～うちに"
    tracks: list[str]  # ids of the audio tracks used in this lesson


class AIGroup(BaseModel):
    title: str
    units: list[AIUnit]


class AIMethod(BaseModel):
    summary: str  # how the authors intend the book to be used
    steps: list[str]  # a concrete study routine for one lesson
    schedule: str  # e.g. "6 weeks, one day per lesson, 30 min"


class AIBook(BaseModel):
    title: str
    title_en: str
    level: Literal['N5', 'N4', 'N3', 'N2', 'N1', '']
    category: Literal['grammar', 'reading', 'listening', 'exam']
    unit_word: str
    answer_pages: list[int]  # [first, last] or []
    script_pages: list[int]  # [first, last] or []
    groups: list[AIGroup]
    method: AIMethod
    notes: str  # anything the reviewer should check


SYSTEM = """You turn a Japanese-language textbook into lessons for a study website.
You receive a digest of one PDF: its outline, the first lines of every page (with PDF page numbers),
the text of the first pages, audio file names, where track numbers are mentioned, and a draft made by a simple
heuristic analyzer (it may be wrong). For scanned books you also get images of pages, each labelled with its PDF page.

Return the book's real structure:
- groups and units exactly as the book's table of contents organises them (課, 週/日, 回, 部, Unit, 模擬試験…);
- first_page/last_page are PDF page numbers. Printed page numbers usually differ from PDF numbers by a constant
  offset — work it out from pages where both are visible and apply it to the whole table of contents;
- units must not overlap and must be in page order; put the preface / how-to-use pages into a first group, and
  answer keys and transcripts (解答, スクリプト) into a last group and into answer_pages / script_pages;
- skills per unit: grammar, reading and/or listening; category is the book's main skill, or "exam" for mock tests;
- points: the grammar patterns a unit teaches (only for grammar lessons, at most 12, as written in the book);
- tracks: assign every audio track id to the unit where it is used, when the digest shows it;
- method: what the authors recommend (from the preface: はじめに, 本書の使い方, 学習の進め方), turned into a short,
  concrete routine for one lesson, written in the language requested by the user. If the book says nothing, give
  a sound routine for this kind of book.
Do not invent lessons that are not in the book. Keep titles in the book's language."""


def available() -> bool:
    """AI is optional: needs the `anthropic` package (requirements-ai.txt) and a key."""
    s = get_settings()
    return importlib.util.find_spec('anthropic') is not None and bool(s.anthropic_api_key or os.environ.get('ANTHROPIC_API_KEY'))


class AIError(Exception):
    pass


LANG_NAMES = {'ru': 'Russian', 'en': 'English', 'ja': 'Japanese', 'uz': 'Uzbek'}


def analyze(digest: str, images: list[dict], lang: str, client=None) -> dict:
    """images: [{"page": 3, "data": "<base64 jpeg>"}]. Returns AIBook as a dict."""
    import anthropic  # optional dependency, imported only when AI is used

    s = get_settings()
    client = client or anthropic.Anthropic(api_key=s.anthropic_api_key or None, timeout=600, max_retries=2)
    content: list[dict] = []
    for img in images:
        content.append({'type': 'text', 'text': f"PDF page {img['page']}:"})
        content.append({'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': img['data']}})
    content.append({'type': 'text', 'text': f"{digest}\n\nWrite `method` in {LANG_NAMES.get(lang, 'English')}."})
    try:
        resp = client.beta.messages.parse(
            model=s.ai_model,
            max_tokens=16000,
            betas=['server-side-fallback-2026-07-01'],
            fallbacks='default',
            output_config={'effort': 'medium'},
            system=SYSTEM,
            messages=[{'role': 'user', 'content': content}],
            output_format=AIBook,
        )
    except anthropic.AuthenticationError as e:
        raise AIError('The Claude API key is invalid') from e
    except anthropic.RateLimitError as e:
        raise AIError('Claude API rate limit — try again in a minute') from e
    except anthropic.APIStatusError as e:
        raise AIError(f'Claude API error {e.status_code}: {e.message}') from e
    except anthropic.APIConnectionError as e:
        raise AIError('No connection to the Claude API (internet needed for AI analysis)') from e
    if resp.stop_reason == 'refusal' or resp.parsed_output is None:
        raise AIError(f'Claude could not analyse this book ({resp.stop_reason})')
    return resp.parsed_output.model_dump()
