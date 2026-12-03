import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { Bookmark } from "@/models/Bookmark";

const FREE_TIER_LIMIT_BYTES = 512 * 1024 * 1024; // 512 MB (MongoDB Atlas M0)

export async function GET() {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const conn = await connectDB();

    const [animeCount, episodeCount, lineCount, bookmarkCount] =
      await Promise.all([
        Anime.countDocuments(),
        Episode.countDocuments(),
        SubtitleLine.estimatedDocumentCount(),
        Bookmark.countDocuments(),
      ]);

    let storageBytes = 0;
    let indexBytes = 0;
    let dataBytes = 0;

    try {
      const dbStats = await conn.connection.db?.stats();
      if (dbStats) {
        dataBytes = Number(dbStats.dataSize ?? 0);
        storageBytes = Number(dbStats.storageSize ?? 0);
        indexBytes = Number(dbStats.indexSize ?? 0);
      }
    } catch {
      // Alguns clusters restritos podem não permitir dbStats; fazemos estimativa segura
      storageBytes = lineCount * 85;
      indexBytes = lineCount * 65;
      dataBytes = lineCount * 140;
    }

    const totalUsedBytes = storageBytes + indexBytes;
    const usagePercent = Math.min(
      100,
      Number(((totalUsedBytes / FREE_TIER_LIMIT_BYTES) * 100).toFixed(2))
    );

    const avgBytesPerEpisode =
      episodeCount > 0 ? Math.max(30_000, totalUsedBytes / episodeCount) : 55_000;
    const remainingBytes = Math.max(0, FREE_TIER_LIMIT_BYTES - totalUsedBytes);
    const estimatedRemainingEpisodes = Math.floor(
      remainingBytes / avgBytesPerEpisode
    );

    return NextResponse.json({
      counts: {
        animes: animeCount,
        episodes: episodeCount,
        lines: lineCount,
        bookmarks: bookmarkCount,
      },
      storage: {
        dataBytes,
        storageBytes,
        indexBytes,
        totalUsedBytes,
        limitBytes: FREE_TIER_LIMIT_BYTES,
        usagePercent,
        estimatedRemainingEpisodes,
      },
    });
  } catch (error) {
    console.error("[GET /api/stats]", error);
    return NextResponse.json(
      { error: "Erro ao consultar estatísticas do banco." },
      { status: 500 }
    );
  }
}
