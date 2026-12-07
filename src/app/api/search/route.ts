import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { SubtitleLine } from "@/models/SubtitleLine";
import { Bookmark } from "@/models/Bookmark";
import { escapeRegex } from "@/lib/slug";

interface RawMatchedLine {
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
  score?: number;
}

export async function GET(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim();
    const mode = searchParams.get("mode") === "exact" ? "exact" : "smart";
    const sort =
      searchParams.get("sort") === "relevance" ? "relevance" : "episodes";
    const animeIdsParam = (searchParams.get("animeIds") ?? "").trim();
    const seasonParam = searchParams.get("season");
    const rawPage = Number(searchParams.get("page") ?? "1");
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;
    const rawLimit = Number(searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(100, Math.max(1, Math.trunc(rawLimit)))
      : 30;
    const rawContext = Number(searchParams.get("context") ?? "1");
    const contextRadius = Number.isFinite(rawContext)
      ? Math.min(2, Math.max(0, Math.trunc(rawContext)))
      : 1;

    if (!q) {
      return NextResponse.json({
        results: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        engine: mode === "smart" ? "atlas-japanese" : "exact",
        tookMs: 0,
      });
    }

    const rawAnimeIds = animeIdsParam
      ? animeIdsParam
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      : [];

    const animeObjectIds = rawAnimeIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    // Se o usuário enviou filtro de animes, mas nenhum ID é válido, não ignora o filtro silenciosamente
    if (rawAnimeIds.length > 0 && animeObjectIds.length === 0) {
      return NextResponse.json({
        results: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        engine: mode === "smart" ? "atlas-japanese" : "exact",
        tookMs: Date.now() - startedAt,
      });
    }

    const rawSeason =
      seasonParam !== null && seasonParam.trim() !== ""
        ? Number(seasonParam)
        : NaN;
    const seasonNum =
      Number.isFinite(rawSeason) && rawSeason >= 0 ? Math.trunc(rawSeason) : null;

    await connectDB();

    // Carrega ordem alfabética dos animes sob demanda para agrupar por Anime (A→Z) -> Temporada -> Episódio -> Minutagem
    let cachedOrderedAnimeIds: mongoose.Types.ObjectId[] | null = null;
    const getOrderedAnimeIds = async () => {
      if (cachedOrderedAnimeIds === null) {
        const docs = await Anime.find({}).select({ _id: 1 }).sort({ title: 1 }).lean();
        cachedOrderedAnimeIds = docs.map((a) => a._id);
      }
      return cachedOrderedAnimeIds;
    };

    const orderedAnimeIdsForEpisodes =
      sort === "episodes" ? await getOrderedAnimeIds() : [];

    const episodeSortStages: mongoose.PipelineStage.FacetPipelineStage[] =
      sort === "episodes"
        ? [
            {
              $addFields: {
                _animeOrder: { $indexOfArray: [orderedAnimeIdsForEpisodes, "$a"] },
              },
            },
            { $sort: { _animeOrder: 1, s: 1, ep: 1, st: 1, i: 1 } },
          ]
        : [];

    const skip = (page - 1) * limit;
    let matchedLines: RawMatchedLine[] = [];
    let total = 0;
    let engine: "atlas-japanese" | "exact" | "exact-fallback" =
      mode === "smart" ? "atlas-japanese" : "exact";
    let fallbackReason: string | undefined;

    if (mode === "smart") {
      const searchIndexName =
        process.env.ATLAS_SEARCH_INDEX?.trim() || "japanese_search";

      const filterClauses: Record<string, unknown>[] = [];
      if (animeObjectIds.length > 0) {
        filterClauses.push({
          compound: {
            should: animeObjectIds.map((oid) => ({
              equals: { path: "a", value: oid },
            })),
            minimumShouldMatch: 1,
          },
        });
      }
      if (seasonNum !== null) {
        filterClauses.push({
          equals: { path: "s", value: seasonNum },
        });
      }

      const searchStage = {
        $search: {
          index: searchIndexName,
          compound: {
            must: [
              {
                text: {
                  query: q,
                  path: "t",
                },
              },
            ],
            ...(filterClauses.length > 0 ? { filter: filterClauses } : {}),
          },
          count: { type: "total" },
        },
      };

      try {
        const [facetResult] = await SubtitleLine.aggregate([
          searchStage,
          {
            $facet: {
              items: [
                ...episodeSortStages,
                { $skip: skip },
                { $limit: limit },
                {
                  $project: {
                    a: 1,
                    epId: 1,
                    s: 1,
                    ep: 1,
                    i: 1,
                    st: 1,
                    et: 1,
                    t: 1,
                    sp: 1,
                    ...(sort === "relevance"
                      ? { score: { $meta: "searchScore" } }
                      : {}),
                  },
                },
              ],
              meta: [{ $limit: 1 }, { $replaceWith: "$$SEARCH_META" }],
            },
          },
        ]);

        matchedLines = (facetResult?.items ?? []) as RawMatchedLine[];
        total = facetResult?.meta?.[0]?.count?.total ?? matchedLines.length;

        // Se o índice Atlas Search não existir, o MongoDB pode retornar 0 resultados sem erro.
        // Caso total === 0 e haja documentos na coleção, fazemos um fallback rápido só se regex encontrar.
        if (total === 0) {
          const exactFallbackFilter: Record<string, unknown> = {
            t: { $regex: escapeRegex(q), $options: "i" },
          };
          if (animeObjectIds.length > 0) {
            exactFallbackFilter.a = { $in: animeObjectIds };
          }
          if (seasonNum !== null) {
            exactFallbackFilter.s = seasonNum;
          }

          const exactCheckCount = await SubtitleLine.countDocuments(
            exactFallbackFilter
          );
          if (exactCheckCount > 0) {
            engine = "exact-fallback";
            fallbackReason =
              "Índice Atlas Search (japanese_search) ainda não criado ou sincronizando — usando busca exata automática.";
            total = exactCheckCount;
            const fallbackOrderedIds = await getOrderedAnimeIds();
            matchedLines = (await SubtitleLine.aggregate([
              { $match: exactFallbackFilter },
              ...(fallbackOrderedIds.length > 0
                ? [
                    {
                      $addFields: {
                        _animeOrder: { $indexOfArray: [fallbackOrderedIds, "$a"] },
                      },
                    },
                    { $sort: { _animeOrder: 1 as const, s: 1 as const, ep: 1 as const, st: 1 as const, i: 1 as const } },
                  ]
                : [{ $sort: { a: 1 as const, s: 1 as const, ep: 1 as const, st: 1 as const, i: 1 as const } }]),
              { $skip: skip },
              { $limit: limit },
            ])) as unknown as RawMatchedLine[];
          }
        }
      } catch (searchError) {
        console.warn(
          "[Search] Atlas Search indisponível, alternando para busca exata:",
          searchError instanceof Error ? searchError.message : searchError
        );
        engine = "exact-fallback";
        fallbackReason =
          "Atlas Search não disponível neste cluster — usando busca exata (regex).";
      }
    }

    if (mode === "exact" || (engine === "exact-fallback" && matchedLines.length === 0 && total === 0)) {
      const exactFilter: Record<string, unknown> = {
        t: { $regex: escapeRegex(q), $options: "i" },
      };

      if (animeObjectIds.length > 0) {
        exactFilter.a = { $in: animeObjectIds };
      }
      if (seasonNum !== null) {
        exactFilter.s = seasonNum;
      }

      const exactOrderedIds = await getOrderedAnimeIds();

      const [count, docs] = await Promise.all([
        SubtitleLine.countDocuments(exactFilter),
        SubtitleLine.aggregate([
          { $match: exactFilter },
          ...(exactOrderedIds.length > 0
            ? [
                {
                  $addFields: {
                    _animeOrder: { $indexOfArray: [exactOrderedIds, "$a"] },
                  },
                },
                { $sort: { _animeOrder: 1 as const, s: 1 as const, ep: 1 as const, st: 1 as const, i: 1 as const } },
              ]
            : [{ $sort: { a: 1 as const, s: 1 as const, ep: 1 as const, st: 1 as const, i: 1 as const } }]),
          { $skip: skip },
          { $limit: limit },
        ]),
      ]);

      total = count;
      matchedLines = docs as unknown as RawMatchedLine[];
    }

    // Enriquece resultados com dados do anime, contexto (falas antes/depois) e bookmarks
    const uniqueAnimeIds = Array.from(
      new Set(matchedLines.map((l) => String(l.a)))
    ).map((id) => new mongoose.Types.ObjectId(id));

    const lineIds = matchedLines.map((l) => l._id);

    const [animes, existingBookmarks, contextDocs] = await Promise.all([
      uniqueAnimeIds.length > 0
        ? Anime.find({ _id: { $in: uniqueAnimeIds } })
            .select({ title: 1, japaneseTitle: 1, coverUrl: 1, tags: 1 })
            .lean()
        : [],
      lineIds.length > 0
        ? Bookmark.find({ lineId: { $in: lineIds } })
            .select({ _id: 1, lineId: 1 })
            .lean()
        : [],
      contextRadius > 0 && matchedLines.length > 0
        ? SubtitleLine.find({
            $or: matchedLines.map((m) => ({
              epId: m.epId,
              i: {
                $gte: Math.max(0, m.i - contextRadius),
                $lte: m.i + contextRadius,
              },
            })),
          })
            .select({ epId: 1, i: 1, st: 1, t: 1 })
            .lean()
        : [],
    ]);

    const animeMap = new Map(animes.map((a) => [String(a._id), a]));
    const bookmarkMap = new Map(
      existingBookmarks.map((b) => [String(b.lineId), String(b._id)])
    );

    const contextMap = new Map<string, { i: number; st: number; t: string }>();
    for (const c of contextDocs) {
      contextMap.set(`${String(c.epId)}:${c.i}`, {
        i: c.i,
        st: c.st,
        t: c.t,
      });
    }

    const results = matchedLines.map((line) => {
      const anime = animeMap.get(String(line.a));
      const contextBefore: Array<{ startMs: number; text: string }> = [];
      const contextAfter: Array<{ startMs: number; text: string }> = [];

      for (let offset = contextRadius; offset >= 1; offset--) {
        const ctx = contextMap.get(`${String(line.epId)}:${line.i - offset}`);
        if (ctx) {
          contextBefore.push({ startMs: ctx.st, text: ctx.t });
        }
      }
      for (let offset = 1; offset <= contextRadius; offset++) {
        const ctx = contextMap.get(`${String(line.epId)}:${line.i + offset}`);
        if (ctx) {
          contextAfter.push({ startMs: ctx.st, text: ctx.t });
        }
      }

      return {
        id: String(line._id),
        animeId: String(line.a),
        episodeId: String(line.epId),
        animeTitle: anime?.title ?? "Anime desconhecido",
        animeJapaneseTitle: anime?.japaneseTitle ?? "",
        animeCoverUrl: anime?.coverUrl ?? "",
        season: line.s,
        episodeNumber: line.ep,
        lineIndex: line.i,
        startMs: line.st,
        endMs: line.et,
        text: line.t,
        speaker: line.sp ?? "",
        contextBefore,
        contextAfter,
        bookmarkId: bookmarkMap.get(String(line._id)) ?? null,
      };
    });

    return NextResponse.json({
      results,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      engine,
      fallbackReason,
      tookMs: Date.now() - startedAt,
    });
  } catch (error) {
    console.error("[GET /api/search]", error);
    return NextResponse.json(
      { error: "Erro ao executar busca de legendas." },
      { status: 500 }
    );
  }
}
