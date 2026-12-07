import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { AnimeWordStats } from "@/models/AnimeWordStats";
import { parseSpokenSubtitleLine } from "@/lib/parsers/cleanText";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/**
 * Higieniza legendas JÁ salvas no MongoDB para um anime,
 * removendo rótulos de falante (ex: "（オールマイト）" -> movido para `sp`),
 * efeitos sonoros (ex: "（笑い声）"), músicas ("♪...♪") e placas ("【...】"),
 * reindexando `i` de forma contínua para preservar o contexto antes/depois.
 * Suporta processamento em lotes via { offset, batchSize }.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { error: "ID de anime inválido" },
        { status: 400 }
      );
    }

    let offset = 0;
    let batchSize = 15;

    try {
      const body = await request.json();
      const rawOffset = Number(body?.offset);
      const rawBatch = Number(body?.batchSize);
      offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
      batchSize = Number.isFinite(rawBatch)
        ? Math.min(30, Math.max(1, Math.trunc(rawBatch)))
        : 15;
    } catch {
      // defaults
    }

    await connectDB();

    const animeObjectId = new mongoose.Types.ObjectId(id);
    const anime = await Anime.findById(animeObjectId).lean();
    if (!anime) {
      return NextResponse.json(
        { error: "Anime não encontrado" },
        { status: 404 }
      );
    }

    const allEpisodes = await Episode.find({ animeId: animeObjectId })
      .select({ _id: 1, season: 1, episodeNumber: 1 })
      .sort({ season: 1, episodeNumber: 1 })
      .lean();

    const totalEpisodes = allEpisodes.length;
    const batchEpisodes = allEpisodes.slice(offset, offset + batchSize);

    let episodesModified = 0;
    let linesCleaned = 0;
    let linesRemoved = 0;

    for (const ep of batchEpisodes) {
      const existingLines = await SubtitleLine.find({ epId: ep._id })
        .sort({ i: 1 })
        .lean();

      let changed = false;
      let epLinesRemoved = 0;
      const cleanedDocs: Array<{
        _id: mongoose.Types.ObjectId;
        a: mongoose.Types.ObjectId;
        epId: mongoose.Types.ObjectId;
        s: number;
        ep: number;
        i: number;
        st: number;
        et: number;
        t: string;
        sp?: string;
      }> = [];
      const inPlaceUpdates: Array<{
        _id: mongoose.Types.ObjectId;
        t: string;
        sp?: string;
      }> = [];

      for (const line of existingLines) {
        const parsed = parseSpokenSubtitleLine(line.t);
        const resolvedSpeaker = parsed.speaker || line.sp || "";

        if (!parsed.text) {
          changed = true;
          epLinesRemoved += 1;
          linesRemoved += 1;
          continue;
        }

        const lineModified =
          parsed.text !== line.t || resolvedSpeaker !== (line.sp ?? "");
        if (lineModified) {
          changed = true;
          linesCleaned += 1;
          inPlaceUpdates.push({
            _id: line._id,
            t: parsed.text,
            ...(resolvedSpeaker ? { sp: resolvedSpeaker } : {}),
          });
        }

        cleanedDocs.push({
          _id: line._id,
          a: line.a,
          epId: line.epId,
          s: line.s,
          ep: line.ep,
          i: cleanedDocs.length,
          st: line.st,
          et: line.et,
          t: parsed.text,
          ...(resolvedSpeaker ? { sp: resolvedSpeaker } : {}),
        });
      }

      if (changed) {
        episodesModified += 1;
        if (epLinesRemoved === 0 && inPlaceUpdates.length > 0) {
          // Nenhuma linha foi removida (índices `i` intactos): atualiza in-place sem janela de deleção
          await SubtitleLine.bulkWrite(
            inPlaceUpdates.map((upd) => ({
              updateOne: {
                filter: { _id: upd._id },
                update: upd.sp
                  ? { $set: { t: upd.t, sp: upd.sp } }
                  : { $set: { t: upd.t }, $unset: { sp: "" } },
              },
            })),
            { ordered: false }
          );
        } else {
          // Preserva os `_id` originais para não quebrar referências em Bookmarks (`lineId`)
          await SubtitleLine.deleteMany({ epId: ep._id });
          if (cleanedDocs.length > 0) {
            await SubtitleLine.insertMany(cleanedDocs, { ordered: false });
          }
          await Episode.updateOne(
            { _id: ep._id },
            { $set: { lineCount: cleanedDocs.length } }
          );
        }
      }
    }

    const processedEpisodes = Math.min(totalEpisodes, offset + batchEpisodes.length);
    const done = processedEpisodes >= totalEpisodes;

    if (done) {
      const [stats] = await Episode.aggregate([
        { $match: { animeId: animeObjectId } },
        {
          $group: {
            _id: "$animeId",
            episodeCount: { $sum: 1 },
            lineCount: { $sum: "$lineCount" },
          },
        },
      ]);

      await Promise.all([
        Anime.updateOne(
          { _id: animeObjectId },
          {
            $set: {
              episodeCount: stats?.episodeCount ?? 0,
              lineCount: stats?.lineCount ?? 0,
            },
          }
        ),
        AnimeWordStats.updateOne(
          { animeId: animeObjectId },
          { $set: { stale: true } }
        ),
      ]);
    }

    return NextResponse.json({
      done,
      processedEpisodes,
      totalEpisodes,
      episodesModified,
      linesCleaned,
      linesRemoved,
    });
  } catch (error) {
    console.error("[POST /api/animes/[id]/sanitize]", error);
    return NextResponse.json(
      { error: "Erro ao higienizar legendas do anime." },
      { status: 500 }
    );
  }
}
