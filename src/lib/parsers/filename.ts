export interface ParsedFilenameInfo {
  season: number;
  episodeNumber: number;
}

/**
 * Extrai número de temporada e episódio de nomes comuns de arquivos de legenda de anime.
 * Exemplos:
 *  - "[SubsPlease] Jujutsu Kaisen - 05 (1080p).srt" -> { season: 1, episodeNumber: 5 }
 *  - "Spy x Family S02E11.ja.ass" -> { season: 2, episodeNumber: 11 }
 *  - "第12話 タイトル.srt" -> { season: 1, episodeNumber: 12 }
 *  - "01.srt" -> { season: 1, episodeNumber: 1 }
 */
function detectSeasonFromText(text: string): number | null {
  const explicitSeason = text.match(
    /(?:^|[\s._\-[(\\/])(?:Season|S)\s*0*(\d{1,2})(?=$|[\s._\-\])\\/]|E\d)/i
  );
  if (explicitSeason) {
    return Number(explicitSeason[1]);
  }

  const jpSeason = text.match(/(?:S|Season\s*|第)\s*0*(\d{1,2})\s*期/i);
  if (jpSeason) {
    return Number(jpSeason[1]);
  }

  return null;
}

export function parseEpisodeFromFilename(
  filename: string,
  fallbackEpisode = 1
): ParsedFilenameInfo {
  const normalizedPath = filename.replace(/\\/g, "/");
  const slashIdx = normalizedPath.lastIndexOf("/");
  const dirPart = slashIdx >= 0 ? normalizedPath.slice(0, slashIdx) : "";
  const baseFilename =
    slashIdx >= 0 ? normalizedPath.slice(slashIdx + 1) : normalizedPath;

  // Remove extensão
  let name = baseFilename.replace(/\.[^.]+$/, "");

  // Remove tags de idioma no final (.ja, .jp, .jpn)
  name = name.replace(/[._-](ja|jp|jpn|japanese)$/i, "");

  // Remove hashes CRC32 [A1B2C3D4], resoluções, codecs e tags técnicas
  name = name
    .replace(/\[[0-9A-Fa-f]{8}\]/g, " ")
    .replace(/\b(2160|1080|720|480|360)p\b/gi, " ")
    .replace(/\b(x264|x265|h264|h265|hevc|av1|10bit|8bit|aac|flac|webrip|web-dl|bdrip|bluray)\b/gi, " ")
    .replace(/\((19|20)\d{2}\)/g, " ");

  // 1) Padrão S02E11 / S2E05 / s01e03
  const seMatch = name.match(/S(\d{1,2})\s*E(\d{1,4})/i);
  if (seMatch) {
    return {
      season: Number(seMatch[1]),
      episodeNumber: Number(seMatch[2]),
    };
  }

  // Detecta temporada no nome do arquivo ou pasta pai (ex: "Season 2/05.srt", "Anime S2 - 05.srt", "第2期 第05話")
  const detectedSeason =
    detectSeasonFromText(name) ?? (dirPart ? detectSeasonFromText(dirPart) : null) ?? 1;

  // Remove marcadores de temporada do texto antes de buscar número isolado de episódio
  const nameWithoutSeason = name
    .replace(/(?:^|[\s._\-[(])(?:Season\s*|S)0*\d{1,2}(?=$|[\s._\-\])])/gi, " ")
    .replace(/(?:S|Season\s*|第)\s*0*\d{1,2}\s*期/gi, " ");

  // 2) Padrão japonês: 第12話 ou 12話
  const jpMatch = nameWithoutSeason.match(/第?\s*(\d{1,4})\s*話/);
  if (jpMatch) {
    return {
      season: detectedSeason,
      episodeNumber: Number(jpMatch[1]),
    };
  }

  // 3) Padrão EP05 / Episode 05 / E05
  const epMatch = nameWithoutSeason.match(/(?:EP|Episode|E)\s*[_.-]?\s*(\d{1,4})/i);
  if (epMatch) {
    return {
      season: detectedSeason,
      episodeNumber: Number(epMatch[1]),
    };
  }

  // 4) Padrão "- 05" ou "_05" (muito comum em releases de anime)
  const dashMatch = nameWithoutSeason.match(
    /[-_#\s]+(\d{1,4})(?:\s*v\d)?(?:\s*[\[(]|$)/i
  );
  if (dashMatch) {
    return {
      season: detectedSeason,
      episodeNumber: Number(dashMatch[1]),
    };
  }

  // 5) Último recurso: primeiro número isolado de 1 a 4 dígitos
  const numMatch = nameWithoutSeason.match(/(?:^|\D)(\d{1,4})(?:\D|$)/);
  if (numMatch) {
    return {
      season: detectedSeason,
      episodeNumber: Number(numMatch[1]),
    };
  }

  return {
    season: detectedSeason,
    episodeNumber: fallbackEpisode,
  };
}
