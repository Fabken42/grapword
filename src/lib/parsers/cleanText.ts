/**
 * Limpa texto de legendas japonesas (.srt, .vtt, .ass/.ssa)
 * removendo tags de formatação, desenhos vetoriais ASS e furigana inline
 * para que as palavras fiquem intactas na busca.
 */
export function cleanJapaneseSubtitleText(raw: string): string {
  if (!raw) return "";

  let text = raw.replace(/^\uFEFF/, "");

  // Ignora linhas que contenham comandos de desenho vetorial ASS ({\p1}...{\p0})
  if (/\{\\[^}]*\\?p[1-9][^}]*\}/.test(text)) {
    return "";
  }

  // Converte quebras de linha ASS (\N, \n) e espaço rígido (\h)
  text = text
    .replace(/\\N/g, " ")
    .replace(/\\n/g, " ")
    .replace(/\\h/g, " ");

  // Remove blocos de override ASS {...} (ex: {\pos(100,200)}, {\an8}, {\k30})
  text = text.replace(/\{[^}]*\}/g, "");

  // Remove furigana em tags HTML/VTT <rt>...</rt> e <rp>...</rp> mantendo o kanji base
  text = text
    .replace(/<rt[^>]*>[\s\S]*?<\/rt>/gi, "")
    .replace(/<rp[^>]*>[\s\S]*?<\/rp>/gi, "");

  // Remove demais tags HTML/VTT (<i>, <b>, <font>, <c.color>, <ruby>, etc.)
  text = text.replace(/<\/?[^>]+>/g, "");

  // Remove furigana inline logo após kanjis: 食べる → 食(た)べる => 食べる
  // Apenas quando o conteúdo entre parênteses for exclusivamente hiragana/katakana
  text = text.replace(
    /([一-龯々ヶヵ]+)[（(][ぁ-んァ-ヶー・]+[）)]/g,
    "$1"
  );

  // Normaliza quebras de linha e espaços múltiplos
  text = text
    .replace(/\r?\n/g, " ")
    .replace(/[\t\u3000]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  return text;
}
