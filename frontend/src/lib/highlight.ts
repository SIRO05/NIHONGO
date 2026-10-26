/**
 * Find a word inside an example sentence even when the example uses another form of it: 行く → 行った / 行きます,
 * 高い → 高かった, 静か → 静かな, 勉強する → 勉強しました, 分かる → わかりません (written in kana), 来る → 来ない / こない.
 *
 * How: the dictionary form gives the stems its conjugations start with (五段 行く → 行か/行き/行っ/行け/行こ, 一段 食べる →
 * 食べ, する/来る, い-adjectives 高く/高かっ/高けれ…), for the written form and for the reading. The longest stem found in
 * the sentence is the word; the inflection after it (ました, なかった, ている, られる…) is highlighted with it.
 */

const HIRA = /[ぁ-ゖ]/;
const PARTICLE = /[のがをにでともへやはかだ、。！？「」\s]/;

// 五段: the last kana of the dictionary form → the kana its forms end with (ない/ます/て・た/ば/う)
const GODAN: Record<string, string[]> = {
  う: ['わ', 'い', 'っ', 'え', 'お', 'う'], く: ['か', 'き', 'い', 'け', 'こ', 'く'], ぐ: ['が', 'ぎ', 'い', 'げ', 'ご', 'ぐ'],
  す: ['さ', 'し', 'せ', 'そ', 'す'], つ: ['た', 'ち', 'っ', 'て', 'と', 'つ'], ぬ: ['な', 'に', 'ん', 'ね', 'の', 'ぬ'],
  ぶ: ['ば', 'び', 'ん', 'べ', 'ぼ', 'ぶ'], む: ['ま', 'み', 'ん', 'め', 'も', 'む'], る: ['ら', 'り', 'っ', 'れ', 'ろ', 'る'],
};

// what can follow a stem as part of the same word (longest first is tried)
const ENDINGS = [
  'させられませんでした', 'させられました', 'させられない', 'させられる', 'られませんでした', 'ませんでした', 'なければならない',
  'なくてはいけない', 'させられ', 'させます', 'させない', 'させる', 'させた', 'させて', 'られます', 'られない', 'られた',
  'られて', 'られる', 'られ', 'ていました', 'ています', 'ていない', 'ていた', 'ている', 'ておく', 'てしまった', 'てしまう',
  'でいました', 'でいます', 'でいない', 'でいた', 'でいる', 'でしまった', 'でしまう',
  'ちゃった', 'じゃった', 'なかった', 'なくて', 'ないで', 'ない', 'なく', 'ました', 'ません', 'ましょう', 'ます', 'まし', 'たい',
  'たかった', 'たくない', 'たく', 'たら', 'たり', 'ている', 'てる', 'てた', 'て', 'た', 'で', 'だ', 'ば', 'う', 'よう',
  'れる', 'れた', 'れて', 'れ', 'せる', 'せた', 'せて', 'そう', 'すぎる', 'すぎた', 'すぎ', 'かった', 'くない', 'くて', 'く', 'さ',
  'ければ', 'けれ', 'い',
];
// after a noun only what makes it a する-verb (出発します, 加工された) or a な-adjective (静かな) belongs to the word
const NOUN_ENDINGS = [
  'させられました', 'させられる', 'されませんでした', 'しませんでした', 'されました', 'されます', 'されない', 'されている', 'されて',
  'された', 'される', 'させます', 'させる', 'させた', 'させて', 'していました', 'しています', 'している', 'していた', 'しました',
  'しません', 'しましょう', 'します', 'しない', 'しなかった', 'したい', 'したら', 'して', 'した', 'する', 'すれば', 'しよう', 'できます',
  'できない', 'できる', 'な',
];
const isVerb = (w: string) => /[うくぐすつぬぶむる]$/.test(w);
const isAdj = (w: string) => /い$/.test(w) && w.length > 1;

function stems(dict: string): string[] {
  const out = new Set<string>([dict]);
  const last = dict.slice(-1), base = dict.slice(0, -1);
  if (dict.endsWith('する') && dict.length > 2) { // 勉強する: 勉強し/勉強さ/勉強せ/勉強
    const n = dict.slice(0, -2);
    ['し', 'さ', 'せ', 'す'].forEach((k) => out.add(n + k));
    out.add(n);
  } else if (dict === 'する') ['し', 'さ', 'せ', 'す'].forEach((k) => out.add(k));
  else if (dict === 'くる' || dict === '来る') ['こ', 'き', 'く', '来'].forEach((k) => out.add(k === '来' ? '来' : k));
  else if (last === 'い' && base) { // い-adjective (and 一段-looking nouns are harmless): 高 + く/かっ/けれ/さ/そう
    ['く', 'かっ', 'けれ', 'さ', 'そう', 'い', 'すぎ'].forEach((k) => out.add(base + k));
    out.add(base);
  }
  if (last === 'る' && base) out.add(base); // 一段 食べる → 食べ (also 五段 帰る → 帰 + ら/り/っ…)
  if (GODAN[last] && base) GODAN[last].forEach((k) => out.add(base + k));
  if (dict === '行く' || dict === 'いく') out.add(dict.slice(0, -1) + 'っ'); // 行った
  return [...out].filter((s) => s.length >= 1);
}

