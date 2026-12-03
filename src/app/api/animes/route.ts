import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { slugify } from "@/lib/slug";

const createAnimeSchema = z.object({
  title: z.string().trim().min(1, "Informe o título do anime").max(200),
  japaneseTitle: z.string().trim().max(200).optional().default(""),
  coverUrl: z
    .string()
    .trim()
    .url("URL de capa inválida")
    .optional()
    .or(z.literal(""))
    .default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
});

export async function GET() {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    await connectDB();

    const animes = await Anime.find({})
      .sort({ title: 1 })
      .lean();

    return NextResponse.json({ animes });
  } catch (error) {
    console.error("[GET /api/animes]", error);
    return NextResponse.json(
      { error: "Erro ao listar animes." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = createAnimeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    await connectDB();

    const { title, japaneseTitle, coverUrl, tags } = parsed.data;
    const baseSlug = slugify(title);
    let slug = baseSlug;
    let suffix = 2;

    while (await Anime.exists({ slug })) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const cleanTags = Array.from(
      new Set(tags.map((t) => t.toLowerCase().trim()).filter(Boolean))
    );

    const anime = await Anime.create({
      title,
      japaneseTitle,
      slug,
      coverUrl,
      tags: cleanTags,
    });

    return NextResponse.json({ anime }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/animes]", error);
    return NextResponse.json(
      { error: "Erro ao cadastrar anime." },
      { status: 500 }
    );
  }
}
