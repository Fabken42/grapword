import type { IWordStatEntry } from "@/models/AnimeWordStats";
import { hasKanji, isPureKana, katakanaToHiragana } from "./tokenizer";

export interface RankedWordVariant {
  form: string;
  count: number;
}

export interface RankedWordItem {
  word: string;
  reading: string;
  pos: string;
  posDetail: string;
  count: number;
  episodeCount: number;
  variants: RankedWordVariant[];
}

export interface RankingOptions {
  limit?: number;
  unifyVariants?: boolean;
  hidePronouns?: boolean;
  hideProperNouns?: boolean;
  hideInterjections?: boolean;
  hideConjunctions?: boolean;
  posFilter?: string; // "" (todos) | "名詞" | "動詞" | "形容詞" | "副詞"
  blacklist?: Array<{ word: string; reading?: string }>;
  aliases?: Array<{ source: string; target: string }>;
  totalEpisodes?: number;
}

export const POS_LABEL_PT: Record<string, string> = {
  名詞: "Substantivo",
  動詞: "Verbo",
  形容詞: "Adjetivo-i",
  副詞: "Advérbio",
  感動詞: "Interjeição",
  連体詞: "Determinante",
  接続詞: "Conectivo",
};

interface WorkingGroup {
  word: string;
  reading: string;
  pos: string;
  posDetail: string;
  count: number;
  episodeCount: number;
  variants: Map<string, number>;
}

/**
 * Constrói o ranking final a partir dos dados pré-computados do anime:
 * 1) Aplica aliases manuais (ex: ボク -> 僕)
 * 2) Se unifyVariants=true:
 *    - Agrupa variações puramente em kana (ぼく + ボク)
 *    - Mescla kana -> kanji quando houver UMA ÚNICA forma em kanji com a mesma leitura e classe gramatical
 *      no anime (evitando misturar homófonos como 橋 e 箸!)
 * 3) Aplica a Lista Negra global (por palavra ou por leitura quando unificado)
 * 4) Aplica filtros gramaticais (pronomes, nomes próprios, interjeições, classe específica)
 */
