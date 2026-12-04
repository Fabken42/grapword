export interface CleanedSubtitleLine {
  text: string;
  speaker: string;
}

const MUSIC_NOTE_REGEX = /[♪♫♬🎵🎶]/;
const URL_OR_CREDIT_REGEX =
  /(https?:\/\/|www\.|\.(com|net|org|jp)\b|字幕制作|字幕提供|翻訳[:：])/i;

// Termos típicos de efeitos sonoros / direções de cena dentro de parênteses (não são nomes de falantes)
const NON_SPEAKER_INNER_REGEX =
  /(音$|声$|笑い|歓声|拍手|ため息|息|泣き|叫び|うめき|咳|せき|くしゃみ|悲鳴|ざわめき|どよめき|足音|爆発|雷|雨|風|鐘|チャイム|サイレン|ベル|ブザー|ノック|ドア|扉|音楽|ＢＧＭ|BGM|SE|SFX|小声|大声|独り言|回想|ナレ|エコー|電話越し|テレビ越し|ラジオ越し|無言|沈黙|間|中略|略|字幕|テロップ|画面|提供|CM|♪)/i;

// Prefixo de falante com dois-pontos: somente kanji/katakana/alfabeto (1–12 chars), evitando falsos positivos como "時間は12:30"
const COLON_SPEAKER_REGEX =
  /^([ァ-ヶー一-龯々ヶa-zA-ZＡ-Ｚａ-ｚ・＆&]{1,12})[：:]\s*(.+)$/;

// Rótulo de falante no início da linha dentro de parênteses/colchetes seguido por fala
const LEADING_BRACKET_SPEAKER_REGEX =
  /^[（(\[［]([^）)\]］]{1,30})[）)\]］]\s*(.+)$/;

// Conteúdo mínimo útil (ao menos um caractere japonês ou letra/dígito)
const HAS_SPOKEN_CONTENT_REGEX = /[\u3040-\u30ff\u4e00-\u9faf\u3400-\u4dbfa-zA-Z0-9]/;

function isLikelySpeakerLabel(inner: string): boolean {
  const trimmed = inner.trim();
  if (!trimmed || trimmed.length > 24) return false;
  if (NON_SPEAKER_INNER_REGEX.test(trimmed)) return false;
  // Frases longas com pontuação de diálogo raramente são nomes de falantes
  if (/[。！？!?、,]/.test(trimmed)) return false;
  return true;
}

/**
 * Extrai somente o texto EFETIVAMENTE FALADO pelos personagens de uma legenda japonesa,
 * separando rótulos de falante (ex: "（オールマイト）速い" -> speaker: "オールマイト", text: "速い")
 * e descartando efeitos sonoros, músicas (♪), placas (【...】), furigana e tags de formatação.
 */
export function parseSpokenSubtitleLine(raw: string): CleanedSubtitleLine {
  if (!raw) return { text: "", speaker: "" };

  let text = raw.replace(/^\uFEFF/, "");

  // Ignora linhas que contenham comandos de desenho vetorial ASS ({\p1}...{\p0})
  if (/\{\\[^}]*\\?p[1-9][^}]*\}/.test(text)) {
    return { text: "", speaker: "" };
  }

  // Preserva quebras de linha inicialmente para tratar múltiplos falantes no mesmo bloco
  text = text
    .replace(/\r\n/g, "\n")
    .replace(/\\N/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\h/g, " ");

  // Remove blocos de override ASS {...}
  text = text.replace(/\{[^}]*\}/g, "");

  // Remove furigana em tags HTML/VTT <rt>...</rt> e <rp>...</rp> mantendo o kanji base
  text = text
    .replace(/<rt[^>]*>[\s\S]*?<\/rt>/gi, "")
    .replace(/<rp[^>]*>[\s\S]*?<\/rp>/gi, "");

  // Remove demais tags HTML/VTT
  text = text.replace(/<\/?[^>]+>/g, "");

  const sublines = text.split("\n");
  const spokenParts: string[] = [];
  const speakers: string[] = [];

  for (const rawSub of sublines) {
    let sub = rawSub.replace(/[\t\u3000]+/g, " ").trim();
    if (!sub) continue;

    // 1) Descarta músicas (OP / ED / Insert songs) e créditos/URLs
    if (MUSIC_NOTE_REGEX.test(sub)) continue;
    if (URL_OR_CREDIT_REGEX.test(sub)) continue;

    // 2) Remove setas/marcadores decorativos no início da sublinha (ex: "→（デク）...")
    sub = sub.replace(/^[→➡⇒▶▷▽▼★☆◆◇■□・]+\s*/, "").trim();
    if (!sub) continue;

    // 3) Extrai rótulo de falante no início da linha: "（オールマイト）速い" ou "［デク］すごい"
    let leadingMatch = sub.match(LEADING_BRACKET_SPEAKER_REGEX);
    while (leadingMatch) {
      const inner = leadingMatch[1].trim();
      if (isLikelySpeakerLabel(inner) && !speakers.includes(inner)) {
        speakers.push(inner);
      }
      sub = leadingMatch[2].trim();
      leadingMatch = sub.match(LEADING_BRACKET_SPEAKER_REGEX);
    }

    // 4) Extrai rótulo de falante com dois-pontos: "オールマイト：私が来た！"
    const colonMatch = sub.match(COLON_SPEAKER_REGEX);
    if (colonMatch) {
      const inner = colonMatch[1].trim();
      if (isLikelySpeakerLabel(inner) && !speakers.includes(inner)) {
        speakers.push(inner);
      }
      sub = colonMatch[2].trim();
    }

    // 5) Remove furigana inline logo após kanjis (hiragana): 食(た)べる -> 食べる
    sub = sub.replace(/([一-龯々ヶヵ]+)[（(][ぁ-んー・]+[）)]/g, "$1");

    // 6) Remove todos os blocos não-falados restantes:
    //    - parênteses: （笑い声）, （足音）, （デク） no meio da linha, (sfx)
    //    - colchetes: ［爆発音］, [music]
    //    - chaves/placas/títulos: 【第1話 緑谷出久】, 《プロヒーロー》
    sub = sub
      .replace(/（[^）]*）/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/［[^］]*］/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/【[^】]*】/g, " ")
      .replace(/《[^》]*》/g, " ");

    // 7) Em legendas CC japonesas, ≪...≫ marca voz de telefone/TV/monólogo (conteúdo É falado)
    sub = sub.replace(/[≪≫]/g, "");

    // 8) Limpa espaços e marcadores soltos nas extremidades
    sub = sub
      .replace(/[→➡⇒▶▷▽▼]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();

    if (!sub || !HAS_SPOKEN_CONTENT_REGEX.test(sub)) continue;
    spokenParts.push(sub);
  }

  const finalText = spokenParts.join(" ").replace(/\s{2,}/g, " ").trim();
  const finalSpeaker = finalText ? speakers.slice(0, 3).join(" / ") : "";

  return {
    text: finalText,
    speaker: finalSpeaker,
  };
}

/**
 * Atalho compatível que retorna apenas a string falada limpa.
 */
export function cleanJapaneseSubtitleText(raw: string): string {
  return parseSpokenSubtitleLine(raw).text;
}
