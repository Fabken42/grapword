import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { AnimeWordStats } from "@/models/AnimeWordStats";
import {
  extractEpisodeWordCounts,
  mergeStoredWordStats,
} from "@/lib/japanese/tokenizer";

const MAX_STORED_UNIQUE_WORDS = 10_000;

type RouteContext = {
  params: Promise<{ animeId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { animeId } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(animeId)) {
      return NextResponse.json(
        { error: "ID de anime inválido" },
        { status: 400 }
      );
    }

    let reset = false;
    let batchSize = 10;

    try {
      const body = await request.json();
      reset = Boolean(body?.reset);
      const rawBatch = Number(body?.batchSize);
      if (Number.isFinite(rawBatch) && rawBatch > 0) {
        batchSize = Math.min(20, Math.max(1, Math.trunc(rawBatch)));
      }
    } catch {
      // Body vazio é aceito com defaults
    }

    await connectDB();

    const animeObjectId = new mongoose.Types.ObjectId(animeId);
    const anime = await Anime.findById(animeObjectId).lean();
    if (!anime) {
      return NextResponse.json(
        { error: "Anime não encontrado" },
        { status: 404 }
      );
    }

    const allEpisodes = await Episode.find({ animeId: animeObjectId })
      .select({ _id: 1 })
      .sort({ season: 1, episodeNumber: 1 })
      .lean();

    const totalEpisodes = allEpisodes.length;

    if (totalEpisodes === 0) {
      await AnimeWordStats.deleteOne({ animeId: animeObjectId });
      return NextResponse.json({
        done: true,
        processedEpisodes: 0,
        totalEpisodes: 0,
        batchProcessed: 0,
        totalTokens: 0,
      });
    }

    let statsDoc = await AnimeWordStats.findOne({ animeId: animeObjectId });

    const validEpisodeIdSet = new Set(allEpisodes.map((ep) => String(ep._id)));
    const hasDeletedProcessedEpisodes =
      statsDoc !== null &&
      statsDoc.processedEpisodeIds.some((epId) => !validEpisodeIdSet.has(String(epId)));

    if (reset || !statsDoc || statsDoc.stale || hasDeletedProcessedEpisodes) {
      if (!statsDoc) {
        statsDoc = new AnimeWordStats({
          animeId: animeObjectId,
          processedEpisodeIds: [],
          totalTokens: 0,
          stale: false,
          words: [],
        });
      } else {
        statsDoc.processedEpisodeIds = [];
        statsDoc.totalTokens = 0;
        statsDoc.stale = false;
        statsDoc.words = [];
      }
    }

    const processedSet = new Set(
      statsDoc.processedEpisodeIds.map((id) => String(id))
    );

    const pendingEpisodeIds = allEpisodes
      .map((ep) => ep._id)
      .filter((id) => !processedSet.has(String(id)));

    if (pendingEpisodeIds.length === 0) {
      if (statsDoc.stale) {
        statsDoc.stale = false;
        await statsDoc.save();
      }
      return NextResponse.json({
        done: true,
        processedEpisodes: processedSet.size,
        totalEpisodes,
        batchProcessed: 0,
        totalTokens: statsDoc.totalTokens,
      });
    }

    const batchIds = pendingEpisodeIds.slice(0, batchSize);

    const lines = await SubtitleLine.find({ epId: { $in: batchIds } })
      .select({ epId: 1, t: 1 })
      .lean();

    const textsByEpisode = new Map<string, string[]>();
    for (const id of batchIds) {
      textsByEpisode.set(String(id), []);
    }
    for (const line of lines) {
      const key = String(line.epId);
      const arr = textsByEpisode.get(key);
      if (arr) arr.push(line.t);
    }

    const batchInput = Array.from(textsByEpisode.entries()).map(
      ([episodeId, texts]) => ({ episodeId, texts })
    );

    const { entries, totalTokens } = await extractEpisodeWordCounts(batchInput);

    const existingPlainWords = statsDoc.words.map((item) => ({
      w: item.w,
      r: item.r ?? "",
      p: item.p ?? "",
      pd: item.pd ?? "",
      c: item.c,
      e: item.e,
    }));

    const merged = mergeStoredWordStats(existingPlainWords, entries).slice(
      0,
      MAX_STORED_UNIQUE_WORDS
    );

    statsDoc.words = merged;
    statsDoc.totalTokens += totalTokens;
    for (const id of batchIds) {
      if (!processedSet.has(String(id))) {
        statsDoc.processedEpisodeIds.push(id);
        processedSet.add(String(id));
      }
    }
    statsDoc.stale = false;
    await statsDoc.save();

    const done = pendingEpisodeIds.length <= batchIds.length;

    return NextResponse.json({
      done,
      processedEpisodes: processedSet.size,
      totalEpisodes,
      batchProcessed: batchIds.length,
      totalTokens: statsDoc.totalTokens,
    });
  } catch (error) {
    console.error("[POST /api/ranking/[animeId]/compute]", error);
    const isConflict =
      error instanceof mongoose.Error.VersionError ||
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: number }).code === 11000);
    if (isConflict) {
      return NextResponse.json(
        {
          error:
            "Cálculo de ranking já está em andamento para este anime. Aguarde concluir e tente novamente.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `Erro ao calcular ranking: ${error.message}`
            : "Erro ao calcular ranking do anime.",
      },
      { status: 500 }
    );
  }
}
