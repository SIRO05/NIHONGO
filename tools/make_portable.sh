#!/usr/bin/env bash
# A copy of the whole site for another computer (a flash drive): code, built site, dictionary with its audio,
# your imported books (also the paid ones — the copy is for you, do not share it), accounts and progress.
# No git history, no GitHub settings, no e-mail of the GitHub account in it.
#
#   tools/make_portable.sh ../nihongo-app_for_fleshcard              # a fresh copy (accounts and progress of this site)
#   tools/make_portable.sh ../nihongo-app_for_fleshcard --keep-db     # update it, keeping the copy's own accounts/progress
#
# In the copy every book is built in for everyone, also guests (tools/portable_books.py), and guests get the time
# controller (their time stays in the browser and moves to the account on sign-up): the site is built with
# VITE_PORTABLE=1. The site itself does not change.
#
# On the other computer (Linux): copy the folder anywhere and run ./start.sh in it — open http://localhost:5173.
# Needs Python 3.12 there (Ubuntu 24.04 has it). Node.js is not needed: the server serves the built site itself.
# The database is copied as a consistent snapshot (SQLite backup), so the site may keep running here.
set -e
cd "$(dirname "$0")/.."
DEST="${1:?where to? e.g. ../nihongo-app_for_fleshcard}"
KEEP_DB=""; [ "${2:-}" = "--keep-db" ] && KEEP_DB=1
mkdir -p "$DEST"
DEST="$(cd "$DEST" && pwd)"
[ "$DEST" = "$(pwd)" ] && { echo "not into the site itself"; exit 1; }

echo "== copy =="
# the site runs from: backend (+ its venv, data, database), frontend/dist, frontend/public/content.
# Not copied: git/GitHub, editor settings, node_modules (start.sh then serves the built site), the work folder
# (.work: tools' venvs, caches, browser profiles) — except the private Tango audio and the recognition caches.
# --keep-db: the copy's own users keep their recordings (backend/data/user_audio: «Мои записи», own cards' voices)
KEEP=(); [ -n "$KEEP_DB" ] && KEEP=(--exclude '/backend/data/user_audio/')
rsync -a --delete "${KEEP[@]}" \
  --exclude '/.git/' --exclude '/.github/' --exclude '/.claude/' --exclude '/.vscode/' --exclude '/deploy/' \
  --exclude '/frontend/node_modules/' --exclude '__pycache__/' --exclude '.pytest_cache/' \
  --include '/.work/' --include '/.work/private-tango-audio/***' --include '/.work/ocr-cache/***' --include '/.work/heads/***' \
  --exclude '/.work/**' \
  --exclude '/backend/nihongo.db' --exclude '/backend/nihongo.db-*' \
  ./ "$DEST/"

# the database: a consistent snapshot even while the site is running (--keep-db: the copy keeps its own)
if [ -n "$KEEP_DB" ] && [ -f "$DEST/backend/nihongo.db" ]; then
  cp "$DEST/backend/nihongo.db" "$DEST/backend/nihongo.db.before-update"
else
backend/.venv/bin/python - "$DEST/backend/nihongo.db" <<'EOF'
import sqlite3, sys
src = sqlite3.connect('backend/nihongo.db')
dst = sqlite3.connect(sys.argv[1])
src.backup(dst)
dst.close()
EOF
fi

echo "== every book built in for everyone =="
python3 tools/portable_books.py "$DEST"

echo "== build the copy's site (books built in, time controller for guests) =="
cp -a frontend/node_modules "$DEST/frontend/node_modules"
( cd "$DEST/frontend" && VITE_PORTABLE=1 NIHONGO_SKIP_CONTENT=1 npx tsc -b && VITE_PORTABLE=1 NIHONGO_SKIP_CONTENT=1 npx vite build >/dev/null )
rm -rf "$DEST/frontend/node_modules" "$DEST/frontend/tsconfig.tsbuildinfo" "$DEST/.gitignore"

# the database path must not be the absolute path of this computer
sed -i 's#^NIHONGO_DATABASE_URL=.*#NIHONGO_DATABASE_URL=sqlite:///./nihongo.db#' "$DEST/backend/.env"
# no e-mail of the GitHub account in the documents
EMAIL="$(git config user.email 2>/dev/null || true)"
if [ -n "$EMAIL" ]; then
  sed -i "s#$EMAIL#ваш@email#g" "$DEST/README.md" "$DEST/INSTRUCTION.md"
fi
cat > "$DEST/КАК ЗАПУСТИТЬ.txt" <<'EOF'
Nihongo — копия сайта (для себя: тут и платные книги, не распространяйте).
Только для локального использования: в этой папке нет git и настроек GitHub — не загружайте её в GitHub.

Все книги и аудио уже встроены в общую библиотеку и открыты всем, даже без входа (гостевой режим): тесты JLPT
(с проверкой ответов и аудио 聴解 по вопросам), Tango, 総まとめ, 新完全マスター, Buddy N3 и N2, New Approach.
Ваш прогресс по ним сохранён (те же номера книг). Книги, которые вы импортируете уже в этой копии, как обычно
видны только вам (и вашим классам, если поделиться).

Контроль времени (часы ⏱ в шапке) работает у всех. У гостя время хранится в этом браузере (меню «Статистика»);
после регистрации или входа оно переходит в аккаунт.

Linux (Ubuntu 24.04 и новее):
  1. Скопируйте папку куда угодно (например, в домашнюю).
  2. В терминале в этой папке:   ./start.sh
  3. Откройте в браузере:        http://localhost:5173
     Для телефона/планшета в той же Wi-Fi:  ./start.sh --lan  (адрес покажет терминал)
  Остановить — Ctrl+C. Вход — ваш обычный e-mail и пароль (аккаунты и прогресс перенесены).

Если ./start.sh пишет «First run ./setup.sh» (на компьютере другая версия Python):
  запустите ./setup.sh один раз (нужен интернет), потом снова ./start.sh.
Node.js не нужен: сайт уже собран (frontend/dist). Подробно — INSTRUCTION.md.
EOF
du -sh "$DEST"
echo "done: $DEST — on the other computer run ./start.sh there"
