import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { Bookmark } from "@/models/Bookmark";
import { AnimeWordStats } from "@/models/AnimeWordStats";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { error: "ID de episódio inválido" },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(request.url);
    const aroundParam = searchParams.get("around");
    const windowSize = Math.min(
      50,
      Math.max(5, Number(searchParams.get("window") ?? "15") || 15)
    );

    await connectDB();

    const episode = await Episode.findById(id).lean();
    if (!episode) {
      return NextResponse.json(
        { error: "Episódio não encontrado" },
        { status: 404 }
      );
    }

    const query: Record<string, unknown> = { epId: episode._id };
    const isWindowMode =
      aroundParam !== null && !Number.isNaN(Number(aroundParam));

    if (isWindowMode) {
      const center = Number(aroundParam);
      query.i = {
        $gte: Math.max(0, center - windowSize),
        $lte: center + windowSize,
      };
    }

    const [lines, anime, siblingEpisodes, bookmarks] = await Promise.all([
      SubtitleLine.find(query)
        .sort({ i: 1 })
        .limit(isWindowMode ? 200 : 5000)
        .lean(),
      Anime.findById(episode.animeId)
        .select({ title: 1, japaneseTitle: 1, tags: 1 })
        .lean(),
      isWindowMode
        ? Promise.resolve([])
        : Episode.find({ animeId: episode.animeId })
            .select({ _id: 1, season: 1, episodeNumber: 1 })
            .sort({ season: 1, episodeNumber: 1 })
            .lean(),
      isWindowMode
        ? Promise.resolve([])
        : Bookmark.find({ episodeId: episode._id })
            .select({ lineId: 1 })
            .lean(),
    ]);

    let prevEpisode: { _id: string; season: number; episodeNumber: number } | null =
      null;
    let nextEpisode: { _id: string; season: number; episodeNumber: number } | null =
      null;

    if (siblingEpisodes.length > 0) {
      const currentIdx = siblingEpisodes.findIndex(
        (ep) => String(ep._id) === String(episode._id)
      );
      if (currentIdx > 0) {
        const prev = siblingEpisodes[currentIdx - 1];
        prevEpisode = {
          _id: String(prev._id),
          season: prev.season,
          episodeNumber: prev.episodeNumber,
        };
      }
      if (currentIdx !== -1 && currentIdx < siblingEpisodes.length - 1) {
        const next = siblingEpisodes[currentIdx + 1];
        nextEpisode = {
          _id: String(next._id),
          season: next.season,
          episodeNumber: next.episodeNumber,
        };
      }
    }

    const bookmarkedLineIds = bookmarks
      .map((b) => (b.lineId ? String(b.lineId) : null))
      .filter((v): v is string => Boolean(v));

    return NextResponse.json({
      episode,
      anime,
      lines,
      prevEpisode,
      nextEpisode,
      bookmarkedLineIds,
    });
  } catch (error) {
    console.error("[GET /api/episodes/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao buscar episódio." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { error: "ID de episódio inválido" },
        { status: 400 }
      );
    }

    await connectDB();

    const episode = await Episode.findById(id);
    if (!episode) {
      return NextResponse.json(
        { error: "Episódio não encontrado" },
        { status: 404 }
      );
    }

    const animeId = episode.animeId;

    await Promise.all([
      SubtitleLine.deleteMany({ epId: episode._id }),
      Episode.deleteOne({ _id: episode._id }),
      AnimeWordStats.updateOne({ animeId }, { $set: { stale: true } }),
    ]);

    // Recalcula contadores exatos no Anime
    const [stats] = await Episode.aggregate([
      { $match: { animeId } },
      {
        $group: {
          _id: "$animeId",
          episodeCount: { $sum: 1 },
          lineCount: { $sum: "$lineCount" },
        },
      },
    ]);

    await Anime.updateOne(
      { _id: animeId },
      {
        $set: {
          episodeCount: stats?.episodeCount ?? 0,
          lineCount: stats?.lineCount ?? 0,
        },
      }
    );

    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[DELETE /api/episodes/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao remover episódio." },
      { status: 500 }
    );
  }
}
