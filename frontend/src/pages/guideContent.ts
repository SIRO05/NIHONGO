import type { Lang } from '@/lib/types';

/** User guide shown at /guide. Each section: [icon, title, items, link?]. */
export type GuideSection = { icon: string; title: string; items: string[]; link?: [string, string] };

const ru: GuideSection[] = [
  { icon: '🚀', title: 'Начало', items: [
    'Зарегистрируйтесь («Войти» → «Регистрация»). Без входа сайтом тоже можно пользоваться, но прогресс сохранится только в этом браузере.',
    'Кнопка 🌐 вверху: язык интерфейса (日本語 / English / Русский / O‘zbekcha) и отдельно язык переводов слов (文A). Кнопка ☀️/🌙 — светлая или тёмная тема.',
    'Меню 👤 (справа сверху): профиль, время и прогресс, панель учителя/админа (если есть роль), выход.',
    'Главная страница показывает время занятий за сегодня, карточки к повторению и кнопку «Продолжить» — последний открытый урок.',
  ] },
  { icon: '語', title: 'Словарь (слова и кандзи)', items: [
    'Уровень (N5…N1) → глава (существительные, глаголы, прилагательные…) → раздел из ~20 слов, частые слова первыми. Слова и переводы — из свободного словаря JMdict, примеры — из Tatoeba; 🔊 читает голос вашего устройства.',
    '«Карточки»: нажмите на карточку, чтобы перевернуть; 🔊 — произношение; отмечайте «знаю» / «учу». В профиле можно выбрать, что показывать на лицевой стороне.',
    '«Список» — все слова раздела с переводом; «Тест» — 4 вида вопросов: слово → значение, значение → слово, чтение, аудио → слово.',
  ], link: ['/levels', 'Открыть словарь'] },
  { icon: '文', title: 'Грамматика, Чтение, Аудирование', items: [
    'В каждом разделе только свои учебники: в «Грамматике» — книги по грамматике, в «Чтении» — по чтению, в «Аудировании» — курсы с аудио (いろどり). «Все учебники» — полный список, там же пробные тесты JLPT.',
    'Выберите уровень и учебник → откроется его собственная структура (課, недели/дни, части). Статус урока: не начат / в процессе / пройден.',
    'В уроке слева — страницы книги (масштаб, переход к странице), справа — вкладки инструментов.',
  ], link: ['/library', 'Все учебники'] },
  { icon: '🧭', title: 'Вкладки урока', items: [
    '«Метод» — 6 шагов эффективного занятия для этого навыка; отмечайте выполненные.',
    '«Аудио» — скорость 0.5–1.5×, повтор фразы, отрезок A–B, режим shadowing (пауза после каждой фразы), диктант с оценкой точности, текст записи (скрыт до проверки), запись своего голоса.',
    '«Ответы» — лист ответов. В тестах JLPT ответы проверяются автоматически; в остальных книгах сверяйтесь со страницами ответов и отмечайте ✓/✗. Ошибки сами становятся карточками для повторения.',
    '«Карточки» — свои карточки (фраза, конструкция) и конструкции урока одной кнопкой. «Заметки» — личные заметки к уроку. «Таймер» (в чтении) — чтение на время, как на экзамене.',
  ] },
  { icon: '🔍', title: 'Масштаб и таймер', items: [
    'Страницы книги открываются в масштабе 100% (по ширине). Кнопки − / ＋ меняют масштаб от 50% до 300%; на телефоне — щипок двумя пальцами, на компьютере — Ctrl + колесо мыши. Нажатие на «100%» возвращает исходный размер.',
    '🔍 или двойное нажатие на страницу — открыть её на весь экран: увеличение до 6×, перетаскивание пальцем, стрелки ← → для соседних страниц.',
    'Размер всего интерфейса (текст, карточки, таблицы) меняется в меню 🌐 → «Размер интерфейса».',
    '«Таймер» (в чтении и тестах): задайте цель в минутах и нажмите «Старт». Когда время выйдет, прозвучит сигнал (и вибрация на телефоне), а таймер продолжит считать и покажет перерасход: «Потрачено 12:30 из 10:00 (125%)». «Завершить» сохраняет попытку в истории урока.',
    'На телефоне вкладки урока — внизу экрана: нажмите вкладку, чтобы открыть панель, и ещё раз — чтобы свернуть. Аудио и таймер продолжают работать, пока панель свёрнута.',
  ] },
  { icon: '📥', title: 'Свои учебники (импорт)', items: [
    'Меню 👤 → «Импорт учебника» (или кнопка в библиотеке). Выберите PDF учебника и аудио (MP3, M4A, WAV или ZIP) — можно целую папку.',
    'Сайт сам читает книгу: закладки PDF, заголовки уроков (第1課, 1日目, Unit 1…), страницы ответов и скриптов, предисловие с рекомендациями авторов, и раскладывает аудио по урокам. Если админ подключил Claude AI, анализ ещё точнее (особенно для сканов).',
    'Проверьте уроки (кнопка 👁 показывает страницу), поправьте при необходимости и нажмите «Сохранить» — появятся уроки со всеми инструментами.',
    'Импортируйте только книги, которые у вас есть. Книга хранится только на устройстве, где запущен сайт, видна только вам и доступна только в локальной сети (Wi-Fi). Учитель может показать свою книгу своим классам.',
  ], link: ['/import', 'Импортировать учебник'] },
  { icon: '🔁', title: 'Повторение (FSRS)', items: [
    'Все ваши карточки (ошибки, конструкции, аудио) повторяются по алгоритму FSRS — он сам решает, когда показать карточку снова.',
    'Сначала вспомните ответ, затем откройте (Пробел) и оцените: 1 — снова, 2 — трудно, 3 — хорошо, 4 — легко.',
    'Лучше всего — каждый день понемногу: 10–15 минут повторения + один новый урок.',
  ], link: ['/review', 'Открыть повторение'] },
  { icon: '⏱', title: 'Время, прогресс и поиск', items: [
    'Время считается автоматически по видам занятий и по разделам/урокам. Смотрите отчёт в «Время и прогресс».',
    '«Поиск» — по словам, чтениям и переводам во всех разделах словаря.',
  ] },
  { icon: '🎓', title: 'Учитель', items: [
    'Панель учителя: создайте класс → получите код приглашения → отправьте его ученикам.',
    'Ученик вводит код в «Профиль → Вступить в класс». Учитель видит время занятий, прогресс и результаты тестов каждого ученика.',
  ] },
  { icon: '🛠', title: 'Администратор', items: [
    'Админ-панель (меню 👤 → «Админ-панель»): статистика сайта, все пользователи — смена роли (ученик / учитель / админ), блокировка, удаление.',
    'Вкладка «Учебники»: скрыть или показать книгу ученикам и инструкция, как добавить новую книгу.',
    'Первого админа назначают на сервере командой (из папки backend): .venv/bin/python -m app.cli set-role --email ваш@email --role admin — затем выйдите и войдите снова.',
  ] },
];

