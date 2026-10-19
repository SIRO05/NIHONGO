// Texts of the vocabulary module («Словарь»): device voice, translation stand-ins, sources. Keys are typed here.
const en = {
  'tts.approx': 'read from kanji — small mistakes are possible',
  'tts.voice': 'Japanese voice',
  'tts.voiceAuto': 'Best available',
  'tts.rate': 'Speech rate',
  'tts.test': 'Test',
  'tts.noVoices': 'No Japanese voice on this device',
  'cards.reading': 'Reading in kana (for the voice)',
  'cards.readingHint': 'If set, 🔊 reads this kana — no misreading of kanji.',
  'tts.hint': 'Read by your device’s voice (speech synthesis)',
  'tts.noVoiceTitle': 'No Japanese voice on this device',
  'tts.noVoice': 'Words are read by the device’s speech synthesis, and it has no Japanese voice yet.\nAndroid: Settings → Accessibility (or System → Languages & input) → Text-to-speech output → Preferred engine: Google → ⚙ → Install voice data → Japanese, then restart the browser.\niPhone/iPad: Settings → Accessibility → Spoken Content → Voices → Japanese.\nWindows: Settings → Time & language → Speech → Add voices → Japanese.\nLinux: Chrome/Chromium uses speech-dispatcher; install a Japanese voice for it.',
  'tts.noSpeechTitle': 'This browser cannot read text aloud',
  'tts.noSpeech': 'Open the site in Chrome (Android, Windows, Mac) or Safari (iPhone).',
  'vocab.fallback': 'No translation in this language yet — {lang} shown',
  'vocab.exampleBtn': 'Example',
  'vocab.audioBy': 'Recording: {who}',
  'sources.vocab': 'Vocabulary («Dictionary» module)',
  'sources.vocabText': 'Free data, built by tools/build_vocab.py. JLPT levels are unofficial: the JLPT has not published word lists since 2010, these are the widely used lists of Jonathan Waller. Words without a fitting example sentence show no example. Words are read aloud by your device’s voice; recordings of people are used only where their license allows it.',
  'sources.shareAlike': 'The vocabulary data on this site may be reused under CC BY-SA 4.0 with the same attribution.',
  'sources.privateTango': 'Private build from paid books — for personal use only, do not show this site publicly.',
};

export type VocabDict = typeof en;
export default en;
