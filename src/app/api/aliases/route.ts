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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }

    const parsed = createAliasSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
        { status: 400 }
      );
    }

    const { source, target } = parsed.data;
    if (source === target) {
      return NextResponse.json(
        { error: "A origem e o destino precisam ser diferentes." },
        { status: 400 }
      );
    }

    await connectDB();

    // Evita criar ciclos de unificação (ex: A -> B e B -> A)
    const existingAliases = await WordAlias.find({})
      .select({ source: 1, target: 1 })
      .lean();
    const nextMap = new Map<string, string>();
    for (const a of existingAliases) {
      nextMap.set(a.source, a.target);
    }
    let cursor: string | undefined = target;
    const visited = new Set<string>([source]);
    while (cursor) {
      if (visited.has(cursor)) {
        return NextResponse.json(
          {
            error: `Regra inválida: criaria um ciclo de unificação envolvendo "${source}" e "${target}".`,
          },
          { status: 400 }
        );
      }
      visited.add(cursor);
      cursor = nextMap.get(cursor);
    }

    const item = await WordAlias.findOneAndUpdate(
      { source },
      { $set: { target } },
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
