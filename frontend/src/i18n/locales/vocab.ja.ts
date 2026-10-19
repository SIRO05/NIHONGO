import type { VocabDict } from './vocab.en';

const ja: VocabDict = {
  'tts.approx': '漢字から読み上げ — 誤読の可能性あり',
  'tts.voice': '日本語の音声',
  'tts.voiceAuto': '最適な音声',
  'tts.rate': '読み上げ速度',
  'tts.test': 'テスト',
  'tts.noVoices': 'この端末に日本語の音声がありません',
  'cards.reading': '読み（かな・読み上げ用）',
  'cards.readingHint': '入力すると 🔊 はこのかなを読みます（漢字の誤読なし）。',
  'tts.hint': '端末の音声合成で読み上げます',
  'tts.noVoiceTitle': 'この端末に日本語の音声がありません',
  'tts.noVoice': '単語は端末の音声合成で読み上げますが、日本語の音声がまだありません。\nAndroid：設定 → ユーザー補助（またはシステム → 言語と入力）→ テキスト読み上げの出力 → 優先するエンジン：Google → ⚙ → 音声データのインストール → 日本語。その後ブラウザを再起動してください。\niPhone/iPad：設定 → アクセシビリティ → 読み上げコンテンツ → 声 → 日本語。\nWindows：設定 → 時刻と言語 → 音声認識 → 音声を追加 → 日本語。',
  'tts.noSpeechTitle': 'このブラウザは読み上げができません',
  'tts.noSpeech': 'Chrome（Android・Windows・Mac）または Safari（iPhone）で開いてください。',
  'vocab.fallback': 'この言語の訳はまだありません（{lang}を表示）',
  'vocab.exampleBtn': '例文',
  'vocab.audioBy': '録音：{who}',
  'sources.vocab': '単語（「単語帳」モジュール）',
  'sources.vocabText': '自由に使えるデータから tools/build_vocab.py で作成しています。JLPTのレベルは非公式です（2010年以降、公式の語彙リストはありません）。広く使われている Jonathan Waller のリストを使っています。適切な例文がない単語には例文を表示しません。読み上げは端末の音声合成で、人の録音はライセンスが再利用を認めるものだけを使っています。',
  'sources.shareAlike': 'このサイトの単語データは、同じクレジット表示のうえ CC BY-SA 4.0 で再利用できます。',
  'sources.privateTango': '有料書籍からの個人用ビルドです。個人利用のみ。このサイトを公開しないでください。',
};

export default ja;
