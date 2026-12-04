import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import JSZip from "jszip";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { AnimeWordStats } from "@/models/AnimeWordStats";
import { parseSubtitleContent, detectSubtitleFormat } from "@/lib/parsers";
import { parseEpisodeFromFilename } from "@/lib/parsers/filename";

interface FileOverride {
  season?: number;
  episodeNumber?: number;
  title?: string;
}

interface ExtractedSubtitleFile {
  filename: string;
  content: string;
}

function decodeBufferToUtf8(buffer: Uint8Array): string {
  // Detecta UTF-16 LE / BE BOM (algumas legendas japonesas do Windows vêm em UTF-16)
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer);
  }

  // Tenta UTF-8 estrito primeiro; se falhar, tenta Shift-JIS (legado japonês)
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder("shift-jis").decode(buffer);
    } catch {
      return new TextDecoder("utf-8").decode(buffer);
    }
  }
}

async function extractFilesFromUpload(
  uploadedFiles: File[]
): Promise<{ items: ExtractedSubtitleFile[]; errors: Array<{ filename: string; reason: string }> }> {
  const items: ExtractedSubtitleFile[] = [];
  const errors: Array<{ filename: string; reason: string }> = [];

  for (const file of uploadedFiles) {
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith(".zip")) {
      try {
        const arrayBuf = await file.arrayBuffer();
        const zip = await JSZip.loadAsync(arrayBuf);
        const entries = Object.values(zip.files).filter(
          (entry) => !entry.dir && !entry.name.startsWith("__MACOSX/")
        );

        for (const entry of entries) {
          const basename = entry.name.split("/").pop() ?? entry.name;
          if (!detectSubtitleFormat(basename)) continue;

          const bytes = await entry.async("uint8array");
          items.push({
            filename: basename,
            content: decodeBufferToUtf8(bytes),
          });
        }
      } catch (err) {
        errors.push({
          filename: file.name,
          reason:
            err instanceof Error
              ? `Erro ao descompactar ZIP: ${err.message}`
              : "Erro ao descompactar ZIP",
        });
      }
      continue;
    }

    if (!detectSubtitleFormat(file.name)) {
      errors.push({
        filename: file.name,
        reason: "Formato não suportado (use .srt, .ass, .ssa, .vtt ou .zip)",
      });
      continue;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    items.push({
      filename: file.name,
      content: decodeBufferToUtf8(bytes),
    });
  }

  return { items, errors };
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const formData = await request.formData();
    const animeId = String(formData.get("animeId") ?? "").trim();
    const defaultSeasonRaw = formData.get("defaultSeason");
    const overwrite = String(formData.get("overwrite") ?? "true") !== "false";
    const overridesRaw = formData.get("overrides");

    if (!mongoose.Types.ObjectId.isValid(animeId)) {
      return NextResponse.json(
        { error: "Selecione um anime válido antes de enviar legendas." },
        { status: 400 }
      );
    }

    const defaultSeason =
      defaultSeasonRaw !== null &&
      String(defaultSeasonRaw).trim() !== "" &&
      !Number.isNaN(Number(defaultSeasonRaw))
        ? Math.max(0, Number(defaultSeasonRaw))
        : null;

    let overrides: Record<string, FileOverride> = {};
    if (typeof overridesRaw === "string" && overridesRaw.trim()) {
      try {
        overrides = JSON.parse(overridesRaw);
      } catch {
        overrides = {};
      }
    }

    const rawFiles = formData
      .getAll("files")
      .filter((f): f is File => f instanceof File);

    if (rawFiles.length === 0) {
      return NextResponse.json(
        { error: "Envie ao menos um arquivo de legenda (.srt, .ass, .vtt ou .zip)." },
        { status: 400 }
      );
    }

    await connectDB();

    const anime = await Anime.findById(animeId);
    if (!anime) {
      return NextResponse.json(
        { error: "Anime não encontrado." },
        { status: 404 }
      );
    }

    const { items, errors } = await extractFilesFromUpload(rawFiles);
    const results: Array<{
      filename: string;
      season: number;
      episodeNumber: number;
      lineCount: number;
      status: "imported" | "replaced" | "skipped";
    }> = [];

    let totalLinesAdded = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];

      try {
        const parsed = parseSubtitleContent(item.filename, item.content);
        if (parsed.lines.length === 0) {
          errors.push({
            filename: item.filename,
            reason: "Nenhuma fala válida encontrada no arquivo.",
          });
          continue;
        }

        const detected = parseEpisodeFromFilename(item.filename, idx + 1);
        const override = overrides[item.filename];

        const season =
          override?.season !== undefined
            ? Math.max(0, Number(override.season))
            : defaultSeason !== null
              ? defaultSeason
              : detected.season;

        const episodeNumber =
          override?.episodeNumber !== undefined
            ? Math.max(0, Number(override.episodeNumber))
            : detected.episodeNumber;

        const title = override?.title?.trim() ?? "";

        const existingEpisode = await Episode.findOne({
          animeId: anime._id,
          season,
          episodeNumber,
        });

        let status: "imported" | "replaced" | "skipped" = "imported";
        let episodeDoc;

        if (existingEpisode) {
          if (!overwrite) {
            results.push({
              filename: item.filename,
              season,
              episodeNumber,
              lineCount: existingEpisode.lineCount,
              status: "skipped",
            });
            continue;
          }

          status = "replaced";
          await SubtitleLine.deleteMany({ epId: existingEpisode._id });

          existingEpisode.sourceFilename = item.filename;
          existingEpisode.format = parsed.format;
          existingEpisode.lineCount = parsed.lines.length;
          existingEpisode.durationMs = parsed.durationMs;
          if (title) existingEpisode.title = title;
          episodeDoc = await existingEpisode.save();
        } else {
          episodeDoc = await Episode.create({
            animeId: anime._id,
            season,
            episodeNumber,
            title,
            sourceFilename: item.filename,
            format: parsed.format,
            lineCount: parsed.lines.length,
            durationMs: parsed.durationMs,
          });
        }

        const lineDocs = parsed.lines.map((line) => ({
          a: anime._id,
          epId: episodeDoc._id,
          s: season,
          ep: episodeNumber,
          i: line.index,
          st: line.startMs,
          et: line.endMs,
          t: line.text,
          ...(line.speaker ? { sp: line.speaker } : {}),
        }));

        await SubtitleLine.insertMany(lineDocs, { ordered: false });

        totalLinesAdded += lineDocs.length;
        results.push({
          filename: item.filename,
          season,
          episodeNumber,
          lineCount: lineDocs.length,
          status,
        });
      } catch (err) {
        errors.push({
          filename: item.filename,
          reason:
            err instanceof Error
              ? err.message
              : "Erro inesperado ao processar legenda",
        });
      }
    }

    // Recalcula contadores reais do anime
    const [stats] = await Episode.aggregate([
      { $match: { animeId: anime._id } },
      {
        $group: {
          _id: "$animeId",
          episodeCount: { $sum: 1 },
          lineCount: { $sum: "$lineCount" },
        },
      },
    ]);

    await Anime.updateOne(
      { _id: anime._id },
      {
        $set: {
          episodeCount: stats?.episodeCount ?? 0,
          lineCount: stats?.lineCount ?? 0,
        },
      }
    );

    // Se algum episódio existente foi sobrescrito, marca o ranking do anime como desatualizado
    if (results.some((r) => r.status === "replaced")) {
      await AnimeWordStats.updateOne(
        { animeId: anime._id },
        { $set: { stale: true } }
      );
    }

    return NextResponse.json({
      importedCount: results.filter((r) => r.status === "imported").length,
      replacedCount: results.filter((r) => r.status === "replaced").length,
      skippedCount: results.filter((r) => r.status === "skipped").length,
      totalLinesAdded,
      results,
      errors,
    });
  } catch (error) {
    console.error("[POST /api/subtitles/upload]", error);
    return NextResponse.json(
      { error: "Erro ao processar upload das legendas." },
      { status: 500 }
    );
  }
}
