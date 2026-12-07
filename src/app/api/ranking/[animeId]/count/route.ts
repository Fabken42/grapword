import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { Episode } from "@/models/Episode";
import { SubtitleLine } from "@/models/SubtitleLine";
import { escapeRegex } from "@/lib/slug";
import {
  countCustomTermsInLines,
  normalizeInputForms,
} from "@/lib/japanese/termCounter";

const countTermsSchema = z.object({
  forms: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
});

type RouteContext = {
  params: Promise<{ animeId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }

    const parsed = countTermsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Informe ao menos uma palavra ou expressão para contar." },
        { status: 400 }
      );
    }

    const forms = normalizeInputForms(parsed.data.forms);
    if (forms.length === 0) {
      return NextResponse.json(
        { error: "Informe ao menos uma palavra válida." },
        { status: 400 }
      );
    }

    await connectDB();

    const animeObjectId = new mongoose.Types.ObjectId(animeId);
    const [anime, totalEpisodes] = await Promise.all([
      Anime.findById(animeObjectId).select({ title: 1, japaneseTitle: 1 }).lean(),
      Episode.countDocuments({ animeId: animeObjectId }),
    ]);

    if (!anime) {
      return NextResponse.json(
        { error: "Anime não encontrado." },
        { status: 404 }
      );
    }

    // Pré-filtra no MongoDB usando o índice { a: 1, s: 1, ep: 1 } para transferir só falas candidatas
    const sortedForRegex = [...forms].sort((a, b) => b.length - a.length);
    const regexPattern = sortedForRegex.map((f) => escapeRegex(f)).join("|");

    const candidateLines = await SubtitleLine.find({
      a: animeObjectId,
      t: { $regex: regexPattern, $options: "i" },
    })
      .select({ epId: 1, s: 1, ep: 1, t: 1 })
      .lean();

    const result = countCustomTermsInLines(
      candidateLines.map((line) => ({
        episodeId: String(line.epId),
        season: line.s,
        episodeNumber: line.ep,
        text: line.t,
      })),
      forms
    );

    return NextResponse.json({
      animeTitle: anime.title,
      totalEpisodes,
      ...result,
      tookMs: Date.now() - startedAt,
    });
  } catch (error) {
    console.error("[POST /api/ranking/[animeId]/count]", error);
    return NextResponse.json(
      { error: "Erro ao contar ocorrências no anime." },
      { status: 500 }
    );
  }
}
