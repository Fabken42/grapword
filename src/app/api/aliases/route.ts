import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db/mongodb";
import { requireAuth } from "@/lib/auth";
import { WordAlias } from "@/models/WordAlias";

const createAliasSchema = z.object({
  source: z.string().trim().min(1, "Informe a grafia de origem").max(100),
  target: z.string().trim().min(1, "Informe a palavra principal").max(100),
});

export async function GET() {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    await connectDB();
    const items = await WordAlias.find({}).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ items });
  } catch (error) {
    console.error("[GET /api/aliases]", error);
    return NextResponse.json(
      { error: "Erro ao listar regras de unificação." },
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
    const parsed = createAliasSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    if (parsed.data.source === parsed.data.target) {
      return NextResponse.json(
        { error: "A origem e o destino precisam ser diferentes." },
        { status: 400 }
      );
    }

    await connectDB();

    const item = await WordAlias.findOneAndUpdate(
      { source: parsed.data.source },
      { $set: { target: parsed.data.target } },
      { upsert: true, new: true }
    ).lean();

    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/aliases]", error);
    return NextResponse.json(
      { error: "Erro ao salvar regra de unificação." },
      { status: 500 }
    );
  }
}
