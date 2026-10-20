"""Claude analysis of an imported textbook (optional; enabled by NIHONGO_ANTHROPIC_API_KEY or ANTHROPIC_API_KEY).

The browser extracts a compact digest of the book (outline, headings of every page, the first pages, audio file
names and where they are mentioned, the offline analyzer's draft) and, for scanned books, small images of the first
pages. Claude returns the lesson structure and the authors' study recommendations as JSON.

The answer is then checked against the digest itself (`check`): pages inside the book, lessons in order and not
overlapping, each lesson's label or title really printed near its first page, audio tracks that exist. If something
is wrong, Claude gets the list of problems and corrects its answer once; what is still wrong is returned as
`warnings` and shown to the user on the review step (nothing is saved without the user).
"""
import importlib.util
import json
import os
import re
import unicodedata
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
Accuracy rules — your answer is checked automatically against the digest:
- copy each unit's label and title exactly as printed in the digest (same characters); never translate or invent them;
- a unit's label or title must appear in the PAGE HEADINGS of its first_page (or the page right before/after it):
  find that page in the digest instead of estimating it from the table of contents;
- every page number must be between 1 and PAGES; last_page of a unit is the page before the next unit starts;
- use only track ids listed under AUDIO FILES, each in one unit at most;
- if something cannot be determined from the digest, leave it out and say so in notes — never guess.
Do not invent lessons that are not in the book. Keep titles in the book's language."""


def available() -> bool:
    """AI is optional: needs the `anthropic` package (requirements-ai.txt) and a key."""
    s = get_settings()
    return importlib.util.find_spec('anthropic') is not None and bool(s.anthropic_api_key or os.environ.get('ANTHROPIC_API_KEY'))


class AIError(Exception):
    pass


LANG_NAMES = {'ru': 'Russian', 'en': 'English', 'ja': 'Japanese', 'uz': 'Uzbek'}


def _norm(t: str) -> str:
    """For comparing printed text: full-width → normal, no spaces or punctuation, lower case."""
    return re.sub(r'[\s・･.,:：、。「」『』()（）\[\]【】〜～~\-–—]', '', unicodedata.normalize('NFKC', t)).lower()


def parse_digest(digest: str) -> dict:
    """Page count, heading text per page, outline entries and audio ids from the digest made by the browser."""
    pages, heads, outline, tracks, section = 0, {}, [], set(), ''
    for line in digest.splitlines():
        if line.startswith('PAGES:'):
            pages = int(re.sub(r'\D', '', line) or 0)
        elif line.startswith(('OUTLINE', 'PAGE HEADINGS', 'FIRST PAGES', 'AUDIO FILES', 'HEURISTIC DRAFT')):
            section = line.split()[0]
        elif section == 'PAGE' and (m := re.match(r'p(\d+): (.*\S)', line)):
            heads[int(m[1])] = _norm(m[2])
        elif section == 'OUTLINE' and (m := re.match(r'p(\d+) \[\d+\] (.*)', line)):
            outline.append((int(m[1]), _norm(m[2])))
        elif section == 'AUDIO' and ' ← ' in line:
            tracks.add(line.split(' ← ')[0].strip())
    return {'pages': pages, 'heads': heads, 'outline': outline, 'tracks': tracks}


def check(book: dict, info: dict) -> list[str]:
    """Problems in Claude's answer that can be seen from the digest (empty list = nothing found)."""
    n, heads, problems = info['pages'], info['heads'], []
    units = [u for g in book['groups'] for u in g['units']]
    if not units:
        return ['no units at all']
    prev = None
    used: dict[str, str] = {}
    def title(u):
        return f"{u['label']} {u['title']}".strip()

    for u in units:
        name = title(u)
        a, b = u['first_page'], u['last_page']
        if n and not (1 <= a <= b <= n):
            problems.append(f'«{name}»: pages {a}–{b} are outside the book (1–{n}) or reversed')
        if prev and a < prev['first_page']:
            problems.append(f"«{name}» (p{a}) comes before «{title(prev)}» (p{prev['first_page']}): units must be in page order")
        elif prev and a < prev['last_page']:
            problems.append(f"«{name}» starts on p{a}, inside «{title(prev)}» (p{prev['first_page']}–{prev['last_page']})")
        near = [heads.get(p, '') for p in (a - 1, a, a + 1)] + [t for p, t in info['outline'] if abs(p - a) <= 1]
        if len(heads) >= max(3, n * 0.3):  # a scanned book has no text to compare with
            keys = [k for k in (_norm(u['label']), _norm(u['title'])[:12]) if len(k) >= 2]
            if keys and not any(k in t for k in keys for t in near):
                problems.append(f'«{name}»: neither the label nor the title is printed on p{a - 1}–p{a + 1}; first_page is probably wrong')
        for t in u['tracks']:
            if info['tracks'] and t not in info['tracks']:
                problems.append(f'«{name}»: track «{t}» does not exist')
            elif t in used:
                problems.append(f'track «{t}» is in two units: «{used[t]}» and «{name}»')
            used[t] = name
        prev = u
    for key in ('answer_pages', 'script_pages'):
        r = book[key]
        if r and (len(r) != 2 or not 1 <= r[0] <= r[1] <= (n or r[1])):
            problems.append(f'{key} {r} must be [first, last] inside the book')
    return problems


def analyze(digest: str, images: list[dict], lang: str, client=None) -> dict:
    """images: [{"page": 3, "data": "<base64 jpeg>"}]. Returns AIBook as a dict, plus `warnings`: problems the
    automatic check still sees after one correction round."""
    import anthropic  # optional dependency, imported only when AI is used

    s = get_settings()
    client = client or anthropic.Anthropic(api_key=s.anthropic_api_key or None, timeout=600, max_retries=2)
    content: list[dict] = []
    for img in images:
        content.append({'type': 'text', 'text': f"PDF page {img['page']}:"})
        content.append({'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': img['data']}})
    content.append({'type': 'text', 'text': f"{digest}\n\nWrite `method` in {LANG_NAMES.get(lang, 'English')}."})
    messages = [{'role': 'user', 'content': content}]
    info = parse_digest(digest)
    book = _ask(client, s, messages)
    problems = check(book, info)
    if problems:  # one round of self-correction with the concrete problems found
        messages += [{'role': 'assistant', 'content': json.dumps(book, ensure_ascii=False)},
                     {'role': 'user', 'content': 'An automatic check against the digest found these problems:\n- '
                      + '\n- '.join(problems[:40]) + '\nLook each one up in the digest and return the whole corrected '
                      'structure. If an item is in fact right, keep it and explain why in notes.'}]
        fixed = _ask(client, s, messages)
        still = check(fixed, info)
        if len(still) <= len(problems):
            book, problems = fixed, still
    book['warnings'] = problems
    return book


def _ask(client, s, messages: list[dict]) -> dict:
    import anthropic

    try:
        resp = client.beta.messages.parse(
            model=s.ai_model,
            max_tokens=32000,
            betas=['server-side-fallback-2026-07-01'],
            fallbacks='default',
            output_config={'effort': 'high'},  # adaptive thinking is always on for this model; think harder
            system=SYSTEM,
            messages=messages,
            output_format=AIBook,
            timeout=900,  # a long book with thinking can take minutes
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