const clean = (s: string) => s.replace(/（.*?）|\(.*?\)|〜|～|・/g, '').trim();

function variants(w: string): string[] {
  const forms = new Set<string>([w]);
  if (w.endsWith('な') && w.length > 1) forms.add(w.slice(0, -1)); // な-adjective written with な
  if (w.endsWith('だ') && w.length > 1) forms.add(w.slice(0, -1));
  // okurigana written differently: 分かる / 分る, 申し込む / 申込む
  if (/[一-鿿々]/.test(w)) forms.add(w.replace(/([一-鿿々])[ぁ-ゖ]([一-鿿々])/g, '$1$2'));
  if (/ー$/.test(w) && /[ァ-ヺ]/.test(w)) forms.add(w.slice(0, -1)); // トランジスター / トランジスタ
  if (/^[一-鿿々]+[きけりみ]$/.test(w) || /^[一-鿿々]い$/.test(w)) forms.add(w.slice(0, -1)); // 届け → 盗難届, 問い → 問
  return [...forms];
}

type Hit = { at: number; len: number; stemLen: number };

/** The best place of one written form (and its conjugations) in the sentence. `pos` is the form the part of speech
 *  is taken from: the written word (a reading おう of 王 must not be conjugated like the verb 追う). */
function search(sentence: string, form: string, pos: string): Hit | null {
  const inflects = isVerb(pos) || isAdj(pos);
  let best: Hit | null = null;
  for (const stem of inflects ? stems(form) : [form]) {
    const kanaOnly = !/[一-鿿々ァ-ヺ]/.test(stem);
    let from = 0;
    for (;;) {
      const at = sentence.indexOf(stem, from);
      if (at < 0) break;
      from = at + 1;
      const rest = sentence.slice(at + stem.length);
      // で/だ (泳いで, 読んだ) only after the sound changes ん/い; never the copula after a dictionary form (乾くだろう)
      const fits = (e: string) => rest.startsWith(e) && (!/^[でだ]/.test(e) || /[んい]$/.test(stem) && stem !== form);
      const end = (inflects ? ENDINGS : NOUN_ENDINGS).find(fits) ?? '';
      if (stem.length === 1 && kanaOnly && !end) continue; // し, こ… alone are pieces of other words
      if (inflects && stem.length === 1 && form.length > 1 && !end) continue; // 行 alone is not 行く
      // a short kana word must stand on its own: a particle / punctuation / non-kana before or after it (このへんは, そばを)
      if (kanaOnly && stem.length <= 2 && !end) {
        const prev = sentence[at - 1], next = sentence[at + stem.length];
        const free = (c?: string) => !c || !HIRA.test(c) || PARTICLE.test(c);
        if (!free(prev) && !free(next)) continue;
      }
      const len = stem.length + end.length;
      if (!best || stem.length > best.stemLen || (stem.length === best.stemLen && len > best.len)) best = { at, len, stemLen: stem.length };
    }
  }
  return best;
}

/** Kanji of the word with any okurigana between / after them: 引返す finds 引き返す, 浮ぶ finds 浮かぶ, 顔付き finds 顔つき only by kanji 顔. */
function byKanji(sentence: string, w: string): Hit | null {
  const kanji = [...w].filter((c) => /[一-鿿々]/.test(c));
  if (kanji.length < 2 && !(kanji.length === 1 && isVerb(w))) return null;
  const trail = w.match(/[ぁ-ゖ]*$/)![0];
  const inflects = isVerb(w) || isAdj(w);
  const tails = (inflects ? stems('〇' + trail).map((t) => t.slice(1)) : [trail]).filter(Boolean).sort((a, b) => b.length - a.length);
  const re = new RegExp(kanji.join('[ぁ-ゖ]{0,3}') + (tails.length ? `(?:${tails.join('|')})?` : ''));
  const m = re.exec(sentence);
  if (!m) return null;
  let text = m[0];
  if (inflects) { // then its inflection
    const rest = sentence.slice(m.index + text.length);
    text += ENDINGS.find((e) => rest.startsWith(e) && !/^[でだ]/.test(e)) ?? '';
  }
  return { at: m.index, len: text.length, stemLen: kanji.length };
}

