import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { Bookmark } from "@/models/Bookmark";
import { AnimeWordStats } from "@/models/AnimeWordStats";

const safeCoverUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (val === "") return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "URL de capa inválida (use http:// ou https://)" }
  );

const updateAnimeSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  japaneseTitle: z.string().trim().max(200).optional(),
  coverUrl: safeCoverUrlSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "ID de anime inválido" }, { status: 400 });
    }

    await connectDB();

    const anime = await Anime.findById(id).lean();
    if (!anime) {
      return NextResponse.json({ error: "Anime não encontrado" }, { status: 404 });
    }

    const episodes = await Episode.find({ animeId: anime._id })
      .sort({ season: 1, episodeNumber: 1 })
      .lean();

    return NextResponse.json({ anime, episodes });
  } catch (error) {
    console.error("[GET /api/animes/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao carregar detalhes do anime." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "ID de anime inválido" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }

    const parsed = updateAnimeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    await connectDB();

    const updateData: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.tags) {
      updateData.tags = Array.from(
        new Set(parsed.data.tags.map((t) => t.toLowerCase().trim()).filter(Boolean))
      );
    }

    const anime = await Anime.findByIdAndUpdate(id, updateData, {
      new: true,
    }).lean();

    if (!anime) {
      return NextResponse.json({ error: "Anime não encontrado" }, { status: 404 });
    }

    if (parsed.data.title) {
      await Bookmark.updateMany(
        { animeId: anime._id },
        { $set: { animeTitle: anime.title } }
      );
    }

    return NextResponse.json({ anime });
  } catch (error) {
    console.error("[PATCH /api/animes/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao atualizar anime." },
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
      return NextResponse.json({ error: "ID de anime inválido" }, { status: 400 });
    }

    await connectDB();

    const anime = await Anime.findById(id);
    if (!anime) {
      return NextResponse.json({ error: "Anime não encontrado" }, { status: 404 });
    }

    const animeObjectId = anime._id;
    await Promise.all([
      SubtitleLine.deleteMany({ a: animeObjectId }),
      Episode.deleteMany({ animeId: animeObjectId }),
      Bookmark.deleteMany({ animeId: animeObjectId }),
      AnimeWordStats.deleteOne({ animeId: animeObjectId }),
      Anime.deleteOne({ _id: animeObjectId }),
    ]);

    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[DELETE /api/animes/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao remover anime." },
      { status: 500 }
    );
  }
}