export function buildAnimeRanking(
  rawWords: IWordStatEntry[],
  options: RankingOptions = {}
): { items: RankedWordItem[]; totalUniqueAfterFilters: number } {
  const {
    limit = 20,
    unifyVariants = true,
    hidePronouns = true,
    hideProperNouns = false,
    hideInterjections = true,
    hideConjunctions = true,
    posFilter = "",
    blacklist = [],
    aliases = [],
    totalEpisodes = Number.MAX_SAFE_INTEGER,
  } = options;

  // Mapa de aliases manuais (source -> target) com resolução transitiva e proteção contra ciclos
  const rawAliasMap = new Map<string, string>();
  for (const a of aliases) {
    const src = a.source?.trim();
    const dst = a.target?.trim();
    if (src && dst && src !== dst) {
      rawAliasMap.set(src, dst);
    }
  }

  const resolveAlias = (word: string): string => {
    let current = word;
    const visited = new Set<string>([current]);
    while (rawAliasMap.has(current)) {
      const next = rawAliasMap.get(current)!;
      if (visited.has(next)) break;
      visited.add(next);
      current = next;
    }
    return current;
  };

  // Passo 1: Agrega entradas iniciais aplicando aliases manuais independente da ordem de entrada
  // Primeiro processa entradas não-aliased (canônicas), depois entradas aliased para garantir mesclagem consistente
  const initialGroups = new Map<string, WorkingGroup>();
  const canonicalEntries: IWordStatEntry[] = [];
  const aliasedEntries: Array<{ entry: IWordStatEntry; mappedWord: string }> = [];

  for (const entry of rawWords) {
    const mappedWord = resolveAlias(entry.w);
    if (mappedWord === entry.w) {
      canonicalEntries.push(entry);
    } else {
      aliasedEntries.push({ entry, mappedWord });
    }
  }

  const upsertEntry = (
    entry: IWordStatEntry,
    mappedWord: string,
    isAliased: boolean
  ) => {
    let targetGroup = initialGroups.get(`${mappedWord}\u0000${entry.p}`);
    if (!targetGroup && isAliased) {
      for (const g of initialGroups.values()) {
        if (g.word === mappedWord) {
          targetGroup = g;
          break;
        }
      }
    }

    const normalizedReading =
      entry.r || (isPureKana(entry.w) ? katakanaToHiragana(entry.w) : "");

    if (targetGroup) {
      targetGroup.count += entry.c;
      targetGroup.episodeCount = Math.min(
        totalEpisodes,
        Math.max(targetGroup.episodeCount, entry.e)
      );
      if (!targetGroup.reading && normalizedReading) {
        targetGroup.reading = normalizedReading;
      }
      targetGroup.variants.set(
        entry.w,
        (targetGroup.variants.get(entry.w) ?? 0) + entry.c
      );
    } else {
      const variants = new Map<string, number>();
      variants.set(entry.w, entry.c);
      initialGroups.set(`${mappedWord}\u0000${entry.p}`, {
        word: mappedWord,
        reading: normalizedReading,
        pos: entry.p,
        posDetail: entry.pd,
        count: entry.c,
        episodeCount: Math.min(totalEpisodes, entry.e),
        variants,
      });
    }
  };

  for (const entry of canonicalEntries) {
    upsertEntry(entry, entry.w, false);
  }
  for (const { entry, mappedWord } of aliasedEntries) {
    upsertEntry(entry, mappedWord, true);
  }

  let groups = Array.from(initialGroups.values());

  // Passo 2: Unificação automática segura de escritas (僕 / ぼく / ボク)
  if (unifyVariants) {
    // 2a) Agrupa pares puramente em kana com a mesma leitura hiragana e mesma classe gramatical
    // Ex: ぼく + ボク -> mesmo grupo
    const kanaGroups = new Map<string, WorkingGroup>();
    const nonKanaGroups: WorkingGroup[] = [];

    for (const g of groups) {
      if (isPureKana(g.word)) {
        const hira = katakanaToHiragana(g.word);
        const kKey = `${hira}\u0000${g.pos}`;
        const existing = kanaGroups.get(kKey);
        if (existing) {
          existing.count += g.count;
          existing.episodeCount = Math.min(
            totalEpisodes,
            Math.max(existing.episodeCount, g.episodeCount)
          );
          for (const [form, cnt] of g.variants.entries()) {
            existing.variants.set(form, (existing.variants.get(form) ?? 0) + cnt);
          }
          // Mantém como representante a forma mais frequente
          const topVariant = Array.from(existing.variants.entries()).sort(
            (a, b) => b[1] - a[1]
          )[0];
          if (topVariant) existing.word = topVariant[0];
        } else {
          kanaGroups.set(kKey, {
            ...g,
            reading: hira,
            variants: new Map(g.variants),
          });
        }
      } else {
        nonKanaGroups.push(g);
      }
    }

    // 2b) Mapeia (reading, pos) -> lista de grupos com kanji
    // Só unifica kana -> kanji se houver EXATAMENTE 1 palavra em kanji para aquela (reading, pos)
    const kanjiByReadingPos = new Map<string, WorkingGroup[]>();
    for (const g of nonKanaGroups) {
      if (hasKanji(g.word) && g.reading) {
        const key = `${g.reading}\u0000${g.pos}`;
        const arr = kanjiByReadingPos.get(key) ?? [];
        arr.push(g);
        kanjiByReadingPos.set(key, arr);
      }
    }

    const remainingKana: WorkingGroup[] = [];
    for (const kg of kanaGroups.values()) {
      const candidates = kanjiByReadingPos.get(`${kg.reading}\u0000${kg.pos}`);
      if (candidates && candidates.length === 1) {
        const target = candidates[0];
        target.count += kg.count;
        target.episodeCount = Math.min(
          totalEpisodes,
          Math.max(target.episodeCount, kg.episodeCount)
        );
        for (const [form, cnt] of kg.variants.entries()) {
          target.variants.set(form, (target.variants.get(form) ?? 0) + cnt);
        }
      } else {
        remainingKana.push(kg);
      }
    }

    groups = [...nonKanaGroups, ...remainingKana];
  }

  // Passo 3: Conjuntos de busca rápida para a Lista Negra global
  const blacklistedWords = new Set<string>();
  const blacklistedReadings = new Set<string>();

  for (const b of blacklist) {
    const w = b.word.trim();
    if (!w) continue;
    blacklistedWords.add(w);
    if (isPureKana(w)) {
      blacklistedReadings.add(katakanaToHiragana(w));
    }
    if (b.reading && b.reading.trim()) {
      blacklistedReadings.add(katakanaToHiragana(b.reading.trim()));
    }
  }

  // Passo 4: Filtragem final (lista negra + filtros gramaticais)
  const filtered: RankedWordItem[] = [];

  for (const g of groups) {
    // Verifica se a palavra principal ou qualquer variante mesclada está na lista negra
    if (blacklistedWords.has(g.word)) continue;
    let variantBlacklisted = false;
    for (const form of g.variants.keys()) {
      if (blacklistedWords.has(form)) {
        variantBlacklisted = true;
        break;
      }
      if (isPureKana(form) && blacklistedReadings.has(katakanaToHiragana(form))) {
        // Se a palavra é puramente kana e sua leitura foi bloqueada (ex: ボク quando ぼく/僕 está bloqueado)
        if (isPureKana(g.word)) {
          variantBlacklisted = true;
          break;
        }
      }
    }
    if (variantBlacklisted) continue;

    // Filtros gramaticais
    if (hidePronouns && g.posDetail === "代名詞") continue;
    if (hideProperNouns && g.posDetail === "固有名詞") continue;
    if (hideInterjections && g.pos === "感動詞") continue;
    if (hideConjunctions && g.pos === "接続詞") continue;
    if (posFilter && g.pos !== posFilter) continue;

    const sortedVariants: RankedWordVariant[] = Array.from(
      g.variants.entries()
    )
      .map(([form, count]) => ({ form, count }))
      .sort((a, b) => b.count - a.count);

    filtered.push({
      word: g.word,
      reading: g.reading,
      pos: g.pos,
      posDetail: g.posDetail,
      count: g.count,
      episodeCount: g.episodeCount,
      variants: sortedVariants,
    });
  }

  filtered.sort((a, b) => b.count - a.count || b.episodeCount - a.episodeCount);

  return {
    items: filtered.slice(0, limit),
    totalUniqueAfterFilters: filtered.length,
  };
}
