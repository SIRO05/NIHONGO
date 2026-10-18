#!/usr/bin/env bash
# One-time setup: installs everything the site needs. Safe to run again.
set -e
cd "$(dirname "$0")"

echo "== 1/3 Backend (Python) =="
if [ ! -d backend/.venv ]; then python3 -m venv backend/.venv; fi
backend/.venv/bin/pip install -q -r backend/requirements.txt
if [ ! -f backend/.env ]; then
  KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(48))")
  printf 'NIHONGO_SECRET_KEY=%s\nNIHONGO_DATABASE_URL=sqlite:///%s/backend/nihongo.db\n' "$KEY" "$PWD" > backend/.env
  echo "created backend/.env"
fi

echo "== 2/3 Frontend (Node.js) =="
npm --prefix frontend install --no-audit --no-fund

echo "== 3/3 Study content (words + audio) =="
if [ ! -f frontend/public/content/levels.json ] && [ ! -d "../books/tango" ]; then
  echo "skipped: no ../books/tango (on a server: upload the built frontend/public/content instead, see INSTRUCTION.md)"
elif [ ! -f frontend/public/content/levels.json ]; then
  python3 tools/build_content.py --n3-cd "../books/tango/N3 Tango 2000/N3 Tango 2000_CD" --n2-cd "../books/tango/N2 Tango 2500/N2 Tango 2500_CD"
else
  echo "content already built"
fi

echo "== 4/4 Textbooks: grammar / reading / listening (pages, audio, transcripts) =="
if [ ! -f frontend/public/content/books/index.json ] && [ ! -d content-src/books ]; then
  echo "skipped: no content-src/books (upload the built content or content-src, see INSTRUCTION.md)"
elif [ ! -f frontend/public/content/books/index.json ]; then
  backend/.venv/bin/pip install -q pymupdf pillow
  backend/.venv/bin/python tools/books/build_books.py --jobs 3
else
  echo "textbooks already built (rebuild: backend/.venv/bin/python tools/books/build_books.py)"
fi

echo
echo "Done. Start the site with:  ./start.sh"