const en: GuideSection[] = [
  { icon: '🚀', title: 'Getting started', items: [
    'Sign up (“Log in” → “Sign up”). You can use the site without an account, but progress is then kept only in this browser.',
    'The 🌐 button: interface language (日本語 / English / Русский / O‘zbekcha) and, separately, the translation language for words (文A). ☀️/🌙 switches the theme.',
    'The 👤 menu (top right): profile, time & progress, teacher/admin panel (if you have the role), log out.',
    'Home shows today’s study time, cards due for review and “Continue” — the last lesson you opened.',
  ] },
  { icon: '語', title: 'Vocabulary (words and kanji)', items: [
    'Level (N5…N1) → chapter (nouns, verbs, adjectives…) → section of ~20 words, frequent words first. Words and translations come from the free JMdict dictionary, examples from Tatoeba; 🔊 uses your device’s voice.',
    '“Cards”: click a card to flip it, 🔊 plays the word, mark “known” / “learning”. Choose what is shown on the front in your profile.',
    '“List” — all words of the section with translations; “Quiz” — 4 question types: word → meaning, meaning → word, reading, audio → word.',
  ], link: ['/levels', 'Open vocabulary'] },
  { icon: '文', title: 'Grammar, Reading, Listening', items: [
    'Each section shows only its own textbooks: grammar books in Grammar, reading books in Reading, audio courses (いろどり) in Listening. “All textbooks” lists everything, including the JLPT sample tests.',
    'Pick a level and a textbook → its own structure opens (課, weeks/days, parts). Lesson status: not started / in progress / done.',
    'In a lesson: book pages on the left (zoom, jump to page), tool tabs on the right.',
  ], link: ['/library', 'All textbooks'] },
  { icon: '🧭', title: 'Lesson tabs', items: [
    '“Method” — 6 steps of an effective session for this skill; tick them off.',
    '“Audio” — speed 0.5–1.5×, repeat phrase, A–B loop, shadowing (pause after each phrase), dictation with an accuracy score, transcript (hidden until you check), record yourself.',
    '“Answers” — answer sheet. JLPT tests are checked automatically; for other books compare with the answer pages and mark ✓/✗. Mistakes become review cards.',
    '“Cards” — your own cards and the lesson’s grammar points in one click. “Notes” — personal notes. “Timer” (reading) — timed reading as in the exam.',
  ] },
  { icon: '🔍', title: 'Zoom and timer', items: [
    'Book pages open at 100% (fit width). − / ＋ change the size from 50% to 300%; pinch on a phone, Ctrl + mouse wheel on a computer. Tap “100%” to go back.',
    '🔍 or a double tap on a page opens it full screen: zoom up to 6×, drag with a finger, ← → for the next pages.',
    'The size of the whole interface (text, cards, tables) is in the 🌐 menu → “Interface size”.',
    '“Timer” (reading and tests): set a goal in minutes and press “Start”. When the time is up it rings (and vibrates on phones) and keeps counting, showing the overtime: “Spent 12:30 of 10:00 (125%)”. “Finish” saves the attempt in the lesson history.',
    'On phones the lesson tabs are at the bottom: tap a tab to open the panel, tap again to fold it. Audio and the timer keep running while it is folded.',
  ] },
  { icon: '📥', title: 'Your own textbooks (import)', items: [
    'Menu 👤 → “Import a textbook” (or the button in the library). Choose the textbook PDF and its audio (MP3, M4A, WAV or ZIP) — a whole folder works too.',
    'The site reads the book itself: PDF bookmarks, lesson headings (第1課, 1日目, Unit 1…), answer and transcript pages, the preface with the authors’ advice, and puts the audio into lessons. With Claude AI enabled by the admin the analysis is even more precise (especially for scans).',
    'Check the lessons (👁 shows the page), correct them if needed and press “Save” — the lessons appear with all the tools.',
    'Import only books you own. The book stays on the device that runs the site, is visible only to you and only in the local network (Wi-Fi). A teacher can show their book to their classes.',
  ], link: ['/import', 'Import a textbook'] },
  { icon: '🔁', title: 'Review (FSRS)', items: [
    'All your cards (mistakes, grammar points, audio) are scheduled by FSRS — it decides when to show a card again.',
    'Recall the answer first, then reveal it (Space) and grade: 1 again, 2 hard, 3 good, 4 easy.',
    'Best routine: a little every day — 10–15 minutes of review + one new lesson.',
  ], link: ['/review', 'Open review'] },
  { icon: '⏱', title: 'Time, progress and search', items: [
    'Study time is tracked automatically per activity and per section/lesson — see “Time & progress”.',
    '“Search” finds words, readings and translations across the vocabulary.',
  ] },
  { icon: '🎓', title: 'Teacher', items: [
    'Teacher panel: create a class → get an invite code → send it to your students.',
    'Students enter the code in “Profile → Join a class”. The teacher sees each student’s study time, progress and quiz results.',
  ] },
  { icon: '🛠', title: 'Administrator', items: [
    'Admin panel (👤 menu → “Admin panel”): site statistics, all users — change role (student / teacher / admin), block, delete.',
    '“Textbooks” tab: hide or show a book for students, and how to add a new book.',
    'The first admin is set on the server (in the backend folder): .venv/bin/python -m app.cli set-role --email you@email --role admin — then log out and in again.',
  ] },
];

