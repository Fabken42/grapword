import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { WordBlacklist } from "@/models/WordBlacklist";

type RouteContext = {
  params: Promise<{ id: string }>;
};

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
    await WordBlacklist.deleteOne({ _id: id });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[DELETE /api/blacklist/[id]]", error);
    return NextResponse.json(
      { error: "Erro ao remover palavra da lista negra." },
      { status: 500 }
    );
  }
}
