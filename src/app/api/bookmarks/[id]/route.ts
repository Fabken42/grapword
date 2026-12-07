import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { Bookmark } from "@/models/Bookmark";

const updateBookmarkSchema = z.object({
  videoTag: z.string().trim().max(120).optional(),
  note: z.string().trim().max(1000).optional(),
});

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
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

    const parsed = updateBookmarkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    await connectDB();

    const bookmark = await Bookmark.findByIdAndUpdate(id, parsed.data, {
      new: true,
    }).lean();

    if (!bookmark) {
      return NextResponse.json(
        { error: "Cena salva não encontrada" },
        { status: 404 }
      );
    }

    return NextResponse.json({ bookmark });
  } catch (error) {
    console.error("[PATCH /api/bookmarks/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao atualizar cena salva." },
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
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    }

    await connectDB();

    await Bookmark.deleteOne({ _id: id });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[DELETE /api/bookmarks/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao remover cena salva." },
      { status: 500 }
    );
  }
}