const uz: GuideSection[] = [
  { icon: '🚀', title: 'Boshlash', items: [
    'Ro‘yxatdan o‘ting («Kirish» → «Ro‘yxatdan o‘tish»). Hisobsiz ham foydalanish mumkin, lekin natijalar faqat shu brauzerda saqlanadi.',
    '🌐 tugmasi: interfeys tili (日本語 / English / Русский / O‘zbekcha) va alohida so‘zlar tarjimasi tili (文A). ☀️/🌙 — mavzu.',
    '👤 menyusi (yuqori o‘ngda): profil, vaqt va natijalar, o‘qituvchi/admin paneli (rol bo‘lsa), chiqish.',
    'Bosh sahifada bugungi vaqt, takrorlanadigan kartochkalar va «Davom ettirish» — oxirgi ochilgan dars.',
  ] },
  { icon: '語', title: 'Lug‘at (so‘zlar va kanji)', items: [
    'Daraja (N5…N1) → bob (otlar, fe’llar, sifatlar…) → ~20 so‘zli bo‘lim, ko‘p ishlatiladigan so‘zlar birinchi. So‘zlar va tarjimalar bepul JMdict lug‘atidan, misollar Tatoebadan; 🔊 qurilmangiz ovozi bilan o‘qiydi.',
    '«Kartochkalar»: aylantirish uchun bosing, 🔊 — talaffuz, «bilaman» / «o‘rganyapman» deb belgilang.',
    '«Ro‘yxat» — bo‘limdagi barcha so‘zlar; «Test» — 4 xil savol: so‘z → ma’no, ma’no → so‘z, o‘qilish, audio → so‘z.',
  ], link: ['/levels', 'Lug‘atni ochish'] },
  { icon: '文', title: 'Grammatika, O‘qish, Tinglash', items: [
    'Har bir bo‘limda faqat o‘z darsliklari: Grammatikada — grammatika kitoblari, O‘qishda — o‘qish kitoblari, Tinglashda — audio kurslar (いろどり). «Barcha darsliklar» — to‘liq ro‘yxat, JLPT sinov testlari ham shu yerda.',
    'Daraja va darslikni tanlang → uning o‘z tuzilmasi ochiladi (課, hafta/kun, qismlar).',
    'Darsda chapda — kitob sahifalari, o‘ngda — vositalar yorliqlari.',
  ], link: ['/library', 'Barcha darsliklar'] },
  { icon: '🧭', title: 'Dars yorliqlari', items: [
    '«Metod» — samarali mashg‘ulotning 6 qadami.',
    '«Audio» — tezlik 0.5–1.5×, iborani takrorlash, A–B, shadowing, diktant va aniqlik bahosi, yozuv matni, o‘z ovozingizni yozish.',
    '«Javoblar» — JLPT testlari avtomatik tekshiriladi; boshqa kitoblarda javob sahifalari bilan solishtirib ✓/✗ belgilang. Xatolar kartochkaga aylanadi.',
    '«Kartochkalar», «Eslatmalar», «Taymer» (o‘qishda vaqtga o‘qish).',
  ] },
  { icon: '🔍', title: 'Masshtab va taymer', items: [
    'Kitob sahifalari 100% (kenglik bo‘yicha) ochiladi. − / ＋ o‘lchamni 50% dan 300% gacha o‘zgartiradi; telefonda ikki barmoq bilan, kompyuterda Ctrl + g‘ildirak. «100%» — asl o‘lcham.',
    '🔍 yoki sahifaga ikki marta bosish — to‘liq ekran: 6× gacha kattalashtirish, barmoq bilan surish, ← → qo‘shni sahifalar.',
    'Butun interfeys o‘lchami 🌐 menyusida → «Interfeys o‘lchami».',
    '«Taymer» (o‘qish va testlarda): maqsadni daqiqada kiriting va «Start»ni bosing. Vaqt tugaganda signal chalinadi (telefonda tebranish), taymer hisoblashda davom etadi va ortiqcha vaqtni ko‘rsatadi: «10:00 dan 12:30 sarflandi (125%)». «Yakunlash» urinishni saqlaydi.',
    'Telefonda dars yorliqlari pastda: panelni ochish uchun yorliqni bosing, yopish uchun yana bosing. Audio va taymer yopiq panelda ham ishlaydi.',
  ] },
  { icon: '📥', title: 'O‘z darsliklaringiz (import)', items: [
    'Menyu 👤 → «Darslikni import qilish». Darslik PDF faylini va audiosini (MP3, M4A, WAV yoki ZIP) tanlang — butun papka ham bo‘ladi.',
    'Sayt kitobni o‘zi o‘qiydi: PDF xatcho‘plari, dars sarlavhalari (第1課, 1日目, Unit 1…), javob va skript sahifalari, mualliflar tavsiyalari, audioni darslarga joylaydi. Admin Claude AI’ni ulagan bo‘lsa, tahlil yanada aniqroq.',
    'Darslarni tekshiring (👁 sahifani ko‘rsatadi), kerak bo‘lsa tuzating va «Saqlash»ni bosing.',
    'Faqat o‘zingizda bor kitoblarni import qiling. Kitob faqat sayt ishlayotgan qurilmada saqlanadi, faqat sizga va faqat lokal tarmoqda (Wi-Fi) ko‘rinadi. O‘qituvchi kitobini sinflariga ko‘rsatishi mumkin.',
  ], link: ['/import', 'Darslikni import qilish'] },
  { icon: '🔁', title: 'Takrorlash (FSRS)', items: [
    'Barcha kartochkalar FSRS algoritmi bo‘yicha takrorlanadi.',
    'Avval javobni eslang, keyin oching (Probel) va baholang: 1 — qayta, 2 — qiyin, 3 — yaxshi, 4 — oson.',
    'Har kuni oz-ozdan: 10–15 daqiqa takrorlash + bitta yangi dars.',
  ], link: ['/review', 'Takrorlashni ochish'] },
  { icon: '⏱', title: 'Vaqt, natijalar va qidiruv', items: [
    'Vaqt avtomatik hisoblanadi — «Vaqt va natijalar» sahifasida.',
    '«Qidiruv» — so‘zlar, o‘qilishlar va tarjimalar bo‘yicha.',
  ] },
  { icon: '🎓', title: 'O‘qituvchi', items: [
    'O‘qituvchi paneli: sinf yarating → taklif kodini oling → o‘quvchilarga yuboring.',
    'O‘quvchi kodni «Profil → Sinfga qo‘shilish»da kiritadi. O‘qituvchi har bir o‘quvchining vaqti va natijalarini ko‘radi.',
  ] },
  { icon: '🛠', title: 'Administrator', items: [
    'Admin paneli (👤 → «Admin paneli»): statistika, foydalanuvchilar — rolni o‘zgartirish, bloklash, o‘chirish.',
    '«Darsliklar» yorlig‘i: kitobni yashirish/ko‘rsatish va yangi kitob qo‘shish yo‘riqnomasi.',
    'Birinchi admin serverda buyruq bilan tayinlanadi (backend papkasida): .venv/bin/python -m app.cli set-role --email email --role admin — keyin qayta kiring.',
  ] },
];

