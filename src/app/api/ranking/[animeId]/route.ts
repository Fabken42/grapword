import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { AnimeWordStats } from "@/models/AnimeWordStats";
import { WordBlacklist } from "@/models/WordBlacklist";
import { WordAlias } from "@/models/WordAlias";
import { buildAnimeRanking } from "@/lib/japanese/ranking";

type RouteContext = {
  params: Promise<{ animeId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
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

    const { searchParams } = new URL(request.url);
    const limit = Math.min(
      200,
      Math.max(5, Number(searchParams.get("limit") ?? "20") || 20)
    );
    const unifyVariants = searchParams.get("unifyVariants") !== "false";
    const hidePronouns = searchParams.get("hidePronouns") !== "false";
    const hideProperNouns = searchParams.get("hideProperNouns") === "true";
    const hideInterjections = searchParams.get("hideInterjections") !== "false";
    const hideConjunctions = searchParams.get("hideConjunctions") !== "false";
    const posFilter = (searchParams.get("pos") ?? "").trim();

    await connectDB();

    const animeObjectId = new mongoose.Types.ObjectId(animeId);
    const [anime, totalEpisodes, stats, blacklistDocs, aliasDocs] =
      await Promise.all([
        Anime.findById(animeObjectId).lean(),
        Episode.countDocuments({ animeId: animeObjectId }),
        AnimeWordStats.findOne({ animeId: animeObjectId }).lean(),
        WordBlacklist.find({}).select({ word: 1, reading: 1 }).lean(),
        WordAlias.find({}).select({ source: 1, target: 1 }).lean(),
      ]);

    if (!anime) {
      return NextResponse.json(
        { error: "Anime não encontrado" },
        { status: 404 }
      );
    }

    if (!stats) {
      return NextResponse.json({
        anime,
        computed: false,
        stale: false,
        processedEpisodes: 0,
        totalEpisodes,
        totalTokens: 0,
        updatedAt: null,
        items: [],
        totalUniqueAfterFilters: 0,
        blacklistCount: blacklistDocs.length,
      });
    }

    const processedEpisodes = stats.processedEpisodeIds?.length ?? 0;
    const isOutdated =
      Boolean(stats.stale) || processedEpisodes !== totalEpisodes;

    const { items, totalUniqueAfterFilters } = buildAnimeRanking(
      stats.words ?? [],
      {
        limit,
        unifyVariants,
        hidePronouns,
        hideProperNouns,
        hideInterjections,
        hideConjunctions,
        posFilter,
        blacklist: blacklistDocs.map((b) => ({
          word: b.word,
          reading: b.reading,
        })),
        aliases: aliasDocs.map((a) => ({
          source: a.source,
          target: a.target,
        })),
        totalEpisodes: Math.max(totalEpisodes, processedEpisodes, 1),
      }
    );

    return NextResponse.json({
      anime,
      computed: true,
      stale: isOutdated,
      processedEpisodes,
      totalEpisodes,
      totalTokens: stats.totalTokens ?? 0,
      updatedAt: stats.updatedAt ?? null,
      items,
      totalUniqueAfterFilters,
      blacklistCount: blacklistDocs.length,
    });
  } catch (error) {
    console.error("[GET /api/ranking/[animeId]]", error);
    return NextResponse.json(
      { error: "Erro ao consultar ranking do anime." },
      { status: 500 }
    );
  }
}
