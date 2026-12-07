import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Anime } from "@/models/Anime";
import { slugify } from "@/lib/slug";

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

const createAnimeSchema = z.object({
  title: z.string().trim().min(1, "Informe o título do anime").max(200),
  japaneseTitle: z.string().trim().max(200).optional().default(""),
  coverUrl: safeCoverUrlSchema.optional().default(""),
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }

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

    let anime = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        anime = await Anime.create({
          title,
          japaneseTitle,
          slug,
          coverUrl,
          tags: cleanTags,
        });
        break;
      } catch (createErr) {
        const isDuplicateSlug =
          typeof createErr === "object" &&
          createErr !== null &&
          "code" in createErr &&
          (createErr as { code?: number }).code === 11000;
        if (!isDuplicateSlug || attempt === 4) {
          throw createErr;
        }
        slug = `${baseSlug}-${suffix++}-${Date.now().toString(36).slice(-3)}`;
      }
    }

    return NextResponse.json({ anime }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/animes]", error);
    return NextResponse.json(
      { error: "Erro ao cadastrar anime." },
      { status: 500 }
    );
  }
}