const ja: GuideSection[] = [
  { icon: '🚀', title: 'はじめに', items: [
    '登録してください（「ログイン」→「新規登録」）。ログインしなくても使えますが、進み具合はこのブラウザにだけ保存されます。',
    '🌐 ボタン：表示言語と、単語の訳の言語（文A）を別々に選べます。☀️/🌙 でテーマを切り替え。',
    '👤 メニュー（右上）：プロフィール、学習時間、教師／管理者パネル、ログアウト。',
    'ホームには今日の学習時間、復習カード、「続ける」（最後に開いた課）が表示されます。',
  ] },
  { icon: '語', title: '語彙（単語・漢字）', items: [
    'レベル（N5〜N1）→ 章（名詞・動詞・形容詞など）→ 約20語のセクション。よく使う語から並んでいます。単語と訳は無料の辞書 JMdict、例文は Tatoeba から。🔊は端末の音声で読み上げます。',
    '「カード」：クリックで裏返し、🔊 で発音、「覚えた」／「学習中」を記録。',
    '「リスト」と「テスト」（意味・逆・読み・音声の4種類）。',
  ], link: ['/levels', '語彙を開く'] },
  { icon: '文', title: '文法・読解・聴解', items: [
    '各セクションにはその分野の教科書だけが表示されます（文法の本・読解の本・音声付きコース いろどり）。「すべての教科書」に全部と JLPT 問題例があります。',
    'レベルと教科書を選ぶと、その本の構成（課・週／日・部）が開きます。',
    '課のページ：左に本のページ、右に学習ツールのタブ。',
  ], link: ['/library', 'すべての教科書'] },
  { icon: '🧭', title: '課のタブ', items: [
    '「方法」— 効果的な学習の6ステップ。',
    '「音声」— 速度、フレーズ反復、A–B、シャドーイング、ディクテーション、スクリプト、録音。',
    '「解答」— JLPT は自動採点。その他の本は解答ページと照らし合わせて ✓/✗。間違いは復習カードになります。',
    '「カード」「メモ」「タイマー」（読解の時間計測）。',
  ] },
  { icon: '🔍', title: '拡大とタイマー', items: [
    '本のページは100%（幅に合わせる）で開きます。− / ＋ で50%〜300%に変更。スマホはピンチ、PCは Ctrl + ホイール。「100%」で元に戻ります。',
    '🔍 またはページをダブルタップで全画面表示：最大6倍、指でドラッグ、← → で前後のページ。',
    '画面全体の大きさは 🌐 メニュー →「表示サイズ」で変えられます。',
    '「タイマー」（読解・テスト）：目標の分数を入れて「スタート」。時間になると音（スマホは振動）で知らせ、そのまま計り続けて超過時間を表示します（例：「10:00 中 12:30（125%）」）。「終了」で記録を保存します。',
    'スマホでは課のタブは画面の下にあります。タブを押すとパネルが開き、もう一度押すと閉じます。閉じても音声とタイマーは動き続けます。',
  ] },
  { icon: '📥', title: '自分の教科書（インポート）', items: [
    'メニュー 👤 →「教科書をインポート」。教科書のPDFと音声（MP3・M4A・WAV・ZIP）を選びます。フォルダごとでもOK。',
    'サイトが本を自動で読み取ります：PDFのしおり、課の見出し（第1課・1日目・Unit 1…）、解答・スクリプトのページ、まえがきの学習法、音声の課への割り当て。管理者がClaude AIを設定していれば、さらに正確です（特にスキャン本）。',
    '課を確認し（👁 でページ表示）、必要なら直して「保存」を押すと、すべてのツール付きの課ができます。',
    '自分が持っている本だけをインポートしてください。本はサイトを動かしている端末にのみ保存され、本人だけが、ローカルネットワーク（Wi-Fi）内でのみ見られます。先生は自分のクラスに公開できます。',
  ], link: ['/import', '教科書をインポート'] },
  { icon: '🔁', title: '復習（FSRS）', items: [
    'すべてのカードは FSRS で次の復習日が決まります。',
    'まず答えを思い出し、スペースで確認して評価：1 もう一度、2 難しい、3 良い、4 簡単。',
    '毎日少しずつ：復習10〜15分＋新しい課を1つ。',
  ], link: ['/review', '復習を開く'] },
  { icon: '⏱', title: '時間・進み具合・検索', items: [
    '学習時間は自動で記録されます（「学習時間と進度」）。',
    '「検索」で単語・読み・訳を探せます。',
  ] },
  { icon: '🎓', title: '教師', items: [
    'クラスを作成 → 招待コードを学生に送る。',
    '学生は「プロフィール → クラスに参加」でコードを入力。教師は学生の学習時間と結果を見られます。',
  ] },
  { icon: '🛠', title: '管理者', items: [
    '管理パネル（👤 → 管理パネル）：統計、ユーザーの役割変更・ブロック・削除。',
    '「教科書」タブ：本の表示／非表示と、新しい本の追加方法。',
    '最初の管理者はサーバーでコマンドで設定します（backend フォルダ）：.venv/bin/python -m app.cli set-role --email メール --role admin — その後ログインし直してください。',
  ] },
];

export const GUIDE: Record<Lang, GuideSection[]> = { ru, en, uz, ja };
