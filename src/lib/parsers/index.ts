import type { SubtitleFormat } from "@/models/Episode";
import { cleanJapaneseSubtitleText } from "./cleanText";
import { parseAssTime, parseSrtOrVttTime } from "./time";

export interface ParsedSubtitleLine {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface ParseResult {
  format: SubtitleFormat;
  lines: ParsedSubtitleLine[];
  durationMs: number;
}

export function detectSubtitleFormat(
  filename: string,
  content?: string
): SubtitleFormat | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === "srt" || ext === "ass" || ext === "ssa" || ext === "vtt") {
    return ext;
  }

  if (content) {
    const head = content.slice(0, 500);
    if (head.includes("[Script Info]") || head.includes("[Events]")) {
      return "ass";
    }
    if (head.trimStart().startsWith("WEBVTT")) {
      return "vtt";
    }
    if (head.includes("-->")) {
      return "srt";
    }
  }

  return null;
}

function deduplicateAndSort(
  rawLines: Array<{ startMs: number; endMs: number; text: string }>
): ParsedSubtitleLine[] {
  const sorted = rawLines
    .filter((line) => line.text.length > 0 && line.startMs >= 0)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const result: ParsedSubtitleLine[] = [];

  for (const line of sorted) {
    const prev = result[result.length - 1];
    // Remove duplicatas idênticas em timestamps muito próximos (comum em camadas .ass)
    if (
      prev &&
      prev.text === line.text &&
      Math.abs(prev.startMs - line.startMs) <= 300
    ) {
      if (line.endMs > prev.endMs) {
        prev.endMs = line.endMs;
      }
      continue;
    }

    result.push({
      index: result.length,
      startMs: line.startMs,
      endMs: Math.max(line.endMs, line.startMs),
      text: line.text,
    });
  }

  return result;
}

export function parseSrt(content: string): ParsedSubtitleLine[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const rawLines: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const block of blocks) {
    const rows = block
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);
    if (rows.length < 2) continue;

    const timeRowIndex = rows.findIndex((r) => r.includes("-->"));
    if (timeRowIndex === -1) continue;

    const timeRow = rows[timeRowIndex];
    const [startRaw, endAndExtra] = timeRow.split("-->");
    if (!startRaw || !endAndExtra) continue;

    // Remove coordenadas extras opcionais no final do timestamp (ex: X1:000)
    const endRaw = endAndExtra.trim().split(/\s+/)[0];
    const startMs = parseSrtOrVttTime(startRaw);
    const endMs = parseSrtOrVttTime(endRaw);

    if (startMs === null || endMs === null) continue;

    const textJoined = rows.slice(timeRowIndex + 1).join(" ");
    const cleaned = cleanJapaneseSubtitleText(textJoined);

    if (cleaned) {
      rawLines.push({ startMs, endMs, text: cleaned });
    }
  }

  return deduplicateAndSort(rawLines);
}

export function parseVtt(content: string): ParsedSubtitleLine[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const rawLines: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const block of blocks) {
    const trimmed = block.trim();
    if (
      !trimmed ||
      trimmed.startsWith("WEBVTT") ||
      trimmed.startsWith("NOTE") ||
      trimmed.startsWith("STYLE") ||
      trimmed.startsWith("REGION")
    ) {
      continue;
    }

    const rows = trimmed
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean);

    const timeRowIndex = rows.findIndex((r) => r.includes("-->"));
    if (timeRowIndex === -1) continue;

    const timeRow = rows[timeRowIndex];
    const [startRaw, endAndSettings] = timeRow.split("-->");
    if (!startRaw || !endAndSettings) continue;

    const endRaw = endAndSettings.trim().split(/\s+/)[0];
    const startMs = parseSrtOrVttTime(startRaw);
    const endMs = parseSrtOrVttTime(endRaw);

    if (startMs === null || endMs === null) continue;

    const textJoined = rows.slice(timeRowIndex + 1).join(" ");
    const cleaned = cleanJapaneseSubtitleText(textJoined);

    if (cleaned) {
      rawLines.push({ startMs, endMs, text: cleaned });
    }
  }

  return deduplicateAndSort(rawLines);
}

export function parseAss(content: string): ParsedSubtitleLine[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const rows = normalized.split("\n");
  const rawLines: Array<{ startMs: number; endMs: number; text: string }> = [];

  let inEvents = false;
  let startIdx = 1;
  let endIdx = 2;
  let textIdx = 9;
  let totalFields = 10;

  for (const rawRow of rows) {
    const row = rawRow.trim();
    if (!row) continue;

    if (row.startsWith("[")) {
      inEvents = row.toLowerCase() === "[events]";
      continue;
    }

    if (!inEvents) continue;

    if (row.toLowerCase().startsWith("format:")) {
      const cols = row
        .slice("format:".length)
        .split(",")
        .map((c) => c.trim().toLowerCase());
      const foundStart = cols.indexOf("start");
      const foundEnd = cols.indexOf("end");
      const foundText = cols.indexOf("text");
      if (foundStart !== -1) startIdx = foundStart;
      if (foundEnd !== -1) endIdx = foundEnd;
      if (foundText !== -1) textIdx = foundText;
      totalFields = cols.length;
      continue;
    }

    if (!row.toLowerCase().startsWith("dialogue:")) continue;

    const body = row.slice("dialogue:".length).trimStart();
    // Divide apenas até o campo Text, preservando vírgulas dentro da fala
    const parts: string[] = [];
    let currentIndex = 0;
    const splitCount = Math.min(textIdx, totalFields - 1);

    for (let k = 0; k < splitCount; k++) {
      const commaPos = body.indexOf(",", currentIndex);
      if (commaPos === -1) break;
      parts.push(body.slice(currentIndex, commaPos));
      currentIndex = commaPos + 1;
    }
    parts.push(body.slice(currentIndex));

    if (parts.length <= textIdx) continue;

    const startMs = parseAssTime(parts[startIdx]);
    const endMs = parseAssTime(parts[endIdx]);
    if (startMs === null || endMs === null) continue;

    const cleaned = cleanJapaneseSubtitleText(parts[textIdx]);
    if (cleaned) {
      rawLines.push({ startMs, endMs, text: cleaned });
    }
  }

  return deduplicateAndSort(rawLines);
}

export function parseSubtitleContent(
  filename: string,
  content: string
): ParseResult {
  const format = detectSubtitleFormat(filename, content);
  if (!format) {
    throw new Error(
      `Formato de legenda não suportado para "${filename}". Use .srt, .ass, .ssa ou .vtt.`
    );
  }

  let lines: ParsedSubtitleLine[] = [];
  if (format === "srt") {
    lines = parseSrt(content);
  } else if (format === "vtt") {
    lines = parseVtt(content);
  } else {
    lines = parseAss(content);
  }

  const durationMs =
    lines.length > 0 ? Math.max(...lines.map((l) => l.endMs)) : 0;

  return {
    format,
    lines,
    durationMs,
  };
}
