"use client";

import { useEffect, useState, useCallback, type FormEvent } from "react";
import Link from "next/link";
import {
  Bookmark,
  Clock,
  Copy,
  Check,
  Trash2,
  Loader2,
  Tag,
  FileDown,
  BookOpen,
  Pencil,
  X,
  AlertCircle,
} from "lucide-react";
import { formatTimestamp } from "@/lib/parsers/time";

interface BookmarkItem {
  _id: string;
  episodeId: string;
  animeTitle: string;
  season: number;
  episodeNumber: number;
  startMs: number;
  endMs: number;
  text: string;
  contextBefore: string;
  contextAfter: string;
  query: string;
  videoTag: string;
  note: string;
  createdAt: string;
}

export function BookmarksView() {
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [videoTags, setVideoTags] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    videoTag: string;
    note: string;
    saving: boolean;
  } | null>(null);

  const loadBookmarks = useCallback(async (tag = selectedTag) => {
    setLoading(true);
    setError("");
    try {
      const params = tag ? `?videoTag=${encodeURIComponent(tag)}` : "";
      const res = await fetch(`/api/bookmarks${params}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao carregar cenas salvas.");
      }
      setBookmarks(data.bookmarks ?? []);
      setVideoTags(data.videoTags ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao carregar cenas salvas."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedTag]);

  useEffect(() => {
    loadBookmarks(selectedTag);
  }, [selectedTag, loadBookmarks]);

  async function removeBookmark(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/bookmarks/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro ao remover cena salva.");
      }
      const remaining = bookmarks.filter((b) => b._id !== id);
      setBookmarks(remaining);
      if (selectedTag && remaining.length === 0) {
        setSelectedTag("");
      } else {
        await loadBookmarks(selectedTag);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover cena salva."
      );
    }
  }

  async function saveEditBookmark(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEditing((prev) => (prev ? { ...prev, saving: true } : null));
    setError("");
    try {
      const res = await fetch(`/api/bookmarks/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoTag: editing.videoTag.trim(),
          note: editing.note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao atualizar cena salva.");
      }
      setEditing(null);
      await loadBookmarks(selectedTag);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao atualizar cena salva."
      );
      setEditing((prev) => (prev ? { ...prev, saving: false } : null));
    }
  }

  async function copyText(content: string, id: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore
    }
  }

  function exportMarkdownScript() {
    const title = selectedTag || "Cenas Salvas — GrepWord";
    const lines = [
      `# ${title}`,
      "",
      ...bookmarks.map((b) => {
        const sLabel =
          b.season === 0 ? "OVA" : `S${String(b.season).padStart(2, "0")}`;
        const epLabel = `E${String(b.episodeNumber).padStart(2, "0")}`;
        const ts = formatTimestamp(b.startMs);
        const notePart = b.note ? `\n  - Nota: ${b.note}` : "";
        return `- [ ] **${b.animeTitle} (${sLabel}${epLabel}) @ \`${ts}\`** — ${b.text}${notePart}`;
      }),
    ].join("\n");

    copyText(lines, "export-all");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-zinc-50">
            Cenas Salvas para Roteiros
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Organize minutagens encontradas nas buscas por tema de vídeo do
            YouTube.
          </p>
        </div>

        {bookmarks.length > 0 && (
          <button
            type="button"
            onClick={exportMarkdownScript}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            {copiedId === "export-all" ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                Checklist copiado!
              </>
            ) : (
              <>
                <FileDown className="h-4 w-4 text-rose-400" />
                Copiar como Markdown
              </>
            )}
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError("")}
            className="text-rose-300/70 hover:text-rose-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filtro por tag de vídeo */}
      {videoTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedTag("")}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
              selectedTag === ""
                ? "bg-rose-600 text-white"
                : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Todas
          </button>
          {videoTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                selectedTag === tag
                  ? "bg-rose-600 text-white"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Tag className="h-3 w-3" />
              {tag}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando cenas salvas...
        </div>
      ) : bookmarks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-12 text-center">
          <Bookmark className="mx-auto mb-3 h-9 w-9 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-300">
            Nenhuma cena salva ainda
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Quando buscar uma palavra, clique em{" "}
            <strong className="text-zinc-300">Salvar p/ roteiro</strong> para
            guardar as melhores cenas aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {bookmarks.map((b) => {
            const sLabel =
              b.season === 0 ? "OVA" : `S${String(b.season).padStart(2, "0")}`;
            const epLabel = `EP ${String(b.episodeNumber).padStart(2, "0")}`;
            const ts = formatTimestamp(b.startMs);
            const refText = `${b.animeTitle} (${sLabel} ${epLabel}) @ ${ts} — ${b.text}`;
            const episodeHref = (() => {
              const params = new URLSearchParams({ t: String(b.startMs) });
              if (b.query) params.set("q", b.query);
              return `/episodes/${b.episodeId}?${params.toString()}`;
            })();
            const isEditingThis = editing?.id === b._id;

            return (
              <article
                key={b._id}
                className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/70">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-100">
                      {b.animeTitle}
                    </span>
                    <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
                      {sLabel} · {epLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-rose-300">
                      <Clock className="h-3 w-3" />
                      {ts}
                    </span>
                    {b.videoTag && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                        <Tag className="h-3 w-3" />
                        {b.videoTag}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {b.episodeId && (
                      <Link
                        href={episodeHref}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Ler episódio
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(refText, b._id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-700 cursor-pointer"
                    >
                      {copiedId === b._id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing(
                          isEditingThis
                            ? null
                            : {
                                id: b._id,
                                videoTag: b.videoTag,
                                note: b.note,
                                saving: false,
                              }
                        )
                      }
                      title="Editar tag ou anotação"
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBookmark(b._id)}
                      title="Remover"
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-1">
                  {b.contextBefore && (
                    <p className="font-jp text-xs text-zinc-500">
                      {b.contextBefore}
                    </p>
                  )}
                  <p className="font-jp text-base font-medium text-zinc-100">
                    {b.text}
                  </p>
                  {b.contextAfter && (
                    <p className="font-jp text-xs text-zinc-500">
                      {b.contextAfter}
                    </p>
                  )}
                </div>

                {isEditingThis && editing ? (
                  <form
                    onSubmit={saveEditBookmark}
                    className="mt-3 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editing.videoTag}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, videoTag: e.target.value } : null
                          )
                        }
                        placeholder="Tag do vídeo (ex: Vídeo: やっぱり)"
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-rose-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={editing.note}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, note: e.target.value } : null
                          )
                        }
                        placeholder="Anotação para o roteiro..."
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-rose-500 focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="rounded-lg border border-zinc-800 px-3 py-1 text-xs text-zinc-400 hover:bg-zinc-900 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={editing.saving}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                      >
                        {editing.saving && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        Salvar alterações
                      </button>
                    </div>
                  </form>
                ) : (
                  b.note && (
                    <p className="mt-3 rounded-lg bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300 border border-zinc-800/70">
                      {b.note}
                    </p>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
