import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { WordBlacklist } from "@/models/WordBlacklist";
import { DEFAULT_BLACKLIST_WORDS } from "@/lib/japanese/defaults";
import { isPureKana, katakanaToHiragana } from "@/lib/japanese/tokenizer";

const addBlacklistSchema = z.object({
  word: z.string().trim().min(1, "Informe a palavra").max(100).optional(),
  reading: z.string().trim().max(100).optional().default(""),
  category: z.string().trim().max(60).optional().default("manual"),
  seedDefaults: z.boolean().optional(),
});

export async function GET() {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    await connectDB();
    const items = await WordBlacklist.find({}).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ items });
  } catch (error) {
    console.error("[GET /api/blacklist]", error);
    return NextResponse.json(
      { error: "Erro ao carregar lista negra." },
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

    const parsed = addBlacklistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    await connectDB();

    if (parsed.data.seedDefaults) {
      const ops = DEFAULT_BLACKLIST_WORDS.map((item) => ({
        updateOne: {
          filter: { word: item.word },
          update: {
            $setOnInsert: {
              word: item.word,
              reading: item.reading,
              category: item.category,
            },
          },
          upsert: true,
        },
      }));
      await WordBlacklist.bulkWrite(ops, { ordered: false });
      const items = await WordBlacklist.find({}).sort({ createdAt: -1 }).lean();
      return NextResponse.json({ seeded: true, items });
    }

    if (!parsed.data.word) {
      return NextResponse.json(
        { error: "Informe uma palavra para adicionar à lista negra." },
        { status: 400 }
      );
    }

    const word = parsed.data.word.trim();
    const reading =
      parsed.data.reading.trim() ||
      (isPureKana(word) ? katakanaToHiragana(word) : "");

    const item = await WordBlacklist.findOneAndUpdate(
      { word },
      {
        $setOnInsert: {
          word,
          reading,
          category: parsed.data.category || "manual",
        },
      },
      { upsert: true, new: true }
    ).lean();

    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/blacklist]", error);
    return NextResponse.json(
      { error: "Erro ao adicionar palavra à lista negra." },
      { status: 500 }
    );
  }
}
