import path from "path";
import kuromoji, { type IpadicFeatures, type Tokenizer } from "kuromoji";
import type { IWordStatEntry } from "@/models/AnimeWordStats";
import { cleanJapaneseSubtitleText } from "@/lib/parsers/cleanText";

declare global {
  // eslint-disable-next-line no-var
  var __kuromojiTokenizerPromise: Promise<Tokenizer<IpadicFeatures>> | undefined;
}

const IGNORED_POS = new Set([
  "助詞", // partículas (は, が, を, に, で, の, と...)
  "助動詞", // auxiliares (だ, です, ます, た, ない...)
  "記号", // pontuação e símbolos
  "フィラー", // preenchimentos (えーと, あのー)
  "その他",
  "接頭詞", // prefixos isolados (お, ご)
]);

const IGNORED_POS_DETAIL = new Set([
  "非自立", // dependentes gramaticais (ex: て-いる, て-おく, よう, の)
  "接尾", // sufixos (さん, ちゃん, たち, 的)
  "数", // números
  "空白",
  "特殊",
]);

const KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf々ヶ]/;
const PURE_KANA_REGEX = /^[\u3041-\u3096\u30a1-\u30faー]+$/;
const ONLY_PUNCT_OR_ASCII_NUM_REGEX =
  /^[\s\d\p{P}\p{S}a-zA-Zａ-ｚＡ-Ｚ０-９ー〜・…]+$/u;

export function katakanaToHiragana(input: string): string {
  return input.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function hasKanji(input: string): boolean {
  return KANJI_REGEX.test(input);
}

export function isPureKana(input: string): boolean {
  return PURE_KANA_REGEX.test(input);
}

export function getKuromojiTokenizer(): Promise<Tokenizer<IpadicFeatures>> {
  if (!global.__kuromojiTokenizerPromise) {
    const dicPath = path.join(process.cwd(), "node_modules", "kuromoji", "dict");
    global.__kuromojiTokenizerPromise = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err) {
          global.__kuromojiTokenizerPromise = undefined;
          reject(err);
          return;
        }
        resolve(tokenizer);
      });
    });
  }
  return global.__kuromojiTokenizerPromise;
}

/**
 * Tokeniza as falas de um conjunto de episódios (agrupados por episodeId)
 * e retorna entradas agregadas por forma de dicionário (lemma).
 */
export async function extractEpisodeWordCounts(
  episodes: Array<{ episodeId: string; texts: string[] }>
): Promise<{ entries: IWordStatEntry[]; totalTokens: number }> {
  const tokenizer = await getKuromojiTokenizer();

  const statsMap = new Map<
    string,
    {
      w: string;
      r: string;
      p: string;
      pd: string;
      c: number;
      epSet: Set<string>;
    }
  >();

  let totalTokens = 0;

  for (const ep of episodes) {
    for (const rawText of ep.texts) {
      if (!rawText) continue;
      // Dupla camada de proteção: garante que rótulos como （オールマイト）, sons e músicas (♪) nunca sejam contados
      const text = cleanJapaneseSubtitleText(rawText);
      if (!text) continue;
      const tokens = tokenizer.tokenize(text);

      for (const token of tokens) {
        const pos = token.pos ?? "";
        const posDetail = token.pos_detail_1 ?? "";

        if (IGNORED_POS.has(pos)) continue;
        if (IGNORED_POS_DETAIL.has(posDetail)) continue;

        const rawLemma =
          token.basic_form && token.basic_form !== "*"
            ? token.basic_form
            : token.surface_form;
        const lemma = rawLemma.trim();

        if (!lemma) continue;
        if (ONLY_PUNCT_OR_ASCII_NUM_REGEX.test(lemma)) continue;
        // Ignora partículas/fragmentos de 1 caractere puramente em kana (ex: さ, よ, ね, な)
        // mantendo kanjis de 1 caractere (ex: 僕, 俺, 力, 死, 愛, 夢, 剣, 神)
        if (lemma.length === 1 && !hasKanji(lemma)) continue;

        let reading = "";
        if (isPureKana(lemma)) {
          reading = katakanaToHiragana(lemma);
        } else if (
          token.reading &&
          token.reading !== "*" &&
          token.surface_form === lemma
        ) {
          reading = katakanaToHiragana(token.reading);
        }

        const key = `${lemma}\u0000${pos}`;
        const existing = statsMap.get(key);
        totalTokens += 1;

        if (existing) {
          existing.c += 1;
          existing.epSet.add(ep.episodeId);
          if (!existing.r && reading) {
            existing.r = reading;
          }
        } else {
          statsMap.set(key, {
            w: lemma,
            r: reading,
            p: pos,
            pd: posDetail,
            c: 1,
            epSet: new Set([ep.episodeId]),
          });
        }
      }
    }
  }

  const entries: IWordStatEntry[] = Array.from(statsMap.values()).map(
    (item) => ({
      w: item.w,
      r: item.r,
      p: item.p,
      pd: item.pd,
      c: item.c,
      e: item.epSet.size,
    })
  );

  return { entries, totalTokens };
}

/**
 * Mescla entradas de um lote recém-processado nas entradas já salvas no documento do anime.
 */
export function mergeStoredWordStats(
  existing: IWordStatEntry[],
  incoming: IWordStatEntry[]
): IWordStatEntry[] {
  const map = new Map<string, IWordStatEntry>();

  for (const item of existing) {
    if (!item?.w) continue;
    const count = Number(item.c);
    const epCount = Number(item.e);
    map.set(`${item.w}\u0000${item.p ?? ""}`, {
      w: String(item.w),
      r: String(item.r ?? ""),
      p: String(item.p ?? ""),
      pd: String(item.pd ?? ""),
      c: Number.isFinite(count) ? count : 0,
      e: Number.isFinite(epCount) ? epCount : 0,
    });
  }

  for (const item of incoming) {
    if (!item?.w) continue;
    const count = Number(item.c);
    const epCount = Number(item.e);
    const safeCount = Number.isFinite(count) ? count : 0;
    const safeEpCount = Number.isFinite(epCount) ? epCount : 0;
    const key = `${item.w}\u0000${item.p ?? ""}`;
    const prev = map.get(key);
    if (prev) {
      prev.c += safeCount;
      prev.e += safeEpCount;
      if (!prev.r && item.r) prev.r = String(item.r);
      if (!prev.pd && item.pd) prev.pd = String(item.pd);
    } else {
      map.set(key, {
        w: String(item.w),
        r: String(item.r ?? ""),
        p: String(item.p ?? ""),
        pd: String(item.pd ?? ""),
        c: safeCount,
        e: safeEpCount,
      });
    }
  }

  return Array.from(map.values())
    .filter((item) => item.c > 0 && item.e > 0)
    .sort((a, b) => b.c - a.c || b.e - a.e);
}
