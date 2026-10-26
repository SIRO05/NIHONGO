#!/usr/bin/env bash
# One-time setup: installs everything the site needs. Safe to run again.
set -e
cd "$(dirname "$0")"

TERMUX=""
[ -n "${TERMUX_VERSION:-}" ] || [ -d /data/data/com.termux ] && TERMUX=1
if [ -n "$TERMUX" ]; then
  echo "Termux detected. If something is missing:  pkg install python nodejs-lts rust binutils"
fi
for cmd in python3 npm; do
  command -v $cmd >/dev/null || { echo "Not found: $cmd (install Python 3.11+ and Node.js 18+)"; exit 1; }
done

echo "== 1/4 Backend (Python) =="
if [ ! -d backend/.venv ]; then python3 -m venv backend/.venv; fi
if [ -n "$TERMUX" ]; then
  # uvloop/httptools (uvicorn[standard]) often fail to build on Android — plain uvicorn is enough
  sed 's/uvicorn\[standard\]/uvicorn/' backend/requirements.txt > backend/.req-termux.txt
  backend/.venv/bin/pip install -q -r backend/.req-termux.txt; rm -f backend/.req-termux.txt
else
  backend/.venv/bin/pip install -q -r backend/requirements.txt
fi
backend/.venv/bin/pip install -q -r backend/requirements-ai.txt 2>/dev/null \
  || echo "(optional) Claude AI analysis not installed — the offline analyzer of imported books works without it"
mkdir -p ../books/inbox
if [ ! -f backend/.env ]; then
  KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(48))")
  printf 'NIHONGO_SECRET_KEY=%s\nNIHONGO_DATABASE_URL=sqlite:///%s/backend/nihongo.db\n' "$KEY" "$PWD" > backend/.env
  echo "created backend/.env"
fi

echo "== 2/4 Frontend (Node.js) =="
npm --prefix frontend install --no-audit --no-fund

echo "== 3/4 Vocabulary (free: JMdict + Tatoeba, JLPT N5–N1) =="
if grep -qs '"source":"free"' frontend/public/content/levels.json; then
  echo "vocabulary already built (rebuild: python3 tools/build_vocab.py)"
else
  # downloads the missing free data files (~70 MB) into ../books/data once, then builds; needs internet the first time
  python3 tools/build_vocab.py --download \
    || echo "vocabulary NOT built — read the error above, then run:  python3 tools/build_vocab.py --download"
fi

# strokes of every kanji for the writing practice (KanjiVG, CC BY-SA): one small file per kanji
if [ ! -d frontend/public/content/kanjivg ]; then
  python3 tools/build_kanjivg.py --download || echo "kanji strokes NOT built — run:  python3 tools/build_kanjivg.py --download"
fi

echo "== 4/4 Textbooks: grammar / reading / listening (pages, audio, transcripts) =="
if [ ! -f frontend/public/content/books/index.json ] && [ ! -d content-src/books ]; then
  echo "skipped: no content-src/books (upload the built content or content-src, see INSTRUCTION.md)"
elif [ ! -f frontend/public/content/books/index.json ]; then
  # only the free books (いろどり, JLPT samples); everything else is imported on the site → 📥 Import a textbook
  if backend/.venv/bin/pip install -q pymupdf pillow; then
    backend/.venv/bin/python tools/books/build_books.py --jobs 3
  else
    echo "skipped: PyMuPDF cannot be installed here (normal on Termux). Import textbooks on the site instead: menu 👤 → 📥 Import a textbook"
  fi
else
  echo "textbooks already built (rebuild: backend/.venv/bin/python tools/books/build_books.py)"
fi

echo
echo "Done. Start the site with:  ./start.sh   (other devices in your Wi-Fi: ./start.sh --lan)"
echo "Add textbooks on the site: menu 👤 → 📥 Import a textbook (or copy PDF/audio into ../books/inbox)"
