import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Bookmark } from "@/models/Bookmark";

const createBookmarkSchema = z.object({
  lineId: z.string().optional(),
  animeId: z.string().min(1),
  episodeId: z.string().min(1),
  animeTitle: z.string().min(1),
  season: z.number().int().min(0).default(1),
  episodeNumber: z.number().int().min(0),
  startMs: z.number().min(0),
  endMs: z.number().min(0),
  text: z.string().min(1),
  contextBefore: z.string().optional().default(""),
  contextAfter: z.string().optional().default(""),
  query: z.string().optional().default(""),
  videoTag: z.string().trim().max(120).optional().default(""),
  note: z.string().trim().max(1000).optional().default(""),
});

export async function GET(request: NextRequest) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const videoTag = searchParams.get("videoTag")?.trim();

    await connectDB();

    const filter: Record<string, unknown> = {};
    if (videoTag) {
      filter.videoTag = videoTag;
    }

    const bookmarks = await Bookmark.find(filter)
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    const videoTags = await Bookmark.distinct("videoTag", {
      videoTag: { $ne: "" },
    });

    return NextResponse.json({ bookmarks, videoTags });
  } catch (error) {
    console.error("[GET /api/bookmarks]", error);
    return NextResponse.json(
      { error: "Erro ao carregar cenas salvas." },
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

    const parsed = createBookmarkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (
      !mongoose.Types.ObjectId.isValid(data.animeId) ||
      !mongoose.Types.ObjectId.isValid(data.episodeId)
    ) {
      return NextResponse.json(
        { error: "IDs de anime ou episódio inválidos." },
        { status: 400 }
      );
    }

    const lineObjectId =
      data.lineId && mongoose.Types.ObjectId.isValid(data.lineId)
        ? new mongoose.Types.ObjectId(data.lineId)
        : undefined;

    await connectDB();

    const payload = {
      lineId: lineObjectId,
      animeId: new mongoose.Types.ObjectId(data.animeId),
      episodeId: new mongoose.Types.ObjectId(data.episodeId),
      animeTitle: data.animeTitle,
      season: data.season,
      episodeNumber: data.episodeNumber,
      startMs: data.startMs,
      endMs: data.endMs,
      text: data.text,
      contextBefore: data.contextBefore,
      contextAfter: data.contextAfter,
      query: data.query,
      videoTag: data.videoTag,
      note: data.note,
    };

    // Evita duplicar bookmarks para a mesma fala (atualiza tag/nota se já existir)
    const bookmark = lineObjectId
      ? await Bookmark.findOneAndUpdate(
          { lineId: lineObjectId },
          { $set: payload },
          { upsert: true, new: true }
        ).lean()
      : await Bookmark.create(payload);

    return NextResponse.json({ bookmark }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/bookmarks]", error);
    return NextResponse.json(
      { error: "Erro ao salvar cena." },
      { status: 500 }
    );
  }
}