const hira = (t: string) => t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Kanji of the word may be written in kana and kana in katakana: 長引く finds 長びく, 追い付く 追いつく, 時折 時おり. */
function mixed(sentence: string, w: string, reading: string): Hit | null {
  const kanji = [...w].filter((c) => /[一-鿿々]/.test(c)).length;
  if (!kanji || kanji === w.length && kanji < 2) return null;
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const inflects = isVerb(w) || isAdj(w);
  const base = inflects ? w.slice(0, -1) : w;
  const tails = inflects ? stems('〇' + w.slice(-1)).map((t) => t.slice(1)).filter(Boolean).sort((x, y) => y.length - x.length) : [];
  // verbs: the kana for a kanji as short as the okurigana after it allows (長びき); nouns: as long as the reading allows (時おり)
  const body = [...base].map((c) => (/[一-鿿々]/.test(c) ? `(?:${c}|[ぁ-ゖ]{1,3}${inflects ? '?' : ''})` : esc(c))).join('');
  const re = new RegExp(`(${body})` + (tails.length ? `(?:${tails.map(esc).join('|')})` : ''));
  const h = hira(sentence), m = re.exec(h);
  if (!m) return null;
  const kept = [...m[1]].filter((c) => /[一-鿿々]/.test(c)).length;
  if (!kept || kept === kanji) return null; // nothing of the word left, or the plain spelling (found before)
  // the kana that stand for kanji must be part of the word's reading (時おり: おり in ときおり)
  const kanaRun = m[1].replace(/[一-鿿々]/g, ' ').split(' ').filter(Boolean);
  if (reading && !kanaRun.every((k) => hira(reading).includes(k))) return null;
  let len = m[0].length;
  if (inflects) len += (ENDINGS.find((e) => h.slice(m.index + len).startsWith(e) && !/^[でだ]/.test(e)) ?? '').length;
  return { at: m.index, len, stemLen: base.length };
}

/**
 * The word written in kanji the card does not show (ゆでる → 茹でた, あいさつ → 挨拶): found in the example's reading
 * (kana, made for the speech), then carried over to the sentence by the characters both have in common.
 */
function viaKana(sentence: string, kana: string, reading: string): Hit | null {
  const hk = hira(kana), hs = hira(sentence);
  const hit = search(hk, reading, reading);
  if (!hit) return null;
  // longest common subsequence of the two texts: the shared kana / punctuation anchor the kanji between them
  const n = hs.length, m = hk.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = hs[i] === hk[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const toS = new Int32Array(m).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (hs[i] === hk[j]) { toS[j] = i; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const a = hit.at, b = hit.at + hit.len - 1;
  let start = -1, end = -1;
  if (toS[a] >= 0) start = toS[a]; else { for (let j = a - 1; j >= 0; j--) if (toS[j] >= 0) { start = toS[j] + 1; break; } if (start < 0) start = 0; }
  if (toS[b] >= 0) end = toS[b]; else { for (let j = b + 1; j < m; j++) if (toS[j] >= 0) { end = toS[j] - 1; break; } if (end < 0) end = n - 1; }
  if (end < start || end - start > hit.len + 2) return null;
  return { at: start, len: end - start + 1, stemLen: 1 };
}

/** [before, highlighted, after]; highlighted is '' when the word is not in the sentence. `kana`: the example read in
 *  kana (ex.kana), used when the sentence writes the word in kanji the card does not show. */
export function findInSentence(sentence: string, word: string, reading?: string, kana?: string): [string, string, string] {
  if (!sentence || !word) return [sentence, '', ''];
  const w = clean(word), r = clean(reading ?? '');
  const pick = (hits: (Hit | null)[]) => hits.reduce<Hit | null>((b, h) => (h && (!b || h.stemLen > b.stemLen || (h.stemLen === b.stemLen && h.len > b.len)) ? h : b), null);
  // the written form first; the reading only when the sentence writes the word in kana (分かる → わかります)
  const best = pick(variants(w).map((f) => search(sentence, f, w))) ?? byKanji(sentence, w)
    ?? (r && r !== w ? pick(variants(r).map((f) => search(sentence, f, /[一-鿿々]/.test(w) ? w.replace(/^[^ぁ-ゖ]+/, r.slice(0, 1)) : r))) : null)
    ?? pick(variants(hira(w)).map((f) => search(hira(sentence), f, w))) // ドキドキ, ズレている (katakana for kana)
    ?? mixed(sentence, w, r)
    ?? (kana && (r || !/[一-鿿々]/.test(w)) ? viaKana(sentence, kana, hira(r || w)) : null);
  if (!best) return [sentence, '', ''];
  return [sentence.slice(0, best.at), sentence.slice(best.at, best.at + best.len), sentence.slice(best.at + best.len)];
}
