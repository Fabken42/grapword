import { cleanJapaneseSubtitleText } from "@/lib/parsers/cleanText";
import { escapeRegex } from "@/lib/slug";

export interface TermCountLineInput {
  episodeId: string;
  season: number;
  episodeNumber: number;
  text: string;
}

export interface TermFormBreakdown {
  form: string;
  count: number;
}

export interface TermTopEpisode {
  episodeId: string;
  season: number;
  episodeNumber: number;
  count: number;
}

export interface TermCountResult {
  forms: string[];
  totalCount: number;
  matchingLines: number;
  episodeCount: number;
  breakdown: TermFormBreakdown[];
  topEpisodes: TermTopEpisode[];
}

export function normalizeInputForms(rawForms: string[]): string[] {
  const seen = new Set<string>();
  const forms: string[] = [];

  for (const raw of rawForms) {
    // Permite separar por vírgula ocidental, vírgula japonesa (、), ponto e vírgula ou quebra de linha
    const parts = raw.split(/[,、;\n]+/);
    for (const part of parts) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      forms.push(cleaned);
      if (forms.length >= 20) return forms;
    }
  }

  return forms;
}

/**
 * Conta ocorrências exatas de 1 ou mais grafias/expressões (ex: ["デスノート", "デス・ノート"])
 * em falas de um anime:
 * - Conta múltiplas ocorrências na mesma fala
 * - Ordena da forma mais longa para a mais curta para evitar contagem dupla de substrings
 * - Aplica cleanJapaneseSubtitleText para ignorar rótulos de falante, sons e músicas (♪)
 */
export function countCustomTermsInLines(
  lines: TermCountLineInput[],
  rawForms: string[]
): TermCountResult {
  const forms = normalizeInputForms(rawForms);
  if (forms.length === 0) {
    return {
      forms: [],
      totalCount: 0,
      matchingLines: 0,
      episodeCount: 0,
      breakdown: [],
      topEpisodes: [],
    };
  }

  // Ordena da maior grafia para a menor para evitar dupla contagem (ex: デス・ノート vs デスノート)
  const sortedForRegex = [...forms].sort((a, b) => b.length - a.length);
  const regex = new RegExp(
    sortedForRegex.map((f) => escapeRegex(f)).join("|"),
    "gi"
  );

  // Mapa case-insensitive para somar na grafia original informada pelo usuário
  const canonicalByLower = new Map<string, string>();
  const countByForm = new Map<string, number>();
  for (const f of forms) {
    canonicalByLower.set(f.toLowerCase(), f);
    countByForm.set(f, 0);
  }

  let totalCount = 0;
  let matchingLines = 0;
  const episodeStats = new Map<string, TermTopEpisode>();

  for (const line of lines) {
    const spoken = cleanJapaneseSubtitleText(line.text);
    if (!spoken) continue;

    let lineMatches = 0;
    for (const match of spoken.matchAll(regex)) {
      const matched = match[0];
      const canonical = canonicalByLower.get(matched.toLowerCase()) ?? matched;
      countByForm.set(canonical, (countByForm.get(canonical) ?? 0) + 1);
      lineMatches += 1;
    }

    if (lineMatches > 0) {
      totalCount += lineMatches;
      matchingLines += 1;

      const existingEp = episodeStats.get(line.episodeId);
      if (existingEp) {
        existingEp.count += lineMatches;
      } else {
        episodeStats.set(line.episodeId, {
          episodeId: line.episodeId,
          season: line.season,
          episodeNumber: line.episodeNumber,
          count: lineMatches,
        });
      }
    }
  }

  const breakdown: TermFormBreakdown[] = forms
    .map((form) => ({
      form,
      count: countByForm.get(form) ?? 0,
    }))
    .sort((a, b) => b.count - a.count);

  const topEpisodes = Array.from(episodeStats.values())
    .sort((a, b) => b.count - a.count || a.season - b.season || a.episodeNumber - b.episodeNumber)
    .slice(0, 6);

  return {
    forms,
    totalCount,
    matchingLines,
    episodeCount: episodeStats.size,
    breakdown,
    topEpisodes,
  };
}
